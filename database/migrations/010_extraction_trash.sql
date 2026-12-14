-- Reversible extraction removal; published questions and original sources remain intact.
ALTER TABLE extrator.review_documents ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
