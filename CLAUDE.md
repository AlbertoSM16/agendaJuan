# CLAUDE.md — Personal Hub (AgendaJuan)

App personal (una sola cuenta compartida) para llevar **las cuentas de casa/banco** y **el combustible y mantenimiento de los coches**. Sustituye a dos Excel (`Finanzas_personales.xlsx` y `Gastos anuales vehículos .xlsx`) y replica sus cálculos. Todo en capa gratuita.

**Idioma:** el código, la UI, los nombres de tablas/columnas y los comentarios están en **español**. Mantenlo así (`movimientos`, `repostajes`, `cantidad`, mensajes de error en español, etc.).

## Stack
- **Next.js 15.5 (App Router) + React 19.1 + TypeScript strict**, Turbopack (`next dev --turbopack`).
- **Supabase** (Postgres + Auth) vía `@supabase/ssr`. Sin ORM: consultas con el query builder de supabase-js.
- **Tailwind CSS v4** (`@import "tailwindcss"` + `@theme inline` en `app/globals.css`; no hay `tailwind.config`).
- **zod v4** para validar Server Actions, **Recharts 3** para gráficas, **lucide-react** para iconos, `clsx` (exportado como `cx`).
- Despliegue en **Vercel**; `vercel.json` tiene un cron diario a `/api/keepalive` para que Supabase no pause el proyecto.
- Alias de imports: `@/*` → raíz del repo.

## Comandos
```bash
npm run dev      # http://localhost:3000
npm run build
npm run lint     # eslint (no hay tests)
npm run import -- "<Finanzas.xlsx>" "<Vehiculos.xlsx>"   # genera supabase/seed.local.sql
```
Variables (`.env.local`, ver `.env.example`): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `CRON_SECRET` (opcional).
No hay `service_role` en la app: todo va con la anon key + la sesión del usuario.

## Estructura
```
app/
  layout.tsx                 raíz (html, fuentes, globals.css)
  login/page.tsx             login email+contraseña (action `login`)
  (app)/layout.tsx           layout con <Nav/> (sidebar en desktop, barra inferior en móvil)
  (app)/page.tsx             "Mes": dashboard mensual (?mes=YYYY-MM)
  (app)/movimientos/         todos los movimientos con filtros (fechas, tipo, categoría, texto)
  (app)/anual/               ingresos vs gastos por mes + matriz concepto × mes
  (app)/vehiculos/           resumen anual por coche (coste, €/km, consumo)
  (app)/vehiculos/[id]/      repostajes, gráficas de consumo/precio, gastos de taller
  (app)/ajustes/             categorías, conceptos, % presupuesto, gastos fijos, vehículos
  actions.ts                 TODAS las escrituras (Server Actions + zod)
  api/keepalive/route.ts     GET para el cron (rpc `keepalive`, protegido con CRON_SECRET)
lib/
  supabase/server.ts         createClient() de servidor (cookies)
  data.ts                    TODAS las lecturas ("server-only")
  finanzas.ts                cálculos del dashboard (resumenMes, monthOptions, CATEGORIAS_AHORRO)
  vehiculos.ts               cálculos de combustible/coste (statsCombustible, statsVehiculo, ultimosKm)
  format.ts                  formatEUR/Num/Pct, formatMes, formatFecha, todayISO, currentMonth, nextMonth, sum
  types.ts                   tipos de dominio + COMBUSTIBLES + CATEGORIAS_VEHICULO
components/
  ui.tsx                     primitivas: Card, CardTitle, PageHeader, Stat, btn, inputCls, Field, Badge, Empty, Meter, catColor
  form-dialog.tsx            FormDialog (modal <dialog> + Server Action), DeleteButton, submitWithoutReset
  movimiento-dialog.tsx, movimientos-table.tsx, ajustes-dialogs.tsx,
  vehiculo-dialogs.tsx (RepostajeDialog, GastoVehiculoDialog, VehiculoDialog),
  gastos-vehiculo-list.tsx, month-select.tsx (PeriodSelect), charts.tsx (Donut, Bars, Lines), nav.tsx
middleware.ts                exige sesión en todo salvo /login y /api/keepalive
supabase/migrations/0001_init.sql   esquema completo (se ejecuta a mano en el SQL Editor)
supabase/migrations/0002_recurrentes.sql   gastos fijos + generar_recurrentes()
supabase/migrations/0003_repostaje_movimiento.sql   repostajes.movimiento_id
supabase/migrations/0004_colchon.sql   categoría Imprevistos + concepto "Colchón emergencia" (Ahorro)
scripts/import-excel.ts      importador de los Excel → SQL
```

