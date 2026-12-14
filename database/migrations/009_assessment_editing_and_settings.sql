ALTER TABLE avaliacoes.aplicacoes ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE avaliacoes.aplicacoes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS avaliacoes.revisoes (
  application_id UUID NOT NULL REFERENCES avaliacoes.aplicacoes(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  payload JSONB NOT NULL,
  results JSONB NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(application_id, revision)
);
CREATE TABLE IF NOT EXISTS avaliacoes.configuracoes_dashboard (
  school_id TEXT PRIMARY KEY,
  config JSONB NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
