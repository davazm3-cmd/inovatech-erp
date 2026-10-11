import { useMemo, useState } from 'react';
import { PackageSearch, SearchX, Boxes } from 'lucide-react';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {useConsultaLista} from '@/lib/useConsultaLista';
import Paginacion from './Paginacion';
import { describeError } from '@/lib/api';
import { fmtFechaHora } from '@/lib/calidad';
import { EmptyState, LoadingState, ErrorState } from './StateViews';

// El surtido entrega a la custodia de producción del trabajo; «consumo de lo entregado» la descuenta sin mover el almacén.
const TIPO = { surtido: 'Surtido (entrega a producción)', consumo: 'Consumo directo', consumo_custodia: 'Consumo de lo entregado',
  consumo_corregido: 'Consumo corregido (no se usó)', devolucion: 'Devolución', merma: 'Merma' };

// Trazabilidad de materiales por Unidad de Producción: movimientos reales de inventario (lote y cantidad) registrados
// para el trabajo de cada UP, más lo que aún falta surtir de su demanda congelada. No gestiona stock.
const Trazabilidad = () => {
  const [unitId, setUnitId] = useState('all');
  const [q, setQ] = useState('');
  const [unidadBusqueda,setUnidadBusqueda] = useState('');
  const unidades = useConsultaLista('/produccion/tablero',{q:unidadBusqueda,entregadas:true,solo_incorporadas:true});
  const pagina = useConsultaLista('/produccion/materiales',{unit_id:unitId === 'all' ? undefined : unitId,q});
  const data = {...pagina,reload:pagina.refresh};
  const opciones = useMemo(() => (unidades.data?.items ?? []).filter(u=>u.uuid).map(u=>({id:u.uuid,label:`${u.id} · ${u.orderCode} · ${u.tipo}`})),[unidades.data]);
  const rows = (data.data?.items ?? []).filter(r=>!r.pendiente);
  const pendientes = (data.data?.items ?? []).filter(r=>r.pendiente);

  if (data.loading && !data.data) return <LoadingState label="Cargando trazabilidad…" />;
  if (data.error) return <ErrorState description={describeError(data.error)} onRetry={data.reload} />;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2">
          <PackageSearch className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Trazabilidad de materiales por Unidad de Producción</h2>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{data.data?.movimientos ?? 0}</span>
        </div>
      </div>

      <div className="flex shrink-0 items-start gap-2 border-b bg-muted/20 px-4 py-2 text-[11px] text-muted-foreground sm:px-5">
        <Boxes className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>Movimientos de inventario (surtido, consumo, devolución y merma) registrados para el trabajo de cada UP, con su lote. Debajo, la demanda que todavía no se surte. No es un inventario paralelo ni gestiona stock.</p>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/20 px-4 py-2.5 sm:px-5">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por UP, orden, material o lote…" className="h-8 w-full max-w-xs text-xs" />
        <Input aria-label="Buscar UP para trazabilidad" placeholder="Buscar unidad…" value={unidadBusqueda} onChange={e=>setUnidadBusqueda(e.target.value)} />
        <Select value={unitId} onValueChange={setUnitId}>
          <SelectTrigger className="h-8 w-[260px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent className="max-h-72">
            <SelectItem value="all">Todas las unidades</SelectItem>
            {opciones.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <Paginacion pagina={unidades} />
      <div className="min-h-0 flex-1 overflow-auto p-4 sm:px-5">
        {rows.length === 0 ? (
          <EmptyState icon={SearchX} title="Sin movimientos de material para los filtros"
            description="Los movimientos aparecen cuando Almacén surte o registra consumo para el trabajo de una UP." />
        ) : (
          <div className="overflow-hidden rounded-lg border bg-card">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Unidad</th>
                  <th className="px-3 py-2 font-medium">Orden</th>
                  <th className="px-3 py-2 font-medium">SKU</th>
                  <th className="px-3 py-2 font-medium">Material</th>
                  <th className="px-3 py-2 font-medium">Lote</th>
                  <th className="px-3 py-2 font-medium">Movimiento</th>
                  <th className="px-3 py-2 font-medium">Cantidad</th>
                  <th className="px-3 py-2 font-medium">Fecha · usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-muted/20">
                    <td className="px-3 py-2 font-mono text-[11px] text-foreground">{r.unit_code}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">{r.folio}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">{r.sku_code}</td>
                    <td className="px-3 py-2 text-foreground">{r.sku_name}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">{r.lot_code}{r.lot_expires ? ` · cad. ${r.lot_expires}` : ''}</td>
                    <td className="px-3 py-2 text-muted-foreground">{TIPO[r.movement_type] || r.movement_type}</td>
                    <td className="px-3 py-2 font-mono text-muted-foreground">{r.quantity} {r.unit}</td>
                    <td className="px-3 py-2 text-muted-foreground">{fmtFechaHora(r.created_at)} · {r.actor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pendientes.length > 0 && (
          <div className="mt-4 overflow-hidden rounded-lg border bg-card">
            <p className="border-b bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">Material pendiente de surtir ({pendientes.length})</p>
            <table className="w-full text-left text-xs">
              <tbody className="divide-y">
                {pendientes.map((p) => (
                  <tr key={`${p.unit_id}-${p.sku_code}`}>
                    <td className="px-3 py-1.5 font-mono text-[11px]">{p.unit_code}</td>
                    <td className="px-3 py-1.5 font-mono text-[11px] text-muted-foreground">{p.folio}</td>
                    <td className="px-3 py-1.5">{p.sku_name}</td>
                    <td className="px-3 py-1.5 font-mono text-muted-foreground">{p.fulfilled}/{p.quantity} {p.unit}</td>
                    <td className="px-3 py-1.5 text-muted-foreground">{p.status === 'faltante' ? 'Faltante' : 'Reservado'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Paginacion pagina={pagina} />
    </div>
  );
};

export default Trazabilidad;
