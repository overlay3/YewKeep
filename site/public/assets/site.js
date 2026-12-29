{

const $=(s,r=document)=>r.querySelector(s), NS='http://www.w3.org/2000/svg';
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));


const ease=k=>k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;
if(document.getElementById('map')){
const svg=$('#map'),panel=$('#panel'),legend=$('#legend'),feedtxt=$('#feedtxt'),tip=$('#tip');
/* ---------- sample cemetery ---------- */
const SECS=[{id:'A',x:70,y:56},{id:'B',x:550,y:56},{id:'C',x:70,y:344},{id:'D',x:550,y:344}];
const COLS=16,ROWS=9,GW=18,GH=12,GX=6,GY=10;
const FILL={int:'#AFBBB8',rts:'#3F5F7A',av:'#7F9B4E',unk:'url(#hatch)',wip:'#A43A30'};
const EVF={ver:'#0B3A2C',pro:'#7F9B4E',unr:'#FFFFFF'};
const ST={int:'Interred',rts:'Rights held',av:'Available',unk:'Occupancy unknown',wip:'Work in progress'};
const EV={ver:['Verified','Drone orthomosaic, Oct 14 2026, 2.1 cm per pixel','About 5 cm','Approved by the records custodian, Nov 18'],pro:['Provisional','1923 plat, sheet 3, georeferenced to the aerial','About 0.6 m','Waiting for a ground check'],unr:['Unresolved','Ledger 2, p. 42, row 7; no marker visible','Not located','On the exception list for the custodian']};
const FN=['Ruth','Walter','Harold','Edna','Frank','Marion','Lloyd','Irene','Clarence','Doris','Arthur','Hazel','Leonard','Mildred','Earl','Vera','Raymond','Lois','Chester','Opal','George','Alice','Henry','Bernice','Floyd','June','Howard','Mae','Ernest','Viola'];
const LN=['Novak','Kowalski','Hartman','Brennan','Okafor','Schultz','Delgado','Fenwick','Marsh','Albright','Reyes','Whitcomb','Haas','Bauer','Dykstra','Pruitt','Ostrowski','Vance','Kerr','Moreau','Tanaka','Becker','Holm','Crane','Lindqvist'];
let sd=19;const rnd=()=>(sd=sd*16807%2147483647)/2147483647,pick=a=>a[Math.floor(rnd()*a.length)];
const graves=[],byId={};
SECS.forEach(s=>{for(let r=0;r<ROWS;r++)for(let c=0;c<COLS;c++){
  const p=rnd();let st=p<.5?'int':p<.67?'rts':p<.86?'av':'unk';
  if(s.id==='D'&&st==='av'&&rnd()<.45)st='unk';
  const q=rnd(),ev=st==='unk'?'unr':s.id<'C'?(q<.95?'ver':'unr'):s.id==='C'?(q<.86?'pro':'unr'):(q<.68?'pro':'unr');
  const id=s.id+'-'+String(r+1).padStart(2,'0')+'-'+String(c+1).padStart(2,'0'),last=pick(LN);
  const g={id,sec:s.id,r,c,x:s.x+21+c*(GW+GX),y:s.y+40+r*(GH+GY),st,ev,levels:rnd()<.3?2:1,people:[],holder:''};
  if(st==='int'){const b=1872+Math.floor(rnd()*95);g.people.push({n:pick(FN)+' '+last,b,d:Math.min(b+38+Math.floor(rnd()*52),2025)});g.holder=pick(FN)+' '+last;}
  if(st==='rts')g.holder=pick(FN)+' '+last;
  graves.push(g);byId[id]=g;
}});
const T=byId['B-07-11'];Object.assign(T,{st:'int',ev:'ver',levels:2,people:[{n:'Ruth A. Ellison',b:1938,d:2011}],holder:'Margaret Ellison'});
graves.forEach(g=>g.o={st:g.st,holder:g.holder,people:g.people.slice()});

/* ---------- draw ---------- */
const el=(t,a,p=svg)=>{const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);p.appendChild(e);return e};
svg.innerHTML='<defs><pattern id="mow" width="36" height="36" patternUnits="userSpaceOnUse" patternTransform="rotate(-22)"><rect width="18" height="36" fill="#D5E2C9"/><rect x="18" width="18" height="36" fill="#CCDBBE"/></pattern><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#F1F2EC"/><rect width="2" height="5" fill="#AAB1A7"/></pattern><radialGradient id="tree" cx=".4" cy=".35"><stop offset="0" stop-color="#6E8A5C"/><stop offset="1" stop-color="#34502F"/></radialGradient><radialGradient id="fall" cx=".4" cy=".35"><stop offset="0" stop-color="#D8B66A"/><stop offset="1" stop-color="#9A7B3A"/></radialGradient></defs>';
el('rect',{width:1040,height:640,fill:'url(#mow)'});
const lane={fill:'none',stroke:'#E9EFEC','stroke-width':16,'stroke-linecap':'round','stroke-linejoin':'round'};
el('rect',Object.assign({x:40,y:30,width:960,height:580,rx:46},lane));el('path',Object.assign({d:'M520 30V610M40 320H1000'},lane));
SECS.forEach(s=>{el('rect',{x:s.x,y:s.y,width:420,height:240,rx:12,fill:'#FBFDFB'});el('text',{x:s.x+21,y:s.y+28,class:'slbl'}).textContent='Section '+s.id});
[[12,140,0],[8,300,1],[16,480,0],[1030,120,1],[1032,290,0],[1026,470,0],[290,6,1],[770,4,0],[200,636,0],[860,638,1],[1034,620,1]].forEach(([x,y,f],i)=>{el('ellipse',{cx:x+7,cy:y+8,rx:30,ry:26,fill:'#1E2E1B',opacity:.16});el('circle',{cx:x,cy:y,r:23-(i%3)*3,fill:f?'url(#fall)':'url(#tree)',opacity:.92})});
el('rect',{x:4,y:548,width:30,height:22,rx:3,fill:'#7B6F5E'});el('text',{x:44,y:540,class:'tiny'}).textContent='Shed';
el('rect',{x:498,y:614,width:44,height:6,rx:2,fill:'#8C8576'});el('text',{x:548,y:632,class:'tiny'}).textContent='Main gate';
const G=el('g',{});
graves.forEach(g=>{g.el=el('rect',{x:g.x,y:g.y,width:GW,height:GH,rx:2.5,'data-id':g.id,class:'gr',style:'animation-delay:'+('ABCD'.indexOf(g.sec)*.12+g.r*.04+g.c*.008).toFixed(3)+'s'},G)});
const route=el('polyline',{fill:'none',stroke:'#A43A30','stroke-width':4,'stroke-linecap':'round','stroke-linejoin':'round',opacity:0,'stroke-dasharray':'1 9'});
const walk=el('path',{fill:'none',stroke:'#A43A30','stroke-width':2,'stroke-dasharray':'4 4',opacity:0});
const pulse=el('circle',{r:16,class:'pulse'}),ring=el('circle',{r:16,class:'ring',opacity:0});
const truck=el('g',{opacity:0});el('rect',{x:-11,y:-8,width:22,height:16,rx:4,fill:'#A43A30',stroke:'#fff','stroke-width':2.5},truck);el('rect',{x:3,y:-5,width:5,height:10,rx:1,fill:'#fff',opacity:.85},truck);
setTimeout(()=>graves.forEach(g=>{g.el.classList.remove('gr');g.el.style.transition='fill .35s,fill-opacity .35s'}),reduce?0:2600);

