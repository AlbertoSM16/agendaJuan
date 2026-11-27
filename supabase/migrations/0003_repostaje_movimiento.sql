-- Cada repostaje nuevo genera un movimiento de gasto en el concepto "Transporte".
-- Ejecutar en Supabase > SQL Editor después de 0002_recurrentes.sql.
alter table public.repostajes
  add column if not exists movimiento_id uuid references public.movimientos(id) on delete set null;
