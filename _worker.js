// Autocarros do Funchal em tempo real — Cloudflare Pages (_worker.js). Serve /api/* e /tiles/* e deixa o resto para os ficheiros estáticos.
const BASE = 'https://www.horariosdofunchal.pt/index.php?option=com_ajax&module=transporte&format=json&task=';
const REF = ['51D', '805E']; // paragens de referência (sentido D / sentido S)
const TZ = 'Atlantic/Madeira';
const TILES = 'https://www.horariosdofunchal.pt/tiles/styles/basic-preview/512/';
const UA = { 'user-agent': 'Mozilla/5.0', referer: 'https://www.horariosdofunchal.pt/' };

const cache = new Map(), memo = new Map(), vcache = new Map(), veh = new Map(), trips = new Map();
const once = async (k, f) => { if (memo.has(k)) return memo.get(k); const v = await f(); memo.set(k, v); return v; };
const pool = async (items, n, fn) => { const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch { out[k] = null; } } }));
  return out; };

async function api(task, params = {}, ttl = 0, edge = ttl) {
  const url = BASE + task + Object.entries(params).map(([k, v]) => '&' + k + '=' + encodeURIComponent(v)).join('');
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < ttl) return hit.v;
  const r = await fetch(url, { headers: { ...UA, accept: 'application/json' }, cf: edge ? { cacheTtl: Math.round(edge / 1000), cacheEverything: true } : undefined });
  if (!r.ok) throw new Error(task + ' HTTP ' + r.status);
  let t = await r.text(); const i = t.indexOf('}{"success"'); if (i > 0) t = t.slice(0, i + 1); // a API devolve 2 JSONs colados
  const v = JSON.parse(t).data; if (ttl) { if (cache.size > 300) cache.clear(); cache.set(url, { t: Date.now(), v }); } return v;
}