/* ---------- state ---------- */
let mode='find',sel=null,req='new',nChk=0,trail=[],sold=0,vb=[0,0,1040,640],raf;

function tweenVB(to,ms=750){cancelAnimationFrame(raf);const fr=vb.slice(),t0=performance.now();ms=reduce?1:ms;const st=t=>{const k=Math.min(1,(t-t0)/ms);vb=fr.map((v,i)=>v+(to[i]-v)*ease(k));svg.setAttribute('viewBox',vb.join(' '));if(k<1)raf=requestAnimationFrame(st)};raf=requestAnimationFrame(st)}
function flyTo(g,w=440){const h=w*640/1040;tweenVB([Math.max(0,Math.min(1040-w,g.x+GW/2-w/2)),Math.max(0,Math.min(640-h,g.y+GH/2-h/2)),w,h])}
const home=()=>tweenVB([0,0,1040,640]);
function mark(g){if(!g){ring.setAttribute('opacity',0);pulse.classList.remove('on');return}const cx=g.x+GW/2,cy=g.y+GH/2;[ring,pulse].forEach(e=>{e.setAttribute('cx',cx);e.setAttribute('cy',cy)});ring.setAttribute('opacity',1);pulse.classList.remove('on');void pulse.getBBox();pulse.classList.add('on')}
function log(msg,who){feedtxt.style.opacity=0;setTimeout(()=>{feedtxt.textContent=who?who+' '+msg:msg;feedtxt.style.opacity=1},reduce?0:180);if(who)trail.push({who,msg})}
function paint(){graves.forEach(g=>{const e=g.el,unr=mode==='ev'&&g.ev==='unr';e.setAttribute('fill',mode==='ev'?EVF[g.ev]:g.wip?FILL.wip:FILL[g.st]);e.setAttribute('stroke',unr?'#9A3A10':'none');e.setAttribute('stroke-width',unr?1.5:0);e.setAttribute('stroke-dasharray',unr?'3 2':'none');e.setAttribute('fill-opacity',mode==='sell'&&g.st!=='av'?.3:1);e.classList.toggle('glow',mode==='sell'&&g.st==='av')})}
function setLegend(){const L=mode==='ev'?[['#0B3A2C','Verified'],['#7F9B4E','Provisional'],['#fff','Unresolved','1.5px dashed #9A3A10']]:[[FILL.int,'Interred'],[FILL.rts,'Rights held'],[FILL.av,'Available'],['repeating-linear-gradient(45deg,#AAB1A7 0 2px,#F1F2EC 2px 5px)','Unknown'],[FILL.wip,'Work in progress']];legend.innerHTML=L.map(([c,t,b])=>`<span><i style="background:${c};${b?'border:'+b:''}"></i>${t}</span>`).join('')}

