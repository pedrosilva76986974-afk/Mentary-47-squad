CREATE SCHEMA IF NOT EXISTS cadastro;
CREATE TABLE IF NOT EXISTS cadastro.escolas (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS escolas_nome ON cadastro.escolas (lower(name));
CREATE TABLE IF NOT EXISTS cadastro.turmas (
  id UUID PRIMARY KEY,
  school_id UUID NOT NULL REFERENCES cadastro.escolas(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS turmas_nome ON cadastro.turmas (school_id, lower(name));
-- Alunos homônimos são permitidos.
CREATE TABLE IF NOT EXISTS cadastro.alunos (
  id UUID PRIMARY KEY,
  class_id UUID NOT NULL REFERENCES cadastro.turmas(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS alunos_turma ON cadastro.alunos (class_id);
