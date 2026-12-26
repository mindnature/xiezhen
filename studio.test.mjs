// Exercise the actual event handlers in a small, in-memory DOM double.
// This is a behavior test, not a browser layout or image-quality test.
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
  focus(){} select(){} showModal(){this.open=true;} close(){this.open=false;}
}
const elements=new Map([...html.matchAll(/\bid="([a-zA-Z]+)"/g)].map(m=>[m[1],new Element()]));
const el=id=>{assert(elements.has(id),id);return elements.get(id);};
el('catalog').textContent=script('catalog');
let copied='';
const saved=new Map(),released=[];
const ctx={
  document:{getElementById:el,createElement:()=>new Element()},
  Option:class {constructor(text,value){this.text=text;this.value=value;}},
  navigator:{clipboard:{writeText:async text=>{copied=text;}}},
  localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)},
  URL:{createObjectURL:f=>'blob:'+f.name,revokeObjectURL:url=>released.push(url)},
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
assert.equal(el('shots').children.length,6);
assert.equal(el('film').children.length,11);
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
shot(3);shot(5);
assert.match(prompt(),/测试草稿/);
await el('batch').onclick();
assert.equal(copied.match(/^K[1-6]$/gm).length,6);
assert.equal(copied.match(/不能仅替换嘴巴/g).length,1);
assert.equal(copied.match(/测试草稿/g).length,1);
el('restore').onclick();
assert(!prompt().includes('测试草稿'));
el('follow').checked=false;el('follow').onchange();
shot(3);select('state','已选');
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
assert.equal(el('state').value,'待选');
shot(5);assert(el('after').hidden);
assert.equal(el('before').src,'blob:ref');
shot(4);assert.equal(el('after').src,'blob:shot4');
photo('result','bad','image/svg+xml');
assert.equal(el('after').src,'blob:shot4');
photo('result','v2');assert(released.includes('blob:shot4'));
assert(![...saved.values()].some(x=>x.includes('blob:')||x.includes('草稿')));
el('clear').onclick();
assert(el('before').hidden && el('after').hidden);
assert(released.includes('blob:ref') && released.includes('blob:v2'));
el('reset').onclick();assert.equal(el('state').value,'待拍');
console.log('OK · scene changes, draft, repair, selection, clipboard fallback and local preview handlers.');
