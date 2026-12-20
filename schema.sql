-- Dashboard Scrum OpenBot v1.2 — Cloudflare D1 schema + seed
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
  number INTEGER,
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
  kind TEXT NOT NULL CHECK(kind IN ('sprint','deploy')),
  approved_by TEXT NOT NULL DEFAULT 'Fred',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked','superseded')),
  revoked_at INTEGER CHECK(revoked_at IS NULL OR revoked_at >= 0),
  superseded_by INTEGER REFERENCES approvals(id)
);
-- Só uma aprovação ativa por cartão/tipo; histórico revogado preservado.
CREATE UNIQUE INDEX IF NOT EXISTS idx_approvals_one_active
  ON approvals(card_id, kind) WHERE status = 'active';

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


-- Wake Fase 1 v4 (v1.2): preparado mas INATIVO por omissão.
-- Kill switches: wake_control.enabled=0 e env WAKE_ENABLED!=1 bloqueiam.
CREATE TABLE IF NOT EXISTS wake_control (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  updated_at INTEGER NOT NULL DEFAULT 0 CHECK(updated_at >= 0),
  updated_by TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO wake_control (id, enabled) VALUES (1, 0);

CREATE TABLE IF NOT EXISTS quota_status (
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('available','exhausted','unknown','error')),
  source TEXT NOT NULL,
  observed_at INTEGER NOT NULL CHECK(observed_at >= 0),
  reset_at INTEGER CHECK(reset_at IS NULL OR reset_at >= 0),
  detail TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(provider, model, observed_at, source)
);

CREATE TABLE IF NOT EXISTS wake_jobs_v2 (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id),
  approval_id INTEGER NOT NULL REFERENCES approvals(id),
  dedupe_key TEXT NOT NULL UNIQUE,
  agent TEXT NOT NULL CHECK(agent IN ('Coordenador','Programador','Revisor','Investigador')),
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN (
    'claimed','wake_requested','waiting_online','webhook_sent',
    'completed','failed','unknown','waiting_quota')),
  quota_observed_at INTEGER CHECK(quota_observed_at IS NULL OR quota_observed_at >= 0),
  blocked_quota_observed_at INTEGER
    CHECK(blocked_quota_observed_at IS NULL OR blocked_quota_observed_at >= 0),
  event_id TEXT UNIQUE,
  error_code TEXT,
  created_at INTEGER NOT NULL CHECK(created_at >= 0),
  updated_at INTEGER NOT NULL CHECK(updated_at >= 0),
  lease_expires_at INTEGER NOT NULL CHECK(lease_expires_at >= created_at),
  UNIQUE(card_id, approval_id)
);

CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  nonce TEXT NOT NULL UNIQUE,
  card_id TEXT NOT NULL REFERENCES cards(id),
  approval_id INTEGER NOT NULL REFERENCES approvals(id),
  status TEXT NOT NULL DEFAULT 'received'
    CHECK(status IN ('received','validated','processed','rejected_replay','rejected_invalid')),
  received_at INTEGER NOT NULL CHECK(received_at >= 0),
  expires_at INTEGER NOT NULL CHECK(expires_at >= received_at)
);

CREATE TRIGGER IF NOT EXISTS wake_jobs_v2_transition
BEFORE UPDATE OF state ON wake_jobs_v2
WHEN NEW.state <> OLD.state AND NOT (
  (OLD.state = 'claimed' AND NEW.state IN ('wake_requested','waiting_quota','failed')) OR
  (OLD.state = 'waiting_quota' AND NEW.state IN ('claimed','failed')) OR
  (OLD.state = 'wake_requested' AND NEW.state IN ('waiting_online','failed','unknown')) OR
  (OLD.state = 'waiting_online' AND NEW.state IN ('webhook_sent','failed','unknown')) OR
  (OLD.state = 'webhook_sent' AND NEW.state IN ('completed','unknown'))
)
BEGIN
  SELECT RAISE(ABORT, 'transicao wake invalida');
END;

