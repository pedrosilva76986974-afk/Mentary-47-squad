-- Planos de recomposição sugeridos pela IA a partir das lacunas; só valem depois de aprovados.
CREATE TABLE IF NOT EXISTS avaliacoes.planos_recomposicao (
  id UUID PRIMARY KEY,
  school_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  focus JSONB NOT NULL,
  activities JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  model TEXT,
  reviewer TEXT,
  review_note TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS planos_recomposicao_turma ON avaliacoes.planos_recomposicao (school_id, class_id, created_at DESC);
