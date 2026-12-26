// Node.js 22+. Dry run by default. Only --run may send photos to the Image API.
import * as fs from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {setTimeout as sleep} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {Portrait} from './portrait.mjs';
import {data,preset} from './catalog.mjs';

const endpoint='https://api.openai.com/v1/images/edits';
const sha=b=>createHash('sha256').update(b).digest('hex');
const fail=msg=>{throw Error(msg);};
const readJson=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const number=(s,max)=>{
  if(!/^\d+$/.test(s)||+s>max)fail('参数应为 0 至 '+max+' 的整数');
  return +s;
};
const ids=new Set(data.films.flatMap(f=>f.shots.map((_,i)=>Portrait.id(f,i))));
export function validate(plan){
  if(plan?.format!=='siran-portrait/3'||!Object.hasOwn(Portrait.sizes,plan.ratio)||
     ![1,2].includes(plan.inputs)||!Array.isArray(plan.shots)||plan.shots.length<1||plan.shots.length>8)
    fail('需要 V3 拍摄清单，单批 1 至 8 镜。');
  const used=new Set();
  for(const s of plan.shots){
    if(!ids.has(s?.id)||used.has(s.id)||typeof s.prompt!=='string'||!s.prompt.trim()||s.prompt.length>6000)
      fail('清单中有重复或无效镜号、空提示词或超长提示词。');
    used.add(s.id);
  }
  return plan;
}
export function parse(argv){
  const options={};
  for(const k of ['series','shots','level','light','mode','ratio','ref','style','tune','note','issue',
       'input','look','out','plan','only','retake','model','retries','max-calls','save-plan'])
    options[k]={type:'string'};
  for(const k of ['help','list','run','retry-unknown'])options[k]={type:'boolean'};
  const {values:v}=parseArgs({args:argv,options,allowPositionals:false});
  if(v.help||v.list||!argv.length)return {help:!v.list,list:v.list};
  let plan;
  const overrides={};
  for(const k of ['level','light','mode','ratio','ref','style','tune','note','issue'])
    if(v[k]!==undefined) overrides[k]=v[k];
  if(v.plan){
    if(v.series||v.shots||Object.keys(overrides).length)fail('清单已含设定。选取已有镜号用 --only。');
    plan=validate(readJson(v.plan));
  }else{
    if(!v.series)fail('请指定 --series 或 --plan。');
    const o=preset(v.series,{...overrides,follow:!!v.look});
    const all=o.film.shots.map((_,i)=>i);
    const indexes=(v.shots==='all'||(!v.shots&&(v.only||v.retake)))?all:v.shots==='trial'?[0,2,5]:
      (v.shots??'3').split(',').map(s=>number(s,all.length)-1);
    if(indexes.some(i=>i<0))fail('镜号从 1 开始。');
    plan=validate(Portrait.plan(o,indexes,i=>Portrait.compose(data,{...o,i})));
  }
  if(v.only&&v.retake)fail('--retake 限定单镜，不同时使用 --only。');
  if(v.only||v.retake){
    const wanted=v.retake?[v.retake]:v.only.split(',');
    if(wanted.some(id=>!plan.shots.some(s=>s.id===id)))fail('镜号不在计划内，请使用完整编号，如 P04-3。');
    plan={...plan,shots:plan.shots.filter(s=>wanted.includes(s.id))};
  }
  const model=v.model??'gpt-image-2.6-sunburst';
  if(!/^gpt-image-[a-zA-Z0-9.-]+$/.test(model))fail('请指定可用于图像编辑的 GPT Image 模型。');
  const retries=number(v.retries??'0',2);
  const cap=number(v['max-calls']??String(plan.shots.length*(1+retries)),24);
  if(cap<1)fail('调用上限至少为 1。');
  return {v,plan,model,retries,cap};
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
    ['done','failed','pending','unknown','missing'].includes(r.state);
}
function contact(items){
  const cards=items.filter(r=>r.state==='done').map(r=>
    '<figure><a href="'+r.file+'"><img loading="lazy" src="'+r.file+'" alt="'+r.id+'"></a>'+
    '<figcaption>'+r.file+' · 待人工验片</figcaption></figure>').join('');
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>思然写真 · 批次成片</title><style>body{background:#122e2b;color:#faf6ea;font:16px system-ui;margin:4vw}main{display:grid;gap:18px;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr))}figure{margin:0}img{width:100%;height:52vh;object-fit:contain;background:#0c211f}figcaption{padding:8px}</style>'+
    '<h1>思然写真　/　批次成片</h1><p>点击查看原图。仅显示本目录内成功保存的版本。</p><main>'+cards+'</main></html>';
}
async function request(job,refs,model,ratio,key,transport){
  const form=new FormData();
  for(const [i,f] of refs.entries()){
    form.append('image[]',new Blob([f.bytes],{type:'image/'+f.mime}),'ref'+(i+1)+'.'+f.mime);
  }
  for(const [k,value] of Object.entries({model,prompt:job.prompt,size:Portrait.sizes[ratio],quality:'high',output_format:'png',n:'1'}))
    form.set(k,value);
  const resp=await transport(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(300000),
    headers:{Authorization:'Bearer '+key},body:form});
  if(!resp.ok) return {status:resp.status};
  const encoded=(await resp.json()).data?.[0]?.b64_json;
  if(!encoded||typeof encoded!=='string')fail('无有效图片');
  const bytes=Buffer.from(encoded,'base64');
  if(!looksLikePng(bytes))fail('图像数据不完整');
  return {bytes};
}

