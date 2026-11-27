import { deleteCategoria, deleteConcepto, deleteRecurrente } from "@/app/actions";
import { CategoriaDialog, ConceptoDialog, RecurrenteDialog } from "@/components/ajustes-dialogs";
import { DeleteButton } from "@/components/form-dialog";
import { Card, CardTitle, catColor, cx, Empty, PageHeader } from "@/components/ui";
import { VehiculoDialog } from "@/components/vehiculo-dialogs";
import { getCatalogo, getRecurrentes, getVehiculos } from "@/lib/data";
import { formatEUR, formatFecha, formatPct, sum } from "@/lib/format";
import { COMBUSTIBLES } from "@/lib/types";

export const metadata = { title: "Ajustes" };

export default async function AjustesPage() {
  const [{ categorias, conceptos }, vehiculos, recurrentes] = await Promise.all([getCatalogo(), getVehiculos(), getRecurrentes()]);
  const conById = new Map(conceptos.map((c) => [c.id, c]));
  const catById = new Map(categorias.map((c) => [c.id, c]));
  const totalPct = sum(categorias.filter((c) => c.tipo === "gasto").map((c) => c.presupuesto_pct ?? 0));

  return (
    <>
      <PageHeader title="Ajustes" subtitle="Categorías, conceptos, presupuesto, gastos fijos y vehículos" />

      <Card>
        <CardTitle action={<div className="flex gap-2"><ConceptoDialog categorias={categorias} /><CategoriaDialog /></div>}>
          Categorías y conceptos
        </CardTitle>
        <p className="mb-3 text-xs text-muted">
          Reparto del presupuesto: <b className="tnum">{formatPct(totalPct)}</b> de los ingresos
          {Math.abs(totalPct - 100) > 0.01 && <span className="text-neg"> (no suma 100 %)</span>}
        </p>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {categorias.map((c, i) => (
            <div key={c.id} className="rounded-xl border border-border p-3">
              <div className="mb-2 flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: catColor(c.nombre, i) }} />
                <span className="font-medium">{c.nombre}</span>
                <span className="text-xs text-muted">
                  {c.tipo}
                  {c.presupuesto_pct != null && ` · ${formatPct(c.presupuesto_pct)}`}
                </span>
                <div className="ml-auto flex">
                  <CategoriaDialog categoria={c} />
                  <DeleteButton action={deleteCategoria.bind(null, c.id)} label={`la categoría ${c.nombre}`} />
                </div>
              </div>
              <ul className="space-y-0.5 text-sm">
                {conceptos.filter((co) => co.categoria_id === c.id).map((co) => (
                  <li key={co.id} className="flex items-center rounded-md pl-4 hover:bg-surface-2">
                    <span className="flex-1">{co.nombre}</span>
                    <ConceptoDialog categorias={categorias} concepto={co} />
                    <DeleteButton action={deleteConcepto.bind(null, co.id)} label={`el concepto ${co.nombre}`} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Card>

      <Card className="mt-3">
        <CardTitle action={<RecurrenteDialog categorias={categorias} conceptos={conceptos} />}>Gastos fijos mensuales</CardTitle>
        {recurrentes.length ? (
          <ul className="divide-y divide-border/60 text-sm">
            {recurrentes.map((r) => {
              const co = conById.get(r.concepto_id);
              return (
                <li key={r.id} className={cx("flex items-center gap-3 py-2", !r.activo && "opacity-50")}>
                  <span className="tnum w-14 text-muted">Día {r.dia}</span>
                  <span className="flex-1">
                    <span className="font-medium">{co?.nombre ?? "—"}</span>
                    {r.comentario && <span className="text-muted"> · {r.comentario}</span>}
                    <span className="block text-xs text-muted">
                      {catById.get(co?.categoria_id ?? "")?.nombre}
                      {r.ultima_fecha ? ` · último: ${formatFecha(r.ultima_fecha)}` : ` · desde ${formatFecha(r.desde)}`}
                    </span>
                  </span>
                  <span className="tnum font-medium">{formatEUR(r.cantidad)}</span>
                  <RecurrenteDialog categorias={categorias} conceptos={conceptos} recurrente={r} />
                  <DeleteButton action={deleteRecurrente.bind(null, r.id)} label={`el gasto fijo ${co?.nombre ?? ""}`} />
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>Sin gastos fijos.</Empty>
        )}
      </Card>

      <Card className="mt-3">
        <CardTitle action={<VehiculoDialog />}>Vehículos</CardTitle>
        <ul className="divide-y divide-border/60 text-sm">
          {vehiculos.map((v) => (
            <li key={v.id} className="flex items-center gap-3 py-2">
              <span className="flex-1 font-medium">{v.nombre}</span>
              <span className="text-muted">{v.combustibles.map((c) => COMBUSTIBLES[c]).join(" + ")}</span>
              <span className="w-20 text-right text-xs text-muted">{v.activo ? "En uso" : "Retirado"}</span>
              <VehiculoDialog vehiculo={v} />
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