/* ---------- panels ---------- */
function recHTML(g){const e=EV[g.ev],cap=g.st==='unk'?'Unknown, on hold':g.people.length+' of '+g.levels+' used';return `<div class="rec"><div class="rec-h"><b>${esc(g.people[0]?g.people.map(p=>p.n).join(' and '):'Space '+g.id)}</b><span class="chip c-${g.wip?'wip':g.st}">${ST[g.wip?'wip':g.st]}</span></div><dl><dt>Space</dt><dd>${g.id}, Section ${g.sec}</dd><dt>Rights holder</dt><dd>${esc(g.holder||'None on record')}</dd><dt>Capacity</dt><dd>${cap}</dd>${g.people.length?`<dt>Interments</dt><dd>${g.people.map(p=>esc(p.n)+', '+p.b+' to '+p.d).join('<br>')}</dd>`:''}<dt>Located by</dt><dd>${e[0]}: ${e[1]}</dd></dl></div>`}
function pFind(){panel.innerHTML='<h3>Find a grave</h3><label class="lbl" for="q">Name, family or space number</label><input id="q" class="inp" autocomplete="off" placeholder="Try Ellison, Novak or B-07-11"><div id="res" class="res"></div><div id="rec"></div>';$('#q').addEventListener('input',e=>search(e.target.value));search('');if(sel)$('#rec').innerHTML=recHTML(sel)}
function search(v){v=v.trim().toLowerCase();const named=graves.filter(g=>g.people.length);const list=v.length<2?[T,named[60],named[131],named[202]]:graves.filter(g=>g.id.toLowerCase().includes(v)||g.people.some(p=>p.n.toLowerCase().includes(v))||g.holder.toLowerCase().includes(v)).slice(0,6);
  $('#res').innerHTML=(v.length<2?'<span class="lbl">Recent searches at the office</span>':'')+(list.length?list.map(g=>`<button class="hit${sel===g?' on':''}" data-id="${g.id}" type="button"><b>${esc(g.people[0]?g.people[g.people.length-1].n:'Space '+g.id)}</b><span>${g.id}</span></button>`).join(''):'<p class="empty">No match in the sample register. Try a family name like Novak.</p>')}
const CHK=['B-07-11 found, occupancy known','Margaret Ellison, the rights holder, authorized it','Level 2 of 2 is free','Burial permit 2026-0418 is attached','Crew and mini excavator are free Sat at 11:00'];
const RS={new:'New',checking:'Checking',checked:'Ready to approve',sent:'Crew driving',onsite:'Crew on site',closed:'Crew closed the job',posted:'Posted'};
function pReq(){const b={new:'<button class="btn pri" data-a="verify" type="button">Verify the grave</button>',checking:'<button class="btn pri" disabled type="button">Checking the register</button>',checked:'<button class="btn pri" data-a="approve" type="button">Approve and send to the crew</button>',sent:'<button class="btn pri" disabled type="button">Crew driving to B-07-11</button>',onsite:'<button class="btn pri" data-a="close" type="button">Play the crew: close the job</button>',closed:'<button class="btn pri" data-a="post" type="button">Post the interment</button>',posted:'<button class="btn line" data-a="again" type="button">Run it again</button>'}[req];
  const h={new:'Funeral homes file requests from their own free account.',checking:'',checked:'Approving creates work order WO-1042 on the crew\'s phone.',sent:'Watch the map: the crew heads out from the shed.',onsite:'The grave is opened. After the service the crew closes the ticket.',closed:'The clerk checks the crew\'s notes before the record changes.',posted:'Register, map and audit trail now agree.'}[req];
  panel.innerHTML=`<h3>Burial requests</h3><div class="req"><div class="req-h"><b>Hartwell Funeral Home</b><span>${RS[req]}</span></div><span>Opening at <b>B-07-11</b>, Sat Dec 12 at 11:00. Family tent on the lane side.</span></div>${req==='posted'?recHTML(T):`<ul class="checks">${CHK.map((c,i)=>`<li class="${i<nChk?'ok':''}">${c}</li>`).join('')}</ul>`}<div class="act">${b}</div><p class="hint">${h}</p>${req==='posted'?'<ul class="trail">'+trail.map(t=>`<li><span>${esc(t.who)}</span> ${esc(t.msg)}</li>`).join('')+'</ul>':''}`}
function pSell(g){const av=graves.filter(x=>x.st==='av');const by=['A','B','C','D'].map(s=>[s,av.filter(x=>x.sec===s).length]);const mx=Math.max(...by.map(x=>x[1]));
  let top=`<h3>Sell a space</h3><p>${av.length} spaces are available. Unknown spaces stay off sale until they're resolved.</p><div class="bars">${by.map(([s,n])=>`<div class="bar"><span>Section ${s}</span><i style="width:${n/mx*100}%"></i><b>${n}</b></div>`).join('')}</div>`;
  if(g&&g.st==='av')top+=`<div class="rec"><div class="rec-h"><b>Reserve ${g.id}</b><span class="chip c-av">Available</span></div><label class="lbl" for="buyer">Rights holder</label><input id="buyer" class="inp" value="Daniel Okafor"><span>Adult grave, single depth: <b>$1,200</b> sample price</span><div class="act"><button class="btn pri" data-a="deed" type="button">Take payment and issue deed</button></div></div>`;
  else if(g&&g.sold)top+=`<div class="rec"><div class="rec-h"><b>Deed ${g.deed} issued</b><span class="chip c-rts">Rights held</span></div><span>${g.id} now belongs to ${esc(g.holder)}. The deed, receipt and register entry were created together.</span></div>`;
  else top+=`<p class="hint">${g?'That space isn\'t for sale. ':''}Click a glowing green space on the map to sell it.</p>`;panel.innerHTML=top}
