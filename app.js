const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const API=(window.API_BASE||'').replace(/\/$/,'');
const j=async u=>{const r=await fetch(API+u),d=await r.json();if(!r.ok)throw Error(d.error||r.status);return d};
const store=(k,v)=>{try{if(v===undefined)return JSON.parse(localStorage.getItem(k));localStorage.setItem(k,JSON.stringify(v))}catch{}};
const eta=s=>s==null?'—':s<60?'< 1 min':Math.round(s/60)+' min';
const dly=s=>s==null?['—','']:(m=>[(s>=0?'+':'−')+m+' min',s>=120?'bad':s<=-120?'warn':'ok'])(Math.round(Math.abs(s)/60));
const norm=s=>String(parseInt(s,10)),pad=n=>String(n).padStart(2,'0');
const fg=c=>{const n=parseInt(String(c).slice(1),16);return((n>>16)*299+(n>>8&255)*587+(n&255)*114)/1000>150?'#14181c':'#fff'};
const cname=n=>String(n||'').replace(/^\[[^\]]*\]\s*/,'');
const sh=l=>l.short||l.id,OPN={hf:'Horários do Funchal',cam:'CAM',rod:'Rodoeste'},OPC={hf:'#FBB900',cam:'#E4572E',rod:'#0E7C86'};
const hm=m=>pad(Math.floor(m/60)%24)+':'+pad(m%60);
const root=document.documentElement,darkNow=()=>root.dataset.theme?root.dataset.theme==='dark':matchMedia('(prefers-color-scheme:dark)').matches;
function setTheme(t){root.dataset.theme=t;try{localStorage.setItem('tema',t)}catch{}const m=document.querySelector('meta[name=theme-color]');m&&m.setAttribute('content','#FBB900');baseTheme()}
const desk=matchMedia('(min-width:900px),(orientation:landscape) and (max-height:520px)');

// ---------------------------------------------------------------- mapa
const map=L.map('map',{preferCanvas:true,zoomControl:false,attributionControl:false,minZoom:7,maxZoom:19}).setView([32.66,-16.93],12);
const attr=L.control.attribution({position:'bottomleft',prefix:false}).addTo(map);
attr.addAttribution('© 2026 Autocarros da Madeira em Tempo Real · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · © <a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenMapTiles</a>');
// mapa vetorial (MapLibre + OpenFreeMap); se o navegador não tiver WebGL ou o estilo falhar, volta ao mapa antigo
const STY={light:'https://tiles.openfreemap.org/styles/liberty',dark:'https://tiles.openfreemap.org/styles/dark'};
let glLayer=null;
function rasterBase(){L.tileLayer(API+'/tiles/{z}/{x}/{y}.png',{tileSize:512,zoomOffset:-1,maxZoom:20}).addTo(map)}
function baseTheme(){try{const g=glLayer&&glLayer.getMaplibreMap();g&&g.setStyle(darkNow()?STY.dark:STY.light,{diff:false})}catch{}}
(function(){let gl=false;try{const c=document.createElement('canvas');gl=!!(window.maplibregl&&L.maplibreGL&&(c.getContext('webgl2')||c.getContext('webgl')))}catch{}
  if(!gl)return rasterBase();
  try{map.createPane('basemap').style.zIndex=200;
    const lay=L.maplibreGL({style:darkNow()?STY.dark:STY.light,pane:'basemap',attributionControl:false,padding:.15}).addTo(map),g=lay.getMaplibreMap();let ok=false;
    const bail=()=>{if(ok||!glLayer)return;try{map.removeLayer(lay)}catch{}glLayer=null;rasterBase()};
    glLayer=lay;g.once('load',()=>{ok=true});g.on('error',e=>{if(!ok&&e&&e.error&&!/tile|sprite|glyph/i.test(String(e.error.message||'')))bail()});setTimeout(bail,10000);
  }catch(e){glLayer=null;rasterBase()}})();
matchMedia('(prefers-color-scheme:dark)').addEventListener&&matchMedia('(prefers-color-scheme:dark)').addEventListener('change',()=>{root.dataset.theme||baseTheme()});
// botões de zoom (+ / −), em todos os dispositivos
{const zi=document.getElementById('zin'),zo=document.getElementById('zout');
 const zs=()=>{const z=map.getZoom();zi.disabled=z>=map.getMaxZoom();zo.disabled=z<=map.getMinZoom()};
 zi.addEventListener('click',()=>map.zoomIn());zo.addEventListener('click',()=>map.zoomOut());
 map.on('zoomend',zs);zs();}
map.createPane('buses').style.zIndex=660; // acima das etiquetas das paragens (650), abaixo dos popups (700)
map.createPane('me').style.zIndex=670;
const G={shapes:L.layerGroup().addTo(map),stops:L.layerGroup().addTo(map),buses:L.layerGroup().addTo(map)};
let lines=[],sel=new Set(store('sel')||['01','02','04']),stopMarks=[],busMarks=new Map(),vehicles=[],fitted=false;
const lineOf=id=>lines.find(l=>l.id===id);
if(window.ResizeObserver)new ResizeObserver(()=>map.invalidateSize()).observe($('#map'));
function toast(t){let d=$('#toast');if(!d){d=document.createElement('div');d.id='toast';d.className='toast';d.setAttribute('role','status');document.body.append(d)}d.textContent=t;d.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>d.hidden=true,4500)}
const pads=()=>({paddingTopLeft:[30,120],paddingBottomRight:[30,(desk.matches?0:curH)+30]});

// ---------------------------------------------------------------- painel de baixo (arrastável)
const sheet=$('#sheet'),shh=$('#shh');let snap=0,curH=150,drag=null;
const snaps=()=>[150,Math.round(innerHeight*.46),Math.round(innerHeight*.86)];
function setSheet(h,anim=true){curH=h;sheet.style.transition=anim?'':'none';sheet.style.height=h+'px';document.documentElement.style.setProperty('--sh',h+'px');document.body.classList.toggle('sfull',snap===2&&!desk.matches)}
function snapTo(i){snap=i;setSheet(snaps()[i])}
function layoutSheet(){if(desk.matches){sheet.style.height='';document.documentElement.style.removeProperty('--sh');document.body.classList.remove('sfull')}else snapTo(Math.min(snap,2));map.invalidateSize()}
shh.addEventListener('pointerdown',e=>{if(desk.matches)return;shh.setPointerCapture(e.pointerId);drag={y:e.clientY,h:curH,s:snap,moved:false}});
shh.addEventListener('pointermove',e=>{if(!drag)return;const dy=drag.y-e.clientY;if(Math.abs(dy)>4)drag.moved=true;if(!drag.moved)return;const s=snaps();setSheet(Math.max(s[0],Math.min(s[2],drag.h+dy)),false)});
const dragEnd=e=>{if(!drag)return;const d=drag;drag=null;const dy=d.y-e.clientY;
  if(!d.moved)return snapTo(d.s===0?1:0);
  const s=snaps();let i=d.s+(dy>45?1:dy<-45?-1:0);if(Math.abs(dy)>=45&&Math.abs(dy)<140)i=Math.max(0,Math.min(2,i));else{i=0;s.forEach((v,k)=>Math.abs(v-curH)<Math.abs(s[i]-curH)&&(i=k))}
  snapTo(Math.max(0,Math.min(2,i)))};
