-- Importaciones (extractos bancarios y hojas de cálculo): referencia única para no duplicar movimientos
-- al importar el mismo archivo más de una vez.
ALTER TABLE expenses ADD COLUMN import_ref TEXT;
ALTER TABLE incomes ADD COLUMN import_ref TEXT;
CREATE UNIQUE INDEX expenses_import_ref_uq ON expenses (user_id, import_ref) WHERE import_ref IS NOT NULL;
CREATE UNIQUE INDEX incomes_import_ref_uq ON incomes (user_id, import_ref) WHERE import_ref IS NOT NULL;