function pEv(g){const n=k=>graves.filter(x=>x.ev===k).length,mx=graves.length;
  panel.innerHTML=`<h3>Map evidence</h3><p>Every location records how it was found. Nothing is guessed.</p><div class="bars"><div class="bar"><span>Verified</span><i style="width:${n('ver')/mx*100}%;background:#0B3A2C"></i><b>${n('ver')}</b></div><div class="bar"><span>Provisional</span><i style="width:${n('pro')/mx*100}%"></i><b>${n('pro')}</b></div><div class="bar"><span>Unresolved</span><i style="width:${n('unr')/mx*100}%;background:#A43A30"></i><b>${n('unr')}</b></div></div>`+(g?`<div class="rec"><div class="rec-h"><b>Space ${g.id}</b><span class="chip ${g.ev==='ver'?'c-rts':g.ev==='pro'?'c-av':'c-wip'}">${EV[g.ev][0]}</span></div><dl><dt>Source</dt><dd>${EV[g.ev][1]}</dd><dt>Accuracy</dt><dd>${EV[g.ev][2]}</dd><dt>Review</dt><dd>${EV[g.ev][3]}</dd></dl></div>`:'<p class="hint">Click any space to see its source, accuracy and who approved it.</p>')}
function render(g){({find:pFind,req:pReq,sell:()=>pSell(g),ev:()=>pEv(g)})[mode]()}

/* ---------- crew drive ---------- */
function drive(g,cb){const gx=g.x+GW/2,gy=g.y+GH/2,stop=[gx,g.y<320?311:329],pts=[[34,559],[40,559],[40,580],[70,610],[520,610],[520,320],[gx,320],stop];
  route.setAttribute('points',pts.map(p=>p.join(',')).join(' '));route.setAttribute('opacity',.8);truck.setAttribute('opacity',1);
  const seg=[];let L=0;for(let i=1;i<pts.length;i++){const d=Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]);seg.push([pts[i-1],pts[i],L,d]);L+=d}
  const ms=reduce?1:3000,t0=performance.now();const st=t=>{const k=Math.min(1,(t-t0)/ms),dist=ease(k)*L,s=seg.find(s=>dist<=s[2]+s[3])||seg[seg.length-1],f=s[3]?(dist-s[2])/s[3]:1;truck.setAttribute('transform',`translate(${s[0][0]+(s[1][0]-s[0][0])*f} ${s[0][1]+(s[1][1]-s[0][1])*f})`);if(k<1)requestAnimationFrame(st);else{walk.setAttribute('d',`M${stop[0]} ${stop[1]}L${gx} ${gy}`);walk.setAttribute('opacity',1);cb()}};requestAnimationFrame(st)}

/* ---------- actions ---------- */
panel.addEventListener('click',e=>{const h=e.target.closest('.hit');if(h){select(byId[h.dataset.id]);return}const a=e.target.closest('[data-a]');if(!a)return;const k=a.dataset.a;
  if(k==='verify'){req='checking';nChk=0;pReq();const iv=setInterval(()=>{nChk++;if(nChk>=5){clearInterval(iv);req='checked';log('All five checks passed for B-07-11.','Yewkeep:')}pReq()},reduce?10:420)}
  if(k==='approve'){req='sent';T.wip=true;paint();home();mark(null);log('Approved. WO-1042 sent to the crew for Sat Dec 12.','Clerk J. Moreno:');pReq();drive(T,()=>{req='onsite';mark(T);flyTo(T,420);log('Arrived at B-07-11 and opened the grave.','Crew D. Ruiz:');pReq()})}
  if(k==='close'){req='closed';truck.setAttribute('opacity',0);route.setAttribute('opacity',0);walk.setAttribute('opacity',0);log('Closed WO-1042 at 1:52 PM, no issues.','Crew D. Ruiz:');pReq()}
  if(k==='post'){req='posted';T.wip=false;T.people=[T.o.people[0],{n:'Walter J. Ellison',b:1936,d:2026}];paint();$('#badge').hidden=true;log('Posted Walter J. Ellison to B-07-11. Register, map and audit trail updated.','Clerk J. Moreno:');pReq()}
  if(k==='again')resetAll('req');
  if(k==='deed'){const v=($('#buyer').value||'').trim()||'Daniel Okafor';sold++;Object.assign(sel,{st:'rts',holder:v,sold:true,deed:'2026-'+(113+sold)});paint();log(`Deed ${sel.deed} issued to ${v} for ${sel.id}. Payment recorded.`);pSell(sel)}});