shh.addEventListener('pointerup',dragEnd);shh.addEventListener('pointercancel',dragEnd);
desk.addEventListener('change',layoutSheet);addEventListener('resize',layoutSheet);addEventListener('orientationchange',()=>setTimeout(layoutSheet,250));

// ---------------------------------------------------------------- localização + bússola
const secure=window.isSecureContext||['localhost','127.0.0.1'].includes(location.hostname);
const locBtn=$('#locbtn');
let myPos=null,me,acc,watchId=null,fitAfter=false,compassOn=false,hdg=null,hq=0;
const dist=v=>myPos?myPos.distanceTo([v.lat,v.lon]):Infinity,fd=d=>d<1000?Math.round(d/10)*10+' m':(d/1000).toFixed(1)+' km';
const setLoc=s=>{locBtn.dataset.s=s;locBtn.setAttribute('aria-label',s==='on'?'Centrar na minha localização':'Mostrar a minha localização')};
const meIcon=()=>L.divIcon({className:'',iconSize:[44,44],iconAnchor:[22,22],html:'<div class="me nohead"><div class="rot"><svg viewBox="0 0 44 44" width="44" height="44"><path d="M22 0.5 L30.5 13.5 L22 9.5 L13.5 13.5 Z" fill="#1a73e8" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg></div><i class="dot"></i></div>'});

function locate(){
  if(!navigator.geolocation)return help('unsupported');
  if(!secure)return help('https');
  enableCompass(); // no iOS tem de ser chamado dentro do toque do utilizador
  if(myPos)return centerMe();
  if(locBtn.dataset.s==='wait')return;
  setLoc('wait');
  navigator.geolocation.getCurrentPosition(onPos,onErr,{enableHighAccuracy:false,timeout:20000,maximumAge:120000}); // 1ª posição rápida (rede/Wi-Fi)
  if(watchId==null)watchId=navigator.geolocation.watchPosition(onPos,onErr,{enableHighAccuracy:true,maximumAge:3000,timeout:30000}) // depois GPS preciso
}
function stopWatch(){if(watchId!=null)navigator.geolocation.clearWatch(watchId);watchId=null}
function onErr(e){
  if(e.code===1){stopWatch();setLoc('denied');return help('denied',e)}
  if(myPos)return;
  if(e.code===2)return help('unavailable',e);
  toast('A procurar sinal… tenta num local aberto.')}
function onPos(p){const c=p.coords,ll=L.latLng(c.latitude,c.longitude),first=!myPos;myPos=ll;
  acc?acc.setLatLng(ll).setRadius(c.accuracy):acc=L.circle(ll,{radius:c.accuracy,weight:1,color:'#1a73e8',fillOpacity:.08,interactive:false}).addTo(map);
  me?me.setLatLng(ll):me=L.marker(ll,{icon:meIcon(),pane:'me',interactive:false,keyboard:false}).addTo(map);
  if(!compassOn&&c.heading!=null&&!isNaN(c.heading)&&c.speed>1)setHead(c.heading); // sem bússola: usa o sentido do movimento
  if(first){setLoc('on');fitted=true;toast('Localização ativada');vehicles.length?centerMe():fitAfter=true;if(vehicles.length)drawBuses(vehicles)}}
function centerMe(){if(!myPos)return;
  const near=vehicles.map(v=>[dist(v),v]).filter(x=>x[0]<1500).sort((a,b)=>a[0]-b[0]).slice(0,3);
  const b=near.length?L.latLngBounds([myPos,...near.map(x=>[x[1].lat,x[1].lon])]):myPos.toBounds(900);
  map.flyToBounds(b,{...pads(),maxZoom:16,duration:.8})} // zoom moderado: vês a zona e os autocarros à volta
locBtn.onclick=locate;

function setHead(h){if(h==null||isNaN(h))return;hdg=hdg==null?h:hdg+(((h-hdg)%360+540)%360-180)*.3;
  if(!hq)hq=requestAnimationFrame(()=>{hq=0;const el=me&&me.getElement(),m=el&&el.querySelector('.me');if(m){m.querySelector('.rot').style.transform='rotate('+hdg+'deg)';m.classList.remove('nohead')}})}
function onOri(e){let h=null;
  if(typeof e.webkitCompassHeading==='number')h=e.webkitCompassHeading; // iOS
  else if((e.absolute||e.type==='deviceorientationabsolute')&&e.alpha!=null){ // Android, compensado da inclinação
    const d=Math.PI/180,x=e.beta*d,y=e.gamma*d,z=e.alpha*d,cY=Math.cos(y),cZ=Math.cos(z),sX=Math.sin(x),sY=Math.sin(y),sZ=Math.sin(z),
      vx=-cZ*sY-sZ*sX*cY,vy=-sZ*sY+cZ*sX*cY;let a=Math.atan(vx/vy);if(vy<0)a+=Math.PI;else if(vx<0)a+=2*Math.PI;h=a/d}
  if(h==null||isNaN(h))return;setHead((h+((screen.orientation&&screen.orientation.angle)||0)+360)%360)}
async function enableCompass(){
  if(compassOn||!window.DeviceOrientationEvent)return;
  try{if(typeof DeviceOrientationEvent.requestPermission==='function'&&await DeviceOrientationEvent.requestPermission()!=='granted')return}catch{return}
  compassOn=true;addEventListener('deviceorientationabsolute',onOri,true);addEventListener('deviceorientation',onOri,true)}

