// Original SVG scene illustrations (HOMLYO design proposal). Deterministic:
// the same (kind, mood, seed) always draws the same picture. Used ONLY as
// labelled illustrations - never presented as a photo of a real listing.
/* eslint-disable */
function rng(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const PAL={
  dusk:{sky:["#1c1546","#5e2c6c","#ec8a5c"],sun:"#ffd49a",far:"#2b1f52",mid:"#1b1438",ground:"#130e26",lit:"#ffcf7a",wall:"#2a2148",glass:"#ffb867"},
  night:{sky:["#060a1c","#111b44","#2d2a68"],sun:"#f3e8c0",far:"#141a3b",mid:"#0e1331",ground:"#080b1a",lit:"#ffd27f",wall:"#1a2040",glass:"#ffc97a"},
  golden:{sky:["#e9945a","#f4c787","#fbecd6"],sun:"#fff3d1",far:"#c78a62",mid:"#7d523a",ground:"#4c3324",lit:"#fff0c4",wall:"#e8d9c3",glass:"#ffd99a"},
  day:{sky:["#5f9bd1","#a6cbe7","#eef3f1"],sun:"#ffffff",far:"#a3b6c7",mid:"#6d8496",ground:"#5d724d",lit:"#e7f1ff",wall:"#f3eee5",glass:"#9cc3e2"}
};
let uid=0;
export function scene(kind,mood,seed){
  const p=PAL[mood]||PAL.dusk,r=rng(seed*997+13),id="s"+(++uid),W=1200,H=800;
  let s=`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg"><defs>
  <linearGradient id="${id}k" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.sky[0]}"/><stop offset=".55" stop-color="${p.sky[1]}"/><stop offset="1" stop-color="${p.sky[2]}"/></linearGradient>
  <radialGradient id="${id}g"><stop offset="0" stop-color="${p.sun}" stop-opacity=".95"/><stop offset=".25" stop-color="${p.sun}" stop-opacity=".35"/><stop offset="1" stop-color="${p.sun}" stop-opacity="0"/></radialGradient>
  <linearGradient id="${id}w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.glass}"/><stop offset="1" stop-color="${p.lit}" stop-opacity=".75"/></linearGradient>
  <radialGradient id="${id}v" cx=".5" cy=".45" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></radialGradient>
  <filter id="${id}n"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="${seed}"/><feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .07 0"/></filter>
  <filter id="${id}b"><feGaussianBlur stdDeviation="6"/></filter></defs>`;
  if(kind==="interior"){
    s+=`<rect width="${W}" height="${H}" fill="${mood==="dusk"||mood==="night"?"#2a2238":"#efe5d6"}"/>
    <rect x="140" y="90" width="760" height="470" rx="6" fill="url(#${id}k)"/>`;
    for(let i=0;i<9;i++){const w=40+r()*70,h=60+r()*180,x=150+i*85+r()*20;s+=`<rect x="${x}" y="${560-h}" width="${w}" height="${h}" fill="${p.far}" opacity=".7"/>`}
    s+=`<circle cx="700" cy="230" r="160" fill="url(#${id}g)"/>
    <path d="M140 90h760v470H140z M520 90v470 M140 330h760" fill="none" stroke="${mood==="day"||mood==="golden"?"#cbb89c":"#140f22"}" stroke-width="14"/>
    <rect x="0" y="560" width="${W}" height="240" fill="${mood==="day"||mood==="golden"?"#b98f65":"#1a1424"}"/>
    <rect x="0" y="560" width="${W}" height="240" fill="#fff" opacity=".05"/>
    <rect x="230" y="500" width="520" height="130" rx="34" fill="${mood==="day"||mood==="golden"?"#5b4a3c":"#3b3150"}"/>
    <rect x="250" y="440" width="480" height="90" rx="30" fill="${mood==="day"||mood==="golden"?"#6f5c4b":"#4a3f63"}"/>
    <rect x="300" y="660" width="380" height="18" rx="9" fill="#000" opacity=".18"/>
    <rect x="960" y="250" width="8" height="380" fill="#2a2030"/><ellipse cx="964" cy="250" rx="70" ry="30" fill="${p.lit}"/><circle cx="964" cy="300" r="140" fill="url(#${id}g)" opacity=".55"/>
    <path d="M1060 620c0-90 20-160 40-210m-40 210c-10-80-40-140-70-170m70 170c20-70 60-110 90-130" stroke="#3e6b44" stroke-width="12" fill="none" stroke-linecap="round"/>
    <rect x="1030" y="600" width="70" height="80" rx="8" fill="#8a6a4a"/>`;
  } else {
    const sx=200+r()*800, sy=kind==="plot"?330:220+r()*120;
    s+=`<rect width="${W}" height="${H}" fill="url(#${id}k)"/><circle cx="${sx}" cy="${sy}" r="260" fill="url(#${id}g)"/><circle cx="${sx}" cy="${sy}" r="36" fill="${p.sun}" opacity="${mood==="day"?.0:.85}"/>`;
    if(mood==="night"){for(let i=0;i<70;i++)s+=`<circle cx="${r()*W}" cy="${r()*380}" r="${r()*1.6+.3}" fill="#fff" opacity="${r()*.8}"/>`}
    // far skyline
    const base=kind==="plot"?520:590;
    if(kind!=="plot"){for(let x=-20;x<W;){const w=40+r()*90,h=50+r()*(kind==="towers"||kind==="office"?260:140);s+=`<rect x="${x}" y="${base-h}" width="${w}" height="${h+10}" fill="${p.far}" opacity=".75"/>`;x+=w+r()*14}}
    if(kind==="villa"){
      s+=`<rect x="0" y="${base}" width="${W}" height="${H-base}" fill="${p.ground}"/>
      <rect x="230" y="360" width="700" height="240" fill="${p.wall}"/>
      <rect x="200" y="348" width="760" height="18" fill="${mood==="golden"||mood==="day"?"#3b2f2a":"#0b0818"}"/>
      <rect x="380" y="230" width="470" height="128" fill="${p.wall}"/>
      <rect x="350" y="218" width="540" height="16" fill="${mood==="golden"||mood==="day"?"#3b2f2a":"#0b0818"}"/>
      <rect x="400" y="248" width="240" height="96" fill="url(#${id}w)"/><rect x="660" y="248" width="170" height="96" fill="url(#${id}w)" opacity=".85"/>
      <rect x="260" y="390" width="330" height="190" fill="url(#${id}w)"/><rect x="610" y="390" width="140" height="190" fill="url(#${id}w)" opacity=".7"/><rect x="770" y="420" width="140" height="160" fill="${mood==="golden"||mood==="day"?"#5a4636":"#151027"}"/>
      <path d="M260 485h330M425 390v190M400 296h430" stroke="${mood==="golden"||mood==="day"?"#5a4636":"#140f22"}" stroke-width="5"/>
      <rect x="120" y="612" width="960" height="70" fill="${mood==="day"?"#5fb1d6":"#2b6f8f"}" opacity=".9"/>
      <rect x="260" y="616" width="330" height="40" fill="${p.lit}" opacity=".35" filter="url(#${id}b)"/>
      <rect x="0" y="682" width="${W}" height="${H-682}" fill="${p.ground}"/>`;
      for(const px of [110,1060,1140]){s+=`<path d="M${px} 690 q10 -150 0 -300" stroke="#2b2016" stroke-width="12" fill="none"/>`;for(let k=0;k<7;k++){const a=k/7*Math.PI*2;s+=`<ellipse cx="${px+Math.cos(a)*55}" cy="${392+Math.sin(a)*22}" rx="70" ry="14" transform="rotate(${a*57} ${px+Math.cos(a)*55} ${392+Math.sin(a)*22})" fill="${mood==="day"?"#2f5a35":"#0e1a14"}"/>`}}
    } else if(kind==="towers"||kind==="project"){
      s+=`<rect x="0" y="${base}" width="${W}" height="${H-base}" fill="${p.ground}"/>`;
      const T=kind==="project"?[[380,180,260,true],[700,260,200,false]]:[[170,210,190,false],[430,120,230,false],[720,190,200,false],[960,270,170,false]];
      for(const [x,top,w,crane] of T){
        s+=`<rect x="${x}" y="${top}" width="${w}" height="${base-top}" fill="${p.mid}"/><rect x="${x}" y="${top}" width="${w*.08}" height="${base-top}" fill="#fff" opacity=".06"/>`;
        const rows=Math.floor((base-top-30)/30),cols=Math.floor(w/34);
        for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){
          const on=r()<(mood==="day"?.15:.55), unbuilt=kind==="project"&&crane&&i<4;
          if(unbuilt){s+=`<rect x="${x+12+j*34}" y="${top+16+i*30}" width="22" height="16" fill="none" stroke="${p.far}" stroke-width="2"/>`;continue}
          s+=`<rect x="${x+12+j*34}" y="${top+16+i*30}" width="22" height="16" fill="${on?p.lit:(mood==="day"?"#8fb2cf":"#20264a")}" opacity="${on?.9:.8}"/>`}
        if(crane){s+=`<path d="M${x+w*.7} ${top} V${top-170} M${x-140} ${top-150} H${x+w+120} M${x+w*.7} ${top-170} L${x-140} ${top-150} M${x+w*.7} ${top-170} L${x+w+120} ${top-150} M${x+w+60} ${top-150} V${top-40}" stroke="${mood==="day"?"#c58a1d":"#f2c46b"}" stroke-width="6" fill="none"/>`}
      }
      s+=`<rect x="0" y="${base+20}" width="${W}" height="6" fill="${p.lit}" opacity=".25"/>`;
      for(let i=0;i<14;i++){const tx=r()*W;s+=`<circle cx="${tx}" cy="${base+8}" r="${26+r()*20}" fill="${mood==="day"?"#3d6b3a":"#0c1410"}"/>`}
    } else if(kind==="office"){
      s+=`<rect x="0" y="${base}" width="${W}" height="${H-base}" fill="${p.ground}"/>
      <path d="M430 ${base} V140 L640 90 V${base}Z" fill="${p.mid}"/><path d="M640 90 L820 150 V${base} H640Z" fill="${p.wall}" opacity=".9"/>`;
      for(let i=0;i<18;i++)s+=`<path d="M${446+i*11} ${base} V${136-i*2.6}" stroke="${p.lit}" stroke-width="2" opacity="${.15+r()*.5}"/>`;
      for(let j=0;j<26;j++)s+=`<rect x="652" y="${165+j*16}" width="156" height="6" fill="${p.lit}" opacity="${r()<.6?.7:.15}"/>`;
      s+=`<rect x="380" y="${base-30}" width="500" height="30" fill="#000" opacity=".35"/>`;
    } else if(kind==="gated"){
      s+=`<rect x="0" y="${base}" width="${W}" height="${H-base}" fill="${p.ground}"/>`;
      for(let i=0;i<5;i++){const x=60+i*230,h=150+r()*40;s+=`<rect x="${x}" y="${base-h}" width="190" height="${h}" fill="${p.wall}"/><path d="M${x-14} ${base-h} L${x+95} ${base-h-80} L${x+204} ${base-h}Z" fill="${mood==="golden"||mood==="day"?"#8b4a32":"#251a3d"}"/><rect x="${x+24}" y="${base-h+34}" width="56" height="48" fill="url(#${id}w)"/><rect x="${x+110}" y="${base-h+34}" width="56" height="48" fill="url(#${id}w)" opacity=".8"/><rect x="${x+76}" y="${base-70}" width="40" height="70" fill="${mood==="golden"||mood==="day"?"#4b3426":"#120d22"}"/>`}
      s+=`<path d="M380 ${H} V630 Q600 540 820 630 V${H}" fill="none" stroke="${mood==="golden"||mood==="day"?"#e8dccb":"#cfc3e8"}" stroke-width="22"/><rect x="0" y="${base+40}" width="${W}" height="30" fill="#000" opacity=".2"/>`;
      for(let i=0;i<10;i++){s+=`<circle cx="${r()*W}" cy="${base+20}" r="${18+r()*16}" fill="${mood==="day"?"#3e7040":"#0e1912"}"/>`}
    } else if(kind==="plot"){
      s+=`<path d="M0 ${base} Q250 ${base-110} 520 ${base-40} T1200 ${base-60} V${H} H0Z" fill="${p.far}" opacity=".8"/>
      <path d="M0 ${base+20} Q400 ${base-50} 800 ${base+10} T1200 ${base} V${H} H0Z" fill="${p.mid}"/>
      <path d="M0 ${base+70} H1200 V${H} H0Z" fill="${mood==="day"?"#7f8f4f":p.ground}"/>`;
      for(let i=0;i<9;i++){const x=-200+i*190;s+=`<path d="M600 ${base+70} L${x} ${H}" stroke="${mood==="day"?"#a7b06a":"#2b2238"}" stroke-width="3" opacity=".7"/>`}
      for(let i=0;i<5;i++){const y=base+90+i*i*18;s+=`<path d="M0 ${y} H1200" stroke="${mood==="day"?"#a7b06a":"#2b2238"}" stroke-width="3" opacity=".6"/>`}
      for(let i=0;i<12;i++){const x=80+i*95;s+=`<rect x="${x}" y="${base+50}" width="6" height="40" fill="${mood==="day"?"#5a4a32":"#1a1426"}"/>`}
      s+=`<path d="M80 ${base+60} H1180" stroke="${mood==="day"?"#5a4a32":"#1a1426"}" stroke-width="3"/>
      <path d="M980 ${base+60} V${base-140}" stroke="#2b2016" stroke-width="14"/><circle cx="980" cy="${base-170}" r="80" fill="${mood==="day"?"#3d6b3a":"#13201a"}"/>`;
    }
  }
  s+=`<rect width="${W}" height="${H}" filter="url(#${id}n)"/><rect width="${W}" height="${H}" fill="url(#${id}v)"/></svg>`;
  return s;
}