function select(g){sel=g;mark(g);if(mode!=='req')flyTo(g);if(mode==='find'){$('#rec').innerHTML=recHTML(g);[...panel.querySelectorAll('.hit')].forEach(b=>b.classList.toggle('on',b.dataset.id===g.id));log(`Opened ${g.id}${g.people[0]?', '+g.people[0].n:''}.`)}else if(mode!=='req')render(g)}
svg.addEventListener('click',e=>{const r=e.target.closest('[data-id]');if(r)select(byId[r.dataset.id]);else if(mode!=='req'){sel=null;mark(null);home();render()}});
svg.addEventListener('pointermove',e=>{const r=e.target.closest('[data-id]');if(!r){tip.style.opacity=0;return}const g=byId[r.dataset.id],b=svg.parentNode.getBoundingClientRect();tip.textContent=g.id+'  '+(mode==='ev'?EV[g.ev][0]:ST[g.wip?'wip':g.st]);tip.style.left=e.clientX-b.left+'px';tip.style.top=e.clientY-b.top+'px';tip.style.opacity=1});
svg.addEventListener('pointerleave',()=>tip.style.opacity=0);
function setMode(m){mode=m;document.querySelectorAll('.tabs button').forEach(b=>b.setAttribute('aria-selected',b.dataset.mode===m));paint();setLegend();
  if(m==='req'){sel=T;mark(T);if(req!=='sent')flyTo(T,560);log('One new request from Hartwell Funeral Home.')}else{if(sel&&!(m==='sell'&&sel.st!=='av'&&!sel.sold)){mark(sel)}else{sel=null;mark(null);home()}}
  render(m==='find'?null:sel);if(m==='sell')log('Available spaces are glowing. Click one to sell it.');if(m==='ev')log('Colored by how each location was confirmed.')}