const DAY = 6 * 3600e3;
const parts = () => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(new Date());
const localSec = () => { const p = parts(), g = t => +p.find(x => x.type === t).value; return (g('hour') % 24) * 3600 + g('minute') * 60 + g('second'); };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date()).replace(/-/g, '');
const sec = s => { const [h, m, x] = s.split(':').map(Number); return h * 3600 + m * 60 + (x || 0); };
const hms = s => [Math.floor(s / 3600) % 24, Math.floor(s % 3600 / 60), Math.round(s) % 60].map(n => String(n).padStart(2, '0')).join(':');
const hav = (a, b, c, d) => { const R = 6371e3, r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r;
  const h = Math.sin(x / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(y / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };

const lines = () => api('getCarreiras', { search: '' }, DAY);
const service = () => api('getServicoAtivo', { date: today() }, DAY);

const lineData = id => once('line:' + id + today(), async () => {
  const sid = await service(), ps = await api('getPercursos', { line: id, service_id: sid }, DAY);
  const patterns = await Promise.all((ps || []).map(async p => {
    const q = { route_id: p.route_id, pattern_id: p.pattern_id };
    const [st, sh] = await Promise.all([api('getParagens', q, DAY), api('getLinhaPercurso', q, DAY)]);
    return { id: p.pattern_id, route: p.route_id, headsign: p.pattern_short_name,
      stops: (st || []).map(s => ({ id: s.stop_id, num: s.num_paragem, name: s.nome_publico.replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' '), lat: s.latitude, lon: s.longitude })),
      shape: (sh || []).map(s => [s.shape_pt_lat, s.shape_pt_lon]) };
  }));
  return { id, sid, patterns };
});

const timetable = (route, pat, sid) => once('tt:' + pat + sid, async () => {
  const d = await api('getHorariosPercurso', { route_id: route, pattern_id: pat, time: '00:00:00', service_id: sid }, 0, DAY);
  const m = {}; for (const t of d || []) m[t.trip_id] = t.horarios.map(h => [h.stop_id, sec(h.arrival_time)]); return m;
});

async function vehicles(ids) {
  const key = ids.join(','), hit = vcache.get(key), many = ids.length > 6;
  if (hit && Date.now() - hit.t < (many ? 15000 : 9000)) return hit.v;
  const ld = await Promise.all(ids.map(lineData)), jobs = [];
  for (const l of ld) for (const p of l.patterns) { const s = p.stops; if (!s.length) continue;
    for (const st of many ? [s[s.length - 1]] : [s[s.length - 1], s[s.length >> 1]]) jobs.push({ l, p, st }); }
  const res = await pool(jobs, 8, async j => ({ j, rows: ((await api('getTempoRealParagem', { stop_id: j.st.id })) || {}).data || [] }));
  for (let i = 0; i < res.length; i++) if (!res[i]) try { res[i] = { j: jobs[i], rows: ((await api('getTempoRealParagem', { stop_id: jobs[i].st.id })) || {}).data || [] }; } catch { MON.lost = (MON.lost || 0) + 1; }
  if (jobs.length && res.every(r => !r)) throw new Error('tempo real indisponível'); // API em baixo: a app usa o horário
  const found = new Map();
  for (const r of res) if (r) for (const x of r.rows) {
    if (!x.has_real_time_data || x.vehicle_lat == null || !x.trip_id.startsWith(r.j.p.id + '_')) continue;
    const k = x.vehicle_number + '|' + x.trip_id, prev = found.get(k);
    if (!prev || x.eta_seconds > prev.x.eta_seconds) found.set(k, { x, j: r.j }); // a paragem mais longe = destino
  }
  // paragem de referência: só para autocarros que ainda lá vão passar
  const refStops = new Map(); for (const l of ld) for (const p of l.patterns) for (const s of p.stops) if (REF.includes(String(s.num).toUpperCase())) refStops.set(s.id, s);
  const refRows = new Map();
  await pool([...refStops.keys()], 4, async id => { for (const x of ((await api('getTempoRealParagem', { stop_id: id }, 4000)) || {}).data || []) if (x.eta_seconds != null) refRows.set(x.vehicle_number + '|' + x.trip_id + '|' + id, x); });
  const now = localSec(), tn = Date.now(), out = [];
  for (const { x, j } of found.values()) {
    const p = j.p, tt = await timetable(p.route, p.id, j.l.sid).catch(() => ({})), sched = tt[x.trip_id] || [];
    const idx = p.stops.findIndex(s => s.id === x.last_visited_stop_code), lat = +x.vehicle_lat, lon = +x.vehicle_lon;
    // velocidade estimada entre duas posições diferentes
    let v = veh.get(x.vehicle_number);
    if (!v) veh.set(x.vehicle_number, v = { lat, lon, t: tn, speed: null });
    else { const d = hav(v.lat, v.lon, lat, lon), dt = (tn - v.t) / 1000;
      if (d >= 8 || dt >= 30) { const s = Math.min(d / dt * 3.6, 110); v.speed = v.speed == null ? s : v.speed * .4 + s * .6; Object.assign(v, { lat, lon, t: tn }); } }
    // saída real: instante em que vimos o autocarro passar a 1ª paragem, recuado pelo tempo programado até lá
    let ts = trips.get(x.trip_id); if (!ts) { if (trips.size > 400) trips.delete(trips.keys().next().value); trips.set(x.trip_id, ts = { pass: {}, last: null }); }
    if (idx >= 0 && ts.last !== idx) { if (ts.last != null && idx > ts.last) ts.pass[idx] = now; ts.last = idx; }
    const dep0 = sched.length ? sched[0][1] : null, obs = Object.keys(ts.pass).map(Number).sort((a, b) => a - b)[0];
    let real = null, kind = null;
    if (obs != null && sched[obs] && dep0 != null) { real = ts.pass[obs] - (sched[obs][1] - dep0); kind = 'observada'; }
    else if (dep0 != null && x.delay_seconds != null) { real = dep0 + x.delay_seconds; kind = 'estimada'; }
    const ls = idx >= 0 ? p.stops[idx] : null;
    const rs = p.stops.find((s, i) => i > idx && REF.includes(String(s.num).toUpperCase())), rr = rs && refRows.get(x.vehicle_number + '|' + x.trip_id + '|' + rs.id);
    const ref = rr ? { num: rs.num, name: rs.name, eta: rr.eta_seconds, sched: rr.scheduled_time, display: rr.display_time } : null;
    out.push({ trip: x.trip_id, vehicle: x.vehicle_number, line: x.numero_novo, short: x.line_id, color: '#' + x.route_color, headsign: x.headsign, dir: x.direction_id,
      lat, lon, speed: v.speed == null ? null : Math.round(v.speed), delay: x.delay_seconds, ref, last: ls && { num: ls.num, name: ls.name }, idx, total: p.stops.length,
      depSched: dep0 == null ? null : hms(dep0), depReal: real == null ? null : hms(real), depKind: kind,
      tl: p.stops.map((s, i) => [s.num, s.name, sched[i] && sched[i][0] === s.id ? sched[i][1] : (sched.find(z => z[0] === s.id) || [])[1] ?? null]) });
  }
  const v = { at: hms(now), vehicles: out.sort((a, b) => a.short.localeCompare(b.short, 'pt', { numeric: true }) || a.vehicle - b.vehicle) };
  track(out); vcache.set(key, { t: Date.now(), v }); return v;
}

const stopInfo = async id => (((await api('getTempoRealParagem', { stop_id: id }, 5000)) || {}).data || []).map(x => ({
  line: x.numero_novo, short: x.line_id, color: '#' + x.route_color, headsign: x.headsign, sched: x.scheduled_time, display: x.display_time,
  live: !!x.has_real_time_data, eta: x.eta_seconds ?? null, delay: x.delay_seconds ?? null, vehicle: x.vehicle_number, atStop: !!x.at_stop }));

// ---- horários completos (por paragem) e avisos
const HDR = { 'user-agent': 'Mozilla/5.0', referer: 'https://www.horariosdofunchal.pt/', accept: 'text/html' };
const ALERTS = 'https://www.horariosdofunchal.pt/index.php/alertas?option=com_alertastransporte&Itemid=270&ordenacao=recente&carreira=';
const dec = s => s.replace(/&nbsp;/g, ' ').replace(/&ordm;/g, 'º').replace(/&ordf;/g, 'ª').replace(/&ndash;/g, '–').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&amp;/g, '&');
const txt = h => dec(h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const DT = '(\\d{2})\\/(\\d{2})\\/(\\d{4})(?:\\s+(\\d{2}):(\\d{2}))?';
const key = (s, end) => { const m = s && s.match(new RegExp(DT)); return m ? +(m[3] + m[2] + m[1] + (m[4] ? m[4] + m[5] : end ? '2359' : '0000')) : null; };

let alertsC = null;
async function alerts() {
  if (alertsC && Date.now() - alertsC.t < 300000) return alertsC.v;
  const r = await fetch(ALERTS, { headers: HDR });
  if (!r.ok) throw new Error('alertas HTTP ' + r.status);
  const html = await r.text(), items = [], seen = new Set(), re = /<h3[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h[1-4][\s>]|$)/gi;
  const p = localSec(), now = +today() * 10000 + Math.floor(p / 3600) * 100 + Math.floor(p % 3600 / 60);
  let m;
  while ((m = re.exec(html))) {
    const id = (m[2].match(/view=alerta(?:&amp;|&)id=(\d+)/) || [])[1];
    if (!id || seen.has(id)) continue; seen.add(id);
    const t = txt(m[2]);
    const pub = (t.match(new RegExp(DT + '(?=\\s|$)')) || [])[0] || null;
    const ini = (t.match(new RegExp('in[ií]cio:?\\s*(' + DT + ')', 'i')) || [])[1] || null;
    const fim = (t.match(new RegExp('conclus[aã]o:?\\s*(' + DT + '|N\\.?D\\.?)', 'i')) || [])[1] || null;
    const rest = t.replace(new RegExp(DT, 'g'), ' ').replace(/\d{2}:\d{2}/g, ' ');
    const lines = [...new Set(rest.match(/\b\d{3}\b/g) || [])];
    const a = key(ini), b = key(fim, true);
    const status = a != null && a > now ? 'agendado' : b != null && b < now ? 'terminado' : 'ativo';
    items.push({ id, title: txt(m[1]), published: pub, start: ini, end: fim && /\d/.test(fim) ? fim : null, status, lines, url: 'https://www.horariosdofunchal.pt/index.php/alertas?view=alerta&id=' + id });
  }
  const v = { at: hms(p), items }; alertsC = { t: Date.now(), v }; return v;
}

// horários de hoje: minutos de passagem por paragem, para cada percurso
const tableData = id => once('table:' + id + today(), async () => {
  const l = await lineData(id), patterns = [];
  for (const p of l.patterns) {
    const tt = await timetable(p.route, p.id, l.sid), times = {};
    for (const trip of Object.values(tt)) for (const [sid, s] of trip) (times[sid] ||= []).push(Math.round(s / 60));
    for (const k in times) times[k] = [...new Set(times[k])].sort((a, b) => a - b);
    patterns.push({ id: p.id, headsign: p.headsign, stops: p.stops, times });
  }
  return { id, sid: l.sid, patterns };
});

let ENV = null, ORIGIN = '';
const loadData = async n => { const r = await ENV.ASSETS.fetch(new Request(ORIGIN + '/data/' + n)); if (!r.ok) throw new Error('data/' + n + ' HTTP ' + r.status); return r.json(); };
// ---- horários programados (GTFS do Horários do Funchal + SIGA), gerados por tools/build-gtfs.js em data/
const sj = new Map();
const sget = n => { if (!sj.has(n)) sj.set(n, loadData(n).catch(e => { sj.delete(n); throw e; })); return sj.get(n); };
const nrm = s => String(parseInt(s, 10));
const sLines = async () => (await sget('lines.json')).lines;
const activeSet = async d => new Set((await sget('cal.json'))[d] || []);
const prevDay = d => new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8) - 1)).toISOString().slice(0, 10).replace(/-/g, '');
const hhmm = s => hms(s).slice(0, 5);
const sResolve = async id => { if (id.includes(':')) return id; const f = (await sLines()).find(l => l.op === 'hf' && nrm(l.num) === nrm(id)); return f && f.id; }; // id da API do HF -> linha do GTFS
const sRaw = key => once('sr:' + key, async () => { // percursos com forma descodificada e distâncias acumuladas
  const d = await sget('l/' + key.replace(':', '-') + '.json');
  for (const p of d.p) { let a = 0, o = 0; p.g = []; for (let i = 0; i < p.sh.length; i += 2) { a += p.sh[i]; o += p.sh[i + 1]; p.g.push([a / 1e5, o / 1e5]); }
    p.c = [0]; for (let i = 1; i < p.g.length; i++) p.c.push(p.c[i - 1] + hav(p.g[i - 1][0], p.g[i - 1][1], p.g[i][0], p.g[i][1])); }
  return d; });
