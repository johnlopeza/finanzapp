-- Compartir finanzas: el dueño (owner) da acceso de lectura y edición a otro usuario (member).
CREATE TABLE shares (
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_id, member_id),
  CHECK (owner_id <> member_id)
);
CREATE INDEX shares_member_idx ON shares (member_id);

-- Quién registró cada movimiento (útil cuando varias personas editan las mismas finanzas).
ALTER TABLE expenses ADD COLUMN created_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE incomes ADD COLUMN created_by UUID REFERENCES users(id) ON DELETE SET NULL;
