const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const API=(window.API_BASE||'').replace(/\/$/,'');
const j=async u=>{const r=await fetch(API+u),d=await r.json();if(!r.ok)throw Error(d.error||r.status);return d};
const store=(k,v)=>{try{if(v===undefined)return JSON.parse(localStorage.getItem(k));localStorage.setItem(k,JSON.stringify(v))}catch{}};
const eta=s=>s==null?'—':s<60?'< 1 min':Math.round(s/60)+' min';
const dly=s=>s==null?['—','']:(m=>[(s>=0?'+':'−')+m+' min',s>=120?'bad':s<=-120?'warn':'ok'])(Math.round(Math.abs(s)/60));

const map=L.map('map',{preferCanvas:true,zoomControl:false}).setView([32.66,-16.93],12);L.control.zoom({position:'topright'}).addTo(map);
L.tileLayer(API+'/tiles/{z}/{x}/{y}.png',{tileSize:512,zoomOffset:-1,maxZoom:20,attribution:'&copy; <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors'}).addTo(map);
// ---- localização: um toque ativa, centra e faz zoom para ver os autocarros à volta
let me,acc,myPos=null,watchId=null,fitAfter=false,locBtn;
const secure=window.isSecureContext||['localhost','127.0.0.1'].includes(location.hostname);
const dist=v=>myPos?myPos.distanceTo([v.lat,v.lon]):Infinity,fd=d=>d<1000?Math.round(d/10)*10+' m':(d/1000).toFixed(1)+' km';
const Loc=L.Control.extend({onAdd(){const b=L.DomUtil.create('button','leaflet-bar loc');b.type='button';b.textContent='◎';b.title='A minha localização';b.setAttribute('aria-label',b.title);L.DomEvent.disableClickPropagation(b);b.onclick=locate;locBtn=b;return b}});new Loc({position:'topright'}).addTo(map);
function locate(){
  if(!navigator.geolocation)return toast('Este browser não suporta localização');
  if(!secure)return toast('A localização só funciona em ligação segura (HTTPS) ou em localhost.');
  if(myPos)return centerMe();
  toast('A obter localização…');locBtn&&locBtn.classList.add('wait');
  if(watchId==null)watch(true)}
function watch(high){watchId=navigator.geolocation.watchPosition(onPos,e=>onErr(e,high),{enableHighAccuracy:high,timeout:high?12000:25000,maximumAge:5000})}
function stopWatch(){if(watchId!=null)navigator.geolocation.clearWatch(watchId);watchId=null;locBtn&&locBtn.classList.remove('wait')}
function onErr(e,high){
  if(e.code!==1&&high&&!myPos){stopWatch();watch(false);return} // sem GPS: tenta rede/Wi-Fi
  if(myPos&&e.code!==1)return; // já temos posição; ignora falhas pontuais
  stopWatch();locBtn&&locBtn.classList.remove('on');
  toast(e.code===1?'Localização bloqueada: permite o acesso à localização para este site nas definições do browser.':e.code===2?'Não foi possível obter a posição. Liga a localização do dispositivo.':'Tempo esgotado a obter a localização. Tenta outra vez.')}
function onPos(p){const ll=L.latLng(p.coords.latitude,p.coords.longitude),first=!myPos;myPos=ll;
  acc?acc.setLatLng(ll).setRadius(p.coords.accuracy):acc=L.circle(ll,{radius:p.coords.accuracy,weight:1,color:'#1a73e8',fillOpacity:.1,interactive:false}).addTo(map);
  me?me.setLatLng(ll):me=L.circleMarker(ll,{radius:8,color:'#fff',weight:3,fillColor:'#1a73e8',fillOpacity:1,interactive:false}).addTo(map);
  if(locBtn){locBtn.classList.remove('wait');locBtn.classList.add('on')}
  if(first){toast('Localização encontrada (±'+Math.round(p.coords.accuracy)+' m)');vehicles.length?centerMe():fitAfter=true;if(vehicles.length)drawBuses(vehicles)}}
function centerMe(){if(!myPos)return;
  const near=vehicles.map(v=>[dist(v),v]).filter(x=>x[0]<1500).sort((a,b)=>a[0]-b[0]).slice(0,3);
  if(near.length)map.flyToBounds(L.latLngBounds([myPos,...near.map(x=>[x[1].lat,x[1].lon])]),{padding:[60,60],maxZoom:16,duration:.8});
  else map.flyTo(myPos,15,{duration:.8})} // zoom moderado: vê-se a zona e os autocarros à volta