const sLine = key => once('sl:' + key, async () => { const [d, st] = await Promise.all([sRaw(key), sget('stops.json')]);
  return { id: key, sid: 'gtfs', sched: true, patterns: d.p.map((p, i) => ({ id: key + '#' + i, route: key, headsign: p.h,
    stops: p.s.map(id => { const s = st[id] || [id, id, 0, 0]; return { id, num: s[0], name: s[1], lat: s[2], lon: s[3] }; }), shape: p.g })) }; });

function posAt(p, st, i, f) { // entre a paragem i e i+1, seguindo a forma do percurso
  const a = p.si[i], b = p.si[i + 1];
  if (!p.g.length || b - a < 1) { const A = st[p.s[i]], B = st[p.s[i + 1]]; return [A[2] + (B[2] - A[2]) * f, A[3] + (B[3] - A[3]) * f]; }
  const tg = p.c[a] + (p.c[b] - p.c[a]) * f; let k = a; while (k < b - 1 && p.c[k + 1] < tg) k++;
  const u = Math.max(0, Math.min(1, (tg - p.c[k]) / ((p.c[k + 1] - p.c[k]) || 1)));
  return [p.g[k][0] + (p.g[k + 1][0] - p.g[k][0]) * u, p.g[k][1] + (p.g[k + 1][1] - p.g[k][1]) * u]; }

