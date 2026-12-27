// Additional inputs are only read during an explicitly requested run.
// A mask is guidance, not a guarantee of pixel-level preservation.
import {inflateSync,crc32} from 'node:zlib';

function paeth(a,b,c){
  const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c);
  return x<=y&&x<=z?a:y<=z?b:c;
}

// Inspect only the alpha channel. Reject empty or all-editable masks before a paid call.
export function checkMask(base,mask){
  const b=mask.bytes;
  if(base.mime!=='png'||base.bytes.length<33||mask.mime!=='png'||b.length<45||
     b.toString('ascii',12,16)!=='IHDR'||b[24]!==8||![4,6].includes(b[25])||b[28]!==0)
    throw Error('局部编辑请用 PNG 底图和非隔行 8 位带透明通道的 PNG 蒙版。');
  const w=b.readUInt32BE(16),h=b.readUInt32BE(20),channels=b[25]===6?4:2;
  if(!w||!h||w*h>16777216||!b.subarray(16,24).equals(base.bytes.subarray(16,24)))
    throw Error('蒙版须与编辑底图宽高相同，且不超过 16777216 像素。');
  const chunks=[];
  let ended=false;
  for(let i=8;i+12<=b.length;){
    const n=b.readUInt32BE(i),end=i+8+n;
    const name=b.toString('ascii',i+4,i+8);
    if(end+4>b.length||crc32(b.subarray(i+4,end))!==b.readUInt32BE(end))throw Error('PNG 蒙版数据损坏。');
    if(name==='IDAT')chunks.push(b.subarray(i+8,end));
    if(name==='IEND'){ended=true;break;}
    i=end+4;
  }
  if(!ended||!chunks.length)throw Error('蒙版不完整。');
  const stride=1+w*channels,raw=inflateSync(Buffer.concat(chunks),{maxOutputLength:stride*h});
  if(raw.length!==stride*h)throw Error('蒙版数据不完整。');
  let open=false,closed=false;
  for(let row=0;row<raw.length;row+=stride){
    const filter=raw[row];
    if(filter>4)throw Error('无效的 PNG 滤波方式。');
    for(let j=row+channels;j<row+stride;j+=channels){
      const a=j>row+channels?raw[j-channels]:0,b=row?raw[j-stride]:0,c=row&&j>row+channels?raw[j-stride-channels]:0;
      raw[j]+=filter===0?0:filter===1?a:filter===2?b:filter===3?(a+b)>>1:paeth(a,b,c);
      if(raw[j]===0)open=true;
      if(raw[j]===255)closed=true;
    }
  }
  if(!open||!closed)throw Error('请在蒙版中透明标出待改区域，用不透明区域保护人物。');
}

export function editRequest(shot,originals,{support,mask,continuation,base,record}){
  let refs=originals,prompt=shot.prompt,state;
  if(support)prompt+='第 2 张是经允许的同一人同龄补充原照，只补充可见轮廓，不沿用它的表情、服装或光线。';
  if(shot.id==='R3'&&(mask||continuation)){
    if(!record?.cue||!base||base.hash!==record.digest)
      throw Error('缺少匹配的获批 R2 原文件，无法换背景。');
    if(continuation){
      state=record.editState;
      if(typeof state!=='string'||!state.trim())throw Error('获批 R2 未保存连续编辑状态。可明确选择独立重拍，或提供与 R2 一致的背景蒙版。');
    }
    refs=[base,originals[0]];
    prompt='只编辑第 1 张已确认的试片，把人物身后的环境换成一面浅灰旧墙，保留人物原有光向和边缘散发。第 2 张是最初的本人原照，仅用于核对长相，不把原照的笑容和背景带回来。第 1 张中的人物区域保持原样，头部位置、视线、嘴唇、发丝、衣领和画面边界都不变。不要重新摆姿或演一遍。保持第 1 张已经出现的反应，'+record.cue+'。';
  }
  if(mask){
    checkMask(refs[0],mask);
    prompt+='仅处理蒙版透明的背景部分，复核人物边缘。';
  }
  return {prompt,refs,mask,state};
}
