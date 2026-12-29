# Funchal em tempo real

- **Horários do Funchal (ao vivo):** continua a vir da API, como antes.
- **CAM e Rodoeste (Rede SIGA):** vêm do GTFS em `data/`. Não têm GPS: os autocarros aparecem com a posição estimada pelo horário (contorno tracejado, "pelo horário").
- **Horários do Funchal (GTFS):** servem de reserva. Se a API do HF falhar, as linhas do HF passam a mostrar posições pelo horário em vez de ficarem vazias.

## Atualizar os horários (quando saírem GTFS novos)
Cada feed numa pasta própria, com os nomes normais (`agency.txt`, `routes.txt`, `trips.txt`, `stop_times.txt`, `stops.txt`, `shapes.txt`, `calendar_dates.txt`, `feed_info.txt`):

    node tools/build-gtfs.js pasta-hf pasta-siga data

Do feed SIGA só entram a CAM (agency 3) e a Rodoeste (agency 2); a agency 1 é o próprio HF.
Depois é só publicar de novo (`data/` vai junto com o site, cerca de 4 MB).

## Correr
- Node: `node server.js` (lê `data/` do disco)
- Cloudflare Pages: `_worker.js` lê `data/` pelos ficheiros estáticos (ASSETS)

## Painel de monitorização — `/admin`
Mostra, por autocarro: saída prevista, saída real, desvio, **último sinal**, há quanto tempo, e se o sinal está **ativo, parado, fraco, perdido ou sem sinal** (viagens que o horário GTFS diz que deviam estar na rua e nunca apareceram). Tem ainda estado da API do HF, validade dos GTFS, uptime do servidor, pesquisa, filtros e exportação CSV.

**Ativar (obrigatório):** define o segredo `ADMIN_TOKEN` (uma palavra-passe grande). Sem ele o painel fica desligado.
- Node: `ADMIN_TOKEN=a-tua-palavra-passe node server.js`
- Cloudflare Pages: Settings → Variables and Secrets → `ADMIN_TOKEN` (tipo Secret)

Depois abre `https://o-teu-site.pt/admin` e entra com esse token. Depois de 8 tentativas falhadas bloqueia 1 minuto.

> Com `node server.js`, o servidor vigia todas as linhas sozinho e guarda o último sinal e 30 dias de atrasos em `history.json`.
> No Cloudflare Pages não há processo sempre ligado: só recolhe enquanto há visitas, e só guarda com o KV `STATE`.

### Manter sempre ligado
    npm i -g pm2
    ADMIN_TOKEN=a-tua-palavra-passe pm2 start server.js --name autocarros
    pm2 save && pm2 startup

## Modo de manutenção
Interruptor no painel `/admin`. Ligado, todos os visitantes veem `manutencao/index.html` (estado 503) e a API responde 503; o `/admin` continua a funcionar. A página de manutenção recarrega sozinha quando desligares.
- Node: o estado fica guardado em `maintenance.json` (já está no `.gitignore`).
- **Cloudflare Pages: o KV é obrigatório.** Sem ele o interruptor fica desativado (o Cloudflare corre o site em vários "workers" e não partilham memória).
  1. Cloudflare → Storage & databases → KV → Create (nome: `funchal-state`).
  2. Projeto Pages → Settings → Bindings → Add → KV namespace → variável **`STATE`** → escolhe o namespace.
  3. Deployments → Retry deployment.
  A mudança chega a todos os visitantes em alguns segundos (no máximo ~1 min).

## Painel: como funciona a atualização
O painel pede os dados de 5 em 5 s, mas o servidor pergunta à API do Horários do Funchal por grupos de linhas, cada grupo de ~20 em ~20 s (o Cloudflare limita os pedidos por visita e assim não sobrecarregamos a API). O painel só trabalha enquanto o separador está visível.
O botão «Ver no site» abre o site normal já com a linha escolhida, centra o mapa no autocarro e abre o seu painel.