function toast(t){let d=$('#toast');if(!d){d=document.createElement('div');d.id='toast';d.className='toast';document.body.append(d)}d.textContent=t;d.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>d.hidden=true,5000)}
map.createPane('buses').style.zIndex=660; // acima das etiquetas das paragens (650), abaixo dos popups (700)
const G={shapes:L.layerGroup().addTo(map),stops:L.layerGroup().addTo(map),buses:L.layerGroup().addTo(map)};
let lines=[],sel=new Set(store('sel')||['01','02','04']),stopMarks=[],busMarks=new Map(),vehicles=[],fitted=false;

// ---- linhas
function chips(){const f=$('#q').value.toLowerCase();
  $('#chips').innerHTML='';
  lines.filter(l=>!f||(l.id+' '+l.name).toLowerCase().includes(f)).forEach(l=>{
    const b=document.createElement('button');b.className='chip'+(sel.has(l.id)?' on':'');b.style.setProperty('--c',l.color);
    b.textContent=l.id;b.title=l.name;b.onclick=()=>{sel.has(l.id)?sel.delete(l.id):sel.add(l.id);store('sel',[...sel]);fitted=false;chips();draw();refresh()};
    $('#chips').append(b)})}
$('#q').oninput=chips;

// ---- percursos e paragens (com número + nome)
async function draw(){const my=draw.n=(draw.n||0)+1,ids=[...sel],color=Object.fromEntries(lines.map(l=>[l.id,l.color]));
  const res=await Promise.all(ids.map(id=>j('/api/line?line='+encodeURIComponent(id)).catch(e=>(status(e.message,1),null))));
  if(my!==draw.n)return;
  G.shapes.clearLayers();G.stops.clearLayers();stopMarks=[];const seen=new Set(),bounds=[];
  res.forEach((d,k)=>{if(!d)return;const c=color[ids[k]]||'#8CC641';
    d.patterns.forEach((p,i)=>{
      if(p.shape.length){L.polyline(p.shape,{color:c,weight:4,opacity:.65,dashArray:i%2?'8 6':null,smoothFactor:2}).addTo(G.shapes);bounds.push(...p.shape)}
      p.stops.forEach(s=>{if(seen.has(s.id))return;seen.add(s.id);
        const m=L.circleMarker([s.lat,s.lon],{radius:5,weight:2,color:c,fillColor:'#fff',fillOpacity:1}).addTo(G.stops);
        m.s=s;m.bindPopup('',{maxWidth:Math.min(320,innerWidth-50)}).on('popupopen',()=>stopPopup(m));stopMarks.push(m)})})});
  labels();if(bounds.length&&!fitted){map.fitBounds(bounds,{padding:[30,30]});fitted=true}}
// etiquetas: só as paragens visíveis e só com zoom alto (mais leve); nos outros casos aparecem ao passar o rato / tocar
function labels(){const z=map.getZoom();
  if(z<(sel.size>3?14:12)){map.hasLayer(G.stops)&&map.removeLayer(G.stops);return}
  map.hasLayer(G.stops)||G.stops.addTo(map);
  const b=map.getBounds().pad(.1),big=z>=16;let n=0;
  stopMarks.forEach(m=>{const perm=big&&n<100&&b.contains(m.getLatLng()),st=perm?2:1;if(perm)n++;
    if(m._lab===st)return;m._lab=st;
    m.unbindTooltip().bindTooltip(esc(m.s.num)+' · '+esc(m.s.name),{permanent:perm,direction:'right',offset:[6,0],className:'stl'})})}
map.on('moveend',labels);

async function stopPopup(m){const s=m.s,h=`<div class="pop"><h3>${esc(s.num)} · ${esc(s.name)}</h3>`;m.setPopupContent(h+'A carregar…</div>');
  try{const a=(await j('/api/stop?id='+s.id)).slice(0,10);
    m.setPopupContent(h+(a.length?a.map(x=>{const[dt,c]=dly(x.delay);return`<div class="arr"><span class="badge" style="--c:${x.color}">${esc(x.short)}</span><span>${esc(x.headsign)}<br><span class="sub">programado ${esc(x.sched)}${x.live?` · <span class="${c}">${dt}</span>`:' · sem GPS'}</span></span><b class="num">${x.live?(x.atStop?'na paragem':eta(x.eta)):esc(x.display)}</b></div>`}).join(''):'Sem passagens previstas.')+'</div>')}
  catch(e){m.setPopupContent(h+esc(e.message)+'</div>')}}