const sDays = async () => { const t = today(), y = prevDay(t); const [A, B] = await Promise.all([activeSet(t), activeSet(y)]); return [[A, 0], [B, 86400]]; };

// autocarros "a circular agora" segundo o horário (sem GPS): posição estimada ao longo do percurso
async function sVehicles(keys) {
  const days = await sDays(), now = localSec(), st = await sget('stops.json'), all = await sLines(), out = [];
  for (const key of keys) { const info = all.find(l => l.id === key); let d; try { d = await sRaw(key); } catch { continue; } if (!info) continue;
    d.p.forEach((p, pi) => { for (const [si, start, ti] of p.t) for (const [set, off] of days) {
      if (!set.has(d.sv[si])) continue; const t = now + off, o = p.tm[ti]; if (t < start || t > start + o[o.length - 1]) continue;
      let i = 0; while (i < o.length - 2 && start + o[i + 1] <= t) i++;
      const t0 = start + o[i], t1 = start + o[i + 1], f = t1 > t0 ? (t - t0) / (t1 - t0) : 0, [lat, lon] = posAt(p, st, i, f), ls = st[p.s[i]], ns = st[p.s[i + 1]];
      out.push({ vehicle: pi + '-' + start, line: info.num, short: info.short, color: info.color, op: info.op, headsign: p.h, dir: p.d, lat, lon, speed: null, delay: null, ref: null,
        last: { num: ls[0], name: ls[1] }, next: { num: ns[0], name: ns[1], eta: Math.max(0, Math.round(t1 - t)) }, idx: i, total: p.s.length,
        depSched: hms(start), depReal: null, depKind: null, sched: true,
        tl: p.s.map((id, k) => { const z = st[id]; return [z ? z[0] : id, z ? z[1] : id, o[k] == null ? null : start + o[k]]; }) }); } }); }
  return out; }

// próximas passagens numa paragem, só para as linhas indicadas
async function sStop(id, keys) {
  const days = await sDays(), now = localSec(), all = await sLines(), out = [];
  for (const key of keys) { const info = all.find(l => l.id === key); let d; try { d = await sRaw(key); } catch { continue; } if (!info) continue;
    for (const p of d.p) { const k = p.s.indexOf(id); if (k < 0 || k === p.s.length - 1) continue;
      for (const [si, start, ti] of p.t) for (const [set, off] of days) { if (!set.has(d.sv[si])) continue; const t = start + p.tm[ti][k], diff = t - off - now; if (diff < -60 || diff > 4 * 3600) continue;
        out.push({ line: info.num, short: info.short, color: info.color, headsign: p.h, sched: hhmm(t), display: diff < 60 ? 'agora' : diff < 3600 ? Math.round(diff / 60) + ' min' : hhmm(t), live: false, stat: true, eta: Math.max(0, diff), delay: null, vehicle: null, atStop: false }); } } }
  return out.sort((a, b) => a.eta - b.eta).slice(0, 12); }

// horário de hoje: partidas da 1.ª paragem de cada percurso (minutos desde as 00:00)
async function sTimetable(key) {
  const [A] = (await sDays())[0], st = await sget('stops.json'), d = await sRaw(key), info = (await sLines()).find(l => l.id === key), m = new Map();
  for (const p of d.p) { const times = [...new Set(p.t.filter(x => A.has(d.sv[x[0]])).map(x => Math.round(x[1] / 60)))]; if (!times.length) continue;
    const from = st[p.s[0]] ? st[p.s[0]][1] : '', to = st[p.s[p.s.length - 1]] ? st[p.s[p.s.length - 1]][1] : '', k = from + '|' + p.h + '|' + to, cur = m.get(k);
    if (cur) cur.times = [...new Set([...cur.times, ...times])]; else m.set(k, { headsign: p.h, from, to, times }); }
  const patterns = [...m.values()].map(x => ({ ...x, times: x.times.sort((a, b) => a - b) })).sort((a, b) => b.times.length - a.times.length);
  return { id: key, date: today(), name: info && info.name, patterns }; }

// lista de linhas: HF ao vivo (API) + CAM e Rodoeste do GTFS; se a API do HF falhar, as linhas do HF vêm também do GTFS
async function allLines() {
  const S = await sLines().catch(() => []); let live = null;
  try { live = (await lines()).map(x => ({ id: x.line_short_name, num: x.numero_novo, name: x.nome, color: '#' + x.route_color, pdf: x.route_url, op: 'hf', short: x.line_short_name })); } catch (e) { if (!S.length) throw e; }
  const stat = S.filter(l => !live || l.op !== 'hf').map(l => ({ id: l.id, num: l.num, name: l.name, color: l.color, pdf: l.pdf, op: l.op, short: l.short, sched: true, fb: !live }));
  return live ? [...live, ...stat] : stat; }

async function allVehicles(ids, keepTl) {
  const live = ids.filter(i => !i.includes(':')), stat = ids.filter(i => i.includes(':')), out = { at: hms(localSec()), vehicles: [], fallback: false };
  if (live.length) { try { const r = await vehicles(live); out.at = r.at; out.vehicles.push(...r.vehicles); }
    catch (e) { const ks = (await Promise.all(live.map(sResolve).map(p => p.catch(() => null)))).filter(Boolean); if (!ks.length) throw e; stat.push(...ks); out.fallback = true; } }
  if (stat.length) out.vehicles.push(...await sVehicles([...new Set(stat)]));
  out.vehicles.sort((a, b) => a.short.localeCompare(b.short, 'pt', { numeric: true }) || String(a.vehicle).localeCompare(String(b.vehicle), 'pt', { numeric: true }));
  if (!keepTl) out.vehicles = out.vehicles.map(({ tl, ...v }) => v);
  return out; }

