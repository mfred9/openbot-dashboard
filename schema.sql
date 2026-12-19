-- Dashboard Scrum OpenBot v1.1 — Cloudflare D1 schema + seed
-- Fonte única do schema/seed. A API aplica-o automaticamente, um statement
-- de cada vez, na primeira utilização autenticada (a Console D1 rejeita
-- multi-statement). Também pode ser aplicado com Wrangler, se necessário.

CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  app TEXT NOT NULL DEFAULT 'Outra',
  type TEXT NOT NULL DEFAULT 'melhoria',
  priority TEXT NOT NULL DEFAULT 'media',
  effort TEXT NOT NULL DEFAULT 'M',
  agent TEXT DEFAULT '',
  column_name TEXT NOT NULL DEFAULT 'backlog',
  acceptance_criteria TEXT DEFAULT '',
  risks TEXT DEFAULT '',
  blocked_reason TEXT DEFAULT '',
  quota_model TEXT DEFAULT '',
  version TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS card_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id TEXT NOT NULL REFERENCES cards(id),
  actor TEXT NOT NULL DEFAULT 'Fred',
  action TEXT NOT NULL,
  detail TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS evidence (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id TEXT NOT NULL REFERENCES cards(id),
  kind TEXT NOT NULL DEFAULT 'teste',
  summary TEXT NOT NULL,
  link TEXT DEFAULT '',
  created_by TEXT NOT NULL DEFAULT 'Revisor',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id TEXT NOT NULL REFERENCES cards(id),
  kind TEXT NOT NULL, -- 'sprint' | 'deploy'
  approved_by TEXT NOT NULL DEFAULT 'Fred',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(card_id, kind)
);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT DEFAULT '',
  main_model TEXT DEFAULT '',
  reserve_model TEXT DEFAULT '',
  status TEXT DEFAULT 'idle',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS quota_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  model TEXT DEFAULT '',
  used TEXT DEFAULT '',
  limit_value TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS machine_status (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  state TEXT DEFAULT 'desconhecido',
  detail TEXT DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Preparada para fase 3 (wake); sem automação ativa no MVP.
CREATE TABLE IF NOT EXISTS wake_jobs (
  id TEXT PRIMARY KEY,
  card_id TEXT REFERENCES cards(id),
  state TEXT NOT NULL DEFAULT 'pendente', -- pendente|reservada|acordando|em_execucao|concluida|falhada|waiting_quota|unknown
  dedupe_key TEXT UNIQUE,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_cards_column ON cards(column_name);
CREATE INDEX IF NOT EXISTS idx_history_card ON card_history(card_id, created_at);
CREATE INDEX IF NOT EXISTS idx_evidence_card ON evidence(card_id);
CREATE INDEX IF NOT EXISTS idx_approvals_card ON approvals(card_id);

INSERT OR IGNORE INTO agents (id, name, role, main_model, reserve_model) VALUES
  ('coordenador','Coordenador/Monitor','Coordenar cartões e reportar','Gemini Flash-Lite','Ollama qwen2.5:3b'),
  ('programador','Programador','Implementar em branch/PR','OpenRouter GLM 5.3 free','Cloudflare GPT-OSS 120B'),
  ('revisor','Revisor/Testador','Rever e testar com evidência','NVIDIA GLM 5.3 Flash','Cloudflare GPT-OSS 120B'),
  ('investigador','Investigador','Documentação e pesquisa','Gemini Flash-Lite','OpenRouter Nemotron Ultra free');

INSERT OR IGNORE INTO machine_status (id, state, detail) VALUES
  (1, 'manual', 'Wake manual; automação por decidir');

-- Cartões iniciais reais
INSERT OR IGNORE INTO cards (id,title,description,app,type,priority,effort,agent,column_name,acceptance_criteria,risks) VALUES
  ('solar-auth-failclosed','Corrigir authOk fail-closed','lib/db.js aceita pedidos se DASH_PASSWORD faltar. Passar a fail-closed.','Painel Solar','correcao','alta','S','Programador','backlog','Sem DASH_PASSWORD, API devolve 503/401; com senha errada 401; com senha certa funciona. Teste registado como evidência.','Não partir acesso atual em produção.'),
  ('solar-xss-nf','Corrigir cadeia XSS nf + innerHTML','api/fatura.js aceita nf sem regex suficiente e index.html mostra em innerHTML sem escapar.','Painel Solar','correcao','alta','M','Programador','backlog','nf validado por regex no servidor; HTML escapado na apresentação; teste com payload inofensivo não executa.','Rever restantes innerHTML com dados/PDF.'),
  ('solar-senha-session','Senha só em sessionStorage por omissão','Evitar guardar senha em localStorage por omissão.','Painel Solar','melhoria','media','S','Programador','backlog','Por omissão só sessionStorage; comportamento confirmado em teste.',''),
  ('openbot-passo5-restauro','Passo 5: restauro do backup cifrado','Decifrar fora da máquina e testar restauro isolado.','OpenBot/Infra','teste','alta','M','Coordenador','publicado','Hash confere; restauro isolado com agentes e base de dados íntegra.','Chave privada nunca na máquina.'),
  ('openbot-passo6-quotas','Passo 6: quotas e estabilidade','Medir máquina, providers gratuitos e gasto.','OpenBot/Infra','teste','media','S','Coordenador','publicado','Relatório com disco/RAM/CPU, gasto $0 e limites conhecidos; lacunas declaradas.','Cloudflare/Gemini por verificar sem sessão.'),
  ('openbot-wake','Wake API sem confirmação do InstaBox','Decidir implementar sem perguntar assumindo risco ou manter manual. Fred: não perguntar nada.','OpenBot/Infra','infra','media','L','Coordenador','bloqueado','Decisão do Fred registada; se avançar, só tarefa real + quota, kill switch e anti-duplicação.','Suspensão conta/máquina, API key poderosa, duplicação.'),
  ('openbot-tutor-modelo','Modelo principal do Tutor','Ollama não fiável. Sugestão: Cloudflare principal, Ollama reserva.','OpenBot/Infra','investigacao','baixa','S','Coordenador','bloqueado','Decisão do Fred; teste PT-PT e tool calling antes de fechar.','Tutor separado das apps.');

UPDATE cards SET blocked_reason='Decisão do Fred pendente'
WHERE id IN ('openbot-wake','openbot-tutor-modelo') AND blocked_reason='';

INSERT OR IGNORE INTO approvals (card_id, kind) VALUES
  ('openbot-passo5-restauro','sprint'),('openbot-passo5-restauro','deploy'),
  ('openbot-passo6-quotas','sprint'),('openbot-passo6-quotas','deploy');

INSERT INTO evidence (card_id, kind, summary, created_by)
  SELECT 'openbot-passo5-restauro','teste','Restauro isolado: 754 MB, 1045 ficheiros, 5 agentes, base de dados íntegra; hash conferiu.','Revisor'
  WHERE NOT EXISTS (SELECT 1 FROM evidence WHERE card_id='openbot-passo5-restauro');
INSERT INTO evidence (card_id, kind, summary, created_by)
  SELECT 'openbot-passo6-quotas','teste','Disco 49%, RAM ~23%, OpenRouter/Groq $0, NVIDIA 40 rpm; Cloudflare/Gemini por verificar.','Coordenador'
  WHERE NOT EXISTS (SELECT 1 FROM evidence WHERE card_id='openbot-passo6-quotas');

INSERT INTO card_history (card_id, actor, action, detail)
  SELECT id,'Zé','criado','Cartão inicial real (seed v1.0)' FROM cards
  WHERE NOT EXISTS (SELECT 1 FROM card_history WHERE card_history.card_id=cards.id);

-- v1.1: remover Ideias. Migra cartões existentes para Backlog com
-- histórico, sem perda de dados. Idempotente: sem cartões em Ideias,
-- nenhum dos statements altera registos.
INSERT INTO card_history (card_id, actor, action, detail)
  SELECT id, 'Zé Programador', 'movido', 'ideias → backlog (migração v1.1: coluna Ideias removida)'
  FROM cards WHERE column_name = 'ideias';
UPDATE cards SET column_name = 'backlog', updated_at = datetime('now')
WHERE column_name = 'ideias';

-- Marca de conclusão: impede reaplicar o seed em cold starts seguintes,
-- incluindo ressuscitar cartões seed apagados pelo utilizador.
INSERT INTO schema_meta (key, value) VALUES ('seed_version', '1.1')
ON CONFLICT(key) DO UPDATE SET value = '1.1', updated_at = datetime('now');
