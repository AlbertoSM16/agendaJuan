"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { formatNum } from "@/lib/format";
import { CATEGORIAS_VEHICULO, COMBUSTIBLES, type Combustible } from "@/lib/types";

export type ActionState = { ok: boolean; error?: string; ts?: number };

const decimal = z.preprocess(
  (v) => (typeof v === "string" ? (v.trim() === "" ? undefined : Number(v.replace(",", "."))) : v),
  z.number({ message: "Número no válido" }).finite(),
);
const optDecimal = z.preprocess(
  (v) => (typeof v === "string" ? (v.trim() === "" ? null : Number(v.replace(",", "."))) : v),
  z.number().finite().nullable(),
);
const optText = z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().nullable());
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida");
const uuid = z.string().uuid();

async function run(fn: (sb: Awaited<ReturnType<typeof createClient>>) => PromiseLike<{ error: { message: string; code?: string } | null }>): Promise<ActionState> {
  const sb = await createClient();
  const { error } = await fn(sb);
  if (error) {
    const msg = error.code === "23503" ? "No se puede borrar: hay registros que lo usan." : error.message;
    return { ok: false, error: msg };
  }
  revalidatePath("/", "layout");
  return { ok: true, ts: Date.now() };
}

function parse<T extends z.ZodTypeAny>(schema: T, form: FormData): { data: z.infer<T> } | { error: string } {
  const r = schema.safeParse(Object.fromEntries(form));
  return r.success ? { data: r.data } : { error: r.error.issues.map((i) => i.message).join(" · ") };
}

// ───────────── Auth ─────────────
export async function login(_: ActionState, form: FormData): Promise<ActionState> {
  const sb = await createClient();
  const { error } = await sb.auth.signInWithPassword({
    email: String(form.get("email") ?? ""),
    password: String(form.get("password") ?? ""),
  });
  if (error) {
    console.error("[login]", error.status, error.code, error.message);
    return { ok: false, error: error.status === 400 ? "Email o contraseña incorrectos" : `No se pudo iniciar sesión: ${error.message}` };
  }
  redirect("/");
}

export async function logout() {
  const sb = await createClient();
  await sb.auth.signOut();
  redirect("/login");
}

// ───────────── Movimientos ─────────────
const movSchema = z.object({
  id: uuid.optional().or(z.literal("")),
  fecha,
  concepto_id: uuid,
  cantidad: decimal.refine((n) => n >= 0, "La cantidad no puede ser negativa"),
  comentario: optText,
});

export async function saveMovimiento(_: ActionState, form: FormData): Promise<ActionState> {
  const p = parse(movSchema, form);
  if ("error" in p) return { ok: false, error: p.error };
  const { id, ...m } = p.data;
  const sb = await createClient();
  // tipo y categoría se derivan del concepto para que siempre sean coherentes
  const { data: c, error } = await sb.from("conceptos").select("categoria_id, categorias(tipo)").eq("id", m.concepto_id).single();
  if (error || !c) return { ok: false, error: "Concepto no encontrado" };
  const row = { ...m, categoria_id: c.categoria_id, tipo: (c.categorias as unknown as { tipo: string }).tipo };
  return run((s) => (id ? s.from("movimientos").update(row).eq("id", id) : s.from("movimientos").insert(row)));
}

export async function deleteMovimiento(id: string): Promise<ActionState> {
  return run((s) => s.from("movimientos").delete().eq("id", uuid.parse(id)));
}

// ───────────── Catálogo ─────────────
const catSchema = z.object({
  id: uuid.optional().or(z.literal("")),
  nombre: z.string().trim().min(1, "Pon un nombre"),
  tipo: z.enum(["ingreso", "gasto"]),
  presupuesto_pct: optDecimal,
  orden: z.coerce.number().int().default(10),
});
export async function saveCategoria(_: ActionState, form: FormData): Promise<ActionState> {
  const p = parse(catSchema, form);
  if ("error" in p) return { ok: false, error: p.error };
  const { id, ...row } = p.data;
  return run((s) => (id ? s.from("categorias").update(row).eq("id", id) : s.from("categorias").insert(row)));
}
export async function deleteCategoria(id: string): Promise<ActionState> {
  return run((s) => s.from("categorias").delete().eq("id", uuid.parse(id)));
}