// ---- autocarros
function busHtml(v){const[dt,c]=dly(v.delay),pct=v.total?Math.max(0,Math.min(100,(v.idx+1)/v.total*100)):0;
  const kind=v.depKind==='observada'?'calculada pela passagem observada':v.depKind==='estimada'?'programada + atraso atual':'';
  return`<div class="pop" style="--c:${v.color}"><h3>Linha ${esc(v.line)} · autocarro ${v.vehicle}</h3><table>
  <tr><td>Sentido</td><td><b>${esc(v.headsign)}</b></td></tr>
  <tr><td>Velocidade</td><td class="num">${v.speed==null?'a calcular…':v.speed+' km/h'} <span class="sub">(estimada)</span></td></tr>
  ${v.ref?`<tr><td>Chega a ${esc(v.ref.num)}</td><td class="num"><b>${eta(v.ref.eta)}</b> · prev. ${esc(v.ref.display)}<br><span class="sub">${esc(v.ref.name)}</span></td></tr><tr><td>Hora programada</td><td class="num">${esc(v.ref.sched)}</td></tr>`:''}
  <tr><td>Atraso</td><td class="${c}">${dt}</td></tr>
  <tr><td>Saiu (programado)</td><td class="num">${esc(v.depSched||'—')}</td></tr>
  <tr><td>Saiu (real)</td><td class="num">${esc(v.depReal||'—')} <span class="sub">${kind}</span></td></tr>
  <tr><td>Última paragem</td><td>${v.last?esc(v.last.num)+' · '+esc(v.last.name):'—'}</td></tr></table>
  <div class="bar" style="--c:${v.color}"><i style="width:${pct}%"></i></div><div class="sub">paragem ${v.idx+1} de ${v.total}</div></div>`}

function drawBuses(vs){vehicles=vs;const keep=new Set(),sc=$('#list').scrollTop;
  vs.forEach(v=>{const k=v.vehicle+'|'+v.line;keep.add(k);let m=busMarks.get(k);
    if(!m){m=L.marker([v.lat,v.lon],{icon:L.divIcon({className:'bus-m',iconSize:[0,0],html:`<div class="bus" style="--c:${v.color}">${esc(v.short)} <small>${v.vehicle}</small></div>`}),pane:'buses',zIndexOffset:1000}).bindPopup('',{maxWidth:Math.min(340,innerWidth-40)}).addTo(G.buses);
      m.on('popupopen',()=>m.getPopup().setContent(busHtml(m.v)));busMarks.set(k,m)}
    m.setLatLng([v.lat,v.lon]);m.v=v;if(m.isPopupOpen())m.getPopup().setContent(busHtml(v))});
  for(const[k,m]of busMarks)if(!keep.has(k)){G.buses.removeLayer(m);busMarks.delete(k)}
  const ord=myPos?[...vs].sort((a,b)=>dist(a)-dist(b)):vs;$('#list').innerHTML=vs.length?ord.map(v=>{const[dt,c]=dly(v.delay);return`<div class="card" tabindex="0" data-k="${esc(v.vehicle+'|'+v.line)}" style="--c:${v.color}"><span class="badge">${esc(v.short)}</span><b>${esc(v.headsign)}</b><span class="big num">${v.ref?eta(v.ref.eta):''}</span><span class="sub">nº ${v.vehicle} · ${v.speed==null?'—':v.speed+' km/h'} · <span class="${c}">${dt}</span>${myPos?' · '+fd(dist(v)):''}${v.ref?' · prog. '+esc(v.ref.sched):''}</span><span class="sub">${v.ref?'a '+esc(v.ref.num):''}</span></div>`}).join(''):'<div class="empty">Sem autocarros com GPS neste momento nas linhas escolhidas.</div>';
  $('#list').scrollTop=sc;if(fitAfter&&vs.length){fitAfter=false;centerMe()}}
function goBus(k){const m=busMarks.get(k);if(!m)return;map.flyTo(m.getLatLng(),Math.max(map.getZoom(),15));m.openPopup()}
$('#list').addEventListener('click',e=>{const c=e.target.closest('.card');c&&goBus(c.dataset.k)});
$('#list').addEventListener('keydown',e=>{const c=e.target.closest('.card');c&&e.key==='Enter'&&goBus(c.dataset.k)});

