// Shared by the single-file studio and the offline/paid CLI.
export const Portrait = {
  ratios:['3:4','9:16','1:1','16:9'],
  sizes:{'3:4':'1152x1536','9:16':'864x1536','1:1':'1024x1024','16:9':'1536x864'},
  rubric:{本人辨识度:25,自然真实感:20,人物美感:20,表情与情绪:15,光影与构图:10,服装与场景:10},
  tags:{
    head:['头部偏向','居中','偏左','偏右','低头','仰头'],
    gaze:['目光落点','看镜头','看画外人','看手中物','看地面','看远处','闭眼'],
    mouth:['口型','放松闭合','抿嘴','微张','含笑','露齿笑','大笑','说话或吹气']
  },
  needsRepair(scores=[]) {
    return [0,1,3].some(i=>scores[i]>0&&scores[i]<4);
  },
  score(scores,flaw=false) {
    const weights=Object.values(this.rubric);
    if(scores.length!==weights.length||!scores.every(n=>Number.isInteger(n)&&n>=1&&n<=5))return null;
    return {total:scores.reduce((a,n,i)=>a+n*weights[i]/5,0),blocked:flaw||this.needsRepair(scores)};
  },
  verdict(r={},images=false) {
    if(!images)return '请先放入原照和本镜成片';
    if(r.identity==='不像本人')return '本人否决，暂停续拍并返修';
    if(r.expression==='沿用表情'||r.expression==='不自然')return '表情待返修';
    if(r.flaw||this.needsRepair(r.scores))return '优先返修';
    if(r.identity!=='像本人')return '长相尚未确认';
    if(r.expression!=='自然')return '神态尚未确认';
    return '';
  },
  // Compare manual observations across the session, never infer missing labels.
  repeats(entries){
    const groups=new Map();
    for(const [key,marks] of entries){
      const tags=Object.keys(this.tags).map(k=>marks?.[k]);
      if(!tags.every((v,i)=>Object.values(this.tags)[i].slice(1).includes(v)))continue;
      const pattern=tags.join(' · ');
      if(!groups.has(pattern))groups.set(pattern,[]);
      groups.get(pattern).push(key);
    }
    return [...groups].filter(([,keys])=>keys.length>1);
  },
  id(film,i){return film.id+(film.id.startsWith('P')?'-':'')+(i+1);},
  describe(d,{film,light,i,reaction}) {
    const studio=film.id==='K';
    const {action,cue,lens}=film.shots[i];
    return {设定:studio?d.lights[light]:film.setting,动作:action,反应:reaction?.trim()||cue,
            机位:lens||(studio?d.studio:d.story)[i+1]};
  },
  repair(d,id,issue) {
    if(id==='R1'&&['沿用表情','不像本人'].includes(issue))
      return '本张是原照对照。保持原来的表情和眼睛朝向，按原照校正眼周、面颊与下颌的形态，不用美颜修饰';
    return d.repairs[issue];
  },
  compose(d,o) {
    const proof=o.film.id==='R',profile=o.profile||'普通原照';
    if(proof&&o.follow)throw Error('还原试拍只附本人原照。');
    if(proof&&o.i===0&&o.reaction?.trim())throw Error('R1 保留原照的神态，请在 R2 试新反应。');
    const fields={...this.describe(d,o),画幅:o.ratio,类型:d.profiles[profile],模式:d.modes[o.mode],
      参考:d.references[o.ref],调整:d.tuning[o.tune||'常规'],造型:d.styles[o.style||'按场景'],
      精修:d.levels[profile==='普通原照'?(o.level||'L2'):'L0']};
    const base=(proof?d.proofTemplate:d.template).replace(/\{([^}]+)\}/g,(_,k)=>{
      if(typeof fields[k]!=='string')throw Error('缺少设定 '+k);
      return fields[k];
    });
    return base+(o.note?.trim()?'本组个人要求。'+o.note.trim()+'。':'')+
      (o.follow?d.continuity+'。':'')+(o.issue?this.repair(d,this.id(o.film,o.i),o.issue)+'。':'');
  },
  plan(o,indexes,promptAt){
    const shots=indexes.map(i=>{
      const id=this.id(o.film,i),prompt=promptAt(i).trim();
      if(!prompt||prompt.length>6000)throw Error(id+' 提示词应为 1 至 6000 字。');
      return {id,prompt};
    });
    if(!shots.length)throw Error('当前没有符合条件的镜头。');
    return {format:'siran-portrait/4',ratio:o.ratio,inputs:o.follow?2:1,shots};
  },
  portable(plan,title){
    const refs=plan.inputs===2?'每次都附第 1 张本人原照与第 2 张已确认的定妆照，样片只管服装和光线。':'每次只附同一张本人原照。';
    const proof=plan.shots.every(s=>/^R[123]$/.test(s.id));
    return ['思然写真 V4.0 · '+title,
      '按指定镜号独立出图，不拼图，不印编号。'+refs+'没有原照先索取，工具不能接收参考图时仅返回提示词。不要另传外部服务。',
      proof?'还原试拍逐张确认。R1 看原取景，R2 只换反应，R3 延续 R2 的神态只换背景。每次出一张就停下。':
        '先拍指定范围内一张清楚可对照的照片，等本人确认长相和神态，再拍余下镜头。明确要求一次出齐时可以依次拍。原照的笑与偏头只属于当时。',
      '本人一旦否决、说不像或表情雷同，立即暂停余下镜头，先前的整套要求失效。只用本人原照单镜返修，不附失败图。等本人明确认可新版后再恢复，不能把“继续”当作认可。',
      '长相与神态分开验。全套隔页对比头部偏向、目光落点和口型，检查眼周与肩膀是否回应现场，别只改嘴巴。未见成片标未验，保留旧版。',
      ...plan.shots.map(s=>s.id+'\n'+s.prompt)].join('\n\n');
  }
};
