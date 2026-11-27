import { createClient } from "@supabase/supabase-js";

/** Llamado a diario por Vercel Cron: evita que Supabase pause el proyecto y genera los gastos fijos. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { error } = await sb.rpc("keepalive");
  // Apunta los gastos fijos del día (hipoteca, alquiler, Digi…)
  const gen = await sb.rpc("generar_recurrentes");
  return Response.json({ ok: !error && !gen.error, error: error?.message ?? gen.error?.message ?? null, recurrentes: gen.data ?? 0 });
}
