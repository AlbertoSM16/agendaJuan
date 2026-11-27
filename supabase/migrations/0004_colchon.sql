-- Colchón de emergencia: categoría "Imprevistos" (resta del colchón, no cuenta como gasto del mes)
-- y concepto "Colchón emergencia" dentro de Ahorro (repone el colchón).
-- Ejecutar en Supabase > SQL Editor después de 0003.

insert into categorias (nombre, tipo, presupuesto_pct, orden)
values ('Imprevistos', 'gasto', null, 5)
on conflict (nombre) do nothing;

insert into conceptos (nombre, categoria_id)
select 'Imprevistos', id from categorias where nombre = 'Imprevistos'
on conflict (categoria_id, nombre) do nothing;

insert into conceptos (nombre, categoria_id)
select 'Colchón emergencia', id from categorias where nombre = 'Ahorro'
on conflict (categoria_id, nombre) do nothing;
