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
    if(['沿用表情','不自然','笑得过满'].includes(r.expression))return '表情待返修';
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
  moments:['默认','之前','当下','之后'],
  solo(issue){return ['沿用表情','不自然','笑得过满','不像本人'].includes(issue);},
  turns(o){return o.film.id==='R'&&o.i!==0&&/低头|仰头|侧头|转头|侧过脸|垂下头|抬头|点头|低下头|垂头|回头/.test(o.reaction||'');},
  // Use one event at one instant. A direction is replaced before the prompt is assembled.
  describe(d,o) {
    const {film,light,i,issue,profile='普通原照'}=o;
    const proof=film.id==='R',child=!proof&&profile.startsWith('童年'),studio=film.id==='K';
    const shot=film.shots[i],scene=child?shot.child:shot;
    let setting=studio?d.lights[light]:film.setting;
    let lens=shot.lens||(studio?d.studio:d.story)[i+1];
    let action=scene.action;
    if(child){
      setting=(scene.setting||film.childSetting)+(studio?'，'+({白昼:'左侧大窗漫射光',青黛:'深青灰布景与左侧柔光',暖灰:'暖灰背景与右侧窗光'})[light]:'');
      const crop=['带环境的中景','双手和视线都入镜','近正面半身，眼睛清楚','略侧拍，留下手的活动空间',
        '中景，保留重心变化','半身，注意对象也在画面内','中近景，前景不遮脸','带有周围环境的半身'][i];
      lens='降到孩子视线附近，'+crop+'，自然透视，不用广角贴脸';
    }
    if(!proof&&(issue==='不像本人'||o.angle==='原照附近'||profile==='老照片'||profile==='童年旧照'))
      lens='以原照的拍摄距离、脸部朝向、俯仰和人物占比为准，调整事件的位置让眼神够得到，保留头顶留白和动作需要的空间';
    if(this.turns(o))lens='保持原来的拍摄距离、人物比例、光向与头顶留白，按这一刻的动作允许必要的头部角度与面部投影变化';
    let timing=o.moment||'默认';
    if(!this.moments.includes(timing))throw Error('未知快门时机。');
    const automatic=timing==='默认';
    if(automatic)timing='当下';
    const opts={之前:scene.before,当下:scene.cue,之后:scene.after};
    const control=proof&&i===0;
    if(control)timing='当下';
    else if(automatic&&(issue==='笑得过满'||issue==='沿用表情'))timing='之前';
    else if(automatic&&issue==='不自然')timing='之后';
    let cue=opts[timing];
    if(!control&&issue==='笑得过满'&&/笑|咧嘴|露齿/.test(cue))cue='目光仍落在刚注意到的地方，呼气到一半，双唇放松没有咧开';
    if(!control&&o.reaction?.trim())cue=o.reaction.trim();
    if(!control&&timing!=='当下'&&!proof)action='在“'+action+'”这件事'+(timing==='之前'?'刚要发生':'刚刚发生')+'的一瞬';
    return {设定:setting,动作:action,反应:cue,机位:lens};
  },
  repair(d,id,issue) {
    if(id==='R3'&&['沿用表情','不自然','笑得过满'].includes(issue))
      return '修正换景时的表情偏差，恢复本人已认可的 R2 反应。若要更换反应，先回到 R2 重新确认';
    if(id==='R1'&&this.solo(issue))
      return '本张是原照对照。保持原来的表情和眼睛朝向，按原照校正眼周、面颊与下颌的形态，不用美颜修饰';
    return d.repairs[issue];
  },
  compose(d,o) {
    const proof=o.film.id==='R',profile=o.profile||'普通原照',ref=o.ref||'自动';
    if(proof&&o.follow)throw Error('还原试拍只附本人原照。');
    if(proof&&o.i===0&&o.reaction?.trim())throw Error('R1 保留原照的神态，请在 R2 试新反应。');
    if(o.issue&&!Object.hasOwn(d.repairs,o.issue))throw Error('未知返修项');
    const handling=proof?(o.i===0?'保持原来面部各处的受力和表情':d.proofRefs[ref]):d.references[ref];
    const fields={...this.describe(d,o),画幅:o.ratio,类型:d.profiles[profile],模式:d.modes[o.mode],
      参考:handling,调整:d.tuning[o.tune||'常规'],造型:d.styles[o.style||'按场景'],
      精修:d.levels[profile==='普通原照'?(o.level||'L2'):'L0']};
    const fixed=o.issue==='不像本人'||o.angle==='原照附近'||['老照片','童年旧照'].includes(profile);
    if(!proof&&fixed){
      if(ref==='直视镜头')fields.参考='保留原机位，按本镜事件选择双眼共同的落点';
      if(o.issue==='不像本人'||o.tune==='近距离自拍')fields.调整='保留原来的透视与头肩比例，不为背景改变角度';
    }
    let template=proof?d.proofTemplate:d.template;
    if(!proof&&fixed)template=template.replace('只提供长相','作为长相和取景依据');
    if(this.turns(o)){
      fields.参考=ref==='直视镜头'?'放下对镜头的注视，双眼跟随当前目标，不额外增加眼白':
        handling.replace('，头部不动','').replace('眼鼻位置保持','眼鼻比例保持');
      template=template.replace(/以原图的发顶[^。]+。/,'');
    }
    if(!proof&&profile.startsWith('童年'))fields.造型='保持孩子本来的发型和体态，衣物尺寸合身，活动难度与可见年龄相符';
    const base=template.replace(/\{([^}]+)\}/g,(_,k)=>{
      if(typeof fields[k]!=='string')throw Error('缺少设定 '+k);
      return fields[k];
    });
    return base+(o.keep?.trim()?'按原照保留可见细节，'+o.keep.trim()+'。':'')+
      (o.uncertain?.trim()?'以下细节无法确认，不补画成固定特征，'+o.uncertain.trim()+'。':'')+
      (o.note?.trim()?'本组个人要求。'+o.note.trim()+'。':'')+
      (o.follow&&!this.solo(o.issue)?d.continuity+'。':'')+(o.issue?this.repair(d,this.id(o.film,o.i),o.issue)+'。':'');
  },
  settings(o){
    const s={};
    for(const k of ['level','light','mode','ratio','ref','style','tune','note','issue','profile','reaction','moment','keep','uncertain','angle'])
      if(typeof o[k]==='string'&&o[k].trim())s[k]=o[k].trim();
    s.follow=!!o.follow&&!this.solo(s.issue);
    return s;
  },
  lookup(d,shot){
    const part=/^(P\d\d-|[A-Z])(\d)$/.exec(shot.id);
    const film=part&&[...d.films,d.proof].find(f=>f.id===part[1].replace('-',''));
    if(!film||!film.shots[+part[2]-1])throw Error('未知镜号');
    return {...this.settings(shot.settings||{}),film,i:+part[2]-1};
  },
  shot(d,o,prompt){
    const id=this.id(o.film,o.i);
    prompt=prompt.trim();
    if(!prompt||prompt.length>6000)throw Error(id+' 提示词应为 1 至 6000 字。');
    const settings=this.settings(o),canonical=this.compose(d,{film:o.film,i:o.i,...settings});
    return {id,prompt,settings,...(prompt===canonical?{}:{custom:true})};
  },
  revise(d,shot,changes){
    if(!shot.settings)throw Error('旧版清单没有分镜字段，返修前请用 V5 重新导出。');
    const before=this.lookup(d,shot),original=this.compose(d,before);
    const o={...before,...changes};
    if(this.solo(o.issue))o.follow=false;
    if(changes.moment&&!changes.reaction)o.reaction='';
    if(['沿用表情','笑得过满','不自然'].includes(changes.issue)&&!changes.reaction){
      o.reaction='';
      if(!changes.moment||changes.moment==='默认'){
        const previous=this.describe(d,before).反应;
        o.moment='默认';
        if(this.describe(d,o).反应===previous)
          o.moment=changes.issue==='不自然'?'之前':'之后';
      }
    }
    const rebuilt=this.compose(d,o);
    if(shot.prompt===original)return this.shot(d,o,rebuilt);
    // Keep an appended user note only if the full known structure can be replaced.
    if(shot.prompt.startsWith(original))
      return this.shot(d,o,rebuilt+shot.prompt.slice(original.length));
    throw Error('手写草稿已改动分镜，无法可靠地移除冲突要求。请手动修改或恢复原文后返修。');
  },
  plan(o,indexes,promptAt,d,optionsAt){
    if(!indexes.length)throw Error('当前没有符合条件的镜头。');
    const shots=indexes.map(i=>this.shot(d,{...o,...optionsAt?.(i),i},promptAt(i)));
    return {format:'siran-portrait/5',ratio:o.ratio,inputs:o.follow?2:1,shots};
  },
  captureOrder(d,shots){
    const list=[...shots];
    if(!d||list.length<2)return list;
    if(list.every(x=>/^R[123]$/.test(x.id)))return list.sort((a,b)=>a.id.localeCompare(b.id));
    const best=list.map(s=>{
      const {film,i,profile}=this.lookup(d,s),shot=film.shots[i];
      if(s.custom)return 0;
      if(profile?.startsWith('童年'))return ['藏','躲','吹','追','画','倒'].includes(shot.child.event)?0:
        (shot.child.event==='听'?5:i===2?4:1);
      return shot.first?(i===2?4:2):0;
    });
    const index=best.indexOf(Math.max(...best));
    return [list[index],...list.filter((_,i)=>i!==index)];
  },
  warnings(d,shots){
    if(!d||shots.length<2||shots[0].id.startsWith('R'))return [];
    const groups=new Map(),notes=[];
    for(const s of shots){
      if(!s.settings||s.custom)continue;
      const cue=this.describe(d,this.lookup(d,s)).反应;
      const tags=[/低头|垂|往下|低眼/.test(cue)?'向下':/抬眼|抬头|向上/.test(cue)?'向上':'',
        /镜头|摄影师/.test(cue)?'镜头':/手指|掌心|指尖/.test(cue)?'手部':'',
        /笑|咧嘴/.test(cue)?'笑':/抿|唇.*合/.test(cue)?'合唇':/微张|分开/.test(cue)?'开唇':''].filter(Boolean);
      const pattern=tags.length>=2?tags.join('·'):cue;
      if(!groups.has(pattern))groups.set(pattern,[]);
      groups.get(pattern).push(s.id);
    }
    for(const ids of groups.values())if(ids.length>1)notes.push(ids.join('、')+' 的反应可能相似，可错开快门时机。');
    return notes;
  },
  portable(plan,title,d){
    const refs=plan.inputs===2?'每次都附第 1 张本人原照与第 2 张已确认的定妆照，样片只管服装和光线。':'每次以同一张本人原照为依据。';
    const proof=plan.shots.every(s=>/^R[123]$/.test(s.id));
    return ['思然写真 V5.0 · '+title,
      '按指定镜号独立出图，不拼图，不印编号。'+refs+'没有原照先索取，工具不能接收参考图时仅返回提示词。不要另传外部服务。',
      proof?'只拍清单中的试片，每次一张就停。R1 看原取景，R2 只换反应，R3 沿用已确认的 R2 反应。可连续编辑时在获批底图上只换背景并保留原照依据，独立重拍时说明需复核主体。':
        '先拍排在最前的一镜，等本人确认长相和神态。换系列或原照类型重新验首镜。相册按原镜号排序。原照的笑与偏头只属于当时。',
      '本人一旦否决、说不像或表情雷同，立即暂停余下镜头。只用本人原照单镜返修，替换冲突的动作或机位，不附失败图。等本人明确认可新版后再恢复，不能把“继续”当作认可。',
      '长相与神态分开验。全套隔页对比头部偏向、目光落点和口型，检查眼周与肩膀是否回应现场，别只改嘴巴。未见成片标未验，保留旧版。',
      ...this.warnings(d,plan.shots),...this.captureOrder(d,plan.shots).map(s=>s.id+'\n'+s.prompt)].join('\n\n');
  }
};
