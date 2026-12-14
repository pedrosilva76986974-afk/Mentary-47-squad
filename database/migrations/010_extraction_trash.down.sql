DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM extrator.review_documents WHERE deleted_at IS NOT NULL)
  THEN RAISE EXCEPTION 'Rollback recusado: há extrações excluídas que podem ser restauradas.';
  END IF;
END $$;
ALTER TABLE extrator.review_documents DROP COLUMN deleted_at;