async function anyLine(id) {
  if (id.includes(':')) return sLine(id);
  try { return await lineData(id); } catch (e) { const k = await sResolve(id).catch(() => null); if (!k) throw e; return sLine(k); } }

const J = (b, c = 200) => new Response(JSON.stringify(b), { status: c, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' } });

// ================= monitorização (painel /admin) =================
const mon = new Map(), fails = new Map(), STALE = 20000;
let T0 = 0;
const MON = { ids: '', chunks: [], at: [], sched: { at: 0, items: [] }, api: { ok: null, ms: null, err: null, at: 0 } };
const nk = x => /^\d+$/.test(String(x)) ? String(parseInt(x, 10)) : String(x);
const fmtT = ms => ms ? new Intl.DateTimeFormat('pt-PT', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(ms) : null;
const errTxt = e => { const m = String((e && e.message) || e || 'erro'); return /subrequest/i.test(m) ? 'Limite de pedidos do Cloudflare atingido neste momento (o painel tenta de novo sozinho)' : m.slice(0, 160); };
// ---- histórico real (pontualidade em 30 dias + último sinal por linha)
const HIST = { last: {}, trips: {}, pend: {} };
function record(x, now) {
  const l = nk(x.line);
  HIST.last[l] = { t: now, vehicle: x.vehicle, headsign: x.headsign };
  if (x.trip && x.delay != null && x.idx >= 1) { const d = Math.round(x.delay / 30) * 30; (HIST.trips[l] ||= {})[today() + '|' + x.trip] = d; HIST.pend[l + '|' + x.trip] = [today(), l, x.trip, d]; }
}
const addDays = (d, k) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8) + k)).toISOString().slice(0, 10).replace(/-/g, '');
function mergeHist(o) {
  if (!o) return;
  for (const [l, v] of Object.entries(o.last || {})) if (!HIST.last[l] || v.t > HIST.last[l].t) HIST.last[l] = v;
  for (const [l, v] of Object.entries(o.trips || {})) HIST.trips[l] = { ...v, ...HIST.trips[l] };
  const min = addDays(today(), -30);
  for (const m of Object.values(HIST.trips)) for (const k in m) if (k.slice(0, 8) < min) delete m[k];
}
function punct(line) {
  const d = Object.values(HIST.trips[nk(line)] || {}).sort((a, b) => a - b), n = d.length;
  return { n, days: 30, pct: n ? Math.round(d.filter(x => x <= 180).length / n * 100) : null, median: n ? Math.round(d[n >> 1] / 60) : null };
}
async function linesBoard(from) {
  const all = await sLines(), t = today(), now = localSec(), tn = Date.now(), days = [];
  for (let k = -7; k <= 7; k++) days.push([k, await activeSet(addDays(t, k))]);
  const out = [];
  for (const info of all.slice(from, from + 8)) {
    let d; try { d = await sget('l/' + info.id.replace(':', '-') + '.json'); } catch { continue; }
    let prev = null, next = null, run = null;
    for (const p of d.p) for (const [si, start, ti] of p.t) for (const [k, set] of days) {
      if (!set.has(d.sv[si])) continue;
      const a = k * 86400 + start, end = a + p.tm[ti][p.tm[ti].length - 1], trip = { a, end, headsign: p.h };
      if (a <= now) { if (!prev || a > prev.a) prev = trip; if (now < end && (!run || a < run.a)) run = trip; }
      else if (!next || a < next.a) next = trip;
    }
    const s = info.op === 'hf' ? HIST.last[nk(info.num)] : null, age = s ? Math.round((tn - s.t) / 1000) : null;
    const status = info.op !== 'hf' ? 'sem-gps' : age != null && age <= 180 ? 'ok' : run && now - run.a >= 120 ? 'sem-sinal' : run ? 'a-partir' : next && next.a < 86400 ? 'espera' : 'fim';
    const f = x => x && { time: hhmm((x.a % 86400 + 86400) % 86400), day: Math.floor(x.a / 86400), arrive: hhmm((x.end % 86400 + 86400) % 86400), headsign: x.headsign };
    out.push({ short: info.short, num: info.num, op: info.op, color: info.color, name: info.name, status, prev: f(prev), next: f(next),
      last: s ? { at: new Intl.DateTimeFormat('pt-PT', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(s.t), age, vehicle: s.vehicle, headsign: s.headsign } : null });
  }
  return { lines: out, next: from + 8 < all.length ? from + 8 : null };
}
function track(list) { // regista a última vez que cada autocarro foi visto com sinal
  const now = Date.now();
  for (const x of list) { if (x.sched) continue;
    record(x, now);
    const k = x.vehicle + '|' + x.line, p = mon.get(k), moved = !p || hav(p.lat, p.lon, x.lat, x.lon) >= 8;
    mon.set(k, { vehicle: x.vehicle, line: x.line, short: x.short, dir: x.dir == null ? null : x.dir, headsign: x.headsign, depSched: x.depSched, depReal: x.depReal, depKind: x.depKind,
      delay: x.delay == null ? null : x.delay, speed: x.speed == null ? null : x.speed, lat: x.lat, lon: x.lon, idx: x.idx, total: x.total,
      seen: now, moved: moved ? now : p.moved, first: p ? p.first : now }); }
  if (mon.size > 800) for (const [k, v] of mon) if (now - v.seen > 3 * 3600e3) mon.delete(k);
}
async function monitor(maintState, persist) {
  const now = Date.now(); T0 = T0 || now;
  let ids = []; try { ids = ((await lines()) || []).map(x => x.line_short_name).filter(Boolean); } catch (e) { MON.api = { ok: false, ms: null, err: errTxt(e), at: now }; }
  if (ids.length) { const sig = ids.join(','); if (sig !== MON.ids) { MON.ids = sig; MON.chunks = []; MON.at = []; for (let i = 0; i < ids.length; i += MON_CHUNK) MON.chunks.push(ids.slice(i, i + MON_CHUNK)); } }
  // vai buscar TODAS as linhas, uns grupos de cada vez (o Cloudflare limita os pedidos por visita)
  const auto = now - (MON.auto || 0) < 300000;
  if (auto) { MON.chunks.forEach((c, i) => MON.at[i] = now); MON.api = { ok: true, ms: null, err: null, at: now, auto: true }; }
  let did = 0;
  for (const i of MON.chunks.map((c, n) => n).sort((a, b) => (MON.at[a] || 0) - (MON.at[b] || 0))) {
    if (did >= MON_PER_CALL || now - (MON.at[i] || 0) < STALE) break;
    const t1 = Date.now(); MON.at[i] = t1; vcache.delete(MON.chunks[i].join(','));
    try { await vehicles(MON.chunks[i]); MON.api = { ok: true, ms: Date.now() - t1, err: null, at: Date.now() }; }
    catch (e) { MON.api = { ok: false, ms: Date.now() - t1, err: errTxt(e), at: Date.now() }; MON.at[i] = t1 - STALE + 5000; }
    did++; }
  // viagens que, pelo horário (GTFS), deviam estar a circular (calculado de 20 em 20 s)
  if (!did) try { const keys = (await sLines()).filter(l => l.op === 'hf').map(l => l.id), from = (MON.sched.pos || 0) % (keys.length || 1); MON.sched.pos = from + 6; MON.sched.by ||= {};
    for (const k of keys.slice(from, from + 6)) MON.sched.by[k] = (await sVehicles([k])).map(s => ({ line: s.line, short: s.short, dir: s.dir, headsign: s.headsign, depSched: s.depSched, lat: s.lat, lon: s.lon, idx: s.idx, total: s.total }));
    MON.sched.items = Object.values(MON.sched.by).flat(); } catch {}
  const rows = [], entries = [...mon.values()].filter(m => now - m.seen < 2 * 3600e3);
  for (const m of entries) {
    const age = Math.round((now - m.seen) / 1000), still = Math.round((now - m.moved) / 1000), end = m.idx >= m.total - 1;
    if (age > (end ? 600 : 1200)) continue;
    const st = end ? 'terminou' : age <= 150 ? (still > 300 ? 'parado' : 'ok') : age <= 300 ? 'fraco' : 'perdido';
    rows.push({ kind: 'gps', vehicle: m.vehicle, line: m.line, short: m.short, dir: m.dir, headsign: m.headsign, depSched: m.depSched, depReal: m.depReal, depKind: m.depKind,
      depDiff: m.depSched && m.depReal ? Math.round((sec(m.depReal) - sec(m.depSched)) / 60) : null, delay: m.delay, speed: m.speed,
      lastSignal: fmtT(m.seen), age, stillFor: still, lat: m.lat, lon: m.lon, idx: m.idx, total: m.total, status: st }); }
  const nowS = localSec();
  for (const s of MON.sched.items) { const ds = sec(s.depSched); if (nowS - ds < 120 && nowS - ds >= 0) continue;
    if (entries.some(m => nk(m.line) === nk(s.line) && m.depSched && Math.abs(sec(m.depSched) - ds) <= 240)) continue;
    rows.push({ kind: 'horario', vehicle: null, line: s.line, short: s.short, dir: s.dir == null ? null : s.dir, headsign: s.headsign, depSched: s.depSched, depReal: null, depKind: null, depDiff: null, delay: null, speed: null,
      lastSignal: null, age: null, stillFor: null, lat: s.lat, lon: s.lon, idx: s.idx, total: s.total, status: 'sem-sinal' }); }
  const order = ['perdido', 'sem-sinal', 'fraco', 'parado', 'ok', 'terminou'], summary = { ok: 0, parado: 0, fraco: 0, perdido: 0, 'sem-sinal': 0, terminou: 0 };
  for (const r of rows) summary[r.status]++;
  rows.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || String(a.short).localeCompare(String(b.short), 'pt', { numeric: true }) || String(a.depSched).localeCompare(String(b.depSched)));
  let gtfs = []; try { gtfs = ((await sget('lines.json')).feeds || []).map(f => ({ publisher: f.publisher, start: f.start, end: f.end, expired: !!f.end && String(f.end) < today() })); } catch {}
  const covered = MON.chunks.reduce((n, c, i) => n + (now - (MON.at[i] || 0) < STALE * 2.5 ? c.length : 0), 0);
  return { at: fmtT(now), now, api: MON.api, cover: { lines: covered, total: ids.length }, gtfs, summary, tracked: mon.size, rows,
    maintenance: { on: !!maintState.on, since: maintState.since || null, persist },
    server: { uptime: Math.round((now - T0) / 1000), rss: typeof process !== 'undefined' && process.memoryUsage ? process.memoryUsage().rss : null } };
}
const bad = (ip, ok) => { const now = Date.now(); let f = fails.get(ip); if (!f || now - f.t > 60000) f = { n: 0, t: now };
  if (ok) { fails.delete(ip); return false; } f.n++; fails.set(ip, f); return true; };
