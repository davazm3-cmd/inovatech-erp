import { useState } from 'react';
import {
  ClipboardList, CheckCircle2, Clock, ChevronRight, MapPin, Undo2, Wrench, CornerDownRight, Package, AlertCircle, ExternalLink, SkipForward,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { EmptyState } from '../StateViews';
import { ESTADO_NODO, ESTADO_VERSION, ESTADO_RESERVA, TIPO_REGRESO, cantidad, fechaHora } from './constantes';
import { Chip, SubHeader, estadoConsulta, usePermisosRutas } from './comun';

const ESTADO_RETRABAJO = { pendiente: 'Pendiente', en_proceso: 'En proceso', completado: 'Completado', cancelado: 'Cancelado con su orden' };

// Detalle de partida: la UP real con la versión de ruta congelada al incorporarla, su avance por nodo (eventos
// persistidos), los regresos de ruta separados de los retrabajos y el material de su receta con las reservas del trabajo.
const DetallePartida = ({ onOpenInventarios }) => {
  const { zona } = usePermisosRutas();
  const lista = useApiQuery('/produccion/rutas/partidas');
  const [seleccion, setSeleccion] = useState(null);
  const items = lista.data?.items ?? [];
  const actual = seleccion ?? items[0]?.unit_id ?? null;
  const detalle = useApiQuery(actual ? `/produccion/rutas/partidas/${actual}` : null);

  const estadoLista = estadoConsulta(lista, { cargando: 'Cargando unidades de producción…', restringido: 'El detalle de partida requiere el permiso produccion.leer.' });
  if (estadoLista) return estadoLista;
  if (!items.length) {
    return <EmptyState icon={ClipboardList} title="Sin unidades de producción en curso" description="Cuando una orden aprobada se incorpore, sus UP aparecerán aquí con su ruta." />;
  }
  const estadoDet = estadoConsulta(detalle, { cargando: 'Cargando la partida…' });
  const d = detalle.data;
  const sobreEstimado = (n) => n.real_minutes !== null && n.estimated_minutes !== null && n.real_minutes > n.estimated_minutes;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SubHeader icon={ClipboardList} title="Detalle de partida · ruta actual" count={items.length}>
        <Select value={actual ?? ''} onValueChange={setSeleccion}>
          <SelectTrigger className="h-7 w-[300px] text-[11px]" aria-label="Unidad de producción"><SelectValue /></SelectTrigger>
          <SelectContent>
            {items.map((p) => (
              <SelectItem key={p.unit_id} value={p.unit_id}>{p.code} · {p.folio} · {p.work_name} · {p.route_code}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SubHeader>

      {estadoDet || (d && (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Ruta actual */}
          <div className="rounded-lg border bg-card p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-[11px] text-muted-foreground">{d.unit.folio} · {d.unit.code}</p>
                <h3 className="mt-0.5 text-sm font-semibold">{d.unit.route_name} <span className="font-mono text-[11px] font-normal text-muted-foreground">{d.unit.route_code}</span></h3>
                <p className="text-[11px] text-muted-foreground">{d.unit.work_name} · {cantidad(d.unit.quantity)} {d.unit.unit} · {d.unit.route_variant || 'sin variante'} · v{d.unit.route_version}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip tone={ESTADO_VERSION[d.unit.version_status]?.tone}>Versión {ESTADO_VERSION[d.unit.version_status]?.label.toLowerCase()}</Chip>
                <Chip tone={d.unit.status === 'lista' ? 'emerald' : d.unit.status === 'entregada' ? 'slate' : 'blue'}>
                  {d.unit.status === 'lista' ? 'Lista para entrega' : d.unit.status === 'entregada' ? 'Entregada' : 'En flujo'}
                </Chip>
                <Chip tone={d.unit.quality_status === 'aprobada' ? 'emerald' : d.unit.quality_status === 'rechazada' ? 'red' : 'slate'}>Calidad {d.unit.quality_status}</Chip>
              </div>
            </div>
            {d.unit.version_status === 'archivada' && (
              <p className="mt-2 text-[11px] text-blue-700">La UP conserva la versión v{d.unit.route_version} con la que se incorporó aunque la ruta ya tenga otra versión publicada.</p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-1">
              {d.nodes.map((n, i) => (
                <span key={n.ordinal} className="inline-flex items-center gap-1">
                  <span className={cn('inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-medium',
                    n.estado === 'completado' ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : n.estado === 'en_proceso' || n.estado === 'lista' ? 'border-blue-200 bg-blue-50 text-blue-700 ring-1 ring-blue-300'
                        : n.estado === 'omitido' ? 'border-orange-200 bg-orange-50 text-orange-700'
                          : 'border-border bg-muted/40 text-muted-foreground')}>
                    {n.estado === 'completado' && <CheckCircle2 className="h-3 w-3" />}
                    {(n.estado === 'en_proceso' || n.estado === 'lista') && <Clock className="h-3 w-3" />}
                    {n.estado === 'omitido' && <SkipForward className="h-3 w-3" />}
                    {n.label}
                  </span>
                  {i < d.nodes.length - 1 && <ChevronRight className="h-3 w-3 text-muted-foreground/40" />}
                </span>
              ))}
            </div>
          </div>

          {/* Línea de tiempo de nodos */}
          <h3 className="mt-5 flex items-center gap-1.5 text-sm font-semibold"><Clock className="h-4 w-4 text-muted-foreground" /> Línea de tiempo de nodos</h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Tiempo en el nodo (entrada → salida, eventos de la UP) contra el estimado de la versión. Completar un nodo no equivale a liberar calidad ni a entregar.
          </p>
          <ol className="mt-3 space-y-0">
            {d.nodes.filter((n) => n.estado !== 'pendiente').map((n, i, arr) => (
              <li key={n.ordinal} data-nodo-estado={n.estado} className="relative flex gap-3 pb-4">
                {i < arr.length - 1 && <span className="absolute left-[7px] top-4 h-full w-px bg-border" />}
                <span className={cn('mt-1 h-3.5 w-3.5 shrink-0 rounded-full border-2',
                  n.estado === 'completado' ? 'border-emerald-500 bg-emerald-500' : n.estado === 'omitido' ? 'border-orange-400 bg-orange-100' : 'animate-pulse border-blue-500 bg-blue-500')} />
                <div className="min-w-0 flex-1 rounded-lg border bg-card p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-foreground">{n.ordinal}. {n.label}</span>
                    <Chip tone={ESTADO_NODO[n.estado]?.tone}>{ESTADO_NODO[n.estado]?.label}</Chip>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> {n.station_label}</span>
                    <span>Entrada: {fechaHora(n.entered_at, zona)}</span>
                    {n.started_at && <span>Inicio: {fechaHora(n.started_at, zona)}</span>}
                    {n.exited_at && <span>Salida: {fechaHora(n.exited_at, zona)}</span>}
                    {n.real_minutes !== null && (
                      <span className={cn('inline-flex items-center gap-1 font-mono', sobreEstimado(n) ? 'text-red-700' : 'text-muted-foreground')}>
                        <Clock className="h-3 w-3" /> {n.real_minutes} min{n.estimated_minutes !== null ? ` / ${n.estimated_minutes} est.` : ''}
                        {sobreEstimado(n) && <span className="text-red-600">(sobre estimado)</span>}
                      </span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
          {d.nodes.some((n) => n.estado === 'pendiente') && (
            <p className="text-[11px] text-muted-foreground">Pendientes: {d.nodes.filter((n) => n.estado === 'pendiente').map((n) => n.label).join(' → ')}.</p>
          )}

          {/* Regresos vs Retrabajos — separados explícitamente */}
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border bg-card p-3.5">
              <h4 className="flex items-center gap-1.5 text-sm font-semibold"><Undo2 className="h-4 w-4 text-blue-600" /> Regresos de ruta</h4>
              <p className="mt-0.5 text-[11px] text-muted-foreground">La UP volvió a un nodo anterior dentro de su ruta. No es retrabajo, no prueba error ni culpa.</p>
              <div className="mt-2.5 space-y-2">
                {d.regresos.length === 0 && <p className="text-[11px] text-muted-foreground">Sin regresos registrados.</p>}
                {d.regresos.map((rg) => (
                  <div key={rg.seq} className="rounded-md border border-blue-200 bg-blue-50/50 p-2.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-blue-700"><CornerDownRight className="h-3.5 w-3.5" /> {rg.from} → {rg.to}</div>
                    <p className="mt-1 text-[11px] text-foreground/80">{TIPO_REGRESO[rg.return_type] ?? rg.return_type}: {rg.cause}</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">{fechaHora(rg.at, zona)} · {rg.actor}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-lg border bg-card p-3.5">
              <h4 className="flex items-center gap-1.5 text-sm font-semibold"><Wrench className="h-4 w-4 text-orange-600" /> Retrabajos reales</h4>
              <p className="mt-0.5 text-[11px] text-muted-foreground">Decisión independiente de producción/calidad. Se registra aparte del regreso de ruta.</p>
              <div className="mt-2.5 space-y-2">
                {d.retrabajos.length === 0 && <p className="text-[11px] text-muted-foreground">Sin retrabajos registrados.</p>}
                {d.retrabajos.map((rt) => (
                  <div key={rt.code} className="rounded-md border border-orange-200 bg-orange-50/50 p-2.5">
                    <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-orange-700">
                      <span className="inline-flex items-center gap-1.5"><Wrench className="h-3.5 w-3.5" /> {rt.code} · {rt.station_label}</span>
                      <span>{ESTADO_RETRABAJO[rt.status] ?? rt.status}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-foreground/80">{rt.reason}</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">{fechaHora(rt.created_at, zona)}{rt.completed_at ? ` · completado ${fechaHora(rt.completed_at, zona)}` : ''}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Materiales de la partida */}
          <h3 className="mt-5 flex items-center gap-1.5 text-sm font-semibold"><Package className="h-4 w-4 text-muted-foreground" /> Materiales de la partida</h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Material de la receta vigente de la variante por nodo (cantidad por unidad × cantidad del trabajo) y su reserva en Inventarios. Lotes, consumo y devoluciones se consultan en Inventarios.
          </p>
          {d.materials.length === 0 ? (
            <div className="mt-3 rounded-lg border border-dashed bg-card/60 px-4 py-6 text-center text-[12px] text-muted-foreground">La variante no tiene receta con material ni reservas.</div>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-lg border bg-card">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-[10px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Material</th>
                    <th className="px-3 py-2 text-left font-medium">Nodo</th>
                    <th className="px-3 py-2 text-right font-medium">Requerido</th>
                    <th className="px-3 py-2 text-right font-medium">Reservado</th>
                    <th className="px-3 py-2 text-right font-medium">Surtido</th>
                    <th className="px-3 py-2 text-right font-medium">Pendiente</th>
                    <th className="px-3 py-2 text-left font-medium">Reserva</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {d.materials.map((m) => (
                    <tr key={m.sku_code}>
                      <td className="px-3 py-2"><span className="font-medium">{m.sku_name}</span> <span className="font-mono text-[10px] text-muted-foreground">{m.sku_code}</span></td>
                      <td className="px-3 py-2 text-muted-foreground">{m.node_label ?? (m.node_code ? `«${m.node_code}» (no está en esta versión)` : '—')}</td>
                      <td className="px-3 py-2 text-right font-mono">{cantidad(m.required)} {m.unit}</td>
                      <td className="px-3 py-2 text-right font-mono">{cantidad(m.reserved)}</td>
                      <td className="px-3 py-2 text-right font-mono">{cantidad(m.fulfilled)}</td>
                      <td className="px-3 py-2 text-right font-mono">{cantidad(m.pending)}</td>
                      <td className="px-3 py-2">{m.reservation_status ? ESTADO_RESERVA[m.reservation_status] ?? m.reservation_status : <span className="text-muted-foreground">Sin reserva</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {onOpenInventarios && (
            <Button variant="ghost" size="sm" className="mt-2 h-7 gap-1.5 px-2 text-[11px] text-primary" onClick={() => onOpenInventarios({ q: d.unit.code })}>
              <ExternalLink className="h-3.5 w-3.5" /> Ver kardex y lotes en Inventarios
            </Button>
          )}

          <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2.5 text-[11px] text-amber-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              <span className="font-semibold">Regresar ≠ retrabajo.</span> Un regreso mueve la UP dentro de su ruta; un retrabajo es una decisión de calidad que se gestiona en su propia vista. Completar un nodo tampoco libera calidad ni entrega la pieza.
            </p>
          </div>
        </div>
      ))}
    </div>
  );
};

export default DetallePartida;