function status(t,err){const s=$('#st');s.textContent=t;s.className=err?'err':''}
let busy=false;
async function refresh(){if(busy)return;if(!sel.size){drawBuses([]);$('#list').innerHTML='<div class="empty">Escolhe uma ou mais linhas.</div>';status('Sem linhas escolhidas');return}
  busy=true;try{const d=await j('/api/vehicles?lines='+[...sel].join(','));drawBuses(d.vehicles);status(`${d.vehicles.length} autocarros · atualizado às ${d.at} · a cada 10 s${sel.size>6?' (muitas linhas: só destinos)':''}`)}
  catch(e){status('Erro: '+e.message,1)}busy=false}

(async()=>{try{lines=await j('/api/lines');chips();loadAlerts();await draw();refresh();setInterval(()=>document.hidden||refresh(),10000);document.addEventListener('visibilitychange',()=>document.hidden||refresh())}catch(e){status('Erro: '+e.message+' — o servidor está a correr?',1)}})();


// ---- adapta o mapa a qualquer ecrã (rodar o telemóvel, redimensionar, teclado)
if(window.ResizeObserver)new ResizeObserver(()=>map.invalidateSize()).observe($('#map'));
addEventListener('orientationchange',()=>setTimeout(()=>map.invalidateSize(),250));

// ---- menu (3 tracinhos): horários e avisos
const dr=$('#drawer'),bg=$('#burger'),TZ='Atlantic/Madeira',pad=n=>String(n).padStart(2,'0'),norm=s=>String(parseInt(s,10));
const open=()=>dr.classList.contains('open');
function menu(on,tab){dr.classList.toggle('open',on);dr.inert=!on;$('#scrim').hidden=!on;bg.setAttribute('aria-expanded',on);
  if(on){tab&&showTab(tab);(open()&&$('#dx')).focus()}else bg.focus({preventScroll:true})}
function showTab(t){document.querySelectorAll('.tabs button').forEach(b=>b.setAttribute('aria-selected',b.dataset.t===t));
  $('#p-hor').hidden=t!=='hor';$('#p-avi').hidden=t!=='avi';t==='hor'?initTT():renderAlerts()}
bg.onclick=()=>menu(!open(),(document.querySelector('.tabs [aria-selected=true]')||{dataset:{t:'hor'}}).dataset.t);
$('#dx').onclick=$('#scrim').onclick=()=>menu(false);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&open())menu(false)});
document.querySelectorAll('.tabs button').forEach(b=>b.onclick=()=>showTab(b.dataset.t));

