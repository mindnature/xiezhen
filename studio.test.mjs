// Exercise the actual event handlers in a small, in-memory DOM double.
// This is a behavior test, not a browser layout or image-quality test.
import {validate} from './batch.mjs';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';

const html=readFileSync(new URL('studio.html',import.meta.url),'utf8');
const script=id=>html.split('id="'+id+'">')[1].split('</script>')[0];
class Element {
  value=''; textContent=''; dataset={}; children=[]; checked=false; previousElementSibling={};
  add(item){if(!this.children.length) this.value=item.value;this.append(item);}
  replaceChildren(){this.children=[];this.value='';}
  append(child){this.children.push(child);}
  setAttribute(k,v){this[k]=v;}
  removeAttribute(k){delete this[k];}
  click(){} remove(){} focus(){} select(){} showModal(){this.open=true;} close(){this.open=false;}
}
const elements=new Map([...html.matchAll(/\bid="([a-zA-Z]+)"/g)].map(m=>[m[1],new Element()]));
const el=id=>{assert(elements.has(id),id);return elements.get(id);};
el('catalog').textContent=script('catalog');
for(const value of ['one','trial','looks','all','todo','repair'])el('scope').add({value});
let copied='',download;
const saved=new Map(),released=[];
const ctx={
  Blob, document:{body:new Element(),getElementById:el,createElement:()=>new Element()},
  Option:class {constructor(text,value){this.text=text;this.value=value;}},
  navigator:{clipboard:{writeText:async text=>{copied=text;}}},
  localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)},
  URL:{createObjectURL:f=>{if(f instanceof Blob)download=f;return 'blob:'+f.name;},revokeObjectURL:url=>released.push(url)},
  Image:class {set src(v){this.onload();}},setTimeout(){},clearTimeout(){},confirm:()=>true
};
runInNewContext(script('engine')+'\n'+script('interface'),ctx);
function select(id,value){
  const e=el(id);
  assert(e.children.some(c=>c.value===value),value);
  e.value=value;e.onchange();
}
function photo(id,name,type='image/jpeg'){
  el(id).files=[{type,name}];el(id).onchange();
}
const shot=n=>el('shots').children[n-1].onclick();
const prompt=()=>el('prompt').value;
assert.equal(el('film').value,'P17');
assert.equal(el('shots').children.length,8);
assert.equal(el('level').value,'L2');
select('level','L3');
select('style','干练');
select('tune','顶光压眼');
assert.match(prompt(),/分区控制高光/);assert.match(prompt(),/低位回光/);
el('scope').value='looks';
await el('copyplan').onclick();
for(const id of ['P04-3','P03-3','P17-3']) assert(copied.includes(id));
el('export').onclick();
const looks=validate(JSON.parse(await download.text()));
assert.deepEqual(looks.shots.map(s=>s.id),['P17-3','P04-3','P03-3']);
assert.equal(looks.inputs,1);
await el('portable').onclick();
assert.match(copied,/P17-8/);
el('note').value='记得保留眼镜';el('note').onchange();
assert.match(prompt(),/记得保留眼镜/);
el('note').value='';el('note').onchange();
select('film','K');
assert.equal(el('shots').children.length,6);
assert.equal(el('film').children.length,30); // 29 series + control set
assert.match(prompt(),/主光旁/);
select('light','青黛');select('ref','露齿笑');
assert.match(prompt(),/真丝/);
assert.match(prompt(),/露齿弧度/);
const original=prompt();
select('issue','沿用表情');
assert.equal(el('state').value,'待修');
assert.match(prompt(),/不能仅替换嘴巴/);
shot(5);
assert.match(prompt(),/笑得眼睛快闭上/);
assert(!prompt().includes('不能仅替换嘴巴'));
el('follow').checked=true;el('follow').onchange();
assert.match(prompt(),/第 2 张定妆样片/);
el('prompt').value+='测试草稿。';el('prompt').oninput();
shot(3);assert.equal(el('follow').checked,false);
shot(5);el('follow').checked=true;el('follow').onchange();
assert.match(prompt(),/测试草稿/);
await el('batch').onclick();
assert.match(el('toast').textContent,/取消定妆样片/);
shot(3);select('issue','眼神空洞');shot(5);
el('follow').checked=true;el('follow').onchange();await el('batch').onclick();
assert.equal(copied.match(/^K[1-6]$/gm).length,6);
assert.equal(copied.match(/只修视线/g).length,1);
assert.equal(copied.match(/测试草稿/g).length,1);
el('scope').value='all';el('export').onclick();
const group=validate(JSON.parse(await download.text()));
assert.equal(group.shots.length,6);
assert.equal(group.inputs,2);assert.match(group.shots[4].prompt,/测试草稿/);
el('scope').value='repair';el('export').onclick();
assert.deepEqual(validate(JSON.parse(await download.text())).shots.map(s=>s.id),['K3']);
el('restore').onclick();
assert(!prompt().includes('测试草稿'));
el('follow').checked=false;el('follow').onchange();
shot(3);select('state','已选');assert.equal(el('state').value,'待修');
photo('source','reference');photo('result','K3-v01.png');
select('identity','像本人');select('expression','自然');select('state','已选');
assert.equal(prompt(),original);
assert.equal(el('progress').textContent,'已选 1 / 6');
select('ratio','1:1');
assert.equal(el('progress').textContent,'已选 0 / 6');
select('ratio','3:4');
assert.equal(el('state').value,'已选');
select('film','C');
assert.equal(el('mode').value,'电影剧照');
assert(el('light').disabled);
assert.match(prompt(),/汽笛/);
assert(!prompt().includes('真丝'));
shot(4);assert.match(prompt(),/指腹擦开玻璃水雾/);
await el('copy').onclick();assert.equal(copied,prompt());
delete ctx.navigator.clipboard;
await el('copy').onclick();
assert(el('fallback').open);
assert.equal(el('manual').value,prompt());
el('close').onclick();
photo('source','ref');photo('result','shot4');
assert.equal(el('after').src,'blob:shot4');
const controls=el('scores').children.map(label=>label.children[0]);
for (const c of controls){c.value='5';c.onchange();}
assert.match(el('verdict').textContent,/100 \/ 100/);
assert.equal(el('best').textContent,'');
select('identity','像本人');select('expression','自然');select('state','已选');
assert.match(el('best').textContent,/C4/);
controls[0].value='3';controls[0].onchange();
assert.match(el('verdict').textContent,/90 .*返修/);
assert.equal(el('state').value,'待修');
assert.equal(el('best').textContent,'');
select('state','已选');assert.equal(el('state').value,'待修');
controls[0].value='5';controls[0].onchange();select('state','已选');
el('flaw').checked=true;el('flaw').onchange();assert.equal(el('state').value,'待修');
assert.equal(el('best').textContent,'');
shot(5);assert(el('after').hidden);
assert.equal(el('before').src,'blob:ref');
shot(4);assert.equal(el('after').src,'blob:shot4');assert.match(el('verdict').textContent,/返修/);
photo('result','bad','image/svg+xml');
assert.equal(el('after').src,'blob:shot4');
photo('result','v2');assert(released.includes('blob:shot4'));
assert(![...saved.values()].some(x=>x.includes('blob:')||x.includes('草稿')));
el('group').files=['C1-v02.png','C1-v01.png','C6-v03.png','A3-v01.png'].map(name=>({name,type:'image/png'}));
el('group').onchange();shot(1);assert.equal(el('after').src,'blob:C1-v02.png');
shot(6);assert.equal(el('after').src,'blob:C6-v03.png');
await el('report').onclick();assert.match(el('manual').value,/C1-v02.png/);assert(!el('manual').value.includes('A3-v01.png'));
el('clear').onclick();
assert(el('before').hidden && el('after').hidden);
assert(released.includes('blob:ref') && released.includes('blob:v2'));
el('reset').onclick();assert.equal(el('state').value,'待拍');
el('proof').onclick();assert.equal(el('film').value,'R');assert.equal(el('shots').children.length,3);
select('profile','童年旧照');assert.match(prompt(),/相纸划痕/);
assert(el('reaction').disabled&&el('follow').disabled&&el('level').disabled);
assert.equal(el('level').value,'L0');
assert.match(el('scope').children[1].textContent,/R1/);
assert(el('expression').children[2].disabled);
select('film','C');assert.equal(el('level').value,'L0');
select('profile','普通原照');assert.equal(el('level').value,'L3');
select('profile','童年旧照');el('proof').onclick();
assert(!prompt().includes('定妆样片'));assert.match(prompt(),/沿用原照神情/);
shot(2);assert.match(prompt(),/准备应声/);assert(!prompt().includes('浅灰旧墙'));
el('reaction').value='等指尖的水滴落地，收手换气';el('reaction').onchange();
assert(!prompt().includes('准备应声'));assert(!prompt().includes('叫了一声'));assert.match(prompt(),/指尖/);
shot(3);assert.match(prompt(),/浅灰旧墙/);assert.match(prompt(),/指尖/);
el('scope').value='all';el('export').onclick();const proof=validate(JSON.parse(await download.text()));
assert.deepEqual(proof.shots.map(x=>x.id),['R1','R2','R3']);assert.equal(proof.inputs,1);
shot(2);photo('source','other');photo('result','R2-v01.png');
select('identity','不像本人');assert(!el('hold').hidden);assert(el('batch').disabled);
assert.match(el('handoff').textContent,/--reject R2-v01.png/);
assert.equal(el('state').value,'待修');select('state','已选');assert.equal(el('state').value,'待修');
shot(3);el('export').onclick();assert.match(el('toast').textContent,/暂停/);
assert.equal(el('copy').disabled,true);
select('film','K');assert(el('portable').disabled);
select('film','R');shot(2);
photo('result','R2-v01.png');assert(el('identity').disabled);
photo('result','R2-v02.png');assert(!el('identity').disabled);
select('identity','像本人');assert(el('batch').disabled);
select('expression','自然');assert(!el('batch').disabled);
assert.match(el('handoff').textContent,/--approve R2-v02.png/);
select('expression','沿用表情');assert(el('batch').disabled);
assert.match(prompt(),/不能仅替换嘴巴/);
el('clear').onclick();assert(!el('hold').hidden);
el('reset').onclick();assert(el('hold').hidden);
el('album').files=Array.from({length:24},(_,i)=>({name:'private-'+(i+1)+'.png',type:'image/png'}));
el('album').onchange();assert.equal(el('board').children.length,24);
function label(n,field,value){
  const control=el('board').children[n-1].children[2+field];
  control.value=value;control.onchange();
}
for(const i of [1,6,15,17,20]){
  label(i,0,'偏右');label(i,1,'看镜头');
  if(i!==6)label(i,2,'露齿笑');
}
assert(!el('repeated').textContent.includes('private-6.png'));
label(6,2,'露齿笑');
for(const i of [1,6,15,17,20])assert(el('repeated').textContent.includes('private-'+i+'.png'));
assert.equal(el('board').children.filter(b=>b.className==='repeat').length,5);
await el('report').onclick();assert(!el('manual').value.includes('private-'));
label(1,2,'微张');assert.equal(el('board').children[0].className,'');
el('emptyalbum').onclick();assert.equal(el('board').children.length,0);
assert(![...saved.values()].some(x=>/private-|R2-v|指尖|blob:|露齿笑/.test(x)));
console.log('OK · studio: draft and single-reaction edits, proof, two independent verdicts, rank veto, session pause and 24-shot manual contact sheet.');
