# horariosdofunchal
Mapa dos autocarros do Horários do Funchal em tempo real.

- Localização: botão ◎ (precisa de HTTPS ou localhost). Centra e faz zoom nos autocarros à volta.
- Menu ☰: horários por paragem (hoje) e avisos da operadora.
- `node server.js` (local) ou Cloudflare Pages com `_worker.js`.
- Novos endpoints: `/api/table?line=ID`, `/api/alerts`.