const conceptoSchema = z.object({
  id: uuid.optional().or(z.literal("")),
  nombre: z.string().trim().min(1, "Pon un nombre"),
  categoria_id: uuid,
});
export async function saveConcepto(_: ActionState, form: FormData): Promise<ActionState> {
  const p = parse(conceptoSchema, form);
  if ("error" in p) return { ok: false, error: p.error };
  const { id, ...row } = p.data;
  return run(async (s) => {
    const res = id ? await s.from("conceptos").update(row).eq("id", id) : await s.from("conceptos").insert(row);
    // mantener la categoría de los movimientos si el concepto cambia de categoría
    if (!res.error && id) {
      const { data: cat } = await s.from("categorias").select("tipo").eq("id", row.categoria_id).single();
      await s.from("movimientos").update({ categoria_id: row.categoria_id, tipo: cat?.tipo }).eq("concepto_id", id);
    }
    return res;
  });
}
export async function deleteConcepto(id: string): Promise<ActionState> {
  return run((s) => s.from("conceptos").delete().eq("id", uuid.parse(id)));
}

// ───────────── Gastos fijos ─────────────
const recSchema = z.object({
  id: uuid.optional().or(z.literal("")),
  concepto_id: uuid,
  cantidad: decimal.refine((n) => n >= 0, "La cantidad no puede ser negativa"),
  dia: z.coerce.number().int().min(1, "Día entre 1 y 31").max(31, "Día entre 1 y 31"),
  comentario: optText,
  desde: fecha,
  activo: z.preprocess((v) => v === "on", z.boolean()),
});
export async function saveRecurrente(_: ActionState, form: FormData): Promise<ActionState> {
  const p = parse(recSchema, form);
  if ("error" in p) return { ok: false, error: p.error };
  const { id, ...row } = p.data;
  return run(async (s) => {
    const res = id ? await s.from("recurrentes").update(row).eq("id", id) : await s.from("recurrentes").insert(row);
    if (!res.error) await s.rpc("generar_recurrentes"); // por si ya toca alguno
    return res;
  });
}
export async function deleteRecurrente(id: string): Promise<ActionState> {
  return run((s) => s.from("recurrentes").delete().eq("id", uuid.parse(id)));
}

// ───────────── Vehículos ─────────────
const vehSchema = z.object({
  id: uuid.optional().or(z.literal("")),
  nombre: z.string().trim().min(1, "Pon un nombre"),
  combustibles: z.array(z.enum(["diesel", "gasolina", "glp"])).min(1, "Elige al menos un combustible"),
  activo: z.boolean(),
});
export async function saveVehiculo(_: ActionState, form: FormData): Promise<ActionState> {
  const r = vehSchema.safeParse({
    id: form.get("id") ?? undefined,
    nombre: form.get("nombre"),
    combustibles: form.getAll("combustibles"),
    activo: form.get("activo") === "on",
  });
  if (!r.success) return { ok: false, error: r.error.issues.map((i) => i.message).join(" · ") };
  const { id, ...row } = r.data;
  return run((s) => (id ? s.from("vehiculos").update(row).eq("id", id) : s.from("vehiculos").insert(row)));
}

