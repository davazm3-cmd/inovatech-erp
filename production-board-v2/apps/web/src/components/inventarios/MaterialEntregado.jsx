import { useState } from 'react';
import { PackageCheck, Loader2, History, Undo2, ShieldCheck, Inbox, Ruler, Trash2, ClipboardCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { fmtQty, fmtDateTime, isQty, enRevisionTecnica } from './meta';
import { Pill } from './shared';
import { QueryState, Kpi, Campo, CampoSelect } from './ui';
import { useInvCommand, useInvQuery, usePermisos } from './useInventario';

// Material entregado a trabajos corregidos o retirados y material en evaluación (migraciones 040 y 041; política aprobada
// por David el 2026-10-04 y su autorización de construcción). Quién hace qué:
// - Almacén o Producción (inventario.surtir) resuelve lo entregado: consumido, perdido con motivo o devolución.
// - Calidad (calidad.liberar_material) evalúa con medición, resultado y justificación. Lo apto entregado sigue asignado al
//   trabajo corregido, sin devolución ni salida ficticias; lo apto en cuarentena se libera a un almacén; lo no apto queda
//   retenido hasta su baja. Sin criterio del material o su familia, la evaluación es manual: el software no decide la aptitud.
// - Almacén (inventario.recibir) recibe y cuantifica devoluciones; si el método de medición no está soportado, la recepción
//   queda «sin cuantificar», sin existencia.
// - Almacén (inventario.ajustar) da de baja lo no apto una sola vez, con motivo y referencia a la evaluación.
// Presentación: el servidor vuelve a validar permisos, cantidades, criterios, mediciones y estados.

const ESTADO_DEV = {
  registrada: { label: 'Por recibir', tone: 'amber' },
  sin_cuantificar: { label: 'Recibida sin cuantificar', tone: 'orange' },
  recibida: { label: 'Recibida', tone: 'emerald' },
};
const ENTRADA = {
  por_resolver: 'Pendiente de evaluación', conservado: 'Conservado (apto)', no_apto: 'No apto', baja: 'Dado de baja', consumido: 'Consumido', perdido: 'Perdido',
  devolucion_registrada: 'Devolución registrada', devolucion_recibida: 'Devolución recibida', devolucion_faltante: 'No llegó: vuelve a pendiente',
  devuelto_up: 'Devuelto al almacén por trabajo', consumo_corregido: 'Consumo corregido',
};
// A dónde volvió un consumo corregido (D15, 051).
const DESTINO_CORRECCION = { asignado: 'vuelve a lo asignado', pendiente: 'queda por resolver' };
const ORIGEN_CU = { devolucion: 'Devolución', recepcion: 'Recepción', ajuste: 'Traspaso o ajuste' };
const RESULTADO = { apto: { label: 'Apto', tone: 'emerald' }, no_apto: { label: 'No apto', tone: 'red' } };
const METODOS = { conteo: 'Conteo', pesaje: 'Pesaje', volumen: 'Volumen' };
const CAUSA = { correccion: 'corrección', retiro: 'retiro del trabajo', cancelacion: 'orden cancelada' };

// Aritmética exacta de presentación en diezmilésimas (numeric(14,4) del servidor), solo para avisar antes de enviar.
const cero = (q) => !q || /^0(\.0+)?$/.test(q);
const aDiez = (q) => {
  if (!isQty(q, { positive: false })) return null;
  const [e, d = ''] = q.trim().split('.');
  return BigInt(e) * 10000n + BigInt((d + '0000').slice(0, 4));
};
const deDiez = (n) => `${n / 10000n}.${String(n % 10000n).padStart(4, '0')}`;
const menor = (a, b) => (aDiez(a) <= aDiez(b) ? a : b);
// Conversión fija del catálogo (factor de hasta 6 decimales), redondeada a 4 decimales como el servidor.
const convertir = (q, factor) => {
  const a = aDiez(q);
  if (a === null || !/^\d+(\.\d{1,6})?$/.test(factor ?? '')) return null;
  const [e, d = ''] = factor.split('.');
  return deDiez((a * (BigInt(e) * 1000000n + BigInt((d + '000000').slice(0, 6))) + 500000n) / 1000000n);
};

const metodoTexto = (m) => (m === 'no_soportado' ? 'método aún no soportado' : METODOS[m] ?? 'sin definir');
const criterioTexto = (c) => (c
  ? `${c.criterio} · ${c.alcance === 'articulo' ? 'artículo' : 'familia'} ${c.codigo} · ${c.requiere_evaluacion ? 'exige evaluación' : 'sin evaluación'} · medición: ${metodoTexto(c.metodo_medicion)}`
  : null);
const sinMetodo = (c) => c?.metodo_medicion === 'no_soportado';
// Medición tal como se registró, con el factor de conversión que se aplicó en esa operación (cuando no fue 1).
const medidoTexto = (x) => `${fmtQty(x.measured_quantity, x.measured_unit)} por ${METODOS[x.measure_method]?.toLowerCase() ?? x.measure_method}`
  + `${x.measure_factor && Number(x.measure_factor) !== 1 ? ` · factor ${Number(x.measure_factor)} → ${fmtQty(x.received_quantity ?? x.quantity, x.unit)}` : ''} · midió ${x.measured_by}`;

export default function MaterialEntregado({ onSelectLot }) {
  const permisos = usePermisos();
  const [estado, setEstado] = useState('abiertos');
  const query = useInvQuery(`/inventario/material-entregado?estado=${estado}`);
  const [dialogo, setDialogo] = useState(null);
  const [historia, setHistoria] = useState(null);
  const cerrar = () => setDialogo(null);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <PackageCheck className="h-4 w-4 text-primary" />
        <h2 className="text-sm font-semibold">Material entregado y en evaluación</h2>
        <span className="text-xs text-muted-foreground">· custodia de producción, trabajos corregidos o retirados, devoluciones y cuarentena</span>
        <div className="ml-auto w-[160px]">
          <Select value={estado} onValueChange={setEstado}>
            <SelectTrigger aria-label="Filtrar por estado" className="h-8 text-xs" data-testid="mat-estado"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="abiertos">Pendientes</SelectItem>
              <SelectItem value="en_custodia">En custodia de producción</SelectItem>
              <SelectItem value="todos">Todo el historial</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
        <QueryState query={query}>
          {(d) => {
            const porEvaluar = d.deliveries.filter((x) => !cero(x.pending)).length;
            const porRecibir = d.returns.filter((x) => x.status === 'registrada').length;
            const sinCuantificar = d.returns.filter((x) => x.status === 'sin_cuantificar').length;
            const enCuarentena = d.quarantine.filter((x) => !cero(x.pending)).length;
            const sobrante = d.deliveries.filter((x) => !cero(x.assigned) && (x.retired || x.work_delivered)).length;
            const noAptos = [
              ...d.deliveries.flatMap((e) => e.evaluations.map((ev) => ({ ev, entrega: e, unit: e.unit, sku: e.sku_code, lot: e.lot_code }))),
              ...d.quarantine.flatMap((q) => q.evaluations.map((ev) => ({ ev, item: q, unit: q.unit, sku: q.sku_code, lot: q.lot_code }))),
            ].filter(({ ev }) => ev.result === 'no_apto' && !cero(ev.pending_disposal));
            return (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <Kpi label="Entregas pendientes de evaluación" value={porEvaluar} tone={porEvaluar ? 'amber' : 'slate'} sub="No disponibles para uso" />
                  <Kpi label="Devoluciones por recibir" value={porRecibir} tone={porRecibir ? 'amber' : 'slate'} />
                  <Kpi label="Recibidas sin cuantificar" value={sinCuantificar} tone={sinCuantificar ? 'orange' : 'slate'} sub="Método de medición no soportado" />
                  <Kpi label="En cuarentena por evaluar" value={enCuarentena} tone={enCuarentena ? 'red' : 'slate'} sub="Solo las evalúa Calidad" />
                  <Kpi label="No apto por dar de baja" value={noAptos.length} tone={noAptos.length ? 'red' : 'slate'} sub="Retenido hasta su baja" />
                  <Kpi label="Sobrante asignado" value={sobrante} tone={sobrante ? 'amber' : 'slate'} sub="Trabajo entregado o retirado con material asignado" />
                </div>

                <Seccion titulo="Material entregado a trabajos (custodia de producción)" vacio={d.deliveries.length === 0 ? 'Sin material entregado pendiente.' : null}>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/40 text-left text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2 font-medium">Orden · trabajo</th><th className="px-3 py-2 font-medium">Artículo · lote</th>
                          {['Entregado', 'Pendiente de evaluación', 'Asignado', 'En devolución', 'Devuelto', 'Consumido', 'Perdido', 'No apto', 'Dado de baja'].map((h) => (
                            <th key={h} className="px-3 py-2 text-right font-medium">{h}</th>
                          ))}
                          {d.costs.visible && <th className="px-3 py-2 text-right font-medium">Costo unitario</th>}
                          <th className="px-3 py-2" />
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {d.deliveries.map((e) => (
                          <FilaEntrega key={e.delivery_movement_id} e={e} costos={d.costs.visible} abierta={historia === e.delivery_movement_id}
                            onHistoria={() => setHistoria((h) => (h === e.delivery_movement_id ? null : e.delivery_movement_id))}
                            onResolver={permisos.surtir && !cero(e.pending) ? () => setDialogo({ tipo: 'resolver', e, origen: 'pendiente' }) : null}
                            onEvaluar={permisos.liberarMaterial && !cero(e.pending) ? () => setDialogo({ tipo: 'evaluar', sujeto: 'entrega', x: e, origen: 'pendiente' }) : null}
                            onResolverAsignado={permisos.surtir && !cero(e.assigned) ? () => setDialogo({ tipo: 'resolver', e, origen: 'asignado' }) : null}
                            onNoApto={permisos.liberarMaterial && !cero(e.assigned) ? () => setDialogo({ tipo: 'evaluar', sujeto: 'entrega', x: e, origen: 'asignado' }) : null}
                            onSelectLot={onSelectLot} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Seccion>

                <Seccion titulo="Devoluciones" vacio={d.returns.length === 0 ? 'Sin devoluciones.' : null}>
                  <div className="divide-y">
                    {d.returns.map((r) => (
                      <div key={r.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2 text-xs" data-testid="mat-devolucion" data-folio={r.folio} data-estado={r.status}>
                        <span className="font-mono font-semibold">{r.folio}</span>
                        <Pill meta={ESTADO_DEV[r.status]} />
                        <span>{r.order_folio} · trabajo {r.position}{r.retired && <span className="ml-1 text-amber-700">(retirado)</span>}</span>
                        <span className="text-muted-foreground">{r.sku_code} · lote {r.lot_code}</span>
                        <span>Registrada {fmtQty(r.quantity, r.unit)}</span>
                        {r.parent_folio && <span className="text-orange-700" data-testid="mat-dev-resto-de">resto sin cuantificar de {r.parent_folio}</span>}
                        {r.remainder_folios && <span className="text-muted-foreground" data-testid="mat-dev-restos">cuantificada en parte · resto en {r.remainder_folios}</span>}
                        {r.received_quantity && (
                          <span>Recibida {fmtQty(r.received_quantity, r.unit)} en {r.warehouse_code}{r.quarantine_folio ? ` · ${r.quarantine_folio} en evaluación` : ''}</span>
                        )}
                        <span className="text-muted-foreground">{fmtDateTime(r.registered_at)} · {r.registered_by}</span>
                        <span className="ml-auto flex gap-1.5">
                          {r.status === 'registrada' && permisos.recibir && (
                            <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => setDialogo({ tipo: 'recibir', r })} data-testid="mat-recibir">
                              <Inbox className="mr-1 h-3 w-3" />Recibir
                            </Button>
                          )}
                          {r.status === 'sin_cuantificar' && permisos.recibir && (
                            <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => setDialogo({ tipo: 'cuantificar', r })} data-testid="mat-cuantificar">
                              <Ruler className="mr-1 h-3 w-3" />Cuantificar
                            </Button>
                          )}
                        </span>
                        {(r.received_at || r.measured_quantity) && (
                          <div className="w-full space-y-0.5 pl-1 text-xs text-muted-foreground">
                            {r.received_at && <p>Recepción física {fmtDateTime(r.received_at)} por {r.received_by}{r.reception_note ? ` · ${r.reception_note}` : ''}</p>}
                            {r.status === 'sin_cuantificar' && (
                              <p className="text-orange-700">Sin cuantificar: no genera existencia ni disponible. Criterio vigente: {criterioTexto(r.criterion_now) ?? 'sin criterio (evaluación manual)'}</p>
                            )}
                            {r.measured_quantity && <p>Medición: {medidoTexto(r)}{r.quantified_at ? ` · cuantificada ${fmtDateTime(r.quantified_at)}` : ''}</p>}
                            {r.status === 'recibida' && <p>Criterio al recibir: {criterioTexto(r.criterion) ?? 'sin criterio: entró a cuarentena para evaluación manual de Calidad'}</p>}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </Seccion>

                <Seccion titulo="Cuarentena" vacio={d.quarantine.length === 0 ? 'Sin material en cuarentena.' : null}>
                  <div className="divide-y">
                    {d.quarantine.map((q) => (
                      <div key={q.id} className="space-y-1 px-3 py-2 text-xs" data-testid="mat-cuarentena" data-folio={q.folio}>
                        <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                          <span className="font-mono font-semibold">{q.folio}</span>
                          <Pill meta={{ label: ORIGEN_CU[q.origin] ?? q.origin, tone: 'slate' }} />
                          <span>{q.sku_code} · {q.sku_name}</span>
                          <button className="font-mono text-xs text-primary hover:underline" onClick={() => onSelectLot?.(q.lot_id)}>lote {q.lot_code} · {q.warehouse_code}</button>
                          <span>Ingresó {fmtQty(q.quantity, q.unit)}</span>
                          <span className={cn(!cero(q.pending) && 'font-semibold text-red-700')} data-testid="mat-cu-pendiente">En evaluación {fmtQty(q.pending, q.unit)}</span>
                          {!cero(q.released) && <span>Liberado {fmtQty(q.released, q.unit)}</span>}
                          {!cero(q.rejected) && <span className="text-red-700">No apto por dar de baja {fmtQty(q.rejected, q.unit)}</span>}
                          {!cero(q.written_off) && <span>Dado de baja {fmtQty(q.written_off, q.unit)}</span>}
                          {!cero(q.returned) && <span data-testid="mat-cu-devuelto">Devuelto al proveedor {fmtQty(q.returned, q.unit)}</span>}
                          <span className="ml-auto">
                            {!cero(q.pending) && permisos.liberarMaterial && (
                              <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => setDialogo({ tipo: 'evaluar', sujeto: 'cuarentena', x: q })} data-testid="mat-cu-evaluar">
                                <ClipboardCheck className="mr-1 h-3 w-3" />Evaluar
                              </Button>
                            )}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {q.return_folio ? `Devolución ${q.return_folio} de ${q.order_folio} · trabajo ${q.work_position}`
                            : q.transfer_folio ? `Traspaso ${q.transfer_folio} desde ${q.from_warehouse_code}` : q.movement_reason ?? ''}
                          {' '}· {fmtDateTime(q.entered_at)} · {q.entered_by} · criterio: {criterioTexto(q.criterion) ?? 'sin criterio (evaluación manual de Calidad)'}
                        </p>
                        <Evaluaciones evaluaciones={q.evaluations} unit={q.unit} />
                      </div>
                    ))}
                  </div>
                </Seccion>

                <Seccion titulo="No apto pendiente de baja" vacio={noAptos.length === 0 ? 'Nada pendiente de baja.' : null}>
                  <div className="divide-y">
                    {noAptos.map(({ ev, entrega, item, unit, sku, lot }) => (
                      <div key={ev.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2 text-xs" data-testid="mat-no-apto" data-folio={ev.folio}>
                        <span className="font-mono font-semibold">{ev.folio}</span>
                        <span>{entrega ? `${entrega.order_folio} · trabajo ${entrega.position} (entregado)` : `${item.folio} en ${item.warehouse_code}`}</span>
                        <span className="text-muted-foreground">{sku} · lote {lot}</span>
                        <span>No apto {fmtQty(ev.quantity, unit)} · pendiente de baja <b>{fmtQty(ev.pending_disposal, unit)}</b></span>
                        <span className="text-muted-foreground">{fmtDateTime(ev.evaluated_at)} · {ev.evaluated_by}</span>
                        <span className="ml-auto">
                          {permisos.ajustar && (
                            <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => setDialogo({ tipo: 'baja', ev, entrega, item, unit })} data-testid="mat-baja">
                              <Trash2 className="mr-1 h-3 w-3" />Dar de baja
                            </Button>
                          )}
                        </span>
                        <p className="w-full pl-1 text-xs text-muted-foreground">Dictamen: {ev.justification}</p>
                      </div>
                    ))}
                  </div>
                </Seccion>

                {dialogo?.tipo === 'resolver' && <ResolverDialog e={dialogo.e} origen={dialogo.origen} motivos={d.reasons} motivosExceso={d.excess_reasons ?? []} onClose={cerrar} />}
                {dialogo?.tipo === 'evaluar' && <EvaluarDialog sujeto={dialogo.sujeto} origen={dialogo.origen} x={dialogo.x} almacenes={d.warehouses} personas={d.people} onClose={cerrar} />}
                {['recibir', 'cuantificar'].includes(dialogo?.tipo) && (
                  <RecibirDialog modo={dialogo.tipo} r={dialogo.r} almacenes={d.warehouses} personas={d.people} onClose={cerrar} />
                )}
                {dialogo?.tipo === 'baja' && <BajaDialog {...dialogo} motivos={d.reasons} onClose={cerrar} />}
              </>
            );
          }}
        </QueryState>
      </div>
    </div>
  );
}

const Seccion = ({ titulo, vacio, children }) => (
  <section className="rounded-xl border bg-card">
    <h3 className="border-b px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</h3>
    {vacio ? <p className="px-3 py-6 text-center text-xs text-muted-foreground">{vacio}</p> : children}
  </section>
);

function Evaluaciones({ evaluaciones, unit }) {
  if (!evaluaciones.length) return null;
  return (
    <ul className="space-y-0.5 pl-1 text-xs">
      {evaluaciones.map((ev) => (
        <li key={ev.id} data-testid="mat-evaluacion" data-folio={ev.folio} data-resultado={ev.result}>
          <span className="font-mono">{ev.folio}</span> · <Pill meta={RESULTADO[ev.result]} className="px-1.5 py-0" /> {fmtQty(ev.quantity, unit)}
          {' '}· {medidoTexto(ev)} · {ev.criterion ? `criterio: ${ev.criterion.criterio}` : 'evaluación manual'}
          {ev.destination_code ? ` · liberado a ${ev.destination_code} (${ev.transfer_folio})` : ''}
          {' '}· {fmtDateTime(ev.evaluated_at)} · {ev.evaluated_by} · dictamen: {ev.justification}
          {ev.disposals.map((b) => (
            <span key={b.folio} className="block pl-3 text-muted-foreground">
              {b.folio}: baja de {fmtQty(b.quantity, unit)} · motivo: {b.reason_label}{b.loss_folio ? ` · salida ${b.loss_folio}` : ' · ya había salido con la entrega'}
              {' '}· {fmtDateTime(b.executed_at)} · {b.executed_by}{b.note ? ` · ${b.note}` : ''}
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}

function FilaEntrega({ e, costos, abierta, onHistoria, onResolver, onEvaluar, onResolverAsignado, onNoApto, onSelectLot }) {
  const q = (v) => (cero(v) ? <span className="text-muted-foreground">—</span> : fmtQty(v));
  return (
    <>
      <tr className={cn(!cero(e.pending) && 'bg-amber-50/40')} data-testid="mat-entrega" data-orden={e.order_folio} data-trabajo={e.position}>
        <td className="px-3 py-2">
          <div className="font-medium">{e.order_folio} · trabajo {e.position}</div>
          <div className="text-xs text-muted-foreground">{e.work_name}{e.retired ? '' : ` · versión ${e.work_revision}`}</div>
          {e.retired && <Pill meta={{ label: 'Trabajo retirado', tone: 'amber' }} className="mt-0.5" />}
          {!e.retired && e.work_delivered && !cero(e.assigned) && <Pill meta={{ label: 'Trabajo entregado: sobrante', tone: 'amber' }} className="mt-0.5" />}
        </td>
        <td className="px-3 py-2">
          <div>{e.sku_code} · {e.sku_name}</div>
          <button className="font-mono text-xs text-primary hover:underline" onClick={() => onSelectLot?.(e.lot_id)}>lote {e.lot_code} · {e.warehouse_code}</button>
        </td>
        <td className="px-3 py-2 text-right tabular-nums">{fmtQty(e.delivered, e.unit)}</td>
        <td className="px-3 py-2 text-right font-semibold tabular-nums" data-testid="mat-pendiente">{q(e.pending)}</td>
        <td className="px-3 py-2 text-right tabular-nums" data-testid="mat-asignado">{q(e.assigned)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{q(e.in_return)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{q(e.returned)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{q(e.consumed)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{q(e.lost)}</td>
        <td className="px-3 py-2 text-right tabular-nums text-red-700" data-testid="mat-rechazado">{q(e.rejected)}</td>
        <td className="px-3 py-2 text-right tabular-nums" data-testid="mat-baja-total">{q(e.written_off)}</td>
        {costos && <td className="px-3 py-2 text-right tabular-nums">{e.unit_cost ? `$${e.unit_cost}` : '—'}</td>}
        <td className="whitespace-nowrap px-3 py-2 text-right">
          <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={onHistoria} data-testid="mat-historia"><History className="mr-1 h-3 w-3" />Historia</Button>
          {onEvaluar && <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={onEvaluar} data-testid="mat-evaluar"><ClipboardCheck className="mr-1 h-3 w-3" />Evaluar</Button>}
          {onResolver && <Button size="sm" variant="outline" className="ml-1 h-6 px-2 text-xs" onClick={onResolver} data-testid="mat-resolver">Resolver</Button>}
          {onResolverAsignado && <Button size="sm" variant="outline" className="ml-1 h-6 px-2 text-xs" onClick={onResolverAsignado} data-testid="mat-resolver-asignado">Resolver asignado</Button>}
          {onNoApto && <Button size="sm" variant="outline" className="ml-1 h-6 px-2 text-xs text-red-700" onClick={onNoApto} data-testid="mat-no-apto-asignado">No apto</Button>}
        </td>
      </tr>
      {abierta && (
        <tr>
          <td colSpan={costos ? 14 : 13} className="space-y-1 bg-muted/20 px-3 py-2">
            <ul className="space-y-0.5 text-xs" data-testid="mat-bitacora">
              {e.entries.map((x) => (
                <li key={x.folio}>
                  <span className="font-mono">{x.folio}</span> · {ENTRADA[x.kind] ?? x.kind} {fmtQty(x.quantity, e.unit)}{x.target ? ` (${DESTINO_CORRECCION[x.target]})` : ''}
                  {x.cause ? ` (${CAUSA[x.cause]}${x.work_revision ? `, versión ${x.work_revision}` : ''})` : ''}
                  {x.return_folio ? ` · ${x.return_folio}` : ''}{x.evaluation_folio ? ` · ${x.evaluation_folio}` : ''}{x.disposal_folio ? ` · ${x.disposal_folio}` : ''}{x.consumption_folio ? ` · ${x.consumption_folio}` : ''}
                  {x.reason_label ? ` · motivo: ${x.reason_label}` : ''} · {fmtDateTime(x.at)} · {x.by}{x.note ? ` · ${x.note}` : ''}
                </li>
              ))}
            </ul>
            <Evaluaciones evaluaciones={e.evaluations} unit={e.unit} />
          </td>
        </tr>
      )}
    </>
  );
}

// Rendimiento por pieza (discos): es una estimación del catálogo, no una medición de lo que queda.
const Rendimiento = ({ units }) => (units?.yield_per_unit ? (
  <p className="rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs text-sky-900" data-testid="mat-rendimiento">
    Rendimiento estimado del catálogo: {fmtQty(units.yield_per_unit)} {units.yield_label || 'piezas'} por {units.unit}. Es una estimación: las piezas fabricadas
    {' '}no se convierten en una medición física. Mide solo el remanente realmente aprovechable con un método soportado; si no puede medirse, déjalo pendiente.
  </p>
) : null);

// Medición: cantidad en la unidad de existencia o en la presentación de compra (conversión fija), método y responsable.
const medicionVacia = { quantity: '', unit: '', method: '', by: '' };
const metodoDe = (m, criterio) => (criterio && !sinMetodo(criterio) ? criterio.metodo_medicion : m.method || 'conteo');
const factorDe = (m, units) => ((m.unit || units.unit) === units.unit ? '1' : units.purchase_factor);
const equivalente = (m, units) => (isQty(m.quantity) ? convertir(m.quantity.trim(), factorDe(m, units)) : null);
const medicionBody = (m, units, criterio) => ({
  measurement: { quantity: m.quantity.trim(), unit: m.unit || units.unit, method: metodoDe(m, criterio) }, ...(m.by ? { measured_by: m.by } : {}),
});

function Medicion({ value: m, onChange, units, criterio, personas }) {
  const set = (k, x) => onChange({ ...m, [k]: x });
  const unidades = [{ value: units.unit, label: `${units.unit} (unidad de existencia)` },
    ...(units.purchase_unit && units.purchase_factor ? [{ value: units.purchase_unit, label: `${units.purchase_unit} (= ${fmtQty(units.purchase_factor)} ${units.unit})` }] : [])];
  const unidad = m.unit || units.unit;
  const eq = equivalente(m, units);
  return (
    <fieldset className="grid gap-2 rounded-md border p-2.5">
      <legend className="px-1 text-xs font-medium">Medición</legend>
      <div className="grid grid-cols-2 gap-2">
        <Campo label="Cantidad medida">
          <Input value={m.quantity} onChange={(x) => set('quantity', x.target.value)} placeholder="Cantidad" className="h-8 text-xs" data-testid="mat-medida" />
        </Campo>
        <CampoSelect label="Unidad" value={unidad} onChange={(x) => set('unit', x)} options={unidades} testId="mat-medida-unidad" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <CampoSelect label="Método" value={metodoDe(m, criterio)} onChange={(x) => set('method', x)} disabled={Boolean(criterio)} testId="mat-medida-metodo"
          options={Object.entries(METODOS).map(([value, label]) => ({ value, label }))} hint={criterio ? 'Lo fija el criterio del material.' : undefined} />
        <CampoSelect label="Responsable de la medición" value={m.by} onChange={(x) => set('by', x)} ninguno="Quien registra" testId="mat-medida-responsable"
          options={personas.map((p) => ({ value: p.id, label: p.display_name }))} />
      </div>
      <p className="text-xs text-muted-foreground" data-testid="mat-medida-equivale">
        {eq && unidad !== units.unit ? `= ${fmtQty(eq, units.unit)} (conversión fija del catálogo)` : `Solo unidades con conversión fija; otra unidad no se acepta (no se inventa una cantidad).`}
      </p>
    </fieldset>
  );
}

// Resolver lo pendiente de evaluación (tras corregir o retirar el trabajo) o lo asignado al trabajo (custodia de producción,
// 040). De lo asignado: consumido se registra como consumo del trabajo; perdido o devuelto para sustituirlo deja al trabajo
// con su necesidad (se reserva por la vía normal); devuelto por excedente no genera necesidad.
function ResolverDialog({ e, origen = 'pendiente', motivos, motivosExceso = [], onClose }) {
  const { run, busy } = useInvCommand();
  const [v, setV] = useState({ motivoDev: 'excedente' });
  const asignado = origen === 'asignado';
  const set = (k, x) => setV((cur) => ({ ...cur, [k]: x }));
  const lineas = [];
  if (v.consumido) lineas.push({ kind: 'consumido', quantity: v.consumido.trim() });
  if (v.perdido) lineas.push({ kind: 'perdido', quantity: v.perdido.trim(), reason_code: v.motivo || undefined });
  if (v.devolucion) lineas.push({ kind: 'devolucion', quantity: v.devolucion.trim(), ...(v.notaDevolucion ? { note: v.notaDevolucion } : {}) });
  const malas = lineas.filter((l) => !isQty(l.quantity));
  const suma = lineas.reduce((s, l) => s + (aDiez(l.quantity) ?? 0n), 0n);
  const disponible = asignado ? e.assigned : e.pending;
  const pendiente = aDiez(disponible);
  const errores = [
    malas.length ? 'Cantidad inválida (hasta 4 decimales, mayor que cero).' : null,
    suma > pendiente ? `Excede lo ${asignado ? 'asignado' : 'pendiente'} (${fmtQty(disponible, e.unit)}).` : null,
    v.perdido && !v.motivo ? 'Elige el motivo de la pérdida.' : null,
  ].filter(Boolean);
  const enviar = async () => {
    const body = { expected_revision: e.revision, lines: lineas, ...(v.nota ? { note: v.nota } : {}),
      ...(asignado ? { origen: 'asignado', ...(v.devolucion ? { motivo: v.motivoDev } : {}), ...(v.consumido && v.motivoExceso ? { excess_reason_code: v.motivoExceso } : {}) } : {}) };
    const r = await run(`/inventario/material-entregado/${e.delivery_movement_id}/resolucion`, body, {
      success: (x) => `Resolución registrada: quedan ${fmtQty(asignado ? x.custody.assigned : x.custody.pending, e.unit)} ${asignado ? 'asignados al trabajo' : 'pendientes de evaluación'}${x.returns.length ? ` · ${x.returns.map((d) => d.folio).join(', ')} por recibir` : ''}${x.additional_reservation ? ` · se reservan ${fmtQty(x.additional_reservation.additional)} de ${x.additional_reservation.sku_code}` : ''}${enRevisionTecnica(x.difference)}`,
    });
    if (r) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">{asignado ? 'Resolver material asignado al trabajo' : 'Resolver material entregado'}</DialogTitle>
          <DialogDescription className="text-xs">
            {e.order_folio} · trabajo {e.position}{e.retired ? ' (retirado)' : ''} · {e.sku_code} lote {e.lot_code}. {asignado ? 'Asignado' : 'Pendiente'}: <b>{fmtQty(disponible, e.unit)}</b> de
            {' '}{fmtQty(e.delivered, e.unit)} entregados. Se resuelve por cantidad; lo que no se resuelva sigue {asignado ? 'asignado al trabajo' : 'pendiente de evaluación'}.
            {asignado
              ? ' Consumido queda como consumo del trabajo y carga su costo una vez; perdido conserva su costo y, como la devolución por sustitución, deja al trabajo con su necesidad (se reserva otra vez). La devolución por excedente no genera necesidad; sin consumo registrado de un material con requisito técnico o que no puede medirse, su diferencia pasa a revisión técnica antes de cerrar.'
              : ' Consumido y perdido no mueven existencias. Conservar lo compatible para el trabajo corregido lo decide Calidad al evaluar.'}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Consumido"><Input value={v.consumido ?? ''} onChange={(x) => set('consumido', x.target.value)} placeholder="Cantidad" className="h-8 text-xs" data-testid="mat-consumido" /></Campo>
            <Campo label="Perdido"><Input value={v.perdido ?? ''} onChange={(x) => set('perdido', x.target.value)} placeholder="Cantidad" className="h-8 text-xs" data-testid="mat-perdido" /></Campo>
          </div>
          {v.perdido && (
            <>
              <CampoSelect label="Motivo de la pérdida" value={v.motivo} onChange={(x) => set('motivo', x)} options={motivos.map((m) => ({ value: m.code, label: m.label }))} testId="mat-perdido-motivo" />
              {motivos.length === 0 && <p className="text-xs text-amber-700" data-testid="mat-perdido-sin-motivos">Faltan motivos de merma: los define el laboratorio en Configuración → Inventarios y almacenes → Motivos de merma.</p>}
            </>
          )}
          {v.consumido && asignado && (
            <CampoSelect label="Motivo si el consumo supera lo estimado (solo si aplica)" value={v.motivoExceso} onChange={(x) => set('motivoExceso', x)} ninguno="No supera lo estimado"
              options={motivosExceso.map((m) => ({ value: m.code, label: m.label }))} testId="mat-consumido-motivo-exceso" />
          )}
          <Campo label="Devolución a Almacén" hint="Sigue bajo custodia de producción, no disponible, hasta que Almacén la reciba y la mida.">
            <Input value={v.devolucion ?? ''} onChange={(x) => set('devolucion', x.target.value)} placeholder="Cantidad" className="h-8 text-xs" data-testid="mat-devolucion-cantidad" />
          </Campo>
          {v.devolucion && asignado && (
            <CampoSelect label="Motivo de la devolución" value={v.motivoDev} onChange={(x) => set('motivoDev', x)} testId="mat-devolucion-motivo"
              options={[{ value: 'excedente', label: 'Excedente: el trabajo ya no lo necesita' }, { value: 'sustitucion', label: 'Sustitución: el trabajo lo sigue necesitando' }]} />
          )}
          {v.devolucion && <Input value={v.notaDevolucion ?? ''} onChange={(x) => set('notaDevolucion', x.target.value)} placeholder="Observación de la devolución (opcional)" className="h-8 text-xs" />}
          <Campo label="Nota general (opcional)"><Textarea value={v.nota ?? ''} onChange={(x) => set('nota', x.target.value)} className="min-h-[48px] text-xs" /></Campo>
          <p className="text-xs text-muted-foreground" data-testid="mat-quedan">
            {lineas.length && !malas.length && suma <= pendiente ? `Quedarán ${fmtQty(deDiez(pendiente - suma), e.unit)} ${asignado ? 'asignados al trabajo' : 'pendientes de evaluación'}.` : ' '}
          </p>
          {errores.length > 0 && <ul className="space-y-0.5 text-xs text-red-700">{errores.map((x) => <li key={x}>{x}</li>)}</ul>}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancelar</Button>
          <Button size="sm" disabled={busy || !lineas.length || errores.length > 0} onClick={enviar} data-testid="mat-resolver-enviar">
            {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Registrar resolución
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Evaluación de Calidad sobre lo entregado (sujeto «entrega») o sobre un registro en cuarentena (sujeto «cuarentena»).
// Con origen «asignado» Calidad solo declara no apto lo asignado al trabajo (sustitución): el trabajo conserva su
// necesidad y Almacén da de baja lo no apto una sola vez.
function EvaluarDialog({ sujeto, origen = 'pendiente', x, almacenes, personas, onClose }) {
  const { run, busy } = useInvCommand();
  const asignado = sujeto === 'entrega' && origen === 'asignado';
  const [resultado, setResultado] = useState(asignado ? 'no_apto' : '');
  const [m, setM] = useState(medicionVacia);
  const [almacen, setAlmacen] = useState('');
  const [justificacion, setJustificacion] = useState('');
  const entrega = sujeto === 'entrega';
  const c = x.criterion;
  const pendiente = asignado ? x.assigned : x.pending;
  // Restricciones vigentes del lote (vencido, sin caducidad registrada, retenido o en recall): la evaluación no las omite.
  const restr = x.restrictions ?? [];
  const insuficiente = restr.some((r) => r.code === 'INFORMACION_INSUFICIENTE');
  const aptoBloqueo = restr.length
    ? `${insuficiente ? 'Información insuficiente para juzgar su aptitud' : 'Restricción vigente'}: ${restr.map((r) => r.detail).join('; ')}. La evaluación no la omite: solo puede declararse no apto o quedar retenido.`
    : !entrega ? null : asignado ? 'Lo asignado al trabajo ya está a su disposición: aquí solo se declara no apto.'
    : x.retired ? 'Trabajo retirado: su material no se conserva ni se reasigna a otro trabajo.'
    : cero(x.max_conservable) ? 'La demanda corregida no pide más de este material: no hay qué conservar.' : null;
  const limite = entrega && resultado === 'apto' ? menor(pendiente, x.max_conservable) : pendiente;
  // Bodega única (270): lo apto de un lote «en revisión» vuelve a su lote original, sin elegir almacén.
  const aLote = !entrega && Boolean(x.en_revision);
  const destinos = almacenes.filter((w) => w.kind !== 'cuarentena');
  const omision = x.return_origin_warehouse_id ?? x.from_warehouse_id ?? '';
  const destino = almacen || (destinos.some((w) => w.id === omision) ? omision : '');
  const eq = equivalente(m, x.units);
  const errores = [
    !resultado ? 'Elige el resultado.' : null,
    resultado === 'apto' && aptoBloqueo ? aptoBloqueo : null,
    m.quantity && !eq ? 'Cantidad medida inválida (hasta 4 decimales, mayor que cero).' : null,
    eq && cero(eq) ? 'La medición convertida es cero.' : null,
    eq && aDiez(eq) > aDiez(limite) ? `Excede lo que admite: ${fmtQty(limite, x.unit)}.` : null,
    !entrega && !aLote && resultado === 'apto' && !destino ? 'Elige el almacén al que se libera.' : null,
  ].filter(Boolean);
  const listo = resultado && eq && justificacion.trim() && errores.length === 0 && !sinMetodo(c);
  const enviar = async () => {
    const body = { expected_revision: x.revision, result: resultado, ...medicionBody(m, x.units, c), justification: justificacion.trim(),
      ...(!entrega && !aLote && resultado === 'apto' ? { warehouse_id: destino } : {}), ...(asignado ? { origen: 'asignado' } : {}) };
    const path = entrega ? `/inventario/material-entregado/${x.delivery_movement_id}/evaluacion` : `/inventario/cuarentena/${x.id}/evaluacion`;
    const r = await run(path, body, {
      success: (y) => (entrega
        ? `${y.folio}: ${fmtQty(y.quantity, x.unit)} ${y.result === 'apto' ? `conservados para el trabajo ${x.position}` : 'no aptos · retenidos hasta su baja'}${y.manual ? ' (evaluación manual)' : ''}${y.additional_reservation ? ` · se reservan ${fmtQty(y.additional_reservation.additional)} de ${y.additional_reservation.sku_code}` : ''}`
        : `${y.folio}: ${fmtQty(y.quantity, x.unit)} ${y.result === 'apto' ? (y.transfer_folio ? `liberados a ${y.warehouse_code} (${y.transfer_folio})` : `aptos: vuelven a su lote en ${y.warehouse_code}`) : `no aptos · retenidos en ${y.item_folio} hasta su baja`}${y.manual ? ' (evaluación manual)' : ''}`),
    });
    if (r) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">Evaluar material {entrega ? 'entregado' : `en cuarentena ${x.folio}`}</DialogTitle>
          <DialogDescription className="text-xs">
            {entrega
              ? <>{x.order_folio} · trabajo {x.position}{x.retired ? ' (retirado)' : ''} · {x.sku_code} lote {x.lot_code}. {asignado ? 'Asignado al trabajo' : 'Pendiente de evaluación'}: <b>{fmtQty(pendiente, x.unit)}</b> de {fmtQty(x.delivered, x.unit)} entregados.</>
              : <>{x.sku_code} lote {x.lot_code} en {x.warehouse_code}. En evaluación: <b>{fmtQty(pendiente, x.unit)}</b>.</>}
            {' '}Se registra quién evalúa, la cantidad medida, el resultado, la justificación y la fecha.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-xs">
          <p className={cn('rounded-md border px-2.5 py-1.5 text-xs', c ? 'border-slate-200 bg-slate-50' : 'border-amber-200 bg-amber-50 text-amber-900')} data-testid="mat-evaluar-criterio">
            {c ? `Criterio: ${criterioTexto(c)}` : 'Sin criterio definido para este material ni su familia: evaluación manual de Calidad. El resultado y la justificación son obligatorios; el sistema no determina la aptitud.'}
          </p>
          <Rendimiento units={x.units} />
          {sinMetodo(c) ? (
            <p className="rounded-md border border-orange-200 bg-orange-50 px-2.5 py-2 text-xs text-orange-900" data-testid="mat-evaluar-sin-metodo">
              Este material requiere un método de medición aún no soportado: no puede cuantificarse ni evaluarse aquí. Queda pendiente de evaluación y no disponible para uso.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" variant={resultado === 'apto' ? 'default' : 'outline'} size="sm" className="h-8 text-xs" disabled={Boolean(aptoBloqueo)}
                  onClick={() => setResultado('apto')} data-testid="mat-resultado-apto"><ShieldCheck className="mr-1 h-3.5 w-3.5" />Apto</Button>
                <Button type="button" variant={resultado === 'no_apto' ? 'destructive' : 'outline'} size="sm" className="h-8 text-xs"
                  onClick={() => setResultado('no_apto')} data-testid="mat-resultado-no-apto">No apto</Button>
              </div>
              <p className="text-xs text-muted-foreground" data-testid="mat-evaluar-aviso">
                {aptoBloqueo ? `${aptoBloqueo} ` : ''}
                {resultado === 'apto' && entrega && `Apto: sigue asignado al trabajo corregido (hasta ${fmtQty(x.max_conservable, x.unit)} según su demanda). No hay devolución ni salida.`}
                {resultado === 'apto' && !entrega && (aLote ? 'Apto: vuelve a su lote original y queda disponible.' : 'Apto: se libera con un traspaso de cuarentena al almacén elegido.')}
                {resultado === 'no_apto' && entrega && `No apto: queda identificado y retenido hasta que Almacén registre su baja. Ya salió con la entrega: la baja no descuenta existencias otra vez.${asignado ? ' El trabajo conserva su necesidad: lo que falte se reserva por la vía normal.' : ''}`}
                {resultado === 'no_apto' && !entrega && 'No apto: sigue en revisión, fuera del disponible, hasta que Almacén registre su baja.'}
              </p>
              <Medicion value={m} onChange={setM} units={x.units} criterio={c} personas={personas} />
              {!entrega && !aLote && resultado === 'apto' && (
                <CampoSelect label="Almacén al que se libera" value={destino} onChange={setAlmacen} testId="mat-evaluar-almacen"
                  options={destinos.map((w) => ({ value: w.id, label: `${w.code} · ${w.name}` }))} />
              )}
              <Campo label="Justificación (dictamen)">
                <Textarea value={justificacion} onChange={(y) => setJustificacion(y.target.value)} className="min-h-[60px] text-xs" placeholder="Qué se verificó y por qué…" data-testid="mat-justificacion" />
              </Campo>
              {errores.length > 0 && resultado && <ul className="space-y-0.5 text-xs text-red-700">{errores.map((y) => <li key={y}>{y}</li>)}</ul>}
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancelar</Button>
          {!sinMetodo(c) && (
            <Button size="sm" disabled={busy || !listo} onClick={enviar} data-testid="mat-evaluar-enviar">
              {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}<ClipboardCheck className="mr-1 h-3.5 w-3.5" />Registrar evaluación
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Recepción física de una devolución (con medición o «sin cuantificar») y cuantificación posterior.
function RecibirDialog({ modo, r, almacenes, personas, onClose }) {
  const { run, busy } = useInvCommand();
  const c = r.criterion_now;
  const [sinCuantificar, setSinCuantificar] = useState(modo === 'recibir' && sinMetodo(c));
  const [m, setM] = useState(medicionVacia);
  const [almacen, setAlmacen] = useState('');
  const [nota, setNota] = useState('');
  // Cuantificación parcial: lo medido entra; el resto sigue sin cuantificar en una devolución hija.
  const [parcial, setParcial] = useState(false);
  const retiene = !c || c.requiere_evaluacion;
  // Bodega única (270): todo entra a la Bodega; lo que pide evaluación, como lote «en revisión».
  const opciones = almacenes.filter((w) => w.kind !== 'cuarentena');
  const omision = opciones.some((w) => w.id === r.origin_warehouse_id) ? r.origin_warehouse_id : (opciones.length === 1 ? opciones[0].id : '');
  const elegido = almacen || omision;
  const eq = equivalente(m, r.units);
  const errores = sinCuantificar ? [] : [
    m.quantity && !eq ? 'Cantidad medida inválida (hasta 4 decimales, mayor que cero).' : null,
    eq && aDiez(eq) > aDiez(r.quantity) ? `Lo medido no puede superar lo registrado (${fmtQty(r.quantity, r.unit)}).` : null,
    !opciones.length ? 'No hay almacén destino activo.' : null,
  ].filter(Boolean);
  const listo = sinCuantificar ? Boolean(nota.trim()) : Boolean(eq && elegido && errores.length === 0 && !sinMetodo(c));
  const enviar = async () => {
    const body = sinCuantificar ? { sin_cuantificar: true, note: nota.trim() }
      : { ...medicionBody(m, r.units, c), warehouse_id: elegido, ...(nota.trim() ? { note: nota.trim() } : {}), ...(modo === 'cuantificar' && parcial ? { parcial: true } : {}) };
    const path = `/inventario/material-entregado/devoluciones/${r.id}/${modo === 'recibir' ? 'recepcion' : 'cuantificacion'}`;
    const x = await run(path, body, {
      success: (y) => (y.status === 'sin_cuantificar' ? `${y.folio} recibida sin cuantificar: sin existencia hasta medirla`
        : y.remainder ? `${y.folio} cuantificada en parte: ${fmtQty(y.received_quantity, r.unit)} en ${y.warehouse_code} · ${y.remainder.folio} sigue sin cuantificar (${fmtQty(y.remainder.quantity, r.unit)})`
        : `${y.folio} ${modo === 'recibir' ? 'recibida' : 'cuantificada'}: ${fmtQty(y.received_quantity, r.unit)} en ${y.warehouse_code}${y.retained ? ` · ${y.quarantine_folio} en evaluación` : ' · disponible'}${!cero(y.shortfall) ? ` · faltaron ${fmtQty(y.shortfall, r.unit)} (vuelven a pendiente)` : ''}`),
    });
    if (x) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{modo === 'recibir' ? 'Recibir' : 'Cuantificar'} devolución {r.folio}</DialogTitle>
          <DialogDescription className="text-xs">
            {r.order_folio} · trabajo {r.position} · {r.sku_code} lote {r.lot_code}. Registrada: {fmtQty(r.quantity, r.unit)}.
            {' '}{modo === 'recibir' ? 'Confirma lo que llegó físicamente y mídelo.' : `Recibida sin cuantificar el ${fmtDateTime(r.received_at)}: mídala para que entre a existencia.`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-xs">
          {modo === 'recibir' && (
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant={!sinCuantificar ? 'default' : 'outline'} size="sm" className="h-8 text-xs" disabled={sinMetodo(c)}
                onClick={() => setSinCuantificar(false)} data-testid="mat-recibir-modo-medir"><Ruler className="mr-1 h-3.5 w-3.5" />Con medición</Button>
              <Button type="button" variant={sinCuantificar ? 'default' : 'outline'} size="sm" className="h-8 text-xs"
                onClick={() => setSinCuantificar(true)} data-testid="mat-recibir-modo-sin">Sin cuantificar</Button>
            </div>
          )}
          {sinCuantificar ? (
            <p className="rounded-md border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-xs text-orange-900" data-testid="mat-recibir-aviso">
              Recepción física sin cantidad{sinMetodo(c) ? ': el criterio del material indica un método de medición aún no soportado' : ''}. No genera existencia ni
              {' '}disponible; queda identificada como devolución pendiente de cuantificar. Anota qué se recibió.
            </p>
          ) : sinMetodo(c) ? (
            <p className="rounded-md border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-xs text-orange-900" data-testid="mat-recibir-aviso">
              El criterio del material indica un método de medición aún no soportado: no puede cuantificarse todavía.
            </p>
          ) : (
            <>
              <p className={cn('rounded-md border px-2.5 py-1.5 text-xs', retiene ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800')} data-testid="mat-recibir-aviso">
                {!c ? 'Sin criterio de reutilización: entra en revisión, fuera del disponible, hasta que Calidad la evalúe manualmente.'
                  : c.requiere_evaluacion ? `El criterio exige evaluación: entra en revisión hasta que Calidad la evalúe (${c.criterio}).`
                    : `El criterio no exige evaluación: entra disponible al almacén elegido (${c.criterio}).`}
              </p>
              <Rendimiento units={r.units} />
              <Medicion value={m} onChange={setM} units={r.units} criterio={c} personas={personas} />
              {modo === 'cuantificar' && (
                <label className="flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-xs">
                  <input type="checkbox" checked={parcial} onChange={(e) => setParcial(e.target.checked)} className="mt-0.5" data-testid="mat-cuantificar-parcial" />
                  <span>Cuantificación parcial: lo medido entra a existencia y el resto sigue identificado <b>sin cuantificar</b>, fuera de existencias, para medirlo después.</span>
                </label>
              )}
              <p className="text-xs text-muted-foreground">
                {modo === 'cuantificar' && parcial ? 'Nada se incorpora dos veces: esta devolución queda cerrada con lo medido y el resto conserva la misma recepción física.'
                  : 'Lo que no llegó vuelve a «pendiente de evaluación»: no desaparece ni se libera solo.'}
              </p>
              <CampoSelect label="Almacén destino" value={elegido} onChange={setAlmacen}
                options={opciones.map((w) => ({ value: w.id, label: `${w.code} · ${w.name}` }))} testId="mat-recibir-almacen"
                placeholder={opciones.length ? 'Selecciona…' : 'Sin almacén disponible'} />
            </>
          )}
          {!(modo === 'cuantificar' && sinMetodo(c)) && (
            <Campo label={sinCuantificar ? 'Qué se recibió (obligatorio)' : 'Observación (opcional)'}>
              <Textarea value={nota} onChange={(x) => setNota(x.target.value)} className="min-h-[48px] text-xs" data-testid="mat-recibir-nota" />
            </Campo>
          )}
          {errores.length > 0 && m.quantity && <ul className="space-y-0.5 text-xs text-red-700">{errores.map((x) => <li key={x}>{x}</li>)}</ul>}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancelar</Button>
          <Button size="sm" disabled={busy || !listo} onClick={enviar} data-testid="mat-recibir-enviar">
            {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}<Undo2 className="mr-1 h-3.5 w-3.5" />{modo === 'recibir' ? 'Confirmar recepción' : 'Registrar cuantificación'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Baja de lo no apto (Almacén): una sola vez, con motivo y referencia a la evaluación.
function BajaDialog({ ev, entrega, item, unit, motivos, onClose }) {
  const { run, busy } = useInvCommand();
  const [cantidad, setCantidad] = useState(null);
  const [motivo, setMotivo] = useState('');
  const [nota, setNota] = useState('');
  const q = cantidad ?? ev.pending_disposal;
  const valida = isQty(q) && aDiez(q) <= aDiez(ev.pending_disposal);
  const enviar = async () => {
    const body = { quantity: q.trim(), reason_code: motivo, ...(nota.trim() ? { note: nota.trim() } : {}) };
    const x = await run(`/inventario/evaluaciones/${ev.id}/baja`, body, {
      success: (y) => `${y.folio}: ${fmtQty(y.quantity, unit)} dados de baja (${y.evaluation_folio})${y.loss_folio ? ` · salida ${y.loss_folio}` : ' · sin otra salida: ya había salido con la entrega'}`,
    });
    if (x) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">Dar de baja lo no apto ({ev.folio})</DialogTitle>
          <DialogDescription className="text-xs">
            {entrega ? `${entrega.order_folio} · trabajo ${entrega.position}: ya salió con la entrega; la baja lo clasifica sin otra salida del almacén.`
              : `${item.folio} en ${item.warehouse_code}: sale de cuarentena como baja ligada a la evaluación.`}
            {' '}No apto: {fmtQty(ev.quantity, unit)} · pendiente de baja: {fmtQty(ev.pending_disposal, unit)}. Dictamen de Calidad: {ev.justification}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-xs">
          <Campo label="Cantidad"><Input value={q} onChange={(x) => setCantidad(x.target.value)} className="h-8 text-xs" data-testid="mat-baja-cantidad" /></Campo>
          <CampoSelect label="Motivo" value={motivo} onChange={setMotivo} options={motivos.map((m) => ({ value: m.code, label: m.label }))} testId="mat-baja-motivo" />
          {motivos.length === 0 && <p className="text-xs text-amber-700" data-testid="mat-baja-sin-motivos">Faltan motivos de merma: los define el laboratorio en Configuración → Inventarios y almacenes → Motivos de merma.</p>}
          <Campo label="Nota (opcional)"><Textarea value={nota} onChange={(x) => setNota(x.target.value)} className="min-h-[48px] text-xs" data-testid="mat-baja-nota" /></Campo>
          {!valida && <p className="text-xs text-red-700">La cantidad debe ser mayor que cero y no exceder lo pendiente de baja.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancelar</Button>
          <Button size="sm" variant="destructive" disabled={busy || !valida || !motivo} onClick={enviar} data-testid="mat-baja-enviar">
            {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}<Trash2 className="mr-1 h-3.5 w-3.5" />Registrar baja
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