function help(kind,e){
  const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),inapp=/FBAN|FBAV|Instagram|MicroMessenger|TikTok|Snapchat|Line\/|; wv\)|GSA\//.test(navigator.userAgent);
  const tip=inapp?'<div class="tip">Parece que abriste o site dentro de outra app (Instagram, Facebook…). Esses navegadores bloqueiam a localização: abre o endereço no <b>'+(ios?'Safari':'Chrome')+'</b>.</div>':'';
  const T={
   denied:['Localização bloqueada','O browser não tem permissão para saber onde estás.<ol>'+(ios?'<li>Abre <b>Definições › Privacidade e segurança › Serviços de localização</b> e confirma que estão ligados.</li><li>Em <b>Safari (Sites)</b>, escolhe <b>Ao utilizar a app</b>.</li><li>Volta aqui, atualiza a página e toca no botão.</li>':'<li>Toca no <b>cadeado</b> (ou ⋮) ao lado do endereço.</li><li><b>Permissões › Localização › Permitir</b>.</li><li>Atualiza a página e toca no botão.</li>')+'</ol>'+tip],
   unavailable:['Sem posição','Liga a <b>localização (GPS)</b> do telemóvel e tenta outra vez.'+tip],
   https:['Ligação não segura','A localização só funciona em <b>https</b>. Abre o site com o endereço seguro (ou em localhost).'],
   unsupported:['Sem suporte','Este browser não suporta localização.']}[kind];
  $('#dt').textContent=T[0];$('#db').innerHTML=T[1]+(e?'<p class="sub">Detalhe: '+esc(e.message||e.code)+'</p>':'');layer('dlg')}
// se a permissão já foi dada antes, ativa logo; se o utilizador a der nas definições, ativa ao voltar
if(navigator.permissions&&secure)navigator.permissions.query({name:'geolocation'}).then(p=>{const go=()=>p.state==='granted'&&!myPos&&watchId==null&&locate();go();p.onchange=()=>{go();if(p.state==='prompt')setLoc('off')}}).catch(()=>{});

// ---------------------------------------------------------------- linhas escolhidas
function chips(){$('#chips').innerHTML=[...sel].map(id=>{const l=lineOf(id)||{id,color:'#8CC641'};return`<button type="button" class="chip" data-id="${esc(id)}" style="--c:${l.color};--f:${fg(l.color)}" aria-label="Tirar linha ${esc(sh(l))}">${esc(sh(l))} <i>✕</i></button>`}).join('')+'<button type="button" class="chip add" id="addl"><b><svg viewBox=\"0 0 24 24\" width=\"12\" height=\"12\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"3.6\" stroke-linecap=\"round\" aria-hidden=\"true\"><path d=\"M12 4v16M4 12h16\"/></svg></b>Linhas</button>'}
$('#chips').addEventListener('click',e=>{const c=e.target.closest('.chip');if(!c)return;if(c.id==='addl')return openPicker();sel.delete(c.dataset.id);applySel()});
function applySel(){store('sel',[...sel]);fitted=!!myPos;chips();draw();refresh();badge()}
let tmp=new Set(),opf=store('opf')||'all';
function pops(){const have=[...new Set(lines.map(l=>l.op||'hf'))],cnt=o=>lines.filter(l=>(l.op||'hf')===o).length;
  $('#pops').innerHTML=[['all','Todas',null],...have.map(o=>[o,OPN[o]||o,OPC[o]])].map(([o,n,c])=>`<button type="button" data-o="${o}" aria-pressed="${opf===o}">${c?`<i style="--o:${c}"></i>`:''}${esc(n)}${o==='all'?'':` <span class="sub">${cnt(o)}</span>`}</button>`).join('')}
$('#pops').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;opf=b.dataset.o;store('opf',opf);pops();pick()});
function openPicker(){tmp=new Set(sel);$('#pq').value='';if(lines.length&&opf!=='all'&&!lines.some(l=>(l.op||'hf')===opf))opf='all';pops();pick();layer('picker');}
function pick(){const f=$('#pq').value.toLowerCase().trim();
  $('#pgrid').innerHTML=lines.filter(l=>(opf==='all'||(l.op||'hf')===opf)&&(!f||(sh(l)+' '+l.num+' '+l.name).toLowerCase().includes(f))).map(l=>`<button type="button" class="pl${tmp.has(l.id)?' on':''}${l.sched?' sch':''}" data-id="${esc(l.id)}" aria-pressed="${tmp.has(l.id)}" style="--c:${l.color};--f:${fg(l.color)}"><b>${esc(sh(l))}</b><span>${esc(cname(l.name))}${opf==='all'&&l.op&&l.op!=='hf'?`<em>${esc(OPN[l.op]||'')}</em>`:''}</span></button>`).join('')||'<div class="empty">Nenhuma linha encontrada.</div>'}
$('#pq').oninput=pick;
$('#pgrid').addEventListener('click',e=>{const b=e.target.closest('.pl');if(!b)return;const id=b.dataset.id;tmp.has(id)?tmp.delete(id):tmp.add(id);b.classList.toggle('on');b.setAttribute('aria-pressed',tmp.has(id))});
$('#pclear').onclick=()=>{tmp.clear();pick()};
$('#pdone').onclick=()=>{const ch=[...tmp].sort().join()!==[...sel].sort().join();layer(null);if(ch){sel=new Set(tmp);applySel()}};

// ---------------------------------------------------------------- percursos e paragens
async function draw(){const my=draw.n=(draw.n||0)+1,ids=[...sel],color=Object.fromEntries(lines.map(l=>[l.id,l.color]));
  const res=await Promise.all(ids.map(id=>j('/api/line?line='+encodeURIComponent(id)).catch(e=>(status(e.message,1),null))));
  if(my!==draw.n)return;
  routes=[];const bounds=[];ldata={};
  res.forEach((d,k)=>{if(!d)return;ldata[ids[k]]=d;d.patterns.forEach(p=>{if(p.shape.length>1){addRoute(p.shape);bounds.push(...p.shape)}})});
  showRoute();if(bounds.length&&!fitted&&!myPos){map.fitBounds(bounds,{...pads(),maxZoom:15});fitted=true}}
