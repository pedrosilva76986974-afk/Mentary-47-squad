CREATE TABLE extrator.bncc_skills (
  code TEXT PRIMARY KEY,
  description TEXT NOT NULL CHECK (length(trim(description)) > 0),
  stage TEXT NOT NULL CHECK (stage IN ('EF', 'EM')),
  years TEXT NOT NULL,
  component TEXT NOT NULL,
  sheet TEXT NOT NULL,
  row_number INTEGER NOT NULL CHECK (row_number > 0)
);