const blocked = ip => { const f = fails.get(ip); return !!f && f.n >= 8 && Date.now() - f.t < 60000; };
const FALLBACK = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Em manutenção</title><body style="font:16px system-ui;display:grid;place-items:center;min-height:100vh;margin:0;background:#FBB900;color:#1d1500;text-align:center"><div><h1>Estamos em manutenção</h1><p>Voltamos em breve.</p></div>';

const same = (x, y) => { x = String(x); y = String(y); let d = x.length ^ y.length; for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0); return d === 0; };
const MON_CHUNK = 4, MON_PER_CALL = 1;
let maintMem = { on: false, since: null }, maintAt = 0;
async function getMaint(env) { if (Date.now() - maintAt < 5000) return maintMem;
  if (env.STATE) { try { maintMem = (await env.STATE.get('maintenance', 'json')) || { on: false, since: null }; } catch {} } maintAt = Date.now(); return maintMem; }
async function setMaint(env, on) { maintMem = { on: !!on, since: on ? Date.now() : null }; maintAt = Date.now(); if (env.STATE) await env.STATE.put('maintenance', JSON.stringify(maintMem)); return maintMem; }
async function asset(env, origin, p) { let r = await env.ASSETS.fetch(new Request(origin + p));
  for (let i = 0; i < 2 && r.status >= 300 && r.status < 400; i++) { const l = r.headers.get('location'); if (!l) break; r = await env.ASSETS.fetch(new Request(new URL(l, origin + p))); } return r; }
