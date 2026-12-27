// Node 22+ catalog loader. The offline page has no runtime dependencies.
import {readFileSync} from 'node:fs';
import {Portrait} from './portrait.mjs';
import assert from 'node:assert/strict';

const read = path => readFileSync(new URL(path,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const spec = read('SKILL.md');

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
function parseSet(block,commercial){
  const [head,...lines]=block.split('\n');
  const [id,title,setting,mode]=fields(head,commercial?4:3);
  assert.match(id,commercial?/^P(0[1-9]|1[0-8])$/:/^[A-K]$/);
  assert.equal(lines.length,commercial?8:6,id);
  const shots=lines.map((line,i)=>{
    const [n,action,cue,lens]=fields(line,commercial?4:3);
    assert.equal(n,String(i+1),line);
    return {action,cue,lens};
  });
  return {id,title,setting,mode:mode||(id==='K'?'私人写真':'电影剧照'),shots};
}
const legacy=section('经典分镜').split(/\n\s*\n/).slice(1).map(s=>parseSet(s,false));
const commercial=section('商业分镜').split(/\n\s*\n/).map(s=>parseSet(s,true));
assert.equal(legacy.map(f=>f.id).sort().join(''),'ABCDEFGHIJK');
assert.equal(commercial.length,18);
commercial.forEach((f,i)=>assert.equal(f.id,'P'+String(i+1).padStart(2,'0')));
const films=[...commercial,...legacy];
for(const name of ['cue','action'])assert.equal(new Set(films.flatMap(f=>f.shots.map(s=>s[name]))).size,210);
const proof={id:'R',title:'原照还原试拍',setting:'保留人物比例与取景，每次只改变一件事',mode:'纪实抓拍',
  shots:section('还原分镜').split('\n').map((line,i)=>{
    const [n,action,cue,lens]=fields(line,4);
    assert.equal(n,String(i+1));
    return {action,cue,lens};
  })};
assert.equal(proof.shots.length,3);
assert.equal(proof.shots[1].cue,proof.shots[2].cue);
const rows=table('精修',4);
const childEvents=new Map(section('儿童瞬间').split('\n').map(line=>{
  const [code,action,before,after]=fields(line,4);
  assert(action.includes('物'));
  return [code,{action,before,after}];
}));
assert.equal(childEvents.size,17);
const childCues=table('儿童当下',210);
const children=section('儿童片场').split('\n').slice(2);
const timing=new Map(section('快门时机').split('\n').map(line=>{
  const [id,before,after,first]=fields(line,4);
  assert.match(first,/^[01]$/);
  return [id,{before,after,first:first==='1'}];
}));
assert.equal(children.length,films.length);
assert.equal(timing.size,210);
for(const film of films){
  const [id,setting,...events]=fields(children.find(l=>l.startsWith(film.id+'｜')),film.shots.length+2);
  film.childSetting=setting;
  for(const [i,shot] of film.shots.entries()){
    const code=Portrait.id(film,i),t=timing.get(code);
    assert(t,code);
    Object.assign(shot,t);
    const event=events[i],block=childEvents.get(event[0]);
    assert(block,id+' '+event);
    assert(childCues[code],code);
    shot.child={...block,cue:childCues[code],action:block.action.replace('物',event.slice(1)),event:event[0]};
    if(id==='P15'){
      const [place,...seasons]=setting.split('，');
      assert.equal(seasons.length,4);
      shot.child.setting=place+'，'+seasons[Math.floor(i/2)];
    }
  }
}
const proofTiming=table('试拍时机',2);
for(const s of proof.shots.slice(1))Object.assign(s,{before:proofTiming.之前,after:proofTiming.之后});
export const data={proof,proofRefs:table('试拍参考',4),profiles:table('原照类型',4),proofTemplate:section('试拍母版'),template:section('母版'),modes:table('模式',5),references:table('参考处理',4),
  lights:table('K 组布光',3),repairs:table('返修',9),continuity:table('续拍',1)['原照加样片'],
  tuning:table('拍摄调整',6),styles:table('造型',4),levelNames:Object.keys(rows),
  levels:Object.fromEntries(Object.entries(rows).map(([k,v])=>[k.slice(0,2),v])),
  story:table('故事机位',6),studio:table('K 组机位',6),films};
export function preset(id='P17',overrides={}){
  const film=id==='R'?proof:films.find(f=>f.id===id);
  if(!film)throw Error('未找到系列 '+id);
  const o={film,mode:film.mode,ratio:'3:4',ref:'自动',profile:'普通原照',level:'L2',style:'按场景',tune:'常规',
    light:id==='K'?'白昼':'',moment:'默认',angle:'自由',follow:false,...overrides};
  for(const [k,table] of Object.entries({mode:data.modes,profile:data.profiles,ref:data.references,level:data.levels,
    style:data.styles,tune:data.tuning,ratio:Portrait.sizes,light:id==='K'?data.lights:{'':true}})){
    if(!Object.hasOwn(table,o[k]))throw Error(k+' 可选 '+Object.keys(table).join(' / '));
  }
  if(!Portrait.moments.includes(o.moment)||!['原照附近','自由'].includes(o.angle))throw Error('请检查时机或机位。');
  for(const field of ['keep','uncertain'])if((o[field]||'').length>200)throw Error('稳定特征与不确定处各限 200 字。');
  if(o.issue&&!Object.hasOwn(data.repairs,o.issue))throw Error('未知返修项');
  if(id==='R'&&o.follow)throw Error('还原试拍只附本人原照。');
  if(id==='R'||o.profile!=='普通原照')o.level='L0';
  return o;
}
