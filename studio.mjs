// Node 18+ maintainer utility. The offline page has no runtime dependencies.
import {readFileSync, writeFileSync} from 'node:fs';
import {runInNewContext, Script} from 'node:vm';
import assert from 'node:assert/strict';

const read = path => readFileSync(new URL(path,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const spec = read('SKILL.md');
const page = read('studio.html');
function section(name) {
  const found = spec.split('## '+name+'\n');
  assert.equal(found.length,2,'Missing or duplicate '+name);
  return found[1].split('\n## ')[0].trim();
}
function fields(line,n) {
  const parts=line.split('｜').map(x=>x.trim());
  assert(parts.length===n && parts.every(Boolean),line);
  return parts;
}
function table(key,n) {
  const entries=section(key).split('\n').map(line=>fields(line,2));
  const obj=Object.fromEntries(entries);
  assert.equal(entries.length,n,key);
  assert.equal(Object.keys(obj).length,n,key);
  return obj;
}
const films=section('分镜').split(/\n\s*\n/).slice(1).map(block=>{
  const [head,...lines]=block.split('\n');
  const [id,title,setting]=fields(head,3);
  assert.match(id,/^[A-Z]$/);
  assert.equal(lines.length,6,id);
  const shots=lines.map((line,i)=>{
    const [n,action,cue]=fields(line,3);
    assert.equal(n,String(i+1),line);
    return {action,cue};
  });
  return {id,title,setting,shots};
});
assert.equal(films.map(f=>f.id).sort().join(''),'ABCDEFGHIJK');
assert.equal(new Set(films.flatMap(f=>f.shots.map(s=>s.cue))).size,66);
const data={template:section('母版'),modes:table('模式',5),references:table('参考处理',4),
  lights:table('K 组布光',3),repairs:table('返修',7),continuity:table('续拍',1)['原照加样片'],
  story:table('故事机位',6),studio:table('K 组机位',6),films};
const marker=/<script type="application\/json" id="catalog">[\s\S]*?<\/script>/;
assert(marker.test(page));
const bundled=page.replace(marker,()=>'<script type="application/json" id="catalog">'+
  JSON.stringify(data).replaceAll('<','\\u003c')+'</script>');
const engine=bundled.split('<script id="engine">')[1].split('</script>')[0];
const ui=bundled.split('<script id="interface">')[1].split('</script>')[0];
new Script(ui);
const lib=runInNewContext(engine+'\nPortrait',{});
const cases=new Set();
let checks=0;
for(const film of films) {
  for(const light of film.id==='K'?Object.keys(data.lights):['']) {
    for(const mode of Object.keys(data.modes)) for(const ref of Object.keys(data.references))
    for(const ratio of lib.ratios) for(let i=0;i<6;i++){
      const options={film,light,mode,ref,ratio,i};
      const p=lib.compose(data,options);
      assert(!/[{}]|undefined|null|按所选布光/.test(p),p);
      for(const part of [film.shots[i].action,film.shots[i].cue,ratio,data.modes[mode],data.references[ref],
        light?data.lights[light]:film.setting,(light?data.studio:data.story)[i+1]])
        assert(p.includes(part),p);
      assert(!p.includes(data.continuity));
      cases.add(p);
      assert.equal(lib.compose(data,{...options,follow:true}),p+data.continuity+'。');
      for(const issue of Object.keys(data.repairs)) {
        const fix=lib.compose(data,{...options,issue});
        assert.equal(fix,p+data.repairs[issue]+'。');
        checks++;
      }
    }
  }
}
assert.equal(cases.size,6240);
assert(!spec.includes('视线略过镜头'));
assert(!spec.includes('表情克制'));
assert(!/\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon)\b/.test(ui));
for(const [,id] of ui.matchAll(/\$\('([a-zA-Z]+)'\)/g)) assert(bundled.includes('id="'+id+'"'),id);
if(process.argv.includes('--sync')) writeFileSync(new URL('studio.html',import.meta.url),bundled);
else assert(bundled===page,'Run node studio.mjs --sync to refresh the offline catalog');
console.log('OK · '+cases.size+' prompts, '+cases.size+' two-image variants, '+checks+' repair checks.');
