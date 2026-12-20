# Dashboard Scrum OpenBot v1.5

Quadro Kanban dos agentes: Backlog → Sprint → Em curso → Revisão/Teste → Pronto para deploy → Publicado / Concluído/Decidido + Bloqueado. Novos cartões entram no Backlog; a antiga coluna Ideias foi removida na v1.2 e cartões que lá estivessem migram para Backlog com histórico.
Tutor fora do quadro. Wake automático **não** está ativo no MVP.

## Stack

- HTML/CSS/JS estático (`index.html`, `styles.css`, `app.js`)
- Função serverless Vercel Node em `api/cards.js` (regras validadas no servidor)
- Persistência Cloudflare D1 via REST API (`lib/d1.js`), schema/seed em `schema.sql`
- Na primeira utilização autenticada, a API aplica `schema.sql` automaticamente,
  um statement de cada vez (`lib/init.js`), porque a Console D1 rejeita
  multi-statement. A marca `seed_version` em `schema_meta` impede reaplicar o
  seed, duplicar registos ou ressuscitar cartões seed apagados.

## Regras no servidor

- Sprint exige aprovação do Fred + critérios de aceitação.
- Pronto para deploy exige evidência de teste.
- Publicado exige aprovação de deploy do Fred + evidência. Deploy nunca automático.
- Concluído/Decidido (trabalho/decisões sem deploy) exige evidência.
- Aprovações Sprint/deploy são revogáveis pelo Fred (`revoke_approval`);
  reaprovação gera novo `approval_id` e substitui a revogada, com histórico.
- Botão «Copiar texto Claude/ChatGPT» em cada cartão: copia só a secção Claude/Chatgpt da descrição ou gera texto de revisão com bloco RESULTADO PARA O ZÉ.
- Cartões numerados #001… estáveis (backfill atómico por criação, contador atómico, nunca reutilizados), cor por projeto no cartão/legenda e projeto obrigatório ao criar/editar (validado no servidor).
- PWA instalável (v1.5): manifest + ícones 192/512 + service worker; API autenticada nunca em cache, navegação rede-primeiro para não ficar preso a versão antiga.
- Wake Fase 1 v4 preparado em `lib/wake.js` mas **inativo**: sem cron/adapters
  ligados, kill switches desligados por omissão (`WAKE_ENABLED` + `wake_control`),
  sem segredos. Ativação exige decisão separada do Fred.
- Só 1 cartão Em curso.
- Sem `DASH_PASSWORD`, acesso fechado (fail-closed).

## Setup (publicação, ainda não feita)

1. Cloudflare (conta `openbotfred`, gratuito): criar base D1 vazia. Não é preciso
   aplicar `schema.sql` manualmente; a API cria tabelas e seed na primeira
   utilização autenticada.
2. Criar token Cloudflare com permissão mínima D1 Edit só para essa base.
3. GitHub `mfred9`: repo privado novo com estes ficheiros.
4. Vercel (conta atual): projeto novo ligado ao repo.
5. Env vars na Vercel (valores só lá, nunca no repo/chat):

   | Variável | Uso |
   |---|---|
   | `DASH_PASSWORD` | Password de entrada no dashboard |
   | `CLOUDFLARE_ACCOUNT_ID` | Conta Cloudflare |
   | `CLOUDFLARE_D1_DATABASE_ID` | Base D1 dos cartões |
   | `CLOUDFLARE_API_TOKEN` | Token D1 de menor privilégio |

6. Deploy de produção só com aprovação explícita do Fred.

## Fases seguintes

- Fase 2: quotas por provedor e estado da máquina no topo (tabelas já existem).
- Fase 3: wake lê Sprint aprovado (`wake_jobs` preparada, inativa).
- Fase 4: aprovação de deploy no cartão, notificações e métricas.
