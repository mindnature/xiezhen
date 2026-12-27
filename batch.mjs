// Node.js 22.2+. Dry run by default. Only --run may send photos to the Image API.
import * as fs from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {setTimeout as sleep} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {Portrait} from './portrait.mjs';
import {data,preset} from './catalog.mjs';
import {editRequest} from './edits.mjs';

const endpoint='https://api.openai.com/v1/images/edits';
const sha=b=>createHash('sha256').update(b).digest('hex');
const fail=msg=>{throw Error(msg);};
const readJson=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const number=(s,max)=>{
  if(!/^\d+$/.test(s)||+s>max)fail('参数应为 0 至 '+max+' 的整数');
  return +s;
};
const films=[...data.films,data.proof];
const shotsById=new Map(films.flatMap(f=>f.shots.map((_,i)=>[Portrait.id(f,i),{series:f.id,i}])));
const ids=new Set(shotsById.keys());
const settingKeys=['level','light','mode','ratio','ref','style','tune','note','issue','profile','reaction',
  'moment','keep','uncertain','angle'];
const format='siran-portrait/5';
export function validate(plan){
  if(!['siran-portrait/3','siran-portrait/4',format].includes(plan?.format)||!Object.hasOwn(Portrait.sizes,plan.ratio)||
     ![1,2].includes(plan.inputs)||!Array.isArray(plan.shots)||plan.shots.length<1||plan.shots.length>8)
    fail('需要 V3、V4 或 V5 拍摄清单，单批 1 至 8 镜。');
  const used=new Set();
  for(const s of plan.shots){
    if(!ids.has(s?.id)||used.has(s.id)||typeof s.prompt!=='string'||!s.prompt.trim()||s.prompt.length>6000)
      fail('清单中有重复或无效镜号、空提示词或超长提示词。');
    if(plan.format===format&&!s.settings)fail('V5 清单缺少分镜设定。请重新导出。');
    if(s.settings!==undefined){
      const a=s.settings;
      if(!a||typeof a!=='object'||Array.isArray(a)||Object.entries(a).some(([k,v])=>
          k==='follow'?typeof v!=='boolean':!settingKeys.includes(k)||typeof v!=='string'||v.length>6000))
        fail('拍摄设定格式有误，请重新导出。');
      if(plan.inputs===2&&Portrait.solo(a.issue))fail('人物或神态返修只用原照，移除 --look。');
      preset(shotsById.get(s.id).series,a);
      if(plan.format===format){
        if(a.ratio!==plan.ratio||Boolean(a.follow)!==(plan.inputs===2))fail('清单的画幅或参考图数量与分镜不一致。');
        if(s.prompt!==Portrait.compose(data,Portrait.lookup(data,s)))s.custom=true;
      }
    }
    used.add(s.id);
  }
  if(plan.shots.some(s=>s.id.startsWith('R'))&&(plan.inputs!==1||plan.shots.some(s=>!s.id.startsWith('R'))))
    fail('还原试拍须单独成组，只用原照。');
  return plan;
}
export function parse(argv){
  const options={};
  for(const k of ['series','shots',...settingKeys,'mask','support','approve','reject','input','look','out','plan','only','retake',
       'model','retries','max-calls','save-plan'])options[k]={type:'string'};
  for(const k of ['help','list','run','retry-unknown','in-order','continue-r2'])options[k]={type:'boolean'};
  const {values:v}=parseArgs({args:argv,options,allowPositionals:false});
  if(v.help||v.list||!argv.length)return {help:!v.list,list:v.list};
  if(v.approve!==undefined||v.reject!==undefined){
    if(!v.out||!Boolean(v.approve||v.reject)||Object.keys(v).length!==2)fail('验片仅接受 --out 目录 和 --approve 或 --reject 文件名，不能与拍摄混用。');
    return {v,reviewOnly:true};
  }
  if(v.only&&v.retake)fail('--retake 限定单镜，不同时使用 --only。');
  const wanted=v.retake?[v.retake]:v.only?.split(',');
  const filter=(arr,id)=>{
    if(!wanted)return arr;
    if(wanted.some(key=>!arr.some(x=>id(x)===key)))fail('镜号不在计划内，请使用完整编号，如 P04-3。');
    return arr.filter(x=>wanted.includes(id(x)));
  };
  let plan;
  const overrides=Object.fromEntries(settingKeys.filter(k=>v[k]!==undefined).map(k=>[k,v[k]]));
  if(v.issue&&!Object.hasOwn(data.repairs,v.issue))fail('未知返修项');
  if(v.moment&&!['默认','之前','当下','之后'].includes(v.moment))fail('时机可选 默认 / 之前 / 当下 / 之后。');
  if(v.angle&&!['原照附近','自由'].includes(v.angle))fail('机位可选 原照附近 / 自由。');
  if(v.plan){
    if(v.series||v.shots||Object.keys(overrides).some(k=>!['issue','reaction','moment'].includes(k)||!v.retake))
      fail('清单已含设定。选取已有镜号用 --only。重拍可用 --retake 配合 --issue、--moment 或 --reaction。');
    plan=validate(readJson(v.plan));
    plan.shots=filter(plan.shots,s=>s.id);
    if(v.issue||v.reaction||v.moment){
      plan.shots=[Portrait.revise(data,plan.shots[0],overrides)];
      if(Portrait.solo(v.issue))plan.inputs=1;
      validate(plan);
    }
  }else{
    if(!v.series)fail('请指定 --series 或 --plan。');
    if(v.look&&Portrait.solo(v.issue))fail('人物或神态返修只用原照，移除 --look。');
    const o=preset(v.series,{...overrides,follow:!!v.look});
    const all=o.film.shots.map((_,i)=>i);
    const indexes=(v.shots==='all'||(!v.shots&&wanted))?all:v.shots==='trial'?(v.series==='R'?all:[0,2,5]):
      (v.shots??(v.series==='R'?'1':'3')).split(',').map(s=>number(s,all.length)-1);
    if(indexes.some(i=>i<0))fail('镜号从 1 开始。');
    const selected=filter(indexes,i=>Portrait.id(o.film,i));
    if(v.reaction&&selected.length!==1)fail('--reaction 只用于单镜，不能将同一反应复制到整组。');
    plan=validate(Portrait.plan(o,selected,i=>Portrait.compose(data,{...o,i}),data));
  }
  if(plan.inputs===2&&Portrait.solo(v.issue))fail('人物或神态返修只用原照，移除 --look。');
  // Reorder requests only. Saved plans and album numbering retain their own sequence.
  const faceFirst=plan.format===format&&!v['in-order']&&!wanted&&(!v.shots||['all','trial'].includes(v.shots));
  const order=faceFirst?Portrait.captureOrder(data,[...plan.shots]):plan.shots;
  const proof=plan.shots.every(s=>s.id.startsWith('R'));
  if(v['continue-r2']&&!proof)fail('--continue-r2 仅用于还原试拍 R 组。');
  if(v.mask&&(plan.shots.length!==1||!['R1','R3'].includes(plan.shots[0].id)))fail('--mask 仅用于单镜 R1 或 R3。');
  if(v.support&&(proof||v.look||plan.inputs!==1||Portrait.solo(v.issue)||plan.shots.some(s=>Portrait.solo(s.settings?.issue))))
    fail('--support 只用于普通单参考清单，不与试拍、定妆样片或人物返修混用。');
  if(v.mask&&v['continue-r2'])fail('蒙版和连续编辑状态不能混用。');
  if((v['continue-r2']||v.mask)&&plan.format!==format)fail('请先重新导出 V5 还原试拍清单。');
  if(v.mask&&v.mask===v.input)fail('底图与蒙版请用不同文件。');
  const model=v.model??'gpt-image-2.6-sunburst';
  if(!/^gpt-image-[a-zA-Z0-9.-]+$/.test(model))fail('请指定可用于图像编辑的 GPT Image 模型。');
  const retries=number(v.retries??'0',2);
  const cap=number(v['max-calls']??String(plan.shots.length*(1+retries)),24);
  if(cap<1)fail('调用上限至少为 1。');
  return {v,plan,model,retries,cap,order};
}
function photo(path){
  const st=fs.statSync(path);
  if(!st.isFile()||st.size>32*1024*1024)fail('参考图需为 32 MiB 以内的本地图片。');
  const bytes=fs.readFileSync(path);
  const mime=bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?'png':
    bytes.subarray(0,3).toString('hex')==='ffd8ff'?'jpeg':
    bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'?'webp':null;
  if(!mime)fail('参考图仅支持 PNG、JPEG、WebP。');
  return {bytes,mime,hash:sha(bytes)};
}
const looksLikePng=b=>b.length>45&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&
  b.toString('ascii',12,16)==='IHDR'&&b.readUInt32BE(16)>0&&b.readUInt32BE(20)>0&&
  b.subarray(-12).toString('hex')==='0000000049454e44ae426082';