document.querySelector('.tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b)setMode(b.dataset.mode)});
function resetAll(m){graves.forEach(g=>{Object.assign(g,{st:g.o.st,holder:g.o.holder,people:g.o.people.slice(),wip:false,sold:false})});req='new';nChk=0;trail=[];sold=0;sel=null;[truck,route,walk].forEach(x=>x.setAttribute('opacity',0));$('#badge').hidden=false;setMode(m||'find');log('Back to the start. Sample data reset.')}
$('#reset').addEventListener('click',()=>resetAll(mode));
setMode(document.querySelector('.console').dataset.mode||'find');


}
if($('#tix')){
const TK=[['Open B-07-11 by 10:00','Hartwell service at 11:00. Concrete vault, level 2.'],['Set foundation C-02-14','Pour Tuesday. 36 x 14 in. from Lakeside Monument.'],['Level marker A-05-03','Family request. Leaning toward the lane.']];let tki=0;
function tix(){const box=$('#tix');box.innerHTML=tki<TK.length?TK.slice(tki).map((t,i)=>`<div class="tk"><b>${t[0]}</b><small>${t[1]}</small>${i?'':'<button type="button">Close job</button>'}</div>`).join(''):'<div class="tk" style="text-align:center"><b>All of today\'s jobs are closed</b><small>The office already has the updates.</small><button type="button" data-r>Start the day again</button></div>'}
$('#tix').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.hasAttribute('data-r')){tki=0;tix();return}const s=$('#stamp');s.classList.remove('on');void s.offsetWidth;s.classList.add('on');b.closest('.tk').classList.add('gone');setTimeout(()=>{tki++;tix()},reduce?0:420)});tix();

}
if($('#cut')){
$('#cut').addEventListener('input',e=>$('#cmp').style.setProperty('--cut',e.target.value+'%'));

}
if($('#fly')){
const fp=$('.fpath'),dr=$('#drone');function flyDrone(){const L=fp.getTotalLength(),t0=performance.now(),ms=reduce?1:4500;dr.setAttribute('opacity',1);const st=t=>{const k=Math.min(1,(t-t0)/ms),p=fp.getPointAtLength(ease(k)*L);dr.setAttribute('cx',p.x);dr.setAttribute('cy',p.y);if(k<1)requestAnimationFrame(st)};requestAnimationFrame(st)}
const flyObs=new IntersectionObserver(es=>es.forEach(x=>{if(x.isIntersecting){x.target.classList.add('go');flyDrone();flyObs.disconnect()}}),{threshold:.45});flyObs.observe($('#fly'));

}
if($('#cc')){
const money=n=>'$'+Math.round(n).toLocaleString('en-US'),GBP=1.33,st={v:58,N:6,C:1,R:true};
const spacesAt=v=>{const n=200*Math.pow(250,v/100);return n<1000?Math.round(n/50)*50:n<10000?Math.round(n/250)*250:Math.round(n/1000)*1000};
const VENDORS=[
 {k:'yk',n:'Yewkeep',f:(S,N,C,R)=>{const free=S<=1000&&C===1;return{v:free?0:C===1?468:948,why:(free?'Free plan, every feature':C===1?'$39 a month, billed yearly':'$79 a month for up to five cemeteries')+'. Unlimited logins'+(R?', records loaded for you, free':'')}}},
 {k:'cb',n:'CemeteryBase',f:(S,N,C,R)=>N>5?{v:null,why:'Every plan stops at 5 staff accounts'}:{v:899*C+(R?499*C:0),why:'$899 a year'+(C>1?' per cemetery':'')+(R?', plus $499 to import your records':'')}},
 {k:'ct',n:'CEMETERRA',f:(S,N,C,R)=>{const you=R?'. You load your own records':'';if(C===1&&S<=500&&N<=2)return{v:0,why:'Free plan, 500 plots and 2 logins at most'+you};if(C===1&&N<=5)return{v:588,why:'$49 a month with no yearly discount, 5 logins at most'+you};return{v:1188+Math.max(0,C-2)*600,why:(N>5?'More than 5 logins forces Pro, ':'Pro, ')+'$99 a month'+(C>2?', plus $50 a month per extra cemetery':'')+you}}},
 {k:'cm',n:'Cemify',f:(S,N,C,R)=>{const best=[[799,3,1e4,1,'Preservation'],[1299,5,15e3,3,'Management'],[1899,8,3e4,5,'Partner']].map(([p,u,pl,c,nm])=>({c:p+Math.max(0,N-u)*100+Math.ceil(Math.max(0,S-pl)/1000)*10+Math.max(0,C-c)*100,nm,u})).sort((a,b)=>a.c-b.c)[0];return{v:best.c,why:best.nm+' plan'+(N>best.u?`, ${N-best.u} extra logins at $100 each`:'')+(R?', records import quoted on top':'')}}},
 {k:'pb',n:'PlotBox',f:(S,N,C,R)=>({v:Math.round((12*(150+50*(N-1))+4500*C)*GBP),why:`£150 a month for the office, £50 a month per other login, £4,500 setup${R?', record migration billed by the day':''}`})},
];
const bars=$('#ccBars');bars.innerHTML=VENDORS.map(x=>`<div class="ccb${x.k==='yk'?' us':''}" data-k="${x.k}"><div class="row"><b>${x.n}</b><span class="amt"></span></div><div class="track"><i></i></div><small></small></div>`).join('');
function chart(){const svg=$('#ccChart'),W=640,H=240,P={l:52,r:96,t:12,b:30},S=spacesAt(st.v),xs=[...Array(25)].map((_,i)=>i+1);
 const all=VENDORS.map(x=>({k:x.k,n:x.n,d:xs.map(n=>({v:(n-1)/24*100,y:x.f(S,n,st.C,st.R).v}))})),series=all.filter(s=>s.k!=='pb'),pb=all.find(s=>s.k==='pb').d.map(p=>p.y);
 $('#ccOff').textContent=`PlotBox is off the top of this chart: ${money(pb[0])} a year with one login, ${money(pb[24])} with 25.`;
 const max=Math.max(1,...series.flatMap(s=>s.d.map(p=>p.y||0)))*1.08,X=v=>P.l+v/100*(W-P.l-P.r),Y=y=>H-P.b-(y/max)*(H-P.t-P.b);
 const ticks=[0,.25,.5,.75,1].map(f=>Math.round(max*f/1000)*1000);
 let g=ticks.map(t=>`<line x1="${P.l}" x2="${W-P.r}" y1="${Y(t)}" y2="${Y(t)}" class="gl"/><text x="${P.l-8}" y="${Y(t)+4}" class="ax" text-anchor="end">${t>=1000?'$'+t/1000+'k':'$'+t}</text>`).join('');
 g+=[1,5,10,15,20,25].map(n=>`<text x="${X((n-1)/24*100)}" y="${H-8}" class="ax" text-anchor="middle">${n}${n===25?' logins':''}</text>`).join('');
 const lab=[];series.slice().reverse().forEach(s=>{const seg=[];let path='';s.d.forEach((p,i)=>{if(p.y==null){path+=' ';return}path+=(path.trim()&&s.d[i-1]?.y!=null?'L':'M')+X(p.v).toFixed(1)+' '+Y(p.y).toFixed(1)});g+=`<path d="${path}" class="ln ln-${s.k}"/>`;const last=[...s.d].reverse().find(p=>p.y!=null);if(last)lab.push({k:s.k,n:s.k==='cb'?'CemeteryBase, 5 max':s.n,y:Y(last.y)})});
 lab.sort((a,b)=>a.y-b.y);for(let i=lab.length-2;i>=0;i--)if(lab[i+1].y-lab[i].y<15)lab[i].y=lab[i+1].y-15;lab.forEach((l,i,a)=>{if(i&&l.y-a[i-1].y<15)l.y=a[i-1].y+15;g+=`<text x="${W-P.r+8}" y="${l.y+4}" class="lb lb-${l.k}">${l.n}</text>`});
 const mx=X((st.N-1)/24*100);g+=`<line x1="${mx}" x2="${mx}" y1="${P.t}" y2="${H-P.b}" class="mk"/><circle cx="${mx}" cy="${Y(VENDORS[0].f(S,st.N,st.C,st.R).v)}" r="5" class="dot"/>`;
 svg.innerHTML=g}
function cc(){const S=spacesAt(st.v);$('#ccS').textContent=S.toLocaleString('en-US');$('#ccN').textContent=st.N;$('#ccC').textContent=st.C;
 const r=VENDORS.map(x=>({...x,...x.f(S,st.N,st.C,st.R)})),max=Math.max(1,...r.map(x=>x.v||0));
 const order=r.slice().sort((a,b)=>(a.v??1e9)-(b.v??1e9));order.forEach((x,i)=>{const el=bars.querySelector(`[data-k="${x.k}"]`);el.style.order=i;el.querySelector('.amt').textContent=x.v==null?'Not offered':money(x.v);el.querySelector('i').style.width=x.v==null?'100%':Math.max(1.5,x.v/max*100)+'%';el.classList.toggle('na',x.v==null);el.querySelector('small').textContent=x.why});
 const yk=r[0].v,others=r.slice(1).filter(x=>x.v!=null),next=others.sort((a,b)=>a.v-b.v)[0],avg=others.reduce((a,b)=>a+b.v,0)/others.length;
 $('#ccWin').innerHTML=yk===0?`Yewkeep is <b>free</b> for a cemetery your size, with every feature and unlimited logins.`:next.v<=yk?`Yewkeep: <b>${money(yk)}</b> in year one.`:`Yewkeep: <b>${money(yk)}</b> in year one. The next cheapest, ${next.n}, costs <b>${money(next.v)}</b>. You keep <b class="save">${money(next.v-yk)}</b>${yk>0&&avg/yk>=2?`, and pay ${Math.round(avg/yk)}× less than the average.`:'.'}`;
 chart()}
$('#ccSv').addEventListener('input',e=>{st.v=+e.target.value;cc()});$('#ccNv').addEventListener('input',e=>{st.N=+e.target.value;cc()});
$('#ccR').addEventListener('change',e=>{st.R=e.target.checked;cc()});
$('#ccCm').onclick=()=>{st.C=Math.max(1,st.C-1);cc()};$('#ccCp').onclick=()=>{st.C=Math.min(5,st.C+1);cc()};cc();
}
if($('.bill')){
document.querySelector('.bill').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const m=b.dataset.b==='m';document.querySelectorAll('.bill button').forEach(x=>x.setAttribute('aria-pressed',x===b));document.querySelectorAll('.plans [data-y][data-m]').forEach(p=>p.textContent=m?p.dataset.m:p.dataset.y)});
}

