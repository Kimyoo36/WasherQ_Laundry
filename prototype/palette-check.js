// WCAG contrast + CVD simulation checks for the Smart Laundry System palette
function h2r(h){h=h.replace('#','');return [parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)];}
function lin(c){c/=255;return c<=0.04045?c/12.92:Math.pow((c+0.055)/1.055,2.4);}
function lum(h){const[r,g,b]=h2r(h).map(lin);return 0.2126*r+0.7152*g+0.0722*b;}
function cr(f,b){const L1=lum(f),L2=lum(b);return +(((Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05)).toFixed(2));}
function row(label,f,b,min){const r=cr(f,b);console.log((r>=min?'PASS':'FAIL')+` ${r}  (need ${min})  ${label}  ${f} on ${b}`);}

function rgb2lab(h){const[r,g,b]=h2r(h).map(lin);
 const X=0.4124*r+0.3576*g+0.1805*b,Y=0.2126*r+0.7152*g+0.0722*b,Z=0.0193*r+0.1192*g+0.9505*b;
 const f=t=>t>0.008856?Math.cbrt(t):7.787*t+16/116;
 const fx=f(X/0.95047),fy=f(Y/1),fz=f(Z/1.08883);
 return [116*fy-16,500*(fx-fy),200*(fy-fz)];}
function de(a,b){const A=rgb2lab(a),B=rgb2lab(b);return Math.round(Math.hypot(A[0]-B[0],A[1]-B[1],A[2]-B[2]));}
function cvd(hex,M){const[r,g,b]=h2r(hex).map(lin);
 const R=M[0][0]*r+M[0][1]*g+M[0][2]*b,G=M[1][0]*r+M[1][1]*g+M[1][2]*b,B=M[2][0]*r+M[2][1]*g+M[2][2]*b;
 const out=[R,G,B].map(c=>{c=Math.min(1,Math.max(0,c));const v=c<=0.0031308?12.92*c:1.055*Math.pow(c,1/2.4)-0.055;return Math.round(v*255);});
 return '#'+out.map(n=>n.toString(16).padStart(2,'0')).join('');}
const DEU=[[0.367322,0.860646,-0.227968],[0.280085,0.672506,0.047413],[-0.011820,0.050276,0.961535]];
const PRO=[[0.152286,1.052583,-0.204868],[0.114503,0.786281,0.099216],[-0.003882,-0.048116,1.051998]];

const BLUE={50:'#EAF4FB',100:'#D5E8F6',200:'#AED3EC',300:'#7FB6DF',400:'#4D96CF',500:'#2178BC',600:'#1660A8',700:'#124E88',800:'#0F3D6B',900:'#0B2E4F'};
const N={white:'#FFFFFF',page:'#F6F9FC',border:'#DCE4EC',divider:'#EBF0F5',disBg:'#E7EDF3',
 tp:'#1B2836',ts:'#46566A',tm:'#5D6B7E'};
const ST={
 available:{solid:'#1B9450',text:'#0B5F31',bg:'#E4F5EB'},
 reserved:{solid:'#7451CE',text:'#4B2E9E',bg:'#EFEAFB'},
 inuse:{solid:'#2178BC',text:'#11497C',bg:'#E3F0FA'},
 finished:{solid:'#C07F00',text:'#85530A',bg:'#FCF1D4'},
 ooo:{solid:'#D64550',text:'#A32430',bg:'#FBE7E8'},
 unknown:{solid:'#6E7E8F',text:'#47566A',bg:'#EEF2F6'},
};

console.log('=== TEXT ON WHITE / PAGE ===');
row('text-primary',N.tp,N.white,4.5); row('text-primary',N.tp,N.page,4.5);
row('text-secondary',N.ts,N.white,4.5); row('text-secondary',N.ts,N.page,4.5);
row('text-muted',N.tm,N.white,4.5); row('text-muted',N.tm,N.page,4.5);
for(const p of ['#74818F','#6E7C8B','#6A7887']) row('placeholder '+p,p,N.white,4.5);
row('disabled-text',  '#8A98A8',N.disBg,0); console.log('   disabled (exempt): '+cr('#8A98A8',N.disBg)+' on disabled bg, '+cr('#8A98A8',N.white)+' on white');
row('link blue-600 on white',BLUE[600],N.white,4.5);
row('link blue-600 on page',BLUE[600],N.page,4.5);
row('outline-btn text blue-700',BLUE[700],N.white,4.5);
row('outline-btn hover text blue-700 on blue-50',BLUE[700],BLUE[50],4.5);
row('focus ring blue-500 vs white (UI)',BLUE[500],N.white,3);
row('focus ring blue-500 vs page (UI)',BLUE[500],N.page,3);
row('border blue-500 vs white (UI)',BLUE[500],N.white,3);