let ldata={},shown='';
const selId=v=>[...sel].find(id=>{const l=lineOf(id);return l&&(sh(l)===v.short||l.id===v.short||norm(l.num)===norm(v.line))});
function clearRoute(){shown='';G.shapes.clearLayers();G.stops.clearLayers();stopMarks=[]}
// desenha só o percurso (e sentido) do autocarro aberto, na cor da linha
function showRoute(){const m=bdKey&&busMarks.get(bdKey),v=m&&m.v,id=v&&selId(v),d=id&&ldata[id];if(!d)return clearRoute();
  const nums=Array.isArray(bdTl)?bdTl.map(s=>String(s[0])):null;
  const score=p=>{let n=p.headsign===v.headsign?1:0;if(nums){const q=p.stops.map(s=>String(s.num));n+=q.filter(x=>nums.includes(x)).length-Math.abs(q.length-nums.length)+(q[0]===nums[0]?50:0)+(q[q.length-1]===nums[nums.length-1]?50:0)}return n};
  const p=[...d.patterns].sort((a,b)=>score(b)-score(a))[0];if(!p)return clearRoute();
  if(shown===p.id&&stopMarks.length)return;clearRoute();shown=p.id;const c=v.color;
  if(p.shape.length>1){L.polyline(p.shape,{color:c,weight:5,opacity:.85,smoothFactor:1.5,lineCap:'round'}).addTo(G.shapes);
    let acc=300;for(let i=1;i<p.shape.length;i++){const a=p.shape[i-1],b=p.shape[i];acc+=map.distance(a,b);if(acc<600)continue;acc=0;
      const deg=Math.atan2(-(b[0]-a[0]),(b[1]-a[1])*Math.cos(a[0]*Math.PI/180))*180/Math.PI;
      L.marker(b,{interactive:false,keyboard:false,icon:L.divIcon({className:'',iconSize:[14,14],html:`<svg viewBox="0 0 14 14" width="14" height="14" style="transform:rotate(${deg}deg)"><path d="M4 2l6 5-6 5" fill="none" stroke="#111" stroke-width="4"/><path d="M4 2l6 5-6 5" fill="none" stroke="#fff" stroke-width="2"/></svg>`})}).addTo(G.shapes)}}
  p.stops.forEach(s=>{const mk=L.circleMarker([s.lat,s.lon],{radius:6,weight:2.5,color:'#111',fillColor:'#fff',fillOpacity:1}).addTo(G.stops);
    mk.s=s;mk.st=!!d.sched;mk.bindPopup('',{maxWidth:Math.min(320,innerWidth-50),autoPanPaddingTopLeft:[20,110],autoPanPaddingBottomRight:[20,desk.matches?20:170]}).on('popupopen',()=>stopPopup(mk));stopMarks.push(mk)});
  labels()}
// etiquetas: só as paragens visíveis e só com zoom alto (mais leve); nos outros casos aparecem ao passar o rato / tocar
function labels(){const z=map.getZoom();
  if(z<12){map.hasLayer(G.stops)&&map.removeLayer(G.stops);return}
  map.hasLayer(G.stops)||G.stops.addTo(map);
  const b=map.getBounds().pad(.1),big=z>=16;let n=0;
  stopMarks.forEach(m=>{const perm=big&&n<100&&b.contains(m.getLatLng()),st=perm?2:1;if(perm)n++;
    if(m._lab===st)return;m._lab=st;
    m.unbindTooltip().bindTooltip(esc(m.s.num)+' · '+esc(m.s.name),{permanent:perm,direction:'right',offset:[6,0],className:'stl'})})}
map.on('moveend',labels);

async function stopPopup(m){const s=m.s,h=`<div class="pop"><h3>${esc(s.num)} · ${esc(s.name)}</h3>`;m.setPopupContent(h+'A carregar…</div>');
  try{const a=(await j('/api/stop?id='+encodeURIComponent(s.id)+(m.st?'&lines='+encodeURIComponent([...sel].join()):''))).slice(0,10);
    m.setPopupContent(h+(a.length?a.map(x=>{const[dt,c]=dly(x.delay);return`<div class="arr"><span class="badge" style="--c:${x.color};--f:${fg(x.color)}">${esc(x.short)}</span><span>${esc(x.headsign)}<br><span class="sub">programado ${esc(x.sched)}${x.live?` · <span class="${c}">${dt}</span>`:x.stat?' · só horário':' · sem GPS'}</span></span><b class="num">${x.live?(x.atStop?'na paragem':eta(x.eta)):esc(x.display)}</b></div>`}).join(''):'Sem passagens previstas nas próximas horas.')+'</div>')}
  catch(e){m.setPopupContent(h+esc(e.message)+'</div>')}}

// ---------------------------------------------------------------- autocarros
const lineAlerts=num=>(A.items||[]).filter(a=>a.status!=='terminado'&&a.lines.length&&a.lines.length<20&&a.lines.some(n=>norm(n)===norm(num)));
function busHtml(v){const[dt,c]=dly(v.delay),pct=v.total?Math.max(0,Math.min(100,(v.idx+1)/v.total*100)):0,fgc=fg(v.color),
  kind=v.depKind==='observada'?'calculada pela passagem observada':v.depKind==='estimada'?'programada + atraso atual':'',al=lineAlerts(v.line)[0];
  if(v.sched)return`<div class="pop" style="--c:${v.color};--f:${fgc}"><div class="ph"><span class="badge">${esc(v.short)}</span><div><b>${esc(v.headsign)}</b><span class="sub">Linha ${esc(v.line)} · <span class="tg s">pelo horário</span></span></div></div>
  <div class="wn sc">Sem GPS neste autocarro: a posição é estimada a partir do horário e pode não ser exata.</div><table>
  <tr><td>Próxima paragem</td><td><b>${esc(v.next.num)} · ${esc(v.next.name)}</b><br><span class="num">${eta(v.next.eta)}</span></td></tr>
  <tr><td>Última paragem</td><td>${v.last?esc(v.last.num)+' · '+esc(v.last.name):'—'}</td></tr>
  <tr><td>Partida (programada)</td><td class="num">${esc((v.depSched||'—').slice(0,5))}</td></tr></table>
  <div class="bar2"><i style="width:${pct}%"></i></div><div class="sub">paragem ${v.idx+1} de ${v.total}</div></div>`;
  return`<div class="pop" style="--c:${v.color};--f:${fgc}"><div class="ph"><span class="badge">${esc(v.short)}</span><div><b>${esc(v.headsign)}</b><span class="sub">Linha ${esc(v.line)} · autocarro ${v.vehicle} · <span class="tg l">ao vivo</span></span></div></div>
  ${al?`<div class="wn">⚠ ${esc(al.title)}</div>`:''}<table>
  <tr><td>Velocidade</td><td class="num">${v.speed==null?'a calcular…':v.speed+' km/h'} <span class="sub">(estimada)</span></td></tr>
  ${v.ref?`<tr><td>Chega a ${esc(v.ref.num)}</td><td class="num"><b>${eta(v.ref.eta)}</b> · prev. ${esc(v.ref.display)}<br><span class="sub">${esc(v.ref.name)}</span></td></tr><tr><td>Hora programada</td><td class="num">${esc(v.ref.sched)}</td></tr>`:''}
  <tr><td>Atraso</td><td class="${c}"><b>${dt}</b></td></tr>
  <tr><td>Saiu (programado)</td><td class="num">${esc(v.depSched||'—')}</td></tr>
  <tr><td>Saiu (real)</td><td class="num">${esc(v.depReal||'—')} <span class="sub">${kind}</span></td></tr>
  <tr><td>Última paragem</td><td>${v.last?esc(v.last.num)+' · '+esc(v.last.name):'—'}</td></tr></table>
  <div class="bar2"><i style="width:${pct}%"></i></div><div class="sub">paragem ${v.idx+1} de ${v.total}</div></div>`}