// horários por paragem (hoje)
const TT={};let cur=null;
const nowMin=()=>{const[h,m]=new Intl.DateTimeFormat('en-GB',{timeZone:TZ,hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date()).split(':').map(Number);return(h%24)*60+m};
async function initTT(){const hl=$('#hl');
  if(!hl.options.length)hl.innerHTML=lines.map(l=>`<option value="${esc(l.id)}">${esc(l.num||l.id)} · ${esc(l.name)}</option>`).join('');
  if(!hl.dataset.set&&lines.length){hl.value=[...sel][0]||lines[0].id;hl.dataset.set=1}
  if(!cur||cur.id!==hl.value)await loadTT();else renderTT()}
async function loadTT(){const id=$('#hl').value,r=$('#hres');if(!id)return;r.innerHTML='<div class="empty">A carregar horários…</div>';
  let d;try{d=TT[id]||(TT[id]=await j('/api/table?line='+encodeURIComponent(id)))}catch(e){r.innerHTML=`<div class="empty bad">${esc(e.message)}</div>`;return}
  if(id!==$('#hl').value)return;cur=d;
  $('#hd').innerHTML=d.patterns.map((p,i)=>`<option value="${i}">${esc(p.headsign)}</option>`).join('');fillStops()}
function nearestStop(p){let best=null,bd=Infinity;for(const s of p.stops){const d=myPos.distanceTo([s.lat,s.lon]);if(d<bd){bd=d;best=s}}return best}
function fillStops(){const p=cur&&cur.patterns[+$('#hd').value],hs=$('#hs');
  if(!p){hs.innerHTML='';$('#hres').innerHTML='<div class="empty">Sem percursos hoje para esta linha.</div>';return}
  hs.innerHTML=p.stops.map(s=>`<option value="${esc(s.id)}">${esc(s.num)} · ${esc(s.name)}</option>`).join('');
  const n=myPos&&nearestStop(p);if(n)hs.value=n.id;renderTT()}
function renderTT(){const p=cur&&cur.patterns[+$('#hd').value],r=$('#hres');if(!p)return;
  const ts=p.times[$('#hs').value]||[],now=nowMin(),nx=ts.find(t=>t>=now);
  if(!ts.length){r.innerHTML='<div class="empty">Sem passagens nesta paragem hoje.</div>';return}
  const f=t=>pad(Math.floor(t/60)%24)+':'+pad(t%60),g={};ts.forEach(t=>(g[Math.floor(t/60)]??=[]).push(t));
  r.innerHTML=`<div class="nx">${nx!=null?`Próxima passagem <b class="num">${f(nx)}</b> <span class="sub">(${nx-now<1?'agora':'em '+(nx-now)+' min'})</span>`:'Já não há mais passagens hoje.'}</div>`+
   Object.keys(g).map(h=>`<div class="hr"><b>${pad(h%24)}</b><span class="ms">${g[h].map(t=>`<span class="m${t<now?' past':''}${t===nx?' next':''}">${pad(t%60)}</span>`).join('')}</span></div>`).join('')+
   `<p class="sub">Horário programado de hoje. Para o tempo real, toca numa paragem no mapa.</p>`;
  const e=r.querySelector('.next');e&&e.scrollIntoView({block:'center'})}
$('#hl').onchange=loadTT;$('#hd').onchange=fillStops;$('#hs').onchange=renderTT;
$('#hnear').onclick=()=>{if(!myPos){locate();return toast('Ativa a localização e volta a tocar aqui.')}const p=cur&&cur.patterns[+$('#hd').value];if(p){$('#hs').value=nearestStop(p).id;renderTT()}};

// avisos
const A={items:null,err:null,f:'all'};
async function loadAlerts(){try{A.items=(await j('/api/alerts')).items;A.err=null}catch(e){A.err=e.message}renderAlerts();badge()}
const mine=()=>new Set([...sel].map(id=>{const l=lines.find(x=>x.id===id);return norm(l&&l.num||id)}));
const hits=a=>!a.lines.length||a.lines.some(n=>mine().has(norm(n)));
function badge(){const n=(A.items||[]).filter(a=>a.status==='ativo'&&a.lines.length<20&&a.lines.length&&hits(a)).length;
  for(const e of [$('#bdg'),$('#abdg')]){e.hidden=!n;e.textContent=n}}
function renderAlerts(){const box=$('#alist');if(!A.items)return void(box.innerHTML=A.err?`<div class="empty bad">${esc(A.err)}</div>`:'<div class="empty">A carregar avisos…</div>');
  const list=A.items.filter(a=>A.f==='all'||hits(a)),col=n=>(lines.find(l=>norm(l.num||l.id)===norm(n))||{}).color;
  box.innerHTML=list.length?list.map(a=>`<article class="al ${a.status}"><div class="ah"><span class="tag ${a.status}">${a.status}</span>${a.lines.length>=20?'<span class="tag geral">geral</span>':''}<span class="sub">publicado ${esc(a.published||'—')}</span></div>
   <h4>${esc(a.title)}</h4><div class="sub">Início ${esc(a.start||'—')} · Fim ${esc(a.end||'sem data prevista')}</div>
   ${a.lines.length&&a.lines.length<20?`<div class="lc">${a.lines.map(n=>`<span style="--c:${col(n)||'#5d7079'}">${esc(n)}</span>`).join('')}</div>`:''}
   <a href="${esc(a.url)}" target="_blank" rel="noopener">Ver detalhes ↗</a></article>`).join(''):`<div class="empty">${A.f==='mine'?'Sem avisos para as linhas escolhidas.':'Sem avisos.'}</div>`}
document.querySelectorAll('.seg button').forEach(b=>b.onclick=()=>{A.f=b.dataset.f;document.querySelectorAll('.seg button').forEach(x=>x.setAttribute('aria-pressed',x===b));renderAlerts()});
document.addEventListener('click',e=>{if(e.target.closest('.chip'))setTimeout(()=>{badge();A.items&&!$('#p-avi').hidden&&renderAlerts()},0)});
setInterval(()=>document.hidden||loadAlerts(),300000);
