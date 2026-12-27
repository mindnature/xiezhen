// 思然写真 V5.0 · V4 十项问题的跨版本回归检查。
// Node.js 22.2+。在仓库根目录执行 node audit.test.mjs
// 全部网络请求由内存模拟器替代。仅写入、清理本脚本创建的临时目录。
// 这是针对特定版本的行为探针。新版本改变接口后请同步修改探针。
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';

const root=resolve(process.argv[2]||'.');
const read=file=>readFileSync(join(root,file),'utf8').replaceAll('\r\n','\n');
const moduleAt=file=>import(pathToFileURL(join(root,file)));
delete process.env.OPENAI_API_KEY;
globalThis.fetch=async()=>{throw Error('审核脚本禁用外部请求')};
const {data,preset}=await moduleAt('catalog.mjs');
const {Portrait}=await moduleAt('portrait.mjs');
const {parse,execute}=await moduleAt('batch.mjs');
const html=read('studio.html');
const problems=[];
let checks=0;
function inspect(id,label,observed,bad) {
  checks++;
  console.log((bad?'[复现] ':'[未复现] ')+id+' '+label+'  '+observed);
  if(bad)problems.push(id);
}
function catalogStats(){
  const all=data.films.flatMap(f=>f.shots.map((s,i)=>({f,s,i})));
  const same=all.filter(({f,i})=>{
    const desc=profile=>JSON.stringify(Portrait.describe(data,{...preset(f.id,{profile}),i}));
    return desc('普通原照')===desc('童年旧照');
  }).length;
  const commercial=data.films.filter(f=>f.id.startsWith('P'));
  console.log('普通原照与童年旧照的设定、动作、反应、机位相同',same+'/'+all.length);
  console.log('商业首镜机位含“全身”',commercial.filter(f=>f.shots[0].lens.includes('全身')).length+'/'+commercial.length);
  console.log('第 1 至 8 镜反应含“笑”的条数，非成片率',Array.from({length:8},(_,i)=>{
    const rows=all.filter(x=>x.i===i);
    return rows.filter(x=>x.s.cue.includes('笑')).length+'/'+rows.length;
  }).join('  '));
}
function prompts(){
  const one=(...args)=>parse(args).plan.shots[0].prompt;
  const p=one('--series','P12','--profile','童年旧照','--shots','2');
  inspect('A1','童年指令夹带成年人坐姿',p.match(/.{0,5}成年人坐姿/)?.[0]||'无',p.includes('成年人坐姿'));
  const q=one('--series','K','--retake','K5','--issue','沿用表情');
  inspect('A2','返修保留原笑的完整描述','K5',q.includes(data.films.find(f=>f.id==='K').shots[4].cue));
  const v=one('--series','P10','--retake','P10-5','--issue','不像本人');
  inspect('A3','同时要求低机位与原视角','P10-5',v.includes('脚边低机位')&&v.includes('回到原来的视角'));
  const r=ref=>one('--series','R','--shots','2','--ref',ref);
  inspect('A4','原照特征参数没有改变试片指令','R2 自动与露齿笑',r('露齿笑')===r('自动'));
}
async function queue(){
  const temp=mkdtempSync(join(tmpdir(),'siran-v4-review-'));
  try{
    const pixel='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const src=join(temp,'pixel.png');
    writeFileSync(src,Buffer.from(pixel,'base64'));
    const prompts=[];
    const mock={log:()=>{},apiKey:'offline-test-only',transport:async(_url,{body})=>{
      prompts.push(body.get('prompt'));
      return Response.json({data:[{b64_json:pixel}]});
    }};
    const run=(dir,...args)=>execute([...args,'--input',src,'--out',join(temp,dir),'--run'],mock);
    const mark=(dir,verb,file)=>execute(['--out',join(temp,dir),'--'+verb,file],mock);
    const list=['--series','K','--shots','5,6'];
    const a=await run('retake',...list);
    assert.deepEqual(a.review,['K5-v01.png']);
    await mark('retake','reject',a.written[0]);
    assert.equal((await run('retake',...list)).calls,0,'否决后必须暂停');
    const b=await run('retake',...list,'--retake','K5','--issue','沿用表情');
    await mark('retake','approve',b.written[0]);
    rmSync(join(temp,'retake','K5-v01.png'));
    const c=await run('retake',...list);
    inspect('B1','清理被否决版后又生成旧镜',c.written.join('、')+'，模拟请求 '+c.calls+' 次',c.written.some(f=>f.startsWith('K5-')));
    const proof=['--series','R','--shots','all','--profile','童年旧照'];
    const initial=await run('proof',...proof);
    await mark('proof','approve',initial.written[0]);
    const trial=await run('proof',...proof);
    await mark('proof','reject',trial.written[0]);
    const reaction='视线低垂，注视指尖滚落的雨珠，嘴唇合拢';
    const fix=await run('proof',...proof,'--retake','R2','--reaction',reaction);
    assert(prompts.at(-1).includes(reaction));
    await mark('proof','approve',fix.written[0]);
    const next=await run('proof',...proof);
    const prompt=prompts.at(-1);
    inspect('B2','R3 丢失已确认的自定义反应',next.written.join('、'),next.written.some(s=>s.startsWith('R3-'))&&!prompt.includes(reaction));
    if(next.review.length)await mark('proof','approve',next.review[0]);
    const changed=await run('proof','--series','P02','--shots','all');
    inspect('B3','同目录换原照类型及系列沿用试拍认可','P02 模拟请求 '+changed.calls+' 次',changed.calls>1);
  }finally{rmSync(temp,{recursive:true,force:true})}
}
// 运行实际页面脚本。简化 DOM 只验证状态变化，不测浏览器渲染与图像质量。
function studio(){
  const script=id=>html.split('id="'+id+'">')[1].split('</script>')[0];
  class Field{
    value=''; textContent=''; children=[]; dataset={}; previousElementSibling={}; checked=false;
    add(x){if(!this.children.length)this.value=x.value;this.children.push(x)}
    append(x){this.children.push(x)}
    setAttribute(k,v){this[k]=v}
    removeAttribute(k){delete this[k]}
    replaceChildren(){this.children=[];this.value=''}
    click(){} remove(){} focus(){}
  }
  const elements=new Map(Array.from(html.matchAll(/\bid="([a-zA-Z]+)"/g),m=>[m[1],new Field()]));
  const el=id=>elements.get(id);
  el('catalog').textContent=script('catalog');
  for(const value of ['one','trial','looks','all','todo','repair'])el('scope').add({value});
  let exported;
  const ctx={Blob,document:{getElementById:el,createElement:()=>new Field(),body:new Field()},
    URL:{createObjectURL:item=>{if(item instanceof Blob)exported=item;return 'blob:'+item.name},revokeObjectURL(){}},
    localStorage:{getItem:()=>null,setItem(){}},Image:class{set src(_){this.onload()}},
    Option:class{constructor(text,value){this.text=text;this.value=value}},
    setTimeout(){},clearTimeout(){},confirm:()=>true};
  runInNewContext(script('engine')+'\n'+script('interface'),ctx);
  const set=(id,value)=>{el(id).value=value;el(id).onchange()};
  const photo=(id,name)=>{el(id).files=[{name,type:'image/png'}];el(id).onchange()};
  const shot=n=>el('shots').children[n-1].onclick();
  const approve=()=>{set('identity','像本人');set('expression','自然');set('state','已选')};
  const download=async()=>{exported=null;el('export').onclick();assert(exported);return exported.text()};
  return {el,set,photo,shot,approve,download};
}
async function ui(){
  {
    const {el,set,photo,shot,approve}=studio();
    set('film','R');shot(2);photo('source','src.png');photo('result','R2-v01.png');approve();
    assert.equal(el('state').value,'已选');
    shot(3);set('reaction','新反应测试');shot(2);
    inspect('C1','改 R3 后 R2 新指令仍继承已选',el('state').value,el('prompt').value.includes('新反应测试')&&el('state').value==='已选');
  }
  {
    const {el,set,photo,shot,approve}=studio();
    set('film','K');shot(5);photo('source','src.png');photo('result','K5-v02.png');set('identity','不像本人');
    assert(el('batch').disabled);
    photo('result','K5-v01.png');
    if(!el('identity').disabled)approve();
    inspect('C2','否决 v02 后可用旧版 v01 放行网页','K5',!el('batch').disabled);
  }
  {
    const {el,set,photo,download}=studio();
    photo('source','a.png');set('note','样例甲要求');set('reaction','样例甲反应');photo('result','P17-3-v01.png');
    el('prompt').value+='样例甲草稿';el('prompt').oninput();photo('source','b.png');
    const json=await download();
    const residual=['样例甲要求','样例甲反应','样例甲草稿'].filter(k=>json.includes(k));
    inspect('C3','换人后导出仍有旧字段',residual.join('、')||'无',residual.length>0);
  }
}
catalogStats();prompts();await queue();await ui();
console.log('复现 '+problems.length+'/'+checks+' 项。行为探针仅供复核，不是照片质量评分。');
if(problems.length)process.exitCode=1;
