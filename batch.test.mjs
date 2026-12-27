import {execute,parse,validate} from './batch.mjs';
import {readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';

const root=mkdtempSync(join(tmpdir(),'siran-'));
const src=join(root,'ref.png'),look=join(root,'look.jpg'),out=join(root,'photos');
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const ok=()=>Response.json({data:[{b64_json:png}]});
const fail=code=>new Response('',{status:code});
const flags=['--series','P04','--shots','all','--level','L3','--ref','露齿笑'];
const run=['--run','--input',src,'--out',out];
const logs=[],queue=[];
let sent=0;
const opts={
  log:s=>logs.push(s),apiKey:'test-only',wait:async()=>{},
  transport:async(url,options)=>{
    sent++;
    assert.equal(url,'https://api.openai.com/v1/images/edits');
    assert.equal(options.redirect,'error');
    const images=options.body.getAll('image[]');
    assert.equal(images[0].name,'ref1.png');
    assert.equal(options.body.get('size'),'1152x1536');
    assert.equal(images.length,options.body.get('prompt').includes('第 2 张定妆样片')?2:1);
    if(images.length===2)assert.equal(images[1].name,'ref2.jpeg');
    const r=queue.shift();
    if(r instanceof Error)throw r;
    return r||ok();
  }
};
try {
  writeFileSync(src,Buffer.from(png,'base64'));
  writeFileSync(look,Buffer.from('ffd8ffe01000ffd9','hex'));
  const planFile=join(root,'list.json');
  const all=[...flags,...run];
  const decision=(flag,file,dir=out)=>execute(['--out',dir,'--'+flag,file],{...opts,apiKey:''});
  await execute([...flags,'--save-plan',planFile],opts);
  assert.equal(sent,0);
  const plan=JSON.parse(readFileSync(planFile,'utf8'));
  assert.equal(plan.shots.length,8);
  assert.throws(()=>validate({...plan,shots:[{id:'../other',prompt:'a'}]}));
  assert.throws(()=>parse(['--series','K','--shots','7']));
  assert.throws(()=>parse(['--series','P04','--shots','1,1']));
  await assert.rejects(execute([...all],{...opts,apiKey:''}),/OPENAI_API_KEY/);
  await assert.rejects(execute(['--plan',planFile,'--look',look,...run],opts),/双图/);
  queue.push(fail(429),ok(),fail(503),fail(503));
  const first=await execute([...all,'--retries','1'],opts);
  assert.deepEqual(first.written,['P04-1-v01.png']);
  assert.equal(first.calls,2); // 429 was retried, but the second shot must wait.
  assert.deepEqual(first.review,['P04-1-v01.png']);
  assert.equal(first.remaining.length,7);
  assert.equal((await execute(all,opts)).calls,0);
  assert.equal((await execute([...all,'--only','P04-7'],opts)).calls,0);
  assert.equal((await decision('approve',first.written[0])).calls,0);
  const failed=await execute([...all,'--retries','1'],opts);
  assert.deepEqual(failed.failed,['P04-2']);
  assert.equal(failed.calls,2);assert.equal(failed.remaining.length,6);
  const second=await execute(['--plan',planFile,...run,'--max-calls','2'],opts);
  assert.equal(second.calls,2);
  assert.equal(second.remaining.length,5);
  assert.deepEqual(second.skipped,['P04-1']);
  const third=await execute(all,opts);
  assert.equal(third.calls,5);assert.equal(third.skipped.length,3);
  assert.equal((await execute(all,opts)).calls,0);
  const retake=await execute([...all,'--retake','P04-3','--issue','眼神空洞'],opts);
  assert.deepEqual(retake.written,['P04-3-v02.png']);
  assert.equal(readFileSync(join(out,'P04-3-v01.png'),'base64'),png);
  await decision('approve',retake.written[0]);
  const dual=await execute([...all,'--look',look,'--only','P04-5'],opts);
  assert.deepEqual(dual.written,['P04-5-v02.png']);
  const contact=readFileSync(join(out,'index.html'),'utf8');
  assert.match(contact,/P04-5-v02/);
  assert(!contact.includes('test-only'));
  const interrupted=[...all,'--only','P04-7','--ratio','9:16'];
  const bad={...opts,transport:async()=>{throw Error('interrupted');}};
  await assert.rejects(execute(interrupted,bad),/结果不明/);
  await assert.rejects(execute(interrupted,bad),/上次结果不明/);
  assert.equal((await execute([...interrupted,'--retry-unknown'],{...opts,transport:async()=>ok()})).calls,1);
  await assert.rejects(execute([...all,'--only','P04-1','--note','新镜'],{...opts,transport:async()=>Response.json({data:[]})}),/结果不明/);
  writeFileSync(join(out,'P04-1-v01.png'),'corrupt');
  assert.equal((await execute(all,opts)).calls,1);
  await assert.rejects(execute([...flags,'--run','--input',look,'--out',out],opts),/原照已改变/);
  assert(!logs.join('').includes('test-only'));
  assert(!readdirSync(out).includes('.siran-lock'));
  assert(!readFileSync(join(out,'manifest.json'),'utf8').includes('test-only'));
  assert.throws(()=>parse(['--reject','x','--run','--out',out]),/不能与拍摄混用/);
  assert.throws(()=>parse(['--series','R','--look',look]),/只附本人/);
  assert.throws(()=>parse(['--series','K','--shots','all','--reaction','同一表情']),/只用于单镜/);
  assert.match(parse(['--series','K','--retake','K5','--reaction','手指刚松开']).plan.shots[0].prompt,/手指刚松开/);
  assert(!parse(['--series','K','--retake','K5','--reaction','手指刚松开']).plan.shots[0].prompt.includes('笑得眼睛快闭上'));
  assert.throws(()=>parse(['--series','K','--look',look,'--issue','不像本人']),/移除/);
  const customR2=parse(['--series','R','--only','R2','--reaction','留意鼻尖的雨滴']).plan;
  assert.equal(customR2.shots.length,1);assert.match(customR2.shots[0].prompt,/鼻尖的雨滴/);
  assert(!customR2.shots[0].prompt.includes('叫了一声'));
  const legacy=join(root,'legacy'),oldFile=join(root,'old.json');
  writeFileSync(oldFile,JSON.stringify({...plan,format:'siran-portrait/3'}));
  const oldArgs=['--plan',oldFile,'--input',src,'--out',legacy,'--run'];
  assert.equal(parse(oldArgs).plan.shots.length,8);
  const oldFirst=await execute(oldArgs,opts);
  const legacyPath=join(legacy,'manifest.json');
  const oldDb=JSON.parse(readFileSync(legacyPath,'utf8'));
  oldDb.format=3;delete oldDb.items[0].review;
  writeFileSync(legacyPath,JSON.stringify(oldDb));
  const migrated=await execute(oldArgs,opts);
  assert.deepEqual(migrated.skipped,['P04-1']);assert.deepEqual(migrated.review,['P04-2-v01.png']);
  assert.equal(JSON.parse(readFileSync(legacyPath,'utf8')).format,4);
  assert.equal(readFileSync(join(legacy,oldFirst.written[0]),'base64'),png);
  const proof=join(root,'proof'),pr=['--series','R','--shots','all','--profile','童年旧照','--input',src,'--out',proof,'--run'];
  for(const i of [1,2,3]){
    const r=await execute(pr,opts);
    assert.equal(r.calls,1);assert.deepEqual(r.written,['R'+i+'-v01.png']);
    assert.equal((await execute(pr,opts)).calls,0);
    await decision('approve',r.written[0],proof);
  }
  assert.equal((await execute(pr,opts)).calls,0);
  const veto=join(root,'veto'),vr=['--plan',planFile,'--input',src,'--out',veto,'--run'];
  const one=(await execute(vr,opts)).written[0];
  await decision('reject',one,veto);const calls=sent;
  await assert.rejects(decision('approve',one,veto),/否决/);
  await assert.rejects(decision('approve','../ref.png',veto),/已保存/);
  for(const extra of [[],['--only','P04-2'],['--retake','P04-2'],['--retry-unknown']])
    assert.deepEqual((await execute([...vr,...extra],opts)).review,[one]);
  assert.equal(sent,calls);
  const fixed=await execute([...vr,'--retake','P04-1','--issue','不像本人'],opts);
  assert.equal(fixed.calls,1);assert.deepEqual(fixed.written,['P04-1-v02.png']);
  assert.equal((await execute(vr,opts)).calls,0);
  await decision('approve',fixed.written[0],veto);
  await assert.rejects(decision('reject',one,veto),/最新有效版本/);
  // A veto arriving in flight stops the next request, including a retry.
  const inFlight=await execute(vr,{...opts,transport:async()=>{
    await decision('reject',fixed.written[0],veto);return ok();
  }});
  assert.equal(inFlight.calls,1);assert.deepEqual(inFlight.review,fixed.written);
  const v3=await execute([...vr,'--retake','P04-1'],opts);
  await decision('approve',v3.written[0],veto);
  const midWait=await execute([...vr,'--retries','1'],{...opts,transport:async()=>fail(429),
    wait:async()=>{await decision('reject',v3.written[0],veto);}});
  assert.equal(midWait.calls,1);assert.deepEqual(midWait.review,v3.written);
  assert(!readdirSync(veto).some(f=>f.startsWith('.siran-')));
  console.log('OK · offline batch: limits, retries, recovery, proof, approval, veto during generation/backoff, single repair and reapproval.');
}finally{rmSync(root,{recursive:true,force:true});}
