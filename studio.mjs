// Generate and verify the single offline file. No API calls.
import {readFileSync, writeFileSync} from 'node:fs';
import {Script} from 'node:vm';
import assert from 'node:assert/strict';
import {data,preset} from './catalog.mjs';
import {Portrait} from './portrait.mjs';

const read = path=>readFileSync(new URL(path,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const page=read('studio.html');
const code=read('portrait.mjs').replace('export const Portrait','const Portrait');
const bundled=page.replace(/<script type="application\/json" id="catalog">[\s\S]*?<\/script>/,
  ()=>'<script type="application/json" id="catalog">'+JSON.stringify(data).replaceAll('<','\\u003c')+'</script>')
  .replace(/<script id="engine">[\s\S]*?<\/script>/,()=>'<script id="engine">\n'+code+'</script>');
const ui=bundled.split('<script id="interface">')[1].split('</script>')[0];
new Script(ui);
assert(!/\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon)\b/.test(ui));
for(const [,id] of ui.matchAll(/\$\('([a-zA-Z]+)'\)/g))assert(bundled.includes('id="'+id+'"'),id);
const ids=new Set();
let count=0;
for(const f of data.films){
  for(const [i,shot] of f.shots.entries()){
    const id=Portrait.id(f,i);
    assert(!ids.has(id));ids.add(id);
    const o={...preset(f.id),i};
    const p=Portrait.compose(data,o);
    for (const [k,dict] of [['tune',data.tuning],['style',data.styles],['issue',data.repairs]]){
      for(const [option,value] of Object.entries(dict))assert(Portrait.compose(data,{...o,[k]:option}).includes(value));
    }
    assert.equal(Portrait.compose(data,{...o,follow:true}),p+data.continuity+'。');
    for(const light of f.id==='K'?Object.keys(data.lights):[''])
    for(const mode of Object.keys(data.modes)) for(const ref of Object.keys(data.references))
    for(const ratio of Portrait.ratios) for(const level of Object.keys(data.levels)){
      const prompt=Portrait.compose(data,{...o,light,mode,ref,ratio,level});
      assert(!/[{}]|undefined|null|按所选布光/.test(prompt),id);
      for(const part of [shot.action,shot.cue,ratio,data.modes[mode],data.references[ref],
        light?data.lights[light]:f.setting,shot.lens||(light?data.studio:data.story)[i+1],data.levels[level]])
        assert(prompt.includes(part),id+' missing '+part);
      count++;
    }
  }
}
// Check both the regular and child script for every event, including old photographs.
let instants=0;
const variants=new Set(),children=new Set();
for(const film of data.films){
  assert(film.shots.some(s=>s.first),film.id+' needs a visible-face candidate');
  for(const [i,shot] of film.shots.entries()){
    variants.add(shot.before);variants.add(shot.after);
    children.add(shot.child.cue);
    const id=Portrait.id(film,i);
    for(const profile of Object.keys(data.profiles)){
      const o={...preset(film.id,{profile}),i};
      const child=profile.startsWith('童年'),scene=child?shot.child:shot;
      const sequence=[scene.before,scene.cue,scene.after];
      assert.equal(new Set(sequence).size,3,id);
      for(const [j,moment] of ['之前','当下','之后'].entries()){
        const instant={...o,moment},desc=Portrait.describe(data,instant);
        const p=Portrait.compose(data,instant);
        assert.equal(desc.反应,sequence[j],id);
        assert(p.includes(desc.反应)&&p.includes(scene.action),id);
        assert(!/[{}]|undefined|null|按所选布光/.test(p),id);
        if(child){
          assert(p.includes(scene.setting||film.childSetting)&&!p.includes(shot.cue),id);
          assert(!/成年人坐姿|校友重返|晚礼服|香槟杯|烈酒|高跟鞋/.test(p),id);
        }
        if(profile==='老照片'||profile==='童年旧照'){
          assert(p.includes('以原照的拍摄距离'),id);
          assert(!/退后再构图|抛开原自拍/.test(Portrait.compose(data,{...instant,ref:'直视镜头',tune:'近距离自拍'})),id);
        }
        instants++;
      }
    }
  }
}
assert.equal(instants,2520);
assert.equal(children.size,210);
assert.equal(variants.size,420);
for(const i of [1,2]){
  const tilt=Portrait.compose(data,{...preset('R',{ref:'直视镜头'}),i,reaction:'低头看袖上的雨点'});
  assert(!/不转动头部|留住原来头部|头还没转/.test(tilt));
  assert(tilt.includes('头顶留白')&&tilt.includes('低头看袖上的雨点'));
  const directions=Object.keys(data.references).map(ref=>
    Portrait.compose(data,{...preset('R',{ref}),i,reaction:'低头看袖上的雨点'}));
  assert.equal(new Set(directions).size,4);
  assert(directions.every(line=>!line.includes('头部不动')));
}
console.log('OK · '+instants+' moment/profile variants, '+children.size+' distinct child reactions, '+variants.size+' additional regular cues.');
let trials=0;
for(const profile of Object.keys(data.profiles))for(const ratio of Portrait.ratios)for(const i of [0,1,2]){
  const o={...preset('R',{profile,ratio,level:'L3'}),i};
  const p=Portrait.compose(data,o);
  assert.equal(o.level,'L0');
  for(const field of [data.profiles[profile],data.proof.shots[i].cue,ratio])assert(p.includes(field));
  assert(!/[{}]|undefined|null|第 2 张定妆样片/.test(p));
  if(i===0){
    assert.throws(()=>Portrait.compose(data,{...o,reaction:'新动作'}),/R1/);
    assert(!Portrait.compose(data,{...o,issue:'沿用表情'}).includes('放下旧表情'));
  }else{
    const changed=Portrait.compose(data,{...o,reaction:'察觉到手心里的水珠，微微吸了一口气'});
    assert(changed.includes('手心里的水珠')&&!changed.includes('叫了一声'));
  }
  trials++;
}
assert.equal(trials,48);
assert.equal(ids.size,210);
assert.equal(count,71040);
assert.equal(Portrait.score([4,5,5,4,5,5]).total,92);
assert.equal(Portrait.score([2,5,5,5,5,5]).blocked,true);
assert.deepEqual(Portrait.score([3,5,5,5,5,5]),{total:90,blocked:true});
assert(Portrait.needsRepair([0,3,0,0,0,0]));
assert(Portrait.needsRepair([0,0,0,3,0,0]));
assert(!Portrait.needsRepair([4,4,3,4,3,3]));
assert.equal(Portrait.score([5,5,5,5,5,5],true).blocked,true);
assert.equal(Portrait.score([0,5,5,5,5,5]),null);
if(process.argv.includes('--sync')) writeFileSync(new URL('studio.html',import.meta.url),bundled);
else assert(bundled===page,'Run node studio.mjs --sync to refresh the offline page');
console.log('OK · '+ids.size+' shots, '+count+' prompt combinations + '+trials+' restoration variants (no generation).');
