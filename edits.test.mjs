// Offline only. The source, second reference, edited image and masks use distinct synthetic pixels.
import assert from 'node:assert/strict';
import {crc32,deflateSync} from 'node:zlib';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {execute,parse} from './batch.mjs';
import {checkMask,editRequest} from './edits.mjs';

function chunk(type,bytes){
  const b=Buffer.alloc(bytes.length+12);
  b.writeUInt32BE(bytes.length);b.write(type,4);bytes.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);
  return b;
}
function png(width,alpha=[255,255],gray=false,filter=0){
  const head=Buffer.alloc(13);
  head.writeUInt32BE(width);head.writeUInt32BE(2,4);head[8]=8;head[9]=gray?4:6;
  const rows=[];
  for(let y=0;y<2;y++){
    rows.push(filter);
    for(let x=0;x<width;x++){
      const a=x?alpha[(x+y-1)%alpha.length]:0,b=y?alpha[x%alpha.length]:0,c=x&&y?alpha[(x-1)%alpha.length]:0;
      const p=a+b-c,dist=[a,b,c].map(v=>Math.abs(p-v));
      const paeth=[a,b,c][dist.indexOf(Math.min(...dist))];
      const predict=[0,a,b,Math.floor((a+b)/2),paeth][filter]??0;
      rows.push(...(gray?[0]:[0,0,0]),(alpha[(x+y)%alpha.length]-predict)&255);
    }
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),
    chunk('IDAT',deflateSync(Buffer.from(rows))),chunk('IEND',Buffer.alloc(0))]);
}
const original=png(2),extra=png(4),trial=png(3),background=png(2,[0,255]),wall=png(3,[0,255],true);
const image=bytes=>({mime:'png',bytes});
for(const gray of [false,true])for(let filter=0;filter<=4;filter++){
  checkMask(image(original),image(png(2,[0,255],gray,filter)));
  assert.throws(()=>checkMask(image(original),image(png(2,[255],gray,filter))),/透明/);
}
const corrupt=Buffer.from(background);corrupt[40]^=1;
for(const [bytes,error] of [[corrupt,/损坏/],[background.subarray(0,-12),/不完整/],[wall,/宽高/],
  [png(2,[0]),/透明/],[png(2,[1,254]),/透明/],[png(2,[0,255],false,5),/滤波/]])
  assert.throws(()=>checkMask(image(original),image(bytes)),error);
assert.throws(()=>checkMask({mime:'jpeg',bytes:original},image(background)),/PNG/);
assert.throws(()=>editRequest({id:'R3'},[image(original)],{continuation:true,
  base:{hash:'wrong'},record:{digest:'expected',cue:'test'}}),/获批/);

