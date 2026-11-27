import { currentMonth, formatMes, nextMonth, sum } from "@/lib/format";
import type { Categoria, Concepto, Movimiento } from "@/lib/types";

/** Meses desde `primero` hasta el mayor de `ultimo`/mes actual, del más reciente al más antiguo */
export function monthOptions(primero: string | null, ultimo: string | null) {
  const now = currentMonth();
  const end = ultimo && ultimo > now ? ultimo : now;
  const out: { value: string; label: string }[] = [];
  for (let m = primero ?? now; m <= end; m = nextMonth(m)) out.push({ value: m, label: formatMes(m) });
  return out.reverse();
}

export function resumenMes(movs: Movimiento[], categorias: Categoria[], conceptos: Concepto[]) {
  const catById = new Map(categorias.map((c) => [c.id, c]));
  const conById = new Map(conceptos.map((c) => [c.id, c]));
  const { ingresos, gastos, ahorro, imprevistos } = totales(movs, categorias);

  const porCategoria = (tipo: "ingreso" | "gasto") =>
    categorias
      .filter((c) => c.tipo === tipo)
      .map((c) => {
        const ms = movs.filter((m) => m.categoria_id === c.id);
        const real = sum(ms.map((m) => m.cantidad));
        const presupuesto = c.presupuesto_pct != null ? (ingresos * c.presupuesto_pct) / 100 : null;
        const sub = new Map<string, number>();
        for (const m of ms) {
          const n = conById.get(m.concepto_id)?.nombre ?? "—";
          sub.set(n, (sub.get(n) ?? 0) + m.cantidad);
        }
        return {
          categoria: c,
          real,
          presupuesto,
          subcategorias: [...sub].map(([nombre, real]) => ({ nombre, real })).sort((a, b) => b.real - a.real),
        };
      });

  return {
    ingresos,
    gastos,
    ahorro,
    imprevistos,
    saldo: ingresos - gastos,
    porIngreso: porCategoria("ingreso").filter((c) => c.real > 0),
    porGasto: porCategoria("gasto").filter((c) => c.real > 0 || c.presupuesto != null),
    catById,
    conById,
  };
}

/** Ahorro + Inversión: categorías de tipo gasto que NO cuentan como gasto (se suman aparte) */
export const CATEGORIAS_AHORRO = ["Ahorro", "Inversión"];

/** Colchón de emergencia: lo de la categoría "Imprevistos" lo resta (y no cuenta como gasto del mes);
 *  lo del concepto "Colchón emergencia" (dentro de Ahorro) lo repone. */
export const COLCHON_EMERGENCIA = 10000;
export const CATEGORIA_IMPREVISTOS = "Imprevistos";
export const CONCEPTO_REPOSICION = "Colchón emergencia";

export const idsAhorro = (categorias: Categoria[]) =>
  new Set(categorias.filter((c) => CATEGORIAS_AHORRO.includes(c.nombre)).map((c) => c.id));
export const idsImprevistos = (categorias: Categoria[]) =>
  new Set(categorias.filter((c) => c.nombre === CATEGORIA_IMPREVISTOS).map((c) => c.id));
export const idsReposicion = (conceptos: Concepto[]) =>
  new Set(conceptos.filter((c) => c.nombre === CONCEPTO_REPOSICION).map((c) => c.id));

/** Ingresos, gastos (sin ahorro/inversión ni imprevistos), ahorro + inversión e imprevistos */
export function totales(movs: Movimiento[], categorias: Categoria[]) {
  const ah = idsAhorro(categorias);
  const im = idsImprevistos(categorias);
  const g = movs.filter((m) => m.tipo === "gasto");
  return {
    ingresos: sum(movs.filter((m) => m.tipo === "ingreso").map((m) => m.cantidad)),
    gastos: sum(g.filter((m) => !ah.has(m.categoria_id) && !im.has(m.categoria_id)).map((m) => m.cantidad)),
    ahorro: sum(g.filter((m) => ah.has(m.categoria_id)).map((m) => m.cantidad)),
    imprevistos: sum(g.filter((m) => im.has(m.categoria_id)).map((m) => m.cantidad)),
  };
}

/** Colchón restante = inicial − imprevistos + reposiciones (con los movimientos de getMovimientosColchon) */
export function colchon(movs: Movimiento[], categorias: Categoria[], conceptos: Concepto[]) {
  const im = idsImprevistos(categorias);
  const rep = idsReposicion(conceptos);
  const imprevistos = sum(movs.filter((m) => im.has(m.categoria_id)).map((m) => m.cantidad));
  const repuesto = sum(movs.filter((m) => rep.has(m.concepto_id)).map((m) => m.cantidad));
  return { inicial: COLCHON_EMERGENCIA, imprevistos, repuesto, restante: COLCHON_EMERGENCIA - imprevistos + repuesto };
}
