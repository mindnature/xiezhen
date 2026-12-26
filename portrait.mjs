// Shared by the batch runner, offline page and tests.
export const Portrait = {
  ratios:['3:4','9:16','1:1','16:9'],
  sizes:{'3:4':'1152x1536','9:16':'864x1536','1:1':'1024x1024','16:9':'1536x864'},
  rubric:{本人辨识度:25,自然真实感:20,人物美感:20,表情与情绪:15,光影与构图:10,服装与场景:10},
  score(scores,flaw=false) {
    const weights=Object.values(this.rubric);
    if(scores.length!==weights.length||!scores.every(n=>Number.isInteger(n)&&n>=1&&n<=5)) return null;
    return {total:scores.reduce((a,n,i)=>a+n*weights[i]/5,0),
            blocked:flaw||[0,1,3].some(i=>scores[i]<3)};
  },
  id(film,i){
    return film.id+(film.id.startsWith('P')?'-':'')+(i+1);
  },
  describe(d,{film,light,i}) {
    const studio=film.id==='K';
    const {action,cue,lens}=film.shots[i];
    return {设定:studio?d.lights[light]:film.setting,动作:action,反应:cue,
            机位:lens||(studio?d.studio:d.story)[i+1]};
  },
  compose(d,o) {
    const fields={...this.describe(d,o),画幅:o.ratio,模式:d.modes[o.mode],参考:d.references[o.ref],
      调整:d.tuning[o.tune||'常规'],造型:d.styles[o.style||'按场景'],精修:d.levels[o.level||'L2']};
    const base=d.template.replace(/\{([^}]+)\}/g,(_,k)=>{
      if(typeof fields[k]!=='string') throw Error('缺少设定 '+k);
      return fields[k];
    });
    return base+(o.note?.trim()?'本组个人要求优先。'+o.note.trim()+'。':'')+
      (o.follow?d.continuity+'。':'')+(o.issue?d.repairs[o.issue]+'。':'');
  },
  plan(o,indexes,promptAt){
    const shots=indexes.map(i=>{
      const id=this.id(o.film,i),prompt=promptAt(i).trim();
      if(!prompt||prompt.length>6000) throw Error(id+' 提示词应为 1 至 6000 字。');
      return {id,prompt};
    });
    if(!shots.length) throw Error('当前没有符合条件的镜头。');
    return {format:'siran-portrait/3',ratio:o.ratio,inputs:o.follow?2:1,shots};
  },
  portable(plan,title){
    const refs=plan.inputs===2?'每次都附第 1 张本人原照与第 2 张已确认的定妆照，样片不提供表情。':'每次只附同一张本人原照。';
    return ['思然写真 V3.0 单套 · '+title,
      '把以下内容作为本次摄影指令，只按我指定的镜号独立出图。未下拍摄指令时先列镜号，整组拍摄不拼图、不印编号。'+refs,
      '原照只定长相，眼神、口型和姿态按当前动作。没有原照先索取，工具不能接收参考图时仅返回提示词。不要另传外部服务。',
      '逐镜记录成功、失败和未验。检查是否像本人、是否照搬笑脸、脸颈肤色、手指接触、服装连续性。返修每次只改一项，保留原版。续拍跳过成功镜头。',
      ...plan.shots.map(s=>s.id+'\n'+s.prompt)].join('\n\n');
  }
};
