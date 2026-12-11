-- Manual rollback only. Refuse to discard saved edits or dashboard settings.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM avaliacoes.revisoes)
    OR EXISTS (SELECT 1 FROM avaliacoes.configuracoes_dashboard)
    OR EXISTS (SELECT 1 FROM avaliacoes.aplicacoes WHERE revision > 1)
  THEN RAISE EXCEPTION 'Rollback recusado: existem revisões ou configurações salvas.';
  END IF;
END $$;
DROP TABLE avaliacoes.revisoes;
DROP TABLE avaliacoes.configuracoes_dashboard;
ALTER TABLE avaliacoes.aplicacoes DROP COLUMN updated_at;
ALTER TABLE avaliacoes.aplicacoes DROP COLUMN revision;