console.log('=== PRIMARY BUTTON ===');
row('white on blue-600',N.white,BLUE[600],4.5);
row('white on blue-700 (hover)',N.white,BLUE[700],4.5);
row('white on blue-800 (pressed)',N.white,BLUE[800],4.5);

console.log('=== STATUS ===');
for(const[k,v]of Object.entries(ST)){
 row(k+' text on tint',v.text,v.bg,4.5);
 row(k+' solid icon on white (UI)',v.solid,N.white,3);
 row(k+' solid icon on tint (UI)',v.solid,v.bg,3);
}

console.log('=== FEEDBACK ===');
row('success text on tint',ST.available.text,ST.available.bg,4.5);
row('warning text on tint','#85530A','#FCF3D8',4.5);
row('error text on tint',ST.ooo.text,ST.ooo.bg,4.5);
row('info text on tint',BLUE[800],BLUE[50],4.5);
row('gold voucher text on tint','#8A6410','#FAF2DA',4.5);
row('gold solid on white (UI)','#C9971D',N.white,3);
row('gold solid on tint (UI)','#C9971D','#FAF2DA',3);
row('white on error solid (badge)',N.white,ST.ooo.solid,4.5);
row('white on success solid (toast)',N.white,ST.available.solid,4.5);
row('white on info solid',N.white,BLUE[600],4.5);

console.log('=== DARK MODE CORE ===');
row('dark text on dark card','#E8EEF5','#14202D',4.5);
row('dark text on dark page','#E8EEF5','#0D1520',4.5);
row('dark secondary on card','#B0BCC9','#14202D',4.5);
row('dark primary text blue-300 on dark card','#AED3EC','#14202D',4.5);
row('dark btn: dark text on blue-400',  '#0B2E4F',BLUE[400],4.5);
row('dark: white on blue-500',N.white,BLUE[500],4.5);
row('dark available text on dark tint','#7BD9A0','#14291E',4.5);
row('dark finished text on dark tint','#E5C36A','#2E2410',4.5);
row('dark error text on dark tint','#F1999E','#2E1A1C',4.5);

console.log('=== CVD: status solids pairwise dE76 (normal / protan / deuter) ===');
const keys=Object.keys(ST);
for(let i=0;i<keys.length;i++)for(let j=i+1;j<keys.length;j++){
 const a=ST[keys[i]].solid,b=ST[keys[j]].solid;
 const pa=cvd(a,PRO),pb=cvd(b,PRO),da=cvd(a,DEU),db=cvd(b,DEU);
 console.log(`${keys[i]} vs ${keys[j]}:  ${de(a,b)} / P ${de(pa,pb)} / D ${de(da,db)}   (P: ${pa} ${pb}, D: ${da} ${db})`);
}
console.log('--- brand blue-500 vs available green: normal '+de(BLUE[500],ST.available.solid)+', P '+de(cvd(BLUE[500],PRO),cvd(ST.available.solid,PRO))+', D '+de(cvd(BLUE[500],DEU),cvd(ST.available.solid,DEU)));
console.log('--- in-use blue vs reserved purple: normal '+de(ST.inuse.solid,ST.reserved.solid)+', P '+de(cvd(ST.inuse.solid,PRO),cvd(ST.reserved.solid,PRO))+', D '+de(cvd(ST.inuse.solid,DEU),cvd(ST.reserved.solid,DEU)));
console.log('--- luminance of status solids: '+keys.map(k=>k+' '+lum(ST[k].solid).toFixed(3)).join(', '));
console.log('--- tint luminance: '+keys.map(k=>k+' '+lum(ST[k].bg).toFixed(3)).join(', '));

console.log('=== sequential blue scale (heat map) ===');
for(const s of [50,100,200,300,400,500,600,700,800,900]) console.log(s+' '+BLUE[s]+' lum '+lum(BLUE[s]).toFixed(3));
console.log('=== categorical on white (marks ~3:1 ideal) ===');
for(const c of ['#2178BC','#12A5A0','#E6A11A','#7451CE','#64748B','#D95F69']) console.log(c+' on white '+cr(c,N.white));