## Modelo de datos (`supabase/migrations/0001_init.sql`)
**Finanzas**
- `categorias` (id, nombre único, tipo `ingreso|gasto`, `presupuesto_pct` = % sobre los ingresos del mes, solo gastos; orden).
- `conceptos` (id, nombre, categoria_id → categorias, único por categoría). Es la "subcategoría".
- `movimientos` (fecha, tipo, categoria_id, concepto_id, cantidad ≥ 0, comentario). `cantidad` siempre positiva; el signo lo da `tipo`.

**Vehículos**
- `vehiculos` (nombre único, `combustibles text[]` p. ej. `{glp,gasolina}`, activo, orden).
- `repostajes` (vehiculo_id, fecha, combustible `diesel|gasolina|glp`, coste, litros, precio_litro, km_odometro, distancia = km desde el repostaje anterior, consumo = L/100 km de ese repostaje).
- `gastos_vehiculo` (vehiculo_id **nullable** = sin asignar/general, anio, fecha opcional, categoria ∈ `Combustible|Seguro|Impuestos|Mantenimiento|Cochera|Otros`, concepto, coste).

**Vistas** (`security_invoker`): `v_resumen_mes`, `v_vehiculo_anual` (existen pero la app calcula en TS).

**Seguridad:** RLS en todas las tablas con política `auth_all` (cualquier `authenticated` lee/escribe todo; `anon` nada). Registro público desactivado en Supabase Auth; hay un único usuario creado a mano. `keepalive()` es `security definer` y ejecutable por `anon`.

Si cambias el esquema: edita/añade una migración en `supabase/migrations/`, actualiza `lib/types.ts`, los `select(...)` de `lib/data.ts`, los esquemas zod de `app/actions.ts` y, si aplica, `scripts/import-excel.ts`. Mantén los `grant` a `authenticated` para tablas nuevas.

## Reglas de negocio importantes
- **Movimientos:** `tipo` y `categoria_id` se **derivan del concepto** en `saveMovimiento` (el formulario solo envía `concepto_id`). Si un concepto cambia de categoría, `saveConcepto` actualiza sus movimientos.
- **Dashboard del mes** (`resumenMes`): presupuesto de cada categoría = `ingresos_del_mes × presupuesto_pct / 100`. Ahorro e Inversión (`CATEGORIAS_AHORRO`) son categorías de tipo `gasto` pero **no cuentan como gasto**: `totales()` en `lib/finanzas.ts` devuelve `gastos` sin ellas y `ahorro` aparte ("Ahorro + inversión"). Saldo = ingresos − gastos (sin ahorro). Siguen apareciendo en la tabla de presupuesto. (Esto difiere del Excel, que las sumaba a gastos.)
- **Colchón de emergencia** (`COLCHON_EMERGENCIA = 10000` en `lib/finanzas.ts`): restante = inicial − movimientos de la categoría **Imprevistos** + movimientos del concepto **"Colchón emergencia"** (dentro de Ahorro), acumulado hasta el mes que se ve (`colchon()` + `getMovimientosColchon`). Los imprevistos **no cuentan como gasto** del mes ni en el saldo (`totales().imprevistos` aparte); la reposición cuenta como ahorro.
- **Gastos fijos** (`recurrentes`, migración `0002`): concepto, cantidad, `dia` del mes (si el mes es más corto, el último día), `desde`, `activo`, `ultima_fecha`. La función SQL `generar_recurrentes()` (`security definer`, ejecutable por `anon`) inserta los movimientos pendientes hasta hoy (hora de Madrid) y avanza `ultima_fecha`, así que borrar un movimiento generado no lo recrea. Se llama desde el cron `/api/keepalive`, al cargar el dashboard (`generarRecurrentes` en `lib/data.ts`) y al guardar un gasto fijo. Se gestionan en Ajustes.
- **Repostajes** (`saveRepostaje`): se acepta coste **o** precio/litro; el que falte se calcula. `consumo = litros × 100 / distancia` si distancia > 0. En el diálogo, la distancia se autocalcula a partir del último `km_odometro` del mismo combustible (`ultimosKm`). Al **crear** un repostaje se crea también un movimiento de gasto en el concepto **Transporte** (cantidad = coste redondeado a céntimos, comentario «GLP · Dacia · 46,69 L a 0,948 €/L» = combustible · coche · litros a precio/L) enlazado por `repostajes.movimiento_id`; editar el repostaje actualiza ese movimiento y borrarlo lo borra. Los repostajes importados no tienen enlace (su movimiento ya estaba en el Excel de finanzas).
- **Consumo medio** = media de los consumos de cada repostaje (igual que el Excel), no litros totales / km totales. Precio medio = media de `precio_litro`.
- **Coste por km** del vehículo = (combustible + otros gastos) / distancia.
- `saveGastoVehiculo`: si hay fecha, `anio` se toma de la fecha.
- Rangos de meses como `"YYYY-MM"` y semiabiertos `[desde, hasta)` usando `nextMonth`. Fechas como string ISO `YYYY-MM-DD` (nunca `Date` en la BD/props). Formato español con `Intl` `es-ES` (EUR).