// movimento suave: a posição é interpolada aqui (e não com CSS), por isso não "foge" ao fazer zoom
let paused=false,lastT=0;
map.on('zoomstart',()=>paused=true);map.on('zoomend',()=>{paused=false;lastT=0});
// os autocarros seguem o desenho do percurso (e não uma linha reta entre duas posições)
let routes=[];
const KX=111320*0.84,KY=111320;
function addRoute(pts){const cum=[0];for(let i=1;i<pts.length;i++)cum.push(cum[i-1]+Math.hypot((pts[i][1]-pts[i-1][1])*KX,(pts[i][0]-pts[i-1][0])*KY));routes.push({pts,cum})}
// ponto mais próximo do percurso (a partir do segmento "from"): distância ao percurso, posição ao longo dele (m) e segmento
function snapRoute(r,lat,lon,from){const P=r.pts;let best=null;
  for(let i=from||0;i<P.length-1;i++){const ax=P[i][1]*KX,ay=P[i][0]*KY,dx=P[i+1][1]*KX-ax,dy=P[i+1][0]*KY-ay,L2=dx*dx+dy*dy,px=lon*KX,py=lat*KY;
    let t=L2?((px-ax)*dx+(py-ay)*dy)/L2:0;t=t<0?0:t>1?1:t;const d=Math.hypot(px-(ax+t*dx),py-(ay+t*dy));
    if(!best||d<best.d)best={d,i,s:r.cum[i]+t*(r.cum[i+1]-r.cum[i])}}
  return best}
function along(r,s){const c=r.cum;let lo=0,hi=c.length-1;while(hi-lo>1){const m=(lo+hi)>>1;c[m]<=s?lo=m:hi=m}
  const L=c[hi]-c[lo],t=L?Math.max(0,Math.min(1,(s-c[lo])/L)):0,a=r.pts[lo],b=r.pts[hi];return[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]}
function glide(m,lat,lon){const p=m.getLatLng(),now=performance.now();
  if(Math.abs(p.lat-lat)+Math.abs(p.lng-lon)<2e-6){m._g=null;m._u=now;return}
  // depois de o separador ter estado em segundo plano, apanha o atraso depressa
  const dur=(m._u&&now-m._u>25000)?2500:9500;m._u=now;
  let g=null;
  for(const r of routes){const a=snapRoute(r,p.lat,p.lng);if(!a||a.d>40)continue;const b=snapRoute(r,lat,lon,a.i);
    if(!b||b.d>40||b.s<=a.s||b.s-a.s>8000)continue;
    if(!g||a.d+b.d<g.sc)g={r,sa:a.s,sb:b.s,sc:a.d+b.d}}
  m._g=g?{r:g.r,sa:g.sa,sb:g.sb,b:[lat,lon],t0:now,dur}:{a:[p.lat,p.lng],b:[lat,lon],t0:now,dur:Math.min(dur,4000)}}
function tick(now){requestAnimationFrame(tick);if(paused||document.hidden||now-lastT<33)return;lastT=now;
  for(const m of busMarks.values()){const g=m._g;if(!g)continue;const k=Math.min(1,(now-g.t0)/g.dur),e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2; // arranque e travagem suaves
    if(k>=1){m.setLatLng(g.b);m._g=null;continue}
    if(g.r){const q=along(g.r,g.sa+(g.sb-g.sa)*e);m.setLatLng(q)}
    else m.setLatLng([g.a[0]+(g.b[0]-g.a[0])*e,g.a[1]+(g.b[1]-g.a[1])*e])}
  if(bdFollow&&bdKey){const m=busMarks.get(bdKey);m&&map.panTo(m.getLatLng(),{animate:false})}}
requestAnimationFrame(tick);

function drawBuses(vs){vehicles=vs;const keep=new Set(),sc=$('#list').scrollTop;
  vs.forEach(v=>{const k=v.vehicle+'|'+v.line;keep.add(k);let m=busMarks.get(k);
    if(!m){m=L.marker([v.lat,v.lon],{icon:L.divIcon({className:'',iconSize:[0,0],html:v.sched?`<div class="bus sched" style="--c:${v.color};--f:${fg(v.color)}"><b>${esc(v.short)}</b><small>horário</small></div>`:`<div class="bus" style="--c:${v.color};--f:${fg(v.color)}"><i class="lv"></i>${esc(v.short)} <small>${v.vehicle}</small></div>`}),pane:'buses',zIndexOffset:1000,keyboard:false}).addTo(G.buses);
      m.on('click',()=>openBd(k));busMarks.set(k,m)}
    else glide(m,v.lat,v.lon);
    m.v=v;if(bdKey===k)bdUpdate()});
  for(const[k,m]of busMarks)if(!keep.has(k)){G.buses.removeLayer(m);busMarks.delete(k)}
  if(bdKey&&!busMarks.has(bdKey)){closeBd();toast('Este autocarro terminou o percurso')}
  const nl=vs.filter(v=>!v.sched).length,ns=vs.length-nl;$('#shc').textContent=vs.length;$('#shs').textContent=vs.length?[nl?nl+' ao vivo':'',ns?ns+' pelo horário':''].filter(Boolean).join(' · '):'';
  const ord=myPos?[...vs].sort((a,b)=>dist(a)-dist(b)):vs;
  $('#list').innerHTML=vs.length?ord.map(v=>{const[dt,c]=dly(v.delay);if(v.sched)return`<div class="card sc" tabindex="0" role="button" data-k="${esc(v.vehicle+'|'+v.line)}" style="--c:${v.color};--f:${fg(v.color)}"><span class="badge">${esc(v.short)}</span><div class="mid"><b>${esc(v.headsign)}</b><span class="sub">Próxima: ${esc(v.next.name)}${myPos?' · '+fd(dist(v)):''}</span></div><div class="eta"><b class="num">${eta(v.next.eta)}</b><span class="tg s">horário</span></div></div>`;
  return`<div class="card" tabindex="0" role="button" data-k="${esc(v.vehicle+'|'+v.line)}" style="--c:${v.color};--f:${fg(v.color)}"><span class="badge">${esc(v.short)}</span><div class="mid"><b>${esc(v.headsign)}</b><span class="sub"><span class="tg l">ao vivo</span> ${v.speed==null?'':v.speed+' km/h · '}<span class="${c}">${dt}</span>${myPos?' · '+fd(dist(v)):''}</span></div><div class="eta"><b class="num">${v.ref?eta(v.ref.eta):''}</b><span class="sub">${v.ref?'a '+esc(v.ref.num):''}</span></div></div>`}).join(''):'<div class="empty">Nenhum autocarro a circular agora nas linhas escolhidas.<br><span class="sub">O percurso aparece quando tocas num autocarro.</span></div>';
  $('#list').scrollTop=sc;if(fitAfter&&vs.length){fitAfter=false;centerMe()}}