export async function execute(args,{transport=fetch,wait=sleep,log=console.log,apiKey=process.env.OPENAI_API_KEY}={}){
  const {v,plan,model,retries,cap}=parse(args);
  if(!v)fail('请传入计划参数。');
  if(v.run&&v['save-plan'])fail('导出计划与实际拍摄请分别运行。');
  const summary={calls:0,skipped:[],written:[],remaining:[],failed:[]};
  if(v['save-plan']) fs.writeFileSync(v['save-plan'],JSON.stringify(plan,null,2),{flag:'wx',mode:0o600});
  log(plan.shots.map(s=>s.id).join(' · ')+' | '+model+' | '+Portrait.sizes[plan.ratio]+' | 最多 '+cap+' 次请求');
  if(!v.run){
    log('仅预览，未发送照片。');
    for(const s of plan.shots)log(s.id+'\n'+s.prompt);
    return summary;
  }
  if(!apiKey||!v.input||!v.out)fail('真实调用需要环境变量 OPENAI_API_KEY、--input 和 --out。');
  if((plan.inputs===2)!==!!v.look)fail('双图清单必须带 --look，单图清单不能额外附样片。');
  const refs=[photo(v.input),...(v.look?[photo(v.look)]:[])];
  if(refs.length===2&&refs[0].hash===refs[1].hash)fail('本人原照和定妆样片请用不同图片。');
  const dir=resolve(v.out);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const lock=join(dir,'.siran-lock'),journal=join(dir,'manifest.json'),gallery=join(dir,'index.html');
  try{fs.writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600});}
  catch{fail('输出目录不可写或正在拍摄。请检查 .siran-lock。');}
  try{
    if(!fs.existsSync(journal)&&fs.readdirSync(dir).some(n=>n!=='.siran-lock'))fail('新批次请使用一个空目录。');
    const db=fs.existsSync(journal)?readJson(journal):{format:3,source:refs[0].hash,items:[]};
    if(db.format!==3||db.source!==refs[0].hash||!Array.isArray(db.items)||!db.items.every(validItem))
      fail('原照已改变或记录无效，请换空目录。');
    const save=()=>{atomic(journal,JSON.stringify(db,null,2));atomic(gallery,contact(db.items));};
    for(const r of db.items){
      const path=join(dir,r.file);
      if(r.state==='pending')r.state='unknown';
      if(r.state==='done'||r.state==='unknown'){
        if(fs.existsSync(path)&&r.digest&&sha(fs.readFileSync(path))===r.digest)r.state='done';
        else if(r.state==='done')r.state='missing';
      }
    }
    save();
    for(const [index,s] of plan.shots.entries()){
      const history=db.items.filter(r=>r.id===s.id);
      const hash=sha(JSON.stringify([s.id,s.prompt,model,plan.ratio,refs.map(f=>f.hash)]));
      const match=history.filter(r=>r.hash===hash);
      const unknown=match.at(-1)?.state==='unknown';
      if(unknown&&!v['retry-unknown'])
        fail(s.id+' 上次结果不明，可能已经计费。核实后才能用 --retry-unknown 再发。');
      if(!unknown&&!v.retake&&match.some(r=>r.state==='done')){
        summary.skipped.push(s.id);log(s.id+' 已完成，跳过');continue;
      }
      if(summary.calls>=cap){summary.remaining.push(s.id);continue;}
      let version=Math.max(0,...history.map(r=>r.version))+1;
      let file;
      do{file=s.id+'-v'+String(version++).padStart(2,'0')+'.png';}while(fs.existsSync(join(dir,file)));
      const r={id:s.id,version:version-1,file,hash,model,ratio:plan.ratio,state:'pending',attempts:0};
      db.items.push(r);
      for(;;){
        r.attempts++;summary.calls++;r.state='pending';save();
        log('拍摄 '+s.id+' · 请求 '+summary.calls+'/'+cap);
        let result;
        try{result=await request(s,refs,model,plan.ratio,apiKey,transport);}
        catch{
          r.state='unknown';save();
          fail(s.id+' 发送或读取异常，结果不明。已停下，未自动重试。');
        }
        if(result.bytes){
          r.digest=sha(result.bytes);r.width=result.bytes.readUInt32BE(16);r.height=result.bytes.readUInt32BE(20);
          save();
          fs.writeFileSync(join(dir,file),result.bytes,{flag:'wx',mode:0o600});
          r.state='done';delete r.status;save();summary.written.push(file);
          log(file+' · '+r.width+'×'+r.height+' · 待验片');break;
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
    if(help)console.log('node batch.mjs --list\nnode batch.mjs --series P03 --shots trial --ref 露齿笑\nnode batch.mjs --plan 计划.json --input 本人.jpg --out 新目录 [--look 定妆.png] [--run]\n默认只预览。--run 会将照片发送到 OpenAI API 并可能收费。详见 README。');
    else if(list)for(const f of data.films)console.log(f.id+' '+f.title+' · '+f.shots.length+' 镜');
    else{
      const s=await execute(args);
      if(s.remaining.length||s.failed.length){console.log('未完成 '+s.failed.concat(s.remaining).join(' '));process.exitCode=2;}
    }
  }catch(err){console.error(err.message);process.exitCode=1;}
}
