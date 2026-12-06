# Arquitectura de FinanzApp

## Vista general

```
 Navegador (SPA React, mobile-first)
   │  fetch /api/*  (Authorization: Bearer <JWT>)
   ▼
 Netlify CDN ── /* → index.html (enrutamiento SPA)
   │
   ▼
 Netlify Function  api  (path /api/*)
   │  server/api.ts   router + validación + auth
   │  server/repo.ts  SQL parametrizado, filtrado por user_id
   ▼
 Netlify Database (PostgreSQL)
```

Todo vive en Netlify: no hay servicios externos ni variables obligatorias que configurar.

## Módulos

| Módulo | Frontend | Backend |
|---|---|---|
| Auth | `pages/AuthPage.tsx`, `context/AppContext.tsx` | `POST /api/auth/register`, `POST /api/auth/login`, `GET/PATCH /api/me` (`server/auth.ts`) |
| Dashboard | `pages/HomePage.tsx` | `GET /api/summary?year&month` |
| Gestión de gastos | `components/QuickAdd.tsx`, `components/ExpenseForm.tsx`, `pages/HistoryPage.tsx` | `GET/POST /api/expenses`, `PATCH/DELETE /api/expenses/:id`, `GET/POST/DELETE /api/incomes` |
| Planificador de presupuestos | `pages/BudgetsPage.tsx` | `GET/PUT /api/budgets`, `DELETE /api/budgets/:id`, `POST /api/budgets/copy` |
| Analítica | `pages/AnalyticsPage.tsx`, `components/charts.tsx` | `GET /api/summary` (6 meses) + `GET /api/expenses` |
| Compartir | `components/SharingSection.tsx`, `components/LedgerSwitcher.tsx` | `GET/POST /api/shares`, `DELETE /api/shares/members/:id`, `DELETE /api/shares/shared/:id` |
| Categorías | `pages/SettingsPage.tsx` | `GET/POST /api/categories`, `PATCH/DELETE /api/categories/:id` |

La lógica de negocio (semáforo, presupuesto restante, ahorro, proyección, resumen mensual) está en `shared/finance.ts`: funciones puras, compartidas y probadas en aislamiento.

## Estado global y flujos

`AppContext` guarda la sesión (usuario + token en `localStorage`), las categorías, el **mes seleccionado** y un contador `version`. Cada mutación llama `refresh()`, que incrementa `version`; el hook `useAsync` de cada pantalla depende de él y vuelve a cargar. Un 401 de la API cierra la sesión automáticamente.

Flujo de registro de gasto: botón ＋ → hoja inferior → validación local (monto > 0, categoría) → `POST /api/expenses` → el servidor valida, comprueba que la categoría es del usuario y guarda → `refresh()` → dashboard, presupuestos y analítica se recalculan.

## Finanzas compartidas

Cada usuario es dueño de sus finanzas (su "libro"). Con `shares (owner_id, member_id)` el dueño da a otra persona acceso de lectura y edición. El cliente envía la cabecera `X-Ledger: <owner_id>` para trabajar sobre unas finanzas compartidas; el servidor comprueba el permiso en cada petición y, si es válido, ejecuta la operación sobre el libro del dueño. Sin la cabecera se usan las finanzas propias. `/me` y `/shares` siempre actúan sobre el propio usuario. Los gastos e ingresos guardan `created_by` para mostrar quién registró cada movimiento. Compartir no es recíproco: cada persona decide si comparte las suyas.

## Importación y empezar de cero

- **Extractos PDF**: el PDF se lee en el navegador con pdf.js (no se sube el archivo); `shared/statement.ts` reconstruye las líneas por posición y extrae fecha, monto, signo, documento, descripción y oficina. `shared/categorize.ts` sugiere categoría y método de pago por palabras clave. Las transferencias entre cuentas propias vienen desmarcadas.
- **Hojas de cálculo**: `shared/sheet.ts` detecta encabezados, columnas de texto (categoría/descripción) y columnas numéricas; sugiere la última columna con datos suficientes. Los enlaces de Google se descargan en el servidor (`GET /api/import/sheet`, solo hosts de Google, máx. 10 MB) porque el navegador no puede por CORS; el archivo debe estar compartido como "Cualquier persona con el enlace".
- **`POST /api/import`** inserta en bloque (máx. 3000 filas) validando cada fila y que las categorías sean del libro activo. `import_ref` + índice único parcial `(user_id, import_ref)` evita duplicados al reimportar; los presupuestos se actualizan (upsert).
- **`POST /api/reset`** (`confirm: "BORRAR"`) borra gastos, ingresos y presupuestos del propio usuario; con `reset_categories` recrea las categorías por defecto. No se permite sobre finanzas compartidas.

## Modelo de datos

```
users (id, email UNIQUE, password_hash, name, currency, monthly_savings_goal, created_at)
  ├─< categories (id, user_id, name, icon, color, type 'fijo'|'variable')   UNIQUE(user_id, name)
  │     ├─< expenses (id, user_id, category_id, amount > 0, date, description, payment_method, created_by, import_ref, created_at)
  │     └─< budgets  (id, user_id, category_id, year, month 1–12, limit_amount ≥ 0)   UNIQUE(user_id, category_id, year, month)
  ├─< incomes (id, user_id, amount > 0, date, description, created_by, import_ref, created_at)
  └─< shares (owner_id, member_id, created_at)   PK(owner_id, member_id)
```

- Borrar un usuario borra todo en cascada. Una categoría con gastos no se puede borrar (`ON DELETE RESTRICT`), así no se pierde historial.
- Índices en `(user_id, date)` para el historial y los resúmenes.
- Montos en `NUMERIC(14,2)` (sin errores de coma flotante en la base).

## Seguridad

- Contraseñas con **scrypt** y sal aleatoria; comparación en tiempo constante.
- **JWT HS256** (30 días) firmado con `JWT_SECRET`; si no está definido, se genera uno aleatorio y se persiste en Netlify Blobs.
- Todas las consultas son parametrizadas y filtran por `user_id`; las pruebas verifican el aislamiento entre usuarios.
- Validación estricta de entrada en el servidor (montos, fechas, enumeraciones, longitudes).
- Cabeceras `X-Frame-Options`, `X-Content-Type-Options` y `Referrer-Policy` en `netlify.toml`.

## Diseño UI/UX (mobile-first)

Basado en patrones habituales de apps de presupuesto: captura en menos de 3 toques, el número clave arriba, semáforo con icono + texto (nunca solo color), navegación inferior con acción central, objetivos táctiles ≥ 44 px, inputs a 16 px para evitar el zoom de iOS y `safe-area-inset` para teléfonos con muesca. En escritorio la navegación pasa a una barra lateral.