function goBus(k){const m=busMarks.get(k);if(!m)return;if(!desk.matches)snapTo(0);map.flyTo(m.getLatLng(),Math.max(map.getZoom(),15));openBd(k)}
// ---------------------------------------------------------------- painel do autocarro (detalhe + paragens)
const bd=$('#bd');let bdKey=null,bdTl=null,bdPast=false,bdFollow=false,bdPunct=null,bdWhy=false;
const favs=()=>store('fav')||[],favId=v=>v.short+'|'+v.line;
const hsec=t=>t==null?'—':pad(Math.floor(t/3600)%24)+':'+pad(Math.floor(t%3600/60));
const BUSI='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3.5" width="14" height="13" rx="3"/><path d="M5 11h14M8 19.5v-3M16 19.5v-3"/></svg>';
function bdStatus(v){if(v.sched)return'Posição estimada pelo horário';const d=v.delay;if(d==null)return'Em circulação';const m=Math.round(Math.abs(d)/60);return m<2?'Pontual':d>0?'Atrasado '+m+' min':'Adiantado '+m+' min'}
function punctHtml(v){if(v.sched)return`<p class="sub">${esc(bdStatus(v))}</p>`;
  const s=bdStatus(v),late=s.startsWith('Atrasado'),p=bdPunct;
  let h=`<p class="bst ${late?'bad':'ok'}">${s==='Pontual'?'A horas':late?s.replace('Atrasado ','Atrasado +'):esc(s)}</p>`;
  if(!p)return h;const ok=p.n>=20,t=!ok?'Pontualidade: a recolher dados':p.pct>=70?'Normalmente pontual':p.median>0?'Normalmente '+p.median+' min atrasado':'Pontualidade irregular';
  h+=`<button type="button" class="why" data-a="why" aria-expanded="${bdWhy}">${t}${ok&&p.median>0?' · costuma +'+p.median+' min':''} ⓘ</button>`;
  if(bdWhy)h+=`<p class="sub">${ok?p.pct+'% à tabela (até 3 min de atraso) · ':''}${p.n} ${p.n===1?'viagem medida':'viagens medidas'} em 30 dias<br>${ok?'Média das viagens medidas nesta linha.':'São precisas pelo menos 20 para tirar conclusões.'}</p>`;
  return h}
function setFollow(on){bdFollow=on;const b=$('#bdc [data-a=follow]');b&&(b.classList.toggle('on',on),b.lastChild.textContent=on?'A seguir':'Estou a bordo')}
function openBd(k){const m=busMarks.get(k);if(!m||!m.v)return;const v=m.v;bdKey=k;bdTl=null;bdPast=false;bdFollow=false;
  bd.style.setProperty('--c',v.color);bd.style.setProperty('--f',fg(v.color));
  $('#bdb').textContent=v.short;$('#bdop').textContent=(OPN[v.op||'hf']||'')+' · para';$('#bdto').textContent=v.headsign;
  const f=favs().includes(favId(v));$('#bdfav').setAttribute('aria-pressed',f);$('#bdfav').classList.toggle('on',f);
  bdWhy=false;bdPunct=null;bd.hidden=false;document.body.classList.add('bdopen');bdUpdate();showRoute();
  if(!v.sched)j('/api/punct?line='+encodeURIComponent(v.line)).then(d=>{if(bdKey===k){bdPunct=d;bdUpdate()}}).catch(()=>{});$('#bdl').scrollTop=0;
  j('/api/trip?lines='+encodeURIComponent(selId(v)||'')+'&k='+encodeURIComponent(v.vehicle)+'&line='+encodeURIComponent(v.line)).then(d=>{if(bdKey===k){bdTl=Array.isArray(d.tl)?d.tl:false;bdUpdate();showRoute()}}).catch(()=>{if(bdKey===k){bdTl=false;bdUpdate()}})}
function closeBd(){bdKey=null;bdFollow=false;bd.hidden=true;document.body.classList.remove('bdopen');clearRoute()}
function bdUpdate(){const m=busMarks.get(bdKey);if(!m||!m.v)return;const v=m.v,tl=Array.isArray(bdTl)?bdTl:null,live=!v.sched&&typeof v.delay==='number',d=live?v.delay:0,
  nx=Math.max(0,Math.min(v.total-1,v.idx+1)),n=tl?tl.length:v.total,pc=Math.round((nx+1)/Math.max(1,v.total)*100),last=tl&&tl[tl.length-1];
  const prevC=$('#bdc [data-a=follow]'),on=bdFollow;
  $('#bdc').innerHTML=`<div class="bch"><h3><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></svg>Horário</h3><button type="button" data-a="follow" class="${on?'on':''}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg><span>${on?'A seguir':'Estou a bordo'}</span></button></div>
    ${punctHtml(v)}${last&&last[2]!=null?`<p class="bce">Chega ao fim às <b class="num">${hsec(last[2]+d)}</b></p>`:''}
    <div class="pg"><i style="width:${pc}%"></i></div><p class="sub">Paragem ${Math.min(v.total,nx+1)} de ${v.total}</p>
    <p class="sub">${v.sched?'Horário previsto — sem localização em tempo real':`Localização em tempo real · autocarro ${esc(v.vehicle)}${v.speed==null?'':' · '+v.speed+' km/h'}`}</p>`;
  const L=$('#bdl'),sc=L.scrollTop;
  if(!tl){L.innerHTML=bdTl===false?`<p class="bdm">Não foi possível carregar as paragens deste autocarro.${v.next?`<br>Próxima paragem: <b>${esc(v.next.name)}</b>`:v.last?`<br>Última paragem: <b>${esc(v.last.name)}</b>`:''}</p>`:'<p class="bdm">A carregar paragens…</p>';return}
  const row=(s,i)=>{const c=i<nx?'pa':i===nx?'nx':'',en=i===n-1,t=s[2]==null?null:s[2]+d;
    return`<li class="${c}${en?' en':''}"><time class="num">${t!=null&&hsec(t)!==hsec(s[2])?`<b>${hsec(t)}</b><s>${hsec(s[2])}</s>`:hsec(t)}</time><span class="dt">${i===nx?BUSI:''}</span><div><b>${esc(s[1])}</b>${i===nx?'<small class="ok">Próxima paragem</small>':''}${en?'<small><span class="end">⚑ Termina aqui</span></small>':''}</div></li>`};
  L.innerHTML=(nx>0?`<button type="button" class="past" data-a="past" aria-expanded="${bdPast}"><i>${bdPast?'▾':'▸'}</i> ${nx} ${nx===1?'paragem passada':'paragens passadas'}</button>`:'')+`<ol class="tl">${tl.map((s,i)=>i<nx&&!bdPast?'':row(s,i)).join('')}</ol>`;
  L.scrollTop=sc}