const HTMLH = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' };
async function adminApi(req, u, env) {
  const tok = env.ADMIN_TOKEN;
  if (!tok) return J({ error: 'ADMIN_TOKEN não está definido (Cloudflare Pages > Settings > Variables and Secrets).' }, 403);
  const ip = req.headers.get('cf-connecting-ip') || '?';
  if (blocked(ip)) return J({ error: 'Demasiadas tentativas. Espera 1 minuto.' }, 429);
  if (bad(ip, same((req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''), tok))) return J({ error: 'Token inválido.' }, 401);
  const m = await getMaint(env);
  if (u.pathname === '/api/admin/collect') return J(await collect(env, +u.searchParams.get('g') || 0));
  await loadDb(env);
  if (u.pathname === '/api/admin/lines') return J(await linesBoard(+u.searchParams.get('from') || 0));
  if (u.pathname === '/api/admin/monitor') return J({ ...(await monitor(m, !!env.STATE)), collect: { db: !!env.DB, auto: Date.now() - (MON.auto || 0) < 300000 } });
  if (u.pathname === '/api/admin/maintenance' && req.method === 'POST') { if (!env.STATE) return J({ error: 'Falta ligar o KV «STATE» ao projeto (sem ele o modo de manutenção não consegue funcionar).' }, 409); let b = {}; try { b = await req.json(); } catch {} const r = await setMaint(env, b.on === true); return J({ on: r.on, since: r.since, persist: !!env.STATE }); }
  return J({ error: 'not found' }, 404);
}

// ---- base de dados D1 (variável «DB»): autocarros vistos e atraso de cada viagem
let dbReady = false, dbAt = 0;
const written = {};
async function initDb(db) { if (dbReady) return;
  await db.batch([db.prepare('CREATE TABLE IF NOT EXISTS bus (line TEXT, vehicle TEXT, seen INTEGER, data TEXT, PRIMARY KEY (line, vehicle)) WITHOUT ROWID'),
    db.prepare('CREATE TABLE IF NOT EXISTS trips (line TEXT, day TEXT, trip TEXT, delay INTEGER, PRIMARY KEY (line, day, trip)) WITHOUT ROWID')]); dbReady = true; }
