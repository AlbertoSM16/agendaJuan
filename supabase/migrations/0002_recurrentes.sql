-- Gastos fijos (recurrentes): se convierten en movimientos el día `dia` de cada mes.
-- Ejecutar en Supabase > SQL Editor después de 0001_init.sql. Es idempotente.
begin;

do $$ begin
  if to_regclass('public.conceptos') is null then
    raise exception 'No existe public.conceptos: ejecuta antes 0001_init.sql en este proyecto (¿proyecto equivocado?)';
  end if;
end $$;

create table if not exists public.recurrentes (
  id           uuid primary key default gen_random_uuid(),
  concepto_id  uuid not null references public.conceptos(id) on delete cascade,
  cantidad     numeric(12,4) not null check (cantidad >= 0),
  dia          int not null check (dia between 1 and 31),   -- si el mes es más corto, el último día
  comentario   text,
  activo       boolean not null default true,
  desde        date not null default current_date,           -- no genera nada antes de esta fecha
  ultima_fecha date,                                         -- último movimiento generado
  created_at   timestamptz not null default now()
);

alter table public.recurrentes enable row level security;
drop policy if exists "auth_all" on public.recurrentes;
create policy "auth_all" on public.recurrentes for all to authenticated using (true) with check (true);
grant select, insert, update, delete on public.recurrentes to authenticated;

-- Crea los movimientos pendientes (hasta hoy, hora de Madrid). Idempotente: usa `ultima_fecha`,
-- así que borrar un movimiento generado no hace que se vuelva a crear.
create or replace function public.generar_recurrentes() returns int
language plpgsql security definer set search_path = public as $$
declare
  r   record;
  hoy date := (now() at time zone 'Europe/Madrid')::date;
  mes date;
  f   date;
  n   int := 0;
begin
  for r in
    select rc.id, rc.concepto_id, rc.cantidad, rc.dia, rc.comentario, rc.desde, rc.ultima_fecha,
           co.categoria_id, ca.tipo
    from public.recurrentes rc
    join public.conceptos co on co.id = rc.concepto_id
    join public.categorias ca on ca.id = co.categoria_id
    where rc.activo
    for update of rc
  loop
    mes := date_trunc('month', greatest(r.desde, coalesce(r.ultima_fecha + 1, r.desde)))::date;
    loop
      f := least(mes + (r.dia - 1), (mes + interval '1 month' - interval '1 day')::date);
      exit when f > hoy;
      if f >= r.desde and (r.ultima_fecha is null or f > r.ultima_fecha) then
        insert into public.movimientos (fecha, tipo, categoria_id, concepto_id, cantidad, comentario)
        values (f, r.tipo, r.categoria_id, r.concepto_id, r.cantidad, r.comentario);
        update public.recurrentes set ultima_fecha = f where id = r.id;
        n := n + 1;
      end if;
      mes := (mes + interval '1 month')::date;
    end loop;
  end loop;
  return n;
end $$;
revoke all on function public.generar_recurrentes() from public;
grant execute on function public.generar_recurrentes() to anon, authenticated;

-- Gastos fijos iniciales (noviembre de 2026 ya tiene hipoteca y alquiler → empiezan en diciembre)
insert into public.recurrentes (concepto_id, cantidad, dia, comentario, desde)
select co.id, v.cantidad, v.dia, v.comentario, v.desde::date
from (values
  ('Hipoteca',          331::numeric, 1,  null,              '2026-12-01'),
  ('Alquiler',          934::numeric, 1,  null,              '2026-12-01'),
  ('Factura telefonía', 16::numeric,  28, 'Digi',            '2026-11-28'),
  ('Deporte',           66::numeric,  1,  'Basic Fit',       '2026-12-01'),
  ('Transporte',        90::numeric,  1,  'Cochera',         '2026-12-01'),
  ('Suscripciones',     9.5::numeric, 2,  'Apple + Spotify', '2026-12-01')
) as v(concepto, cantidad, dia, comentario, desde)
join public.conceptos co on co.nombre = v.concepto
-- añade solo los que falten (se puede re-ejecutar sin duplicar)
where not exists (
  select 1 from public.recurrentes r
  where r.concepto_id = co.id and r.comentario is not distinct from v.comentario
);

commit;