bd.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(!b)return;const a=b.dataset.a,m=busMarks.get(bdKey),v=m&&m.v;
  if(a==='close')return closeBd();
  if(a==='why'){bdWhy=!bdWhy;return bdUpdate()}
  if(a==='past'){bdPast=!bdPast;return bdUpdate()}
  if(!v)return;
  if(a==='follow'){setFollow(!bdFollow);if(bdFollow)map.flyTo(m.getLatLng(),Math.max(map.getZoom(),16));return}
  if(a==='center')return void map.flyTo(m.getLatLng(),Math.max(map.getZoom(),15));
  if(a==='tt'){const l=[...sel].map(lineOf).find(l=>l&&(sh(l)===v.short||l.id===v.short||norm(l.num)===norm(v.line)));return l?showTimetable(l.id):toast('Horário indisponível para esta linha')}
  if(a==='share'){const nxs=Array.isArray(bdTl)&&bdTl[Math.max(0,Math.min(v.total-1,v.idx+1))],txt='Linha '+v.short+' para '+v.headsign+(nxs?' · próxima paragem: '+nxs[1]:''),url=location.origin+location.pathname;
    if(navigator.share)navigator.share({title:'Autocarros da Madeira em Tempo Real',text:txt,url}).catch(()=>{});
    else if(navigator.clipboard)navigator.clipboard.writeText(txt+' '+url).then(()=>toast('Copiado para a área de transferência'),()=>toast('Não foi possível copiar'));
    else toast('Partilha não disponível neste navegador');return}
  if(a==='fav'){const f=favs(),id=favId(v),i=f.indexOf(id);i<0?f.push(id):f.splice(i,1);store('fav',f);b.setAttribute('aria-pressed',i<0);b.classList.toggle('on',i<0);toast(i<0?'Linha guardada':'Removida dos guardados')}});
addEventListener('keydown',e=>{if(e.key==='Escape'&&bdKey&&!document.querySelector('.layer.open'))closeBd()});
map.on('dragstart',()=>{bdFollow&&setFollow(false)});
$('#list').addEventListener('click',e=>{const c=e.target.closest('.card');c&&goBus(c.dataset.k)});
$('#list').addEventListener('keydown',e=>{const c=e.target.closest('.card');c&&e.key==='Enter'&&goBus(c.dataset.k)});

function status(t,err,warn){const s=$('#st');s.textContent=t;s.className=err?'err':warn?'warn':''}
let busy=false;
async function refresh(){if(busy)return;if(!sel.size){drawBuses([]);$('#list').innerHTML='<div class="empty">Toca em <b>+ Linhas</b> para escolher as linhas.</div>';status('Sem linhas escolhidas');return}
  busy=true;try{
    // 2 linhas por pedido, para cada pedido ficar abaixo do limite de 50 subpedidos do Cloudflare
    const ids=[...sel],groups=[];for(let i=0;i<ids.length;i+=2)groups.push(ids.slice(i,i+2));
    let next=0,okN=0,err=null,at='',fb=false;const vs=[];
    await Promise.all([0,1,2].map(async()=>{while(next<groups.length){const g=groups[next++];
      try{const d=await j('/api/vehicles?lines='+g.join(','));vs.push(...d.vehicles);okN++;at=d.at>at?d.at:at;fb=fb||d.fallback}
      catch(e){err=e;vs.push(...vehicles.filter(v=>g.includes(selId(v))))}}}));
    if(!okN&&err)throw err;
    vs.sort((a,b)=>a.short.localeCompare(b.short,'pt',{numeric:true}));drawBuses(vs.filter(v=>sel.has(selId(v))));
    status(fb?`Sem tempo real do Horários do Funchal · posições pelo horário · ${at}`:`${vehicles.length} autocarros · ${at}${err?' · algumas linhas por atualizar':''}`,0,fb||!!err)}
  catch(e){status('Erro: '+e.message,1)}busy=false}

// ---------------------------------------------------------------- camadas (menu, escolher linhas, diálogos)
let opener=null;
function layer(name){const cur=$('.layer.open');
  $$('.layer').forEach(l=>{const on=l.id===name;l.classList.toggle('open',on);l.inert=!on});
  $('#scrim').hidden=!name;$('#burger').setAttribute('aria-expanded',name==='drawer');
  if(name){opener=opener||document.activeElement;const f=$('#'+name+' [data-close],#'+name+' input');f&&setTimeout(()=>f.focus({preventScroll:true}),50)}
  else if(opener&&cur){opener.focus&&opener.focus({preventScroll:true});opener=null}}
$('#burger').onclick=()=>layer($('#drawer').classList.contains('open')?null:'drawer');
$('#scrim').onclick=()=>layer(null);
$$('[data-close]').forEach(b=>b.onclick=()=>layer(null));
document.addEventListener('keydown',e=>e.key==='Escape'&&layer(null));
function showTab(t){$$('.tabs button').forEach(b=>b.setAttribute('aria-selected',b.dataset.t===t));$('#p-hor').hidden=t!=='hor';$('#p-avi').hidden=t!=='avi';t==='hor'?renderPdf():renderAlerts()}
$$('.tabs button').forEach(b=>b.onclick=()=>showTab(b.dataset.t));

// horários: PDF oficial (Horários do Funchal) ou horário de hoje (CAM, Rodoeste)
const IC_PDF='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>PDF',IC_TT='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>Hoje';
function renderPdf(){const f=$('#hq').value.toLowerCase().trim(),
  row=l=>{const st=`--c:${l.color};--f:${fg(l.color)}`,inner=`<span class="badge">${esc(sh(l))}</span><span class="nm"><b>${esc(cname(l.name))}</b><span class="sub">Linha ${esc(l.num)}${l.op&&l.op!=='hf'?' · '+esc(OPN[l.op]):''}</span></span>`;
    return l.op&&l.op!=='hf'||(l.fb&&!l.pdf)?`<button type="button" class="row" data-tt="${esc(l.id)}" style="${st}">${inner}<span class="pdf tt">${IC_TT}</span></button>`
      :`<a class="row" href="${esc(l.pdf||'#')}" target="_blank" rel="noopener" style="${st}">${inner}<span class="pdf">${IC_PDF}</span></a>`};
  const all=lines.filter(l=>(l.pdf||l.sched)&&(!f||(sh(l)+' '+l.num+' '+l.name).toLowerCase().includes(f))),mine=f?[]:all.filter(l=>sel.has(l.id)),rest=all.filter(l=>f||!sel.has(l.id));
  const grp=['hf','cam','rod'].map(o=>{const g=rest.filter(l=>(l.op||'hf')===o);return g.length?`<div class="sep">${esc(OPN[o])}</div>`+g.map(row).join(''):''}).join('');
  $('#hlist').innerHTML=(mine.length?'<div class="sep">As minhas linhas</div>'+mine.map(row).join(''):'')+grp||'<div class="empty">Nenhuma linha encontrada.</div>'}