function atomic(path,content){
  const tmp=path+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,content,{flag:'wx',mode:0o600});
  try {fs.renameSync(tmp,path);}finally{fs.rmSync(tmp,{force:true});}
}
function validItem(r){
  return ids.has(r.id)&&Number.isSafeInteger(r.version)&&r.version>0&&
    r.file===r.id+'-v'+String(r.version).padStart(2,'0')+'.png'&&
    ['done','failed','pending','unknown','missing'].includes(r.state)&&
    [undefined,'check','accepted','rejected'].includes(r.review);
}
function verified(db){
  if(![3,4,5].includes(db?.format)||!Array.isArray(db.items)||!db.items.every(validItem))fail('批次记录无效。');
  // Older journals did not record replacement links. Recover only explicit veto/approval pairs.
  if(db.format<5){
    const vetoes=new Map();
    for(const r of db.items){
      if(r.review==='accepted'||r.review==='rejected'){
        if(vetoes.has(r.id))r.replaces=vetoes.get(r.id);
        vetoes.delete(r.id);
        if(r.review==='rejected')vetoes.set(r.id,r.file);
      }
    }
  }
  return db;
}
// Approval belongs to an exact saved version. A rejected record never becomes reusable.
function pendingReviews(db){
  const holds=new Map();
  for(const r of db.items){
    if(r.review==='rejected'||r.review==='check')holds.set(r.id,r);
    if(r.review==='accepted'){
      if(r.state==='done')holds.delete(r.id);
      else holds.set(r.id,r);
    }
  }
  return [...holds.values()];
}
function target(db,dir,file){
  const r=db.items.find(x=>x.file===file&&x.state==='done');
  if(!r||!fs.existsSync(join(dir,file))||r.digest!==sha(fs.readFileSync(join(dir,file))))
    fail('请选择本批次已保存且未被修改的 PNG 文件名。');
  return r;
}
const reviewLabel={accepted:'本人已确认长相与神态',rejected:'本人否决',check:'待本人确认'};
function store(db,dir){
  db.format=5;
  atomic(join(dir,'manifest.json'),JSON.stringify(db,null,2));
  atomic(join(dir,'index.html'),contact(db.items));
}
const rejectFile=(dir,r)=>join(dir,'.siran-reject-'+r.file);
// The writer owns the journal. While it is busy a separate process may signal a veto.
function absorbVeto(db,dir){
  const files=[];
  for(const r of db.items){
    const path=rejectFile(dir,r);
    if(!fs.existsSync(path))continue;
    r.review='rejected';delete r.editState;
    files.push(path);
  }
  if(!files.length)return false;
  store(db,dir);
  for(const path of files)fs.rmSync(path,{force:true});
  return true;
}
function review(v,log){
  const dir=resolve(v.out),lock=join(dir,'.siran-lock'),read=()=>verified(readJson(join(dir,'manifest.json')));
  const file=v.reject||v.approve;
  if(v.reject){
    const db=read(),r=target(db,dir,file);
    if(db.items.some(x=>x.id===r.id&&x.version>r.version&&(x.state==='done'||x.review)))
      fail('请对当前镜头的最新有效版本给出反馈。');
    atomic(rejectFile(dir,r),'stop');
  }
  try{fs.writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600});}
  catch(e){
    if(e.code==='EEXIST'&&v.reject){
      log('已发出否决，下一次请求前暂停。正在发送的请求无法撤回。');
      return;
    }
    fail('批次正在运行或无法写入，请稍后再确认。');
  }
  try{
    const db=read();
    absorbVeto(db,dir);
    const r=target(db,dir,file);
    if(v.approve){
      if(r.review==='rejected')fail('旧版已否决，只能确认重拍的新版本。');
      if(db.items.some(x=>x.id===r.id&&x.version>r.version&&(x.state==='done'||x.review)))
        fail('只可确认当前镜头的最新有效版本。');
      r.review='accepted';
      store(db,dir);
    }
    log(file+' · '+reviewLabel[r.review]+'。仅记录反馈，没有发送照片。');
  }finally{fs.rmSync(lock,{force:true});}

}
function contact(items){
  const cards=items.filter(r=>r.state==='done').map(r=>
    '<figure><a href="'+r.file+'"><img loading="lazy" src="'+r.file+'" alt="'+r.id+'"></a>'+
    '<figcaption>'+r.file+' · '+(reviewLabel[r.review]||'待人工验片')+'</figcaption></figure>').join('');
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>思然写真 · 批次成片</title><style>body{background:#122e2b;color:#faf6ea;font:16px system-ui;margin:4vw}main{display:grid;gap:18px;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr))}figure{margin:0}img{width:100%;height:52vh;object-fit:contain;background:#0c211f}figcaption{padding:8px}</style>'+
    '<h1>思然写真　/　批次成片</h1><p>点击查看原图。仅显示本目录内成功保存的版本。</p><main>'+cards+'</main></html>';
}
async function request(job,model,ratio,key,transport){
  const {refs,mask,state}=job;
  const form=new FormData();
  for(const [i,f] of refs.entries()){
    form.append('image[]',new Blob([f.bytes],{type:'image/'+f.mime}),'ref'+(i+1)+'.'+f.mime);
  }
  if(mask)form.set('mask',new Blob([mask.bytes],{type:'image/png'}),'background.png');
  if(state)form.set('encrypted_edit_state',state);
  for(const [k,value] of Object.entries({model,prompt:job.prompt,size:Portrait.sizes[ratio],quality:'high',output_format:'png',n:'1'}))
    form.set(k,value);
  const resp=await transport(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(300000),
    headers:{Authorization:'Bearer '+key},body:form});
  if(!resp.ok) return {status:resp.status};
  const item=(await resp.json()).data?.[0],encoded=item?.b64_json;
  if(!encoded||typeof encoded!=='string')fail('无有效图片');
  const bytes=Buffer.from(encoded,'base64');
  if(!looksLikePng(bytes))fail('图像数据不完整');
  return {bytes,editState:item.encrypted_edit_state};
}