async function loadDb(env) {
  if (!env.DB || Date.now() - dbAt < 30000) return;
  await initDb(env.DB);
  const { results } = await env.DB.prepare('SELECT line, seen, data FROM bus').all(), now = Date.now();
  for (const r of results) {
    if (r.line === '_cron') { MON.auto = r.seen; continue; }
    const m = JSON.parse(r.data), k = m.vehicle + '|' + m.line;
    if (!HIST.last[r.line] || r.seen > HIST.last[r.line].t) HIST.last[r.line] = { t: r.seen, vehicle: m.vehicle, headsign: m.headsign };
    if (now - r.seen < 2 * 3600e3 && (!mon.has(k) || r.seen > mon.get(k).seen)) { mon.set(k, m); written[k] = r.seen; }
  }
  dbAt = now;
}
const PUT_BUS = 'INSERT INTO bus VALUES (?1,?2,?3,?4) ON CONFLICT (line, vehicle) DO UPDATE SET seen=excluded.seen, data=excluded.data WHERE excluded.seen > bus.seen';
const saved = {};
async function flush(env) {
  if (!env.DB) return 0;
  const now = Date.now(), q = [], done = [];
  const bus = [...mon].filter(([k, m]) => now - m.seen < 600000 && m.seen - (written[k] || 0) >= 45000), pend = Object.entries(HIST.pend);
  if (!bus.length && !pend.length) return 0;
  await initDb(env.DB);
  const put = env.DB.prepare(PUT_BUS), trip = env.DB.prepare('INSERT INTO trips VALUES (?1,?2,?3,?4) ON CONFLICT (line, day, trip) DO UPDATE SET delay=excluded.delay WHERE delay <> excluded.delay');
  for (const [k, m] of bus) { q.push(put.bind(nk(m.line), String(m.vehicle), m.seen, JSON.stringify(m))); done.push(() => { written[k] = m.seen; }); }
  for (const [k, v] of pend) { const [day, l, t, d] = v;
    if (saved[day + k] === d) { delete HIST.pend[k]; continue; }
    q.push(trip.bind(l, day, t, d)); done.push(() => { saved[day + k] = d; if (HIST.pend[k] === v) delete HIST.pend[k]; }); }
  if (q.length) await env.DB.batch(q);
  done.forEach(f => f()); // só dá como gravado se a base de dados aceitou
  return q.length;
}
// chamado pelo worker «recolha»: um grupo de 2 linhas por pedido (limite de pedidos do Cloudflare)
async function collect(env, g) {
  if (!env.DB) throw new Error('Falta ligar a base de dados D1 «DB» ao projeto.');
  await loadDb(env);
  const ids = ((await lines()) || []).map(x => x.line_short_name).filter(Boolean), groups = Math.ceil(ids.length / 2);
  const part = ids.slice(g * 2, g * 2 + 2); MON.lost = 0;
  let err = null; if (part.length) try { await vehicles(part); } catch (e) { err = errTxt(e); console.log('recolha grupo ' + g + ': ' + err); }
  if (MON.lost) console.log('recolha grupo ' + g + ': ' + MON.lost + ' paragens sem resposta');
  const count = await flush(env), now = Date.now();
  if (!err) await env.DB.prepare(PUT_BUS).bind('_cron', '0', now, '{}').run();
  if (g === 0 && new Date().getUTCMinutes() < 2) await env.DB.prepare('DELETE FROM trips WHERE day < ?1').bind(addDays(today(), -30)).run();
  return { groups, saved: count, error: err, lost: MON.lost };
}
async function punctDb(env, line) {
  if (env.DB) { await initDb(env.DB); const l = nk(line);
    const { results } = await env.DB.prepare('SELECT day, trip, delay FROM trips WHERE line = ?1 AND day >= ?2').bind(l, addDays(today(), -30)).all();
    HIST.trips[l] = Object.fromEntries(results.map(r => [r.day + '|' + r.trip, r.delay])); }
  return punct(line);
}

export default {
  async fetch(req, env, ctx) {
    const res = await app.fetch(req, env);
    ctx.waitUntil(flush(env).catch(e => console.log('gravação: ' + e.message)));
    return res;
  }
};
const app = {
  async fetch(req, env) {
    const u = new URL(req.url), q = Object.fromEntries(u.searchParams); ENV = env; ORIGIN = u.origin;
    T0 = T0 || Date.now();
    try {
      if (u.pathname === '/admin' || u.pathname === '/admin/') { const r = await asset(env, u.origin, '/admin/'); return new Response(r.body, { status: r.status, headers: HTMLH }); }
      if (u.pathname.startsWith('/api/admin/')) return await adminApi(req, u, env);
      if ((await getMaint(env)).on) { if (u.pathname.startsWith('/api/') || u.pathname.startsWith('/tiles/')) return J({ error: 'Em manutenção' }, 503);
        const r = await asset(env, u.origin, '/manutencao/'); return new Response(r.ok ? r.body : FALLBACK, { status: 503, headers: HTMLH }); }
      const m = u.pathname.match(/^\/tiles\/(\d+)\/(\d+)\/(\d+)\.png$/);
      if (m) {
        const r = await fetch(TILES + m[1] + '/' + m[2] + '/' + m[3] + '.png', { headers: UA, cf: { cacheTtl: 86400, cacheEverything: true } });
        if (!r.ok) return new Response('tile ' + r.status, { status: 502 });
        return new Response(r.body, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } });
      }
      if (u.pathname === '/api/lines') return J(await allLines());
      if (u.pathname === '/api/line') return J(await anyLine(q.line));
      if (u.pathname === '/api/vehicles') return J(await allVehicles((q.lines || '').split(',').filter(Boolean)));
      if (u.pathname === '/api/stop') return J(q.lines ? await sStop(q.id, (await Promise.all(q.lines.split(',').map(sResolve))).filter(Boolean)) : await stopInfo(q.id));
      if (u.pathname === '/api/trip') { const r = await allVehicles((q.lines || '').split(',').filter(Boolean), true), v = r.vehicles.find(x => String(x.vehicle) === q.k && String(x.line) === q.line); return J({ tl: v ? v.tl : null }); }
    if (u.pathname === '/api/timetable') { const k = await sResolve(q.line); return k ? J(await sTimetable(k)) : J({ error: 'linha sem horário' }, 404); }
      if (u.pathname === '/api/table') return J(await tableData(q.line));
      if (u.pathname === '/api/punct') return J(await punctDb(env, q.line || ''));
      if (u.pathname === '/api/alerts') return J(await alerts());
      if (u.pathname.startsWith('/api/')) return J({ error: 'not found' }, 404);
      return env.ASSETS.fetch(req);
    } catch (e) { return J({ error: String(e.message || e) }, 502); }
  }
};