$('#hlist').addEventListener('click',e=>{const b=e.target.closest('[data-tt]');b&&showTimetable(b.dataset.tt)});
async function showTimetable(id){const l=lineOf(id)||{};$('#dt').textContent='Linha '+sh(l)+' · hoje';$('#db').innerHTML='A carregar…';layer('dlg');
  try{const d=await j('/api/timetable?line='+encodeURIComponent(id)),now=new Date(),nm=+new Intl.DateTimeFormat('en-GB',{timeZone:'Atlantic/Madeira',hour:'2-digit',hour12:false}).format(now)*60+ +new Intl.DateTimeFormat('en-GB',{timeZone:'Atlantic/Madeira',minute:'2-digit'}).format(now);
    $('#db').innerHTML=d.patterns.length?`<div class="hrs">${d.patterns.map(p=>{const by={};p.times.forEach(t=>(by[Math.floor(t/60)]||=[]).push(t));let nx=false;
      return`<h3 class="tth">${esc(p.headsign)}<small>Partidas de ${esc(p.from)}</small></h3>`+Object.keys(by).map(h=>`<div class="hr"><b>${pad(h%24)}</b><div class="m">${by[h].map(t=>{const k=!nx&&t>=nm?(nx=true,' nx'):t<nm?' pa':'';return`<span class="${k.trim()}">${pad(t%60)}</span>`}).join('')}</div></div>`).join('')}).join('')}</div>`:'Sem partidas hoje.'}
  catch(e){$('#db').textContent=e.message}}
$('#hq').oninput=renderPdf;

// avisos
const A={items:null,err:null,f:'all'};
async function loadAlerts(){try{A.items=(await j('/api/alerts')).items;A.err=null}catch(e){A.err=e.message}renderAlerts();badge()}
const mineSet=()=>new Set([...sel].map(id=>{const l=lineOf(id);return !l||(l.op||'hf')==='hf'?norm(l&&l.num||id):null}).filter(Boolean));
const hits=a=>!a.lines.length||a.lines.some(n=>mineSet().has(norm(n)));
function badge(){const n=(A.items||[]).filter(a=>a.status==='ativo'&&a.lines.length&&a.lines.length<20&&hits(a)).length;for(const e of[$('#bdg'),$('#abdg')]){e.hidden=!n;e.textContent=n}}
function renderAlerts(){const box=$('#alist');
  if(!A.items)return void(box.innerHTML=A.err?`<div class="empty bad">Não foi possível carregar os avisos.<br><span class="sub">${esc(A.err)}</span></div>`:'<div class="empty">A carregar avisos…</div>');
  const col=n=>(lines.find(l=>norm(l.num||l.id)===norm(n))||{}).color||'#5d7079',list=A.items.filter(a=>A.f==='all'||hits(a));
  const card=a=>`<article class="al ${a.lines.length>=20?'geral':a.status}"><b>${esc(a.title)}</b><span class="sub">${a.start?'Desde '+esc(a.start):''}${a.end?' · até '+esc(a.end):a.status==='terminado'?'':' · sem data de fim'}</span>${a.lines.length&&a.lines.length<20?`<div class="lc">${a.lines.map(n=>`<span style="--c:${col(n)};--f:${fg(col(n))}">${esc(n)}</span>`).join('')}</div>`:''}<a href="${esc(a.url)}" target="_blank" rel="noopener">Ver detalhes ↗</a></article>`;
  const G2=[['Em vigor',a=>a.status==='ativo'&&a.lines.length<20,1],['Agendados',a=>a.status==='agendado'&&a.lines.length<20,1],['Avisos gerais',a=>a.lines.length>=20&&a.status!=='terminado',0],['Terminados',a=>a.status==='terminado',0]];
  const out=G2.map(([t,fn,o])=>{const l=list.filter(fn);return l.length?`<details class="g"${o?' open':''}><summary><span>${t}<span class="cnt">${l.length}</span></span></summary>${l.map(card).join('')}</details>`:''}).join('');
  box.innerHTML=out||`<div class="empty">${A.f==='mine'?'Sem avisos para as tuas linhas. 🎉':'Sem avisos.'}</div>`}
$$('.seg button').forEach(b=>b.onclick=()=>{A.f=b.dataset.f;$$('.seg button').forEach(x=>x.setAttribute('aria-pressed',x===b));renderAlerts()});
setInterval(()=>document.hidden||loadAlerts(),300000);

$('#themebtn').onclick=()=>setTheme(darkNow()?'light':'dark');

// ---------------------------------------------------------------- arranque
layoutSheet();
// abrir o site já com um autocarro escolhido: /#bus=<nº>&line=<linha>&l=<id da linha>&ll=<lat>,<lon>  (usado pelo painel /admin)
function deepLink(){const h=new URLSearchParams(location.hash.slice(1)),bus=h.get('bus'),line=h.get('line'),id=h.get('l'),ll=(h.get('ll')||'').split(',').map(Number);
  if(!bus&&!id&&!line)return;try{history.replaceState(null,'',location.pathname+location.search)}catch{}
  const ln=lines.find(x=>x.id===id)||(line&&lines.find(x=>x.op==='hf'&&norm(x.num)===norm(line)));
  if(ln&&!sel.has(ln.id)){sel.add(ln.id);applySel()}
  const k=bus&&line?bus+'|'+line:null,fallback=()=>{if(ll.length===2&&ll.every(isFinite)){map.flyTo(ll,16);toast('Sem sinal neste momento · a mostrar a última posição conhecida')}else toast('Autocarro não encontrado neste momento')};
  let n=0;const t=setInterval(()=>{n++;if(k&&busMarks.has(k)){clearInterval(t);goBus(k)}else if(n>=8){clearInterval(t);fallback()}else if(n===3)refresh()},1000)}
(async()=>{try{lines=await j('/api/lines');if(lines.some(l=>l.fb))status('Sem tempo real do Horários do Funchal · a usar o horário',0,1);chips();loadAlerts();await draw();refresh();renderPdf();deepLink();
  setInterval(()=>document.hidden||refresh(),10000);document.addEventListener('visibilitychange',()=>document.hidden||refresh())}
  catch(e){status('Erro: '+e.message+' — o servidor está a correr?',1)}})();