/* ---------- mapping estimator ---------- */
if($('#estOut')){const st={acres:12,spaces:4000,format:'ledger',drone:true,link:true,photos:false};const money=n=>'$'+Math.round(n).toLocaleString('en-US'),r50=n=>Math.round(n/50)*50;
 function est(){const rate={spreadsheet:0,ledger:.5,cards:.55},aer=st.drone?750+Math.max(0,st.acres-5)*60:0,lnk=st.link?st.spaces*.35:0,rec=st.spaces*rate[st.format],ph=st.photos?Math.round(st.spaces*.75)*.4:0,tot=aer+lnk+rec+ph,sp=st.spaces.toLocaleString('en-US');
  $('#acresV').textContent=st.acres+(st.acres===1?' acre':' acres');$('#spacesV').textContent=sp+' spaces';
  const L=[];if(st.drone)L.push(['Drone flight and aerial map, '+st.acres+' acres',money(aer)]);if(st.link)L.push(['Plat digitizing, '+sp+' spaces',money(lnk)]);L.push([st.format==='spreadsheet'?'Spreadsheet import':'Record transcription, '+sp+' records',rec?money(rec):'Free']);if(st.photos)L.push(['Marker photos, about '+Math.round(st.spaces*.75).toLocaleString('en-US'),money(ph)]);
  const pkg=st.spaces<=1000&&st.drone&&st.link&&st.format!=='spreadsheet'&&!st.photos;$('#estRange').textContent=pkg?'$899 flat':tot?money(r50(tot*.9))+' to '+money(r50(tot*1.12)):'Free';$('#estLines').innerHTML=L.map(l=>`<div class="row"><span>${l[0]}</span><b>${l[1]}</b></div>`).join('');$('#estNote').textContent=st.drone?'Drone rates include travel within Southern Michigan. Sites over 5 acres add $60 an acre.':'No site visit needed for this scope.'}
 $('#acres').addEventListener('input',e=>{st.acres=+e.target.value;est()});$('#spaces').addEventListener('input',e=>{st.spaces=+e.target.value;est()});
 document.querySelectorAll('[data-fmt]').forEach(b=>b.addEventListener('click',()=>{st.format=b.dataset.fmt;document.querySelectorAll('[data-fmt]').forEach(x=>x.setAttribute('aria-pressed',x===b));est()}));
 document.querySelectorAll('[data-x]').forEach(b=>b.addEventListener('click',()=>{const k=b.dataset.x;st[k]=!st[k];b.setAttribute('aria-pressed',st[k]);est()}));est()}

/* ---------- signup ---------- */
if($('#signup')){const f=$('#signup'),plan=new URLSearchParams(location.search).get('plan');if(plan&&f.plan)f.plan.value=plan;
 f.addEventListener('submit',e=>{e.preventDefault();if(!f.reportValidity())return;$('#suDone').hidden=false;f.hidden=true;$('#suName').textContent=f.cemetery.value.trim()||'your cemetery';$('#suDone').focus()})}

/* ---------- burial cost estimate ---------- */
if($('#bcOut')){const sel=$('#bcCem'),res=$('#bcRes'),typ=$('#bcType');function bc(){const o=sel.options[sel.selectedIndex].dataset,r=res.value==='r',full=typ.value==='full';const sp=+(r?o.sr:o.sn)||0,op=+(full?(r?o.or:o.on):(r?o.cr:o.cn))||0;const money=n=>n?'$'+n.toLocaleString('en-US'):'not listed';
 $('#bcOut').innerHTML=`<div class="row"><span>${full?'Grave space':'Grave space, cremation burial'}</span><b>${money(sp)}</b></div><div class="row"><span>Opening and closing, weekday</span><b>${money(op)}</b></div><div class="row tot"><span>Cemetery charges</span><b>${sp&&op?'$'+(sp+op).toLocaleString('en-US'):'Ask the cemetery'}</b></div>`}[sel,res,typ].forEach(x=>x.addEventListener('input',bc));bc()}
}

