// Rebuild matching SVG and PNG PWA icons without external dependencies.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const root = path.resolve(__dirname, '..');
const designs = require('./pwa-icon-designs.json');
const rgb = hex => hex.match(/\w\w/g).map(v => parseInt(v, 16));
const segmentDistance = (x,y,a,b) => {const dx=b[0]-a[0],dy=b[1]-a[1];const t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy)));return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy);};
const contains = (s,x,y) => {
 if(s.type==='circle') return Math.abs(Math.hypot(x-s.x,y-s.y)-s.r)<=s.width/2;
 if(s.type==='rect') {const cx=Math.max(s.x+16,Math.min(s.x+s.w-16,x)),cy=Math.max(s.y+16,Math.min(s.y+s.h-16,y));return Math.hypot(x-cx,y-cy)<=16;}
 return s.points.slice(1).some((b,i)=>segmentDistance(x,y,s.points[i],b)<=s.width/2);
};
const crcTable=Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
const chunk=(type,data)=>{const t=Buffer.from(type);let crc=0xffffffff;for(const byte of Buffer.concat([t,data]))crc=crcTable[(crc^byte)&255]^(crc>>>8);const buf=Buffer.alloc(data.length+12);buf.writeUInt32BE(data.length);t.copy(buf,4);data.copy(buf,8);buf.writeUInt32BE((crc^0xffffffff)>>>0,buf.length-4);return buf;};
function png(design,size){
 const bg=rgb(design.color),soft=rgb(design.soft);const shapes=design.shapes.map(s=>({...s,color:rgb(s.stroke||'#FFFFFF')}));const data=Buffer.alloc(size*(size*3+1));
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const color=[0,0,0];
  for(const oy of [.25,.75])for(const ox of [.25,.75]){
   const px=(x+ox)*512/size,py=(y+oy)*512/size;let c=Math.hypot(px-256,py-256)<206?soft:bg;
   for(const shape of shapes)if(contains(shape,px,py))c=shape.color;
   for(let i=0;i<3;i++)color[i]+=c[i]/4;
  }
  const offset=y*(size*3+1)+1+x*3;for(let i=0;i<3;i++)data[offset+i]=Math.round(color[i]);
 }
 const header=Buffer.alloc(13);header.writeUInt32BE(size);header.writeUInt32BE(size,4);header[8]=8;header[9]=2;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(data)),chunk('IEND',Buffer.alloc(0))]);
}
for(const design of designs){
 const dir=path.join(root,design.dir,'public');let svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="'+design.color+'"/><circle cx="256" cy="256" r="206" fill="'+design.soft+'"/>';
 for(const s of design.shapes){if(s.type==='circle')svg+='<circle cx="'+s.x+'" cy="'+s.y+'" r="'+s.r+'" fill="none" stroke="'+s.stroke+'" stroke-width="'+s.width+'"/>';else if(s.type==='rect')svg+='<rect x="'+s.x+'" y="'+s.y+'" width="'+s.w+'" height="'+s.h+'" rx="16" fill="white"/>';else svg+='<polyline points="'+s.points.map(p=>p.join(',')).join(' ')+'" fill="none" stroke="white" stroke-width="'+s.width+'" stroke-linecap="round" stroke-linejoin="round"/>';}
 fs.writeFileSync(path.join(dir,'app-icon.svg'),svg+'</svg>');
 for(const size of [180,192,512]) {const buffer=png(design,size);fs.writeFileSync(path.join(dir,size===180?'apple-touch-icon.png':'pwa-'+size+'.png'),buffer);fs.writeFileSync(path.join(dir,'app-icon-'+size+'.png'),buffer);}
 console.log(design.dir+': generated desktop icons');
}