const repSchema = z.object({
  id: uuid.optional().or(z.literal("")),
  vehiculo_id: uuid,
  fecha,
  combustible: z.enum(["diesel", "gasolina", "glp"]),
  litros: decimal.refine((n) => n > 0, "Los litros deben ser mayores que 0"),
  precio_litro: optDecimal,
  coste: optDecimal,
  km_odometro: optDecimal,
  distancia: optDecimal,
  comentario: optText,
});
export async function saveRepostaje(_: ActionState, form: FormData): Promise<ActionState> {
  const p = parse(repSchema, form);
  if ("error" in p) return { ok: false, error: p.error };
  const { id, ...r } = p.data;
  const coste = r.coste ?? (r.precio_litro != null ? r.litros * r.precio_litro : null);
  if (coste == null) return { ok: false, error: "Indica el coste o el precio por litro" };
  const row = {
    ...r,
    coste,
    precio_litro: r.precio_litro ?? coste / r.litros,
    consumo: r.distancia && r.distancia > 0 ? (r.litros * 100) / r.distancia : null,
  };
  const sb = await createClient();
  const mov = await movimientoDeRepostaje(sb, row);
  if ("error" in mov) return { ok: false, error: mov.error };
  return run(async (s) => {
    if (id) {
      const res = await s.from("repostajes").update(row).eq("id", id).select("movimiento_id").single();
      // solo los repostajes creados desde la app tienen movimiento enlazado
      if (!res.error && res.data?.movimiento_id) return s.from("movimientos").update(mov.row).eq("id", res.data.movimiento_id);
      return res;
    }
    const m = await s.from("movimientos").insert(mov.row).select("id").single();
    if (m.error) return m;
    const res = await s.from("repostajes").insert({ ...row, movimiento_id: m.data.id });
    if (res.error) await s.from("movimientos").delete().eq("id", m.data.id);
    return res;
  });
}
export async function deleteRepostaje(id: string): Promise<ActionState> {
  return run(async (s) => {
    const { data } = await s.from("repostajes").select("movimiento_id").eq("id", uuid.parse(id)).maybeSingle();
    const res = await s.from("repostajes").delete().eq("id", id);
    if (!res.error && data?.movimiento_id) return s.from("movimientos").delete().eq("id", data.movimiento_id);
    return res;
  });
}

/** Movimiento de gasto en "Transporte" con el coste del repostaje.
 *  Comentario: «GLP · Dacia · 46,69 L a 0,948 €/L» */
async function movimientoDeRepostaje(
  sb: Awaited<ReturnType<typeof createClient>>,
  r: { fecha: string; coste: number; combustible: Combustible; vehiculo_id: string; litros: number; precio_litro: number },
) {
  const [{ data: c }, { data: v }] = await Promise.all([
    sb.from("conceptos").select("id, categoria_id, categorias(tipo)").eq("nombre", "Transporte").limit(1).maybeSingle(),
    sb.from("vehiculos").select("nombre").eq("id", r.vehiculo_id).maybeSingle(),
  ]);
  if (!c) return { error: "No existe el concepto Transporte" } as const;
  const comentario = [COMBUSTIBLES[r.combustible], v?.nombre, `${formatNum(r.litros, 2)} L a ${formatNum(r.precio_litro, 3)} €/L`]
    .filter(Boolean)
    .join(" · ");
  return {
    row: {
      fecha: r.fecha,
      tipo: (c.categorias as unknown as { tipo: string }).tipo,
      categoria_id: c.categoria_id,
      concepto_id: c.id,
      cantidad: Math.round(r.coste * 100) / 100,
      comentario,
    },
  } as const;
}

const gastoVehSchema = z.object({
  id: uuid.optional().or(z.literal("")),
  vehiculo_id: uuid.nullable().or(z.literal("").transform(() => null)),
  anio: z.coerce.number().int().min(2000).max(2100),
  fecha: fecha.nullable().or(z.literal("").transform(() => null)),
  categoria: z.enum(CATEGORIAS_VEHICULO),
  concepto: z.string().trim().min(1, "Describe el gasto"),
  coste: decimal,
});
export async function saveGastoVehiculo(_: ActionState, form: FormData): Promise<ActionState> {
  const p = parse(gastoVehSchema, form);
  if ("error" in p) return { ok: false, error: p.error };
  const { id, ...row } = p.data;
  if (row.fecha) row.anio = Number(row.fecha.slice(0, 4));
  return run((s) => (id ? s.from("gastos_vehiculo").update(row).eq("id", id) : s.from("gastos_vehiculo").insert(row)));
}
export async function deleteGastoVehiculo(id: string): Promise<ActionState> {
  return run((s) => s.from("gastos_vehiculo").delete().eq("id", uuid.parse(id)));
}
