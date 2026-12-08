-- Día en que empieza el periodo de cada usuario (1 = mes calendario; 25 = del 25 al 24, p. ej. según el día de pago).
ALTER TABLE users ADD COLUMN period_start_day SMALLINT NOT NULL DEFAULT 1 CHECK (period_start_day BETWEEN 1 AND 28);
