# 💰 FinanzApp

Aplicación web **mobile-first** de finanzas personales: registra tus gastos del mes en segundos, organízalos por categorías, define presupuestos con alertas tipo semáforo y sigue el progreso de tu meta de ahorro.

**🌐 Producción:** https://finanzapp-co.netlify.app  ·  Cuenta demo: `demo@finanzapp.app` / `Demo12345!`

## Funcionalidades

| Módulo | Qué hace |
|---|---|
| **Autenticación** | Registro e inicio de sesión con correo y contraseña (scrypt + JWT). Cada usuario solo ve sus datos. |
| **Dashboard** | Ingresos vs. gastos vs. presupuesto disponible del mes, proyección de gasto a fin de mes, meta de ahorro con barra de progreso, alertas y últimos movimientos. |
| **Registro rápido** | Botón ＋ central siempre visible. Teclado numérico, categorías con iconos, fecha de hoy por defecto, método de pago con un toque. También ingresos. |
| **Presupuestos** | Límite mensual por categoría con semáforo 🟢 < 80 % · 🟡 80–100 % · 🔴 > 100 %. Copiar presupuesto del mes anterior. |
| **Historial** | Lista agrupada por día, filtrable por rango de fechas, categoría y texto. Editar y eliminar gastos. |
| **Analítica** | Distribución por categoría, gasto diario, tendencia de 6 meses, fijos vs. variables, por método de pago y detección de "fugas" (categorías que crecen > 20 %, presupuestos excedidos, gastos hormiga). |
| **Compartir** | Comparte tus finanzas con otra persona (por ejemplo tu pareja) por correo: puede ver y editar gastos, ingresos, presupuestos y categorías. Un selector arriba cambia entre tus finanzas y las compartidas, y cada movimiento muestra quién lo registró. Puedes quitar el acceso cuando quieras. |
| **Importar** | Carga un **extracto bancario en PDF** (Davivienda, cuenta de ahorros) con categorización automática, o una **hoja de planificación** de Google Sheets (por enlace) / .xlsx / .csv tomando por defecto la **última columna con datos**: cada fila queda como gasto del mes y la suma por categoría como presupuesto (o solo presupuesto, solo gastos o ingresos). Si el enlace es privado, la app explica cómo compartirlo o subir el .xlsx. Vista previa editable antes de guardar; reimportar no duplica. |
| **Empezar de cero** | En Ajustes: borra gastos, ingresos y presupuestos (y opcionalmente restablece las categorías). Pide escribir BORRAR. |
| **Ajustes** | Perfil, moneda base, meta de ahorro mensual y categorías personalizadas (icono, color, tipo fijo/variable). |

## Stack

- **Frontend:** Vite 8 + React 19 + TypeScript + Tailwind CSS 4 + React Router 7 (SPA).
- **Backend:** una Netlify Function (`netlify/functions/api.ts`) que expone la API REST en `/api/*`.
- **Base de datos:** [Netlify Database](https://docs.netlify.com/build/data-and-storage/netlify-database/) (PostgreSQL gestionado). Las migraciones de `netlify/database/migrations/` se aplican automáticamente en cada deploy.
- **Pruebas:** Vitest (unitarias, componentes y API contra PostgreSQL real) + Playwright (E2E en móvil y escritorio).

Detalles en [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md).

## Desarrollo local

Requisitos: Node ≥ 20.12 y un PostgreSQL local.

```bash
npm install
cp .env.example .env            # ajusta DATABASE_URL y JWT_SECRET
export $(grep -v '^#' .env | xargs)
npm run dev                     # http://localhost:5173 (la API /api/* corre dentro de Vite y aplica las migraciones)
```

## Pruebas

```bash
npm test                        # unitarias + componentes + integración de la API (usa TEST_DATABASE_URL)
npm run test:e2e                # Playwright contra http://localhost:5173 (móvil Pixel 7 y escritorio)
E2E_BASE_URL=https://<sitio>.netlify.app npm run test:e2e   # contra producción
```

## Despliegue en Netlify

1. Importa el repositorio en Netlify (**Add new project → Import an existing project → GitHub → finanzapp**). `netlify.toml` ya define el build (`npm run build`, publica `dist`) y la redirección SPA.
2. (Opcional) Define `JWT_SECRET` (≥ 32 caracteres) en **Environment variables**. Si no existe, la función genera uno aleatorio la primera vez y lo guarda en Netlify Blobs.
3. Despliega. Netlify crea la base de datos al detectar `@netlify/database` y aplica las migraciones antes de publicar.

## Estructura

```
netlify/functions/api.ts        Función serverless (adaptador)
netlify/database/migrations/    Esquema SQL versionado
server/                         API: router, validación, auth y acceso a datos
shared/                         Tipos y lógica financiera pura (cliente y servidor)
src/                            SPA React (pages, components, context, lib)
tests/                          Vitest (unitarias/integración) y tests/e2e (Playwright)
```