// Header menus close when you click away or press Escape.
(() => {
  const open = () => document.querySelectorAll('.nav-d[open], .menu[open]');
  document.addEventListener('click', (e) => open().forEach((d) => { if (!d.contains(e.target)) d.open = false; }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') open().forEach((d) => { d.open = false; d.querySelector('summary').focus(); }); });
})();

// Analytics. Event names follow GA4's recommended names where one exists.
(() => {
  // GA4 (gtag) only loads on the live site. Parameters use GA4's built-in names (link_text, link_url, link_id,
  // method, percent_scrolled) so they show up in reports without any setup in GA4.
  const track = (event, p = {}) => { if (window.gtag) window.gtag('event', event, p); };
  window.ykTrack = track;
  const where = (el) => { const s = el.closest('header, footer, section, nav, .plan, .menu'); if (!s) return 'page'; if (s.matches('.plan')) return 'plan card'; if (s.matches('header, nav, .menu')) return 'header'; if (s.matches('footer')) return 'footer'; if (s.matches('.hero, .ph')) return 'hero'; if (s.matches('.cta')) return 'closing cta'; return s.querySelector('h2')?.textContent.trim().slice(0, 50) || 'section'; };
  const once = new Set(), first = (k, fn) => { if (!once.has(k)) { once.add(k); fn(); } };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a, button'); if (!a) return;
    const href = a.getAttribute('href') || '', text = a.textContent.trim().replace(/\s+/g, ' ').slice(0, 60);
    const L = { link_text: text, link_url: a.href || href, link_id: where(a) };
    if (/#signup/.test(href)) track('sign_up_start', { ...L, plan: (href.match(/plan=(\w+)/) || [])[1] || 'none' });
    else if (/#login/.test(href)) track('login_click', L);
    else if (href.startsWith('mailto:')) track('email_click', L);
    else if (href.startsWith('tel:')) track('phone_click', L);
    else if (/\/compare\//.test(href) && where(a) !== 'footer') track('compare_click', L);
    else if (/\/pricing\/?$|pricing\.html$/.test(href) && where(a) !== 'header') track('pricing_click', L);
    if (a.dataset.dl) {
      const D = { ...L, file_extension: a.dataset.dl.split('-')[0], file_name: (a.getAttribute('href') || '').split('/').pop() };
      track('template_download', D);
      // Who downloaded it, as its own event name so GA4 reports it with no setup. Never mixed with office_demo_start (walk.js).
      if (a.dataset.aud) track(a.dataset.aud === 'office' ? 'office_form_download' : 'family_form_download', D);
    }
    if (a.matches('.bill button')) track('billing_toggle', { interval: a.dataset.b === 'm' ? 'month' : 'year' });
    if (a.matches('.tabs [data-mode]')) track('demo_tab', { tab: a.dataset.mode, tab_text: text });
    if (a.closest('.console') && a.matches('[data-a], .btn, button.pri')) first('demo_action:' + (a.dataset.a || text), () => track('demo_action', { action: a.dataset.a || text }));
    if (a.matches('#tix button')) first('tix', () => track('demo_action', { action: 'work order ticket' }));
  }, true);
  let lastInput = 0; ['pointerdown', 'keydown'].forEach((t) => addEventListener(t, () => { lastInput = Date.now(); }, true));
  document.addEventListener('toggle', (e) => {
    const d = e.target; if (!(d instanceof HTMLDetailsElement) || !d.open || Date.now() - lastInput > 1500) return;
    if (d.matches('.menu, .nav-d')) track('menu_open', { link_text: d.querySelector('summary').textContent.trim() }); else track('faq_open', { question: d.querySelector('summary')?.textContent.trim().slice(0, 100) });
  }, true);
  let calcT; const calc = document.getElementById('cc');
  if (calc) calc.addEventListener('input', () => { clearTimeout(calcT); calcT = setTimeout(() => first('calc', () => track('calculator_use', { calculator: 'first year cost', spaces: document.getElementById('ccS')?.textContent, logins: document.getElementById('ccN')?.textContent, cemeteries: document.getElementById('ccC')?.textContent })), 1500); });
  const est = document.getElementById('estOut');
  if (est) document.addEventListener('input', (e) => { if (e.target.closest('#acres, #spaces, form, .est')) { clearTimeout(calcT); calcT = setTimeout(() => first('est', () => track('calculator_use', { calculator: 'mapping estimate', estimate: document.getElementById('estRange')?.textContent })), 1500); } });
  // How far people read the long pages (GA4's own scroll event only fires at 90%).
  const marks = [25, 50, 75]; let hit = 0;
  addEventListener('scroll', () => { const pct = ((scrollY + innerHeight) / document.documentElement.scrollHeight) * 100; while (hit < marks.length && pct >= marks[hit]) track('read_depth', { percent_scrolled: marks[hit++] }); }, { passive: true });
})();
