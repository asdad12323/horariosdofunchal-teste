// Worker à parte, com Cron «*/2 * * * *»: manda o site recolher os autocarros, mesmo sem visitas.
// Variáveis: SITE (ex.: https://o-teu-site.pages.dev) e ADMIN_TOKEN (Secret, o mesmo do site).
async function run(env) {
  const call = async g => {
    const r = await fetch(env.SITE.replace(/\/$/, '') + '/api/admin/collect?g=' + g, { headers: { authorization: 'Bearer ' + env.ADMIN_TOKEN } });
    if (!r.ok) { console.log('grupo ' + g + ': HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200)); return null; }
    return r.json();
  };
  const safe = g => call(g).catch(e => (console.log('grupo ' + g + ': ' + e.message), null));
  const first = (await safe(0)) || (await safe(0)); if (!first) return;
  let g = 1;
  await Promise.all([0, 1, 2].map(async () => { while (g < first.groups) await safe(g++); }));
}
export default { async scheduled(event, env, ctx) { ctx.waitUntil(run(env)); } };
