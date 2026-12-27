import {execute,parse,validate} from './batch.mjs';
import {data} from './catalog.mjs';
import {Portrait} from './portrait.mjs';
import {readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';

const root=mkdtempSync(join(tmpdir(),'siran-'));
const src=join(root,'ref.png'),look=join(root,'look.jpg'),out=join(root,'photos');
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const ok=()=>Response.json({data:[{b64_json:png}]});
const fail=code=>new Response('',{status:code});
const flags=['--in-order','--series','P04','--shots','all','--level','L3','--ref','露齿笑'];
const run=['--run','--input',src,'--out',out];
const logs=[],queue=[],requests=[];
let sent=0;
const opts={
  log:s=>logs.push(s),apiKey:'test-only',wait:async()=>{},
  transport:async(url,options)=>{
    sent++; requests.push(options.body.get('prompt'));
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
  assert.equal(plan.format,'siran-portrait/5');
  assert.equal(plan.shots[0].settings.profile,'普通原照');
  assert.throws(()=>validate({...plan,shots:[{...plan.shots[0],settings:{film:'fake'}}]}),/设定/);
  assert.throws(()=>parse(['--series','K','--angle','错别字']),/机位/);
  assert.throws(()=>parse(['--series','K','--moment','错别字']),/时机/);
  const trialPortrait=parse(['--series','P12','--shots','trial']);
  assert.deepEqual(trialPortrait.plan.shots.map(s=>s.id),['P12-1','P12-3','P12-6']);
  assert.equal(trialPortrait.order[0].id,'P12-3');
  assert.equal(parse(['--series','P12','--shots','all','--in-order']).order[0].id,'P12-1');
  assert.equal(parse(['--series','P12','--shots','1,3']).order[0].id,'P12-1');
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
  const second=await execute(['--plan',planFile,...run,'--max-calls','2','--in-order'],opts);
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
  assert.deepEqual(dual.review,dual.written);
  await decision('approve',dual.written[0]);
  const contact=readFileSync(join(out,'index.html'),'utf8');
  assert.match(contact,/P04-5-v02/);
  assert(!contact.includes('test-only'));
  const interrupted=[...all,'--only','P04-7','--ratio','9:16'];
  const bad={...opts,transport:async()=>{throw Error('interrupted');}};
  await assert.rejects(execute(interrupted,bad),/结果不明/);
  await assert.rejects(execute(interrupted,bad),/上次结果不明/);
  const retryResult=await execute([...interrupted,'--retry-unknown'],{...opts,transport:async()=>ok()});
  assert.equal(retryResult.calls,1);
  assert.equal(retryResult.review.length,1);
  await decision('approve',retryResult.written[0]);
  await assert.rejects(execute([...all,'--only','P04-1','--note','新镜'],{...opts,transport:async()=>Response.json({data:[]})}),/结果不明/);
  writeFileSync(join(out,'P04-1-v01.png'),'corrupt');
  const damaged=await execute(all,opts);
  assert.equal(damaged.calls,0);
  assert.deepEqual(damaged.review,['P04-1-v01.png']);
  writeFileSync(join(out,'P04-1-v01.png'),Buffer.from(png,'base64'));
  assert.equal((await execute(all,opts)).calls,0);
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
  const oldPlan={...plan,format:'siran-portrait/3',shots:plan.shots.map(({id,prompt})=>({id,prompt}))};
  writeFileSync(oldFile,JSON.stringify(oldPlan));
  const oldArgs=['--plan',oldFile,'--input',src,'--out',legacy,'--run'];
  assert.equal(parse(oldArgs).plan.shots.length,8);
  const oldFirst=await execute(oldArgs,opts);
  const legacyPath=join(legacy,'manifest.json');
  const oldDb=JSON.parse(readFileSync(legacyPath,'utf8'));
  oldDb.format=3;delete oldDb.items[0].review;
  writeFileSync(legacyPath,JSON.stringify(oldDb));
  const migrated=await execute(oldArgs,opts);
  assert.deepEqual(migrated.skipped,['P04-1']);assert.deepEqual(migrated.review,['P04-2-v01.png']);
  assert.equal(JSON.parse(readFileSync(legacyPath,'utf8')).format,5);
  assert.equal(readFileSync(join(legacy,oldFirst.written[0]),'base64'),png);
  const proof=join(root,'proof'),pr=['--series','R','--shots','all','--profile','童年旧照','--input',src,'--out',proof,'--run'];
  for(const i of [1,2,3]){
    const r=await execute(pr,opts);
    assert.equal(r.calls,1);assert.deepEqual(r.written,['R'+i+'-v01.png']);
    assert.equal((await execute(pr,opts)).calls,0);
    await decision('approve',r.written[0],proof);
  }
  assert.equal((await execute(pr,opts)).calls,0);
  const veto=join(root,'veto'),vr=['--in-order','--plan',planFile,'--input',src,'--out',veto,'--run'];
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
  // A structured plan must replace the failed expression/angle, not append a conflicting request.
  const kPlan=join(root,'k-list.json'),kSource=['--series','K','--shots','5,6'];
  await execute([...kSource,'--save-plan',kPlan],opts);
  const baseK5=parse(kSource).plan.shots[0].prompt;
  assert.throws(()=>parse(['--plan',oldFile,'--retake','P04-1','--issue','不自然']),/清单/);
  const dualPlan=join(root,'dual.json');
  await execute([...kSource,'--look',look,'--save-plan',dualPlan],opts);
  const solo=parse(['--plan',dualPlan,'--retake','K5','--issue','笑得过满']).plan;
  assert.equal(solo.inputs,1);assert(!solo.shots[0].prompt.includes(data.continuity));
  const fromPlan=['--plan',kPlan,'--retake','K5'];
  assert.throws(()=>validate({...plan,shots:[{id:'K3',prompt:'缺少设定'}]}),/缺少分镜/);
  const late=parse([...fromPlan,'--moment','之后','--issue','沿用表情']).plan.shots[0];
  assert.match(late.prompt,/忍着第二声笑/);
  const early=Portrait.revise(data,late,{issue:'不自然'});
  assert.match(early.prompt,/似懂非懂地侧耳听/);
  const corrected=parse([...fromPlan,'--issue','沿用表情']).plan.shots[0].prompt;
  assert(!corrected.includes(baseK5));
  assert(!corrected.includes('笑得眼睛快闭上'));
  const line='手指刚松开，眼神停在桌角';
  const revised=parse([...fromPlan,'--reaction',line]).plan.shots[0].prompt;
  assert(revised.includes(line)&&!revised.includes('笑得眼睛快闭上'));
  const p10=join(root,'p10.json');
  await execute(['--series','P10','--shots','5','--save-plan',p10],opts);
  const low=parse(['--plan',p10,'--retake','P10-5','--issue','不像本人']).plan.shots[0];
  assert(!low.prompt.includes('脚边低机位'));

  // B1. The approved replacement supersedes an entire chain of failed attempts.
  const output=d=>['--input',src,'--out',d,'--run'];
  const replaced=join(root,'replaced'),series=[...kSource,...output(replaced)];
  const firstK=await execute(series,opts);
  assert.deepEqual(firstK.review,['K5-v01.png']);
  await decision('reject',firstK.review[0],replaced);
  const repairK=await execute([...fromPlan,'--issue','沿用表情',...output(replaced)],opts);
  assert.deepEqual(repairK.review,['K5-v02.png']);
  await decision('reject',repairK.review[0],replaced);
  const finalK=await execute([...fromPlan,'--reaction',line,...output(replaced)],opts);
  assert.deepEqual(finalK.review,['K5-v03.png']);
  await decision('approve',finalK.review[0],replaced);
  for(const file of [firstK,repairK,finalK])rmSync(join(replaced,file.review[0]));
  const missing=await execute(series,opts);
  assert.equal(missing.calls,0);
  assert.deepEqual(missing.review,finalK.review);
  writeFileSync(join(replaced,finalK.review[0]),Buffer.from(png,'base64'));
  const resumed=await execute(series,opts);
  assert.deepEqual(resumed.written,['K6-v01.png']);assert.equal(resumed.calls,1);
  assert.deepEqual(resumed.skipped,['K5']);
  assert.equal((await execute(series,opts)).calls,0);
  const path=join(replaced,'manifest.json');
  const versions=JSON.parse(readFileSync(path,'utf8'));
  assert.equal(versions.items[2].replaces,'K5-v02.png');
  assert(!JSON.stringify(versions).includes(line));
  // Legacy V4 journals without explicit links still honor rejected/accepted pairs.
  versions.format=4;
  for(const entry of versions.items){delete entry.replaces;delete entry.scope;}
  writeFileSync(path,JSON.stringify(versions));
  assert.equal((await execute(series,opts)).calls,0);

  // B2. Only an approved R2 reaction can become the R3 control.
  const controlled=join(root,'controlled');
  const triplet=['--series','R','--shots','all','--profile','童年旧照',...output(controlled)];
  await assert.rejects(execute([...triplet,'--only','R3'],opts),/R2/);
  const oneR=await execute(triplet,opts);
  await decision('approve',oneR.review[0],controlled);
  const twoR=await execute(triplet,opts);
  await decision('reject',twoR.review[0],controlled);
  const retakeR=await execute([...triplet,'--retake','R2','--reaction',line],opts);
  assert.equal((await execute(triplet,opts)).calls,0);
  await decision('approve',retakeR.review[0],controlled);
  rmSync(join(controlled,twoR.review[0]));
  const threeR=await execute(triplet,opts);
  assert.deepEqual(threeR.written,['R3-v01.png']);
  assert(requests.at(-1).includes(line));
  assert(!requests.at(-1).includes('叫了一声'));
  await decision('approve',threeR.review[0],controlled);
  assert.equal((await execute(triplet,opts)).calls,0);

  // A retake can change only the shutter instant. Resuming the unmodified plan
  // must inherit it, invalidate the older R3 and retain the original R1.
  const timed=await execute([...triplet,'--retake','R2','--moment','之前'],opts);
  const before=data.proof.shots[1].before;
  assert(requests.at(-1).includes(before));
  await decision('approve',timed.review[0],controlled);
  const newWall=await execute(triplet,opts);
  assert.deepEqual(newWall.skipped,['R1','R2']);
  assert.deepEqual(newWall.written,['R3-v02.png']);
  assert(requests.at(-1).includes(before)&&!requests.at(-1).includes(line));
  await decision('approve',newWall.review[0],controlled);
  assert.equal((await execute(triplet,opts)).calls,0);

  // B3. Same folder, same original, same model. New series and shared settings reset first-shot review.
  const newProfile=['--series','P02','--shots','all',...output(controlled)];
  for(const request of [newProfile,[...newProfile,'--profile','童年旧照'],
    [...newProfile,'--note','另一组场景'],['--series','K','--shots','all',...output(controlled)]]){
    const shot=await execute(request,opts);
    assert.equal(shot.calls,1);assert.deepEqual(shot.review,shot.written);
    assert.equal((await execute(request,opts)).calls,0);
    await decision('approve',shot.review[0],controlled);
  }
  const sameSetup=await execute(newProfile,opts);
  assert.equal(sameSetup.calls,7);
  assert.equal(sameSetup.review.length,0);
  // Validate every original series and each reference profile. Repairs must replace
  // the old direction identically via the structured plan and direct CLI routes.
  let cases=0;
  for(const f of data.films)for(const profile of Object.keys(data.profiles)){
    const args=['--series',f.id,'--shots','all','--profile',profile];
    for(const shot of parse(args).plan.shots){
      assert(shot.settings&&!shot.custom);
      const cue=Portrait.describe(data,Portrait.lookup(data,shot)).反应;
      for(const issue of Object.keys(data.repairs)){
        const revision=Portrait.revise(data,shot,{issue});
        const direct=parse([...args,'--issue',issue,'--retake',shot.id]).plan.shots[0];
        assert.equal(revision.prompt,direct.prompt,shot.id+' '+profile+' '+issue);
        if(issue==='沿用表情')assert(!revision.prompt.includes(cue),shot.id+' still includes its rejected cue');
        cases++;
      }
    }
  }
  assert.equal(cases,210*4*9);
  console.log('OK · '+cases+' direct/structured repair comparisons.');
  console.log('OK · offline batch: typed plans, face-first order, retries, veto, supersession, missing approvals, R2 continuity, profile and setup boundaries.');
}finally{rmSync(root,{recursive:true,force:true});}
