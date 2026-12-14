-- Escalas de proficiência do SAEB (Inep). Uma linha por habilidade descrita no nível.
CREATE TABLE IF NOT EXISTS extrator.saeb_skills (
  scale text NOT NULL,
  level integer NOT NULL,
  level_range text NOT NULL,
  position integer NOT NULL,
  description text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (scale, level, position)
);