// A retake may have a different prompt and hash. Follow links even if a superseded PNG was removed.
function completed(history,match){
  const equivalent=new Set(match.map(r=>r.file));
  for(const r of history)if(equivalent.has(r.replaces))equivalent.add(r.file);
  return history.some(r=>equivalent.has(r.file)&&r.state==='done'&&r.review!=='rejected');
}
function approvalScope(shot,plan,refs,model){
  // Descriptions of individual reactions are per shot. Keep all shared settings in the scope.
  const settings=shot.settings&&!shot.custom?
    settingKeys.filter(k=>!['reaction','issue','moment'].includes(k)).map(k=>shot.settings[k]??''):
    plan.shots.map(s=>[s.id,s.prompt]);
  return sha(JSON.stringify([plan.format,shotsById.get(shot.id).series,model,plan.ratio,refs.map(f=>f.hash),settings]));
}

export async function execute(args,{transport=fetch,wait=sleep,log=console.log,apiKey=process.env.OPENAI_API_KEY}={}){
  const {v,plan,model,retries,cap,reviewOnly,order}=parse(args);
  if(!v)fail('请传入计划参数。');
  if(v.run&&v['save-plan'])fail('导出计划与实际拍摄请分别运行。');
  const summary={calls:0,skipped:[],written:[],remaining:[],failed:[],review:[]};
  if(reviewOnly){review(v,log);return summary;}
  if(v['save-plan']) fs.writeFileSync(v['save-plan'],JSON.stringify(plan,null,2),{flag:'wx',mode:0o600});
  plan.shots=order;
  log(plan.shots.map(s=>s.id).join(' · ')+' | '+model+' | '+Portrait.sizes[plan.ratio]+' | 最多 '+cap+' 次请求');
  if(v.support)log('补充同龄原照将作为第 2 张参考图。仅执行 --run 时发送。');
  if(v.mask)log('局部编辑将发送背景蒙版，R3 的编辑底图为获批 R2，附本人原照。');
  if(v['continue-r2'])log('连续编辑将私下保存 R2 的编辑状态，R3 使用获批试片、状态和本人原照。');
  if(order.some(s=>s.id==='R3')&&!v.mask&&!v['continue-r2'])log('R3 按获批反应独立重拍。需核对主体变化。');
  for(const msg of Portrait.warnings(data,order))log(msg);
  if(!v.run){
    log('仅预览，未发送照片。首张、还原试拍每张和重拍后均等本人确认，按实际进度暂停。');
    for(const s of plan.shots)log(s.id+'\n'+s.prompt);
    return summary;
  }
  if(!apiKey||!v.input||!v.out)fail('真实调用需要环境变量 OPENAI_API_KEY、--input 和 --out。');
  if((plan.inputs===2)!==!!v.look)fail('双图清单必须带 --look，单图清单不能额外附样片。');
  const second=v.look||v.support,refs=[photo(v.input),...(second?[photo(second)]:[])];
  const mask=v.mask?photo(v.mask):undefined;
  if(mask&&mask.hash===refs[0].hash)fail('底图与蒙版请用不同文件。');
  if(refs.length===2&&refs[0].hash===refs[1].hash)fail('本人原照和补充参考请用不同图片。');
  const dir=resolve(v.out);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const lock=join(dir,'.siran-lock'),journal=join(dir,'manifest.json');
  try{fs.writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600});}
  catch{fail('输出目录不可写或正在拍摄。请检查 .siran-lock。');}
  try{
    if(!fs.existsSync(journal)&&fs.readdirSync(dir).some(n=>n!=='.siran-lock'))fail('新批次请使用一个空目录。');
    const db=fs.existsSync(journal)?verified(readJson(journal)):{format:5,source:refs[0].hash,items:[]};
    if(db.source!==refs[0].hash)
      fail('原照已改变或记录无效，请换空目录。');
    const save=()=>store(db,dir);
    const pause=(i)=>{
      const holds=pendingReviews(db);
      summary.review=holds.map(r=>r.file);
      summary.remaining.push(...plan.shots.slice(i).map(x=>x.id));
      for(const r of holds)log(r.file+' · '+reviewLabel[r.review]+(r.state!=='done'?
        '。文件缺失或与原件不符，恢复此文件后续拍，或明确指定 --retake '+r.id+'。':r.review==='rejected'?
        '。只用原照 --retake '+r.id+'，确认新版后再续拍。':
        '。确认长相和神态后用 --out 目录 --approve '+r.file+'，否决用 --reject '+r.file+'。'));
      return summary;
    };
    for(const r of db.items){
      const path=join(dir,r.file);
      if(r.state==='pending')r.state='unknown';
      if(['done','unknown','missing'].includes(r.state)){
        if(fs.existsSync(path)&&r.digest&&sha(fs.readFileSync(path))===r.digest)r.state='done';
        else if(r.state==='done')r.state='missing';
      }
    }
    save();
    absorbVeto(db,dir);
    if(second&&db.items.some(r=>r.review==='rejected'&&r.digest===refs[1].hash))
      fail('不能拿已否决的照片作为参考。');
    for(const [index,job] of plan.shots.entries()){
      let s=job;
      absorbVeto(db,dir);
      const holds=pendingReviews(db);
      if(holds.length&&(!v.retake||!holds.some(r=>r.id===s.id)||refs.length!==1))return pause(index);
      const history=db.items.filter(r=>r.id===s.id);
      const scope=approvalScope(s,plan,refs,model);
      const approvedR2=db.items.findLast(r=>r.id==='R2'&&r.state==='done'&&r.review==='accepted'&&r.scope===scope);
      if(s.id==='R3'&&plan.format===format){
        if(!approvedR2?.cue||s.custom||!s.settings)
          fail('R3 需要同一设定下已确认的 R2 反应。请先用 V5 结构化清单确认 R2，手写版本请重新导出。');
        if((v.reaction&&v.reaction!==approvedR2.cue)||(v.moment&&v.moment!=='默认'&&Portrait.describe(data,Portrait.lookup(data,s)).反应!==approvedR2.cue))fail('R3 只换背景，要改反应请先重拍并确认 R2。');
        s=Portrait.revise(data,s,{reaction:approvedR2.cue});
        if(!s.prompt.includes(approvedR2.cue))fail('未能继承已确认的 R2 反应，已暂停。');
      }
      const continuing=s.id==='R3'&&v['continue-r2'];
      const base=s.id==='R3'&&(mask||continuing)?photo(join(dir,approvedR2.file)):undefined;
      const edit=editRequest(s,refs,{support:v.support,mask,continuation:continuing,base,record:approvedR2});
      const inputs=edit.refs.map(f=>f.hash);
      if(mask)inputs.push('mask',mask.hash);
      if(continuing)inputs.push('continuation');
      if(s.id==='R3'&&approvedR2)inputs.push(approvedR2.file,approvedR2.digest);
      const hash=sha(JSON.stringify([s.id,edit.prompt,model,plan.ratio,inputs]));
      const match=history.filter(r=>r.hash===hash);
      const unknown=match.at(-1)?.state==='unknown';
      if(unknown&&!v['retry-unknown'])
        fail(s.id+' 上次结果不明，可能已经计费。核实后才能用 --retry-unknown 再发。');
      if(!unknown&&!v.retake&&completed(history,match)){
        summary.skipped.push(s.id);log(s.id+' 已完成，跳过');continue;
      }
      if(summary.calls>=cap){summary.remaining.push(s.id);continue;}
      let version=Math.max(0,...history.map(r=>r.version))+1;
      let file;
      do{file=s.id+'-v'+String(version++).padStart(2,'0')+'.png';}while(fs.existsSync(join(dir,file)));
      const r={id:s.id,version:version-1,file,hash,scope,model,ratio:plan.ratio,state:'pending',attempts:0};
      if(v.retake){
        const prior=holds.find(x=>x.id===s.id)||history.findLast(x=>x.state==='done'||x.review);
        if(prior)r.replaces=prior.file;
      }
      if(s.id==='R2'&&s.settings&&!s.custom){
        const cue=Portrait.describe(data,{...preset('R',s.settings),i:1}).反应;
        if(!s.prompt.includes(cue))fail('R2 的反应与清单不符，请重新导出。');
        r.cue=cue;
      }
      const needsCheck=v.retake||s.id.startsWith('R')||!db.items.some(x=>
        x.scope===scope&&x.state==='done'&&x.review==='accepted');
      db.items.push(r);
      for(;;){
        if(absorbVeto(db,dir)){
          if(!r.attempts)db.items.pop();
          save();return pause(index);
        }
        r.attempts++;summary.calls++;r.state='pending';save();
        log('拍摄 '+s.id+' · 请求 '+summary.calls+'/'+cap);
        let result;
        try{result=await request(edit,model,plan.ratio,apiKey,transport);}
        catch{
          r.state='unknown';save();
          fail(s.id+' 发送或读取异常，结果不明。已停下，未自动重试。');
        }
        if(result.bytes){
          if(s.id==='R2'&&v['continue-r2']){
            if(typeof result.editState==='string'&&result.editState.trim())r.editState=result.editState;
            else log('服务未返回连续编辑状态。先保留 R2 供确认，不自动改用其他方式。');
          }
          r.digest=sha(result.bytes);r.width=result.bytes.readUInt32BE(16);r.height=result.bytes.readUInt32BE(20);
          if(needsCheck)r.review='check';
          save();
          fs.writeFileSync(join(dir,file),result.bytes,{flag:'wx',mode:0o600});
          r.state='done';delete r.status;
          save();summary.written.push(file);
          log(file+' · '+r.width+'×'+r.height+' · 待验片');
          absorbVeto(db,dir);
          if(pendingReviews(db).length)return pause(index+1);
          break;
        }
        r.status=result.status;r.state='failed';save();
        if([429,500,502,503,504].includes(r.status)&&r.attempts<=retries&&summary.calls<cap){
          await wait(2000*2**(r.attempts-1));continue;
        }
        summary.failed.push(s.id);
        summary.remaining.push(...plan.shots.slice(index+1).map(x=>x.id));
        log(s.id+' HTTP '+r.status+'，本批暂停。');return summary;
      }
    }
    return summary;
  }finally{fs.rmSync(lock,{force:true});}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const args=process.argv.slice(2);
    const {help,list}=parse(args);
    if(help)console.log('node batch.mjs --list\nnode batch.mjs --series R --shots all --profile 童年旧照\nnode batch.mjs --out 目录 --approve R1-v01.png 或 --reject R1-v01.png（仅本地记录）\nnode batch.mjs --series P03 --shots trial --ref 露齿笑\nnode batch.mjs --plan 计划.json --input 本人.jpg --out 新目录 [--look 定妆.png] [--run]\n可选 --moment 默认|之前|当下|之后、--keep 稳定特征、--uncertain 不确定处、--angle 原照附近|自由、--in-order 按清单顺序。可用 --support 同龄原照 或在 R 组用 --continue-r2、单独指定 --mask 背景蒙版，详见 README。\n默认只预览。--run 会将照片发送到 OpenAI API 并可能收费。详见 README。');
    else if(list)for(const f of [data.proof,...data.films])console.log(f.id+' '+f.title+' · '+f.shots.length+' 镜');
    else{
      const s=await execute(args);
      if(s.review.length){console.log('待本人复核。剩余 '+s.remaining.length+' 镜。');process.exitCode=3;}
      else if(s.remaining.length||s.failed.length){console.log('未完成 '+s.failed.concat(s.remaining).join(' '));process.exitCode=2;}
    }
  }catch(err){console.error(err.message);process.exitCode=1;}
}
