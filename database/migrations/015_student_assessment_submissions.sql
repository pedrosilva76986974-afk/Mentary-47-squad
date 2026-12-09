CREATE TABLE IF NOT EXISTS avaliacoes.respostas_aluno (
  application_id UUID NOT NULL REFERENCES avaliacoes.aplicacoes(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL CHECK (length(btrim(student_id)) BETWEEN 1 AND 200),
  answers JSONB NOT NULL,
  result JSONB NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (application_id, student_id)
);