## Patrones de código
- **Páginas = Server Components async** que leen con funciones de `lib/data.ts` (en paralelo con `Promise.all`) y filtros por `searchParams` (Promise en Next 15: `await searchParams`).
- **Escrituras = Server Actions en `app/actions.ts`** con firma `(prev: ActionState, form: FormData) => Promise<ActionState>`; validan con `parse(schema, form)` y ejecutan con `run(...)`, que traduce errores (FK `23503` → "No se puede borrar: hay registros que lo usan.") y hace `revalidatePath("/", "layout")`. Los `delete*` reciben un id y validan con `uuid.parse`.
- Helpers zod: `decimal` / `optDecimal` aceptan coma decimal ("12,5"); `optText` convierte "" en null; ids opcionales `uuid.optional().or(z.literal(""))` (vacío = insertar, con id = actualizar).
- **Formularios en cliente:** usar `FormDialog` (modal nativo `<dialog>`, `useActionState`, se cierra cuando `state.ok && state.ts`). Envía con `submitWithoutReset` para que React 19 no borre el formulario si hay error. Borrados con `DeleteButton` (confirm + alert de error).
- Componentes de cliente solo donde hace falta (`"use client"`): diálogos, tablas con interacción, selects, gráficas.
- **Estilos:** tokens de color en CSS vars (`bg`, `surface`, `surface-2`, `border`, `text`, `muted`, `accent`, `pos`, `neg` y `*-soft`, colores de categoría `--c1..--c7`) con modo oscuro automático por `prefers-color-scheme`. Usa clases como `bg-surface text-muted border-border text-pos`, `btn.base/primary/ghost/icon`, `inputCls` y la clase `tnum` para cifras. Diseño mobile-first (nav inferior en móvil, sidebar `md:`).
- Colores de categoría: `catColor(nombre, índice)`.

## Importación de Excel (`scripts/import-excel.ts`)
Genera `supabase/seed.local.sql` (en `.gitignore`, contiene datos personales) que hace `truncate` de todas las tablas e inserta: **re-ejecutarlo borra lo creado desde la app**. Lee presupuestos de `Dashboard!B20:C30`, ignora líneas de "Gastos totales" que enlazan a hojas de repostajes (evita duplicar), corrige fechas de repostaje fuera del año de su hoja, y asigna gastos de taller sin coche al Audi hasta 2025 (los de 2026 quedan sin asignar). Imprime un cuadre de totales para comparar con el Excel.

## Cosas a no hacer
- No subir `.env.local` ni `supabase/seed.local.sql`.
- No leer datos desde componentes cliente ni crear un cliente Supabase en el navegador: todo pasa por el servidor (`lib/data.ts` / `app/actions.ts`).
- No añadir `export const runtime = 'edge'`.
- No romper la paridad de cálculos con los Excel originales sin avisar.