CREATE UNIQUE INDEX IF NOT EXISTS idx_cards_number ON cards(number);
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
INSERT OR IGNORE INTO cards (id,number,title,description,app,type,priority,effort,agent,column_name,acceptance_criteria,risks) VALUES
  ('solar-auth-failclosed',1,'Corrigir authOk fail-closed','lib/db.js aceita pedidos se DASH_PASSWORD faltar. Passar a fail-closed.','Painel Solar','correcao','alta','S','Programador','backlog','Sem DASH_PASSWORD, API devolve 503/401; com senha errada 401; com senha certa funciona. Teste registado como evidência.','Não partir acesso atual em produção.'),
  ('solar-xss-nf',2,'Corrigir cadeia XSS nf + innerHTML','api/fatura.js aceita nf sem regex suficiente e index.html mostra em innerHTML sem escapar.','Painel Solar','correcao','alta','M','Programador','backlog','nf validado por regex no servidor; HTML escapado na apresentação; teste com payload inofensivo não executa.','Rever restantes innerHTML com dados/PDF.'),
  ('solar-senha-session',3,'Senha só em sessionStorage por omissão','Evitar guardar senha em localStorage por omissão.','Painel Solar','melhoria','media','S','Programador','backlog','Por omissão só sessionStorage; comportamento confirmado em teste.',''),
  ('openbot-passo5-restauro',4,'Passo 5: restauro do backup cifrado','Decifrar fora da máquina e testar restauro isolado.','OpenBot/Infra','teste','alta','M','Coordenador','publicado','Hash confere; restauro isolado com agentes e base de dados íntegra.','Chave privada nunca na máquina.'),
  ('openbot-passo6-quotas',5,'Passo 6: quotas e estabilidade','Medir máquina, providers gratuitos e gasto.','OpenBot/Infra','teste','media','S','Coordenador','publicado','Relatório com disco/RAM/CPU, gasto $0 e limites conhecidos; lacunas declaradas.','Cloudflare/Gemini por verificar sem sessão.'),
  ('openbot-wake',6,'Wake API sem confirmação do InstaBox','Decidir implementar sem perguntar assumindo risco ou manter manual. Fred: não perguntar nada.','OpenBot/Infra','infra','media','L','Coordenador','bloqueado','Decisão do Fred registada; se avançar, só tarefa real + quota, kill switch e anti-duplicação.','Suspensão conta/máquina, API key poderosa, duplicação.'),
  ('openbot-tutor-modelo',7,'Modelo principal do Tutor','Ollama não fiável. Sugestão: Cloudflare principal, Ollama reserva.','OpenBot/Infra','investigacao','baixa','S','Coordenador','bloqueado','Decisão do Fred; teste PT-PT e tool calling antes de fechar.','Tutor separado das apps.');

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

-- v1.2: remover Ideias. Migra cartões existentes para Backlog com
-- histórico, sem perda de dados. Idempotente: sem cartões em Ideias,
-- nenhum dos statements altera registos.
INSERT INTO card_history (card_id, actor, action, detail)
  SELECT id, 'Zé Programador', 'movido', 'ideias → backlog (migração v1.2: coluna Ideias removida)'
  FROM cards WHERE column_name = 'ideias';
UPDATE cards SET column_name = 'backlog', updated_at = datetime('now')
WHERE column_name = 'ideias';

-- Marca de conclusão: impede reaplicar o seed em cold starts seguintes,
-- incluindo ressuscitar cartões seed apagados pelo utilizador.
-- Contador nunca abaixo do maior número existente (seed fixo 1-7 incluído).
INSERT INTO schema_meta (key, value)
  SELECT 'card_number_counter', CAST(COALESCE(MAX(number),0) AS TEXT) FROM cards WHERE 1
  ON CONFLICT(key) DO UPDATE SET value = MAX(CAST(value AS INTEGER), CAST(excluded.value AS INTEGER));
INSERT INTO schema_meta (key, value) VALUES ('seed_version', '1.4')
ON CONFLICT(key) DO UPDATE SET value = '1.4', updated_at = datetime('now');