const root=mkdtempSync(join(tmpdir(),'siran-edits-'));
const fixture=(name,bytes)=>{const path=join(root,name);writeFileSync(path,bytes);return path;};
const calls=[],messages=[],token='offline-private-state';
let returnState=true;
const mock={apiKey:'offline-no-key',log:s=>messages.push(s),transport:async(url,options)=>{
  assert.equal(url,'https://api.openai.com/v1/images/edits');
  assert.equal(options.redirect,'error');
  calls.push(options.body);
  return Response.json({data:[{b64_json:trial.toString('base64'),encrypted_edit_state:returnState?token:undefined}]});
}};
const bytes=async blob=>Buffer.from(await blob.arrayBuffer());
async function confirmInputs(images,mask,state=null){
  const form=calls.at(-1);
  assert.deepEqual(await Promise.all(form.getAll('image[]').map(bytes)),images);
  assert.equal(form.get('encrypted_edit_state'),state);
  if(mask)assert.deepEqual(await bytes(form.get('mask')),mask);
  else assert.equal(form.has('mask'),false);
}
try{
  const src=fixture('src.png',original),second=fixture('second.png',extra);
  const alpha=fixture('alpha.png',background),mask3=fixture('wall.png',wall);
  const run=(dir,...args)=>execute([...args,'--input',src,'--out',join(root,dir),'--run'],mock);
  const mark=(dir,verb,file)=>execute(['--out',join(root,dir),'--'+verb,file],mock);
  const read=(dir,name='manifest.json')=>readFileSync(join(root,dir,name),'utf8');
  const ref=['--series','K','--shots','3'],support=['--support',second],keep='--continue-r2';
  const r=i=>['--series','R','--shots',String(i),'--profile','童年旧照'];
  const cue='望向指尖将落的水滴，双唇轻轻合拢';
  const r2=[...r(2),'--reaction',cue,keep],r3=[...r(3),keep];
  // Nonexistent files prove that a preview neither reads nor sends these inputs.
  for(const args of [[...ref,'--support','absent'],[...r(1),'--mask','absent'],r2,r3]){
    assert.equal((await execute(args,{...mock,apiKey:''})).calls,0);
  }
  for(const args of [[...ref,keep],[...ref,...support,'--look',second],[...ref,...support,'--issue','不像本人'],
    [...r(2),...support],[...r(2),'--mask',alpha],[...r('all'),'--mask',alpha],[...r3,'--mask',mask3],
    [...r(1),'--mask',src,'--input',src]])assert.throws(()=>parse(args));
  await assert.rejects(run('same',...ref,'--support',src),/不同/);
  await assert.rejects(run('invalid',...r(1),'--mask',mask3),/宽高/);
  await assert.rejects(run('none',...r3),/R2/);
  assert.equal(calls.length,0);

  const sample=await run('sample',...ref,...support);
  await confirmInputs([original,extra]);
  assert.match(calls.at(-1).get('prompt'),/同龄补充原照/);
  assert(!read('sample').includes(token));
  await mark('sample','reject',sample.written[0]);
  const count=calls.length;
  await assert.rejects(run('sample',...ref,'--support',join(root,'sample',sample.written[0])),/否决/);
  assert.equal(calls.length,count);

  const masked=await run('mask',...r(1),'--mask',alpha);
  assert.deepEqual(masked.review,['R1-v01.png']);
  await confirmInputs([original],background);
  await mark('mask','approve',masked.written[0]);
  assert.equal((await run('mask',...r(1),'--mask',alpha)).calls,0);

  const first=await run('state',...r2);
  await confirmInputs([original]);
  assert(calls.at(-1).get('prompt').includes(cue));
  assert(read('state').includes(token));
  assert(!read('state','index.html').includes(token));
  assert.equal((await run('state',...r3)).calls,0);
  await mark('state','approve',first.written[0]);
  const saved=join(root,'state',first.written[0]);
  writeFileSync(saved,extra);
  const altered=await run('state',...r3);
  assert.equal(altered.calls,0);assert.deepEqual(altered.review,first.written);
  writeFileSync(saved,trial);
  const continued=await run('state',...r3);
  assert.deepEqual(continued.review,['R3-v01.png']);
  await confirmInputs([trial,original],null,token);
  assert(calls.at(-1).get('prompt').includes(cue));
  assert(!calls.at(-1).get('prompt').includes('叫了一声'));
  await mark('state','approve',continued.written[0]);
  assert.equal((await run('state',...r3)).calls,0);
  await mark('state','reject',first.written[0]);
  assert(!read('state').includes(token));
  assert.equal((await run('state',...r3)).calls,0);

  // A missing state must not silently trigger an independent remake.
  returnState=false;
  const plain=await run('missing',...r2);
  await mark('missing','approve',plain.written[0]);
  const before=calls.length;
  await assert.rejects(run('missing',...r3),/连续编辑状态/);
  await assert.rejects(run('missing',...r(3),'--mask',alpha),/宽高/);
  assert.equal(calls.length,before);
  const wallShot=await run('missing',...r(3),'--mask',mask3);
  assert.deepEqual(wallShot.review,['R3-v01.png']);
  await confirmInputs([trial,original],wall);
  assert(calls.at(-1).get('prompt').includes(cue));
  assert(!messages.join('').includes(token));
  console.log('OK · offline edits: two reference roles, PNG masks, R2 approval and state, missing/changed/rejected controls and zero-call previews.');
}finally{rmSync(root,{recursive:true,force:true});}
