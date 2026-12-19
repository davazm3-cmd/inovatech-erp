import { useState } from 'react';
import { Search, Scale, Loader2, ShieldCheck, History, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from '@/components/ui/sheet';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { fmtQty, fmtDateTime, isQty, RESERVATION_STATUS } from './meta';
import { Pill } from './shared';
import { AvisoTotalParcial, QueryState, Vacio, CargarMas, ExportarCsv, Campo, CampoSelect, CampoTexto } from './ui';
import { useDebounced, useInvCommand, useInvQuery, usePaginado } from './useInventario';
import ActualizadoHace from '@/components/layout/ActualizadoHace';

// Diferencias entre lo estimado por la receta y lo consumido (D20, aprobada el 2026-10-04). Cada línea (trabajo, versión
// vigente y artículo) separa estimado, real y aceptado. Aceptar una diferencia (produccion.aceptar_diferencias) cierra el
// pendiente de planificación y libera solo la reserva que sobra: no crea consumo, merma, movimientos ni cargos, no libera lo
// retenido y no sustituye la aprobación técnica del producto. El consumo cero, la sustitución, un requisito técnico registrado
// o un material que no puede medirse pasan por la revisión técnica (calidad.revisar_diferencias), que confirma la diferencia o
// no la confirma: «no confirmada» regresa la solicitud a quien la registró sin mover material (no es una devolución de material).
// Límites: la aceptación ordinaria cierra todo el pendiente de la línea; una línea atendida por una unidad abierta queda fuera
// de D20 mientras D7 siga sin decidir. Un consumo posterior que cubre lo aceptado deja la línea con cobertura duplicada «por revisar»
// (D25): quien acepta diferencias ratifica o revoca cada diferencia con motivo; revocar reabre lo pendiente y lo reserva.
const FILTROS = [
  ['por_cerrar', 'Por cerrar'], ['en_revision', 'En revisión'], ['aceptadas', 'Aceptadas'], ['no_confirmadas', 'No confirmadas'],
  ['cobertura_duplicada', 'Cobertura duplicada'], ['cobertura_por_revisar', 'Cobertura por revisar'], ['reevaluar', 'Por reevaluar'], ['exceso', 'Consumo superior'], ['fuera_d20', 'Fuera de D20'], ['todas', 'Todas'],
];
const ESTADO_LINEA = {
  por_cerrar: { label: 'Por cerrar', tone: 'amber' }, no_confirmada: { label: 'No confirmada', tone: 'orange' }, en_revision: { label: 'En revisión técnica', tone: 'violet' },
  aceptada: { label: 'Diferencia aceptada', tone: 'emerald' }, completa: { label: 'Completa', tone: 'emerald' }, en_curso: { label: 'En curso', tone: 'slate' },
  reevaluar: { label: 'Por reevaluar', tone: 'orange' }, unidad_abierta: { label: 'Fuera de D20 · unidad abierta (D7)', tone: 'blue' },
  cobertura_duplicada: { label: 'Cobertura duplicada', tone: 'orange' },
};
const ESTADO_DIF = { en_revision: { label: 'En revisión', tone: 'violet' }, aceptada: { label: 'Aceptada', tone: 'emerald' }, no_confirmada: { label: 'No confirmada', tone: 'orange' } };
const RAZON = { consumo_cero: 'consumo cero', sustitucion: 'sustitución', requisito_tecnico: 'requisito técnico', no_medible: 'material no medible' };

export default function DiferenciasConsumo() {
  const [estado, setEstado] = useState('por_cerrar');
  const [search, setSearch] = useState('');
  const [sel, setSel] = useState(null);
  const q = useDebounced(search.trim());
  const params = new URLSearchParams({ limit: '100', estado });
  if (q) params.set('q', q);
  const lista = usePaginado(`/inventario/diferencias?${params}`);
  const cuentas = lista.data?.counts ?? {};
  const cuenta = (f) => (f === 'por_cerrar' ? (cuentas.por_cerrar ?? 0) + (cuentas.no_confirmada ?? 0) : f === 'aceptadas' ? cuentas.aceptada
    : f === 'no_confirmadas' ? cuentas.no_confirmada : f === 'en_revision' ? cuentas.en_revision : f === 'reevaluar' ? cuentas.reevaluar
      : f === 'exceso' ? lista.data?.excess_lines : f === 'cobertura_duplicada' ? lista.data?.duplicated_lines
        : f === 'cobertura_por_revisar' ? lista.data?.coverage_pending_lines : f === 'fuera_d20' ? lista.data?.excluded_lines : null);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          {FILTROS.map(([f, label]) => (
            <Button key={f} variant={estado === f ? 'default' : 'outline'} size="sm" className="h-7 gap-1.5 px-2.5 text-xs" onClick={() => setEstado(f)}
              data-testid={`dif-filtro-${f}`}>
              {label}{cuenta(f) ? <span className="rounded-full bg-background/20 px-1.5 font-mono text-xs">{cuenta(f)}</span> : null}
            </Button>
          ))}
          <div className="relative ml-auto min-w-[180px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar OT, artículo o producto…" className="h-8 pl-8 text-xs" />
          </div>
          {/* LIS-30: la lista puede ser una foto de hasta 30 s. */}
          <ActualizadoHace iso={lista.data?.calculado_en} segundos className="text-xs text-muted-foreground" />
          <ExportarCsv path="/inventario/diferencias.csv" nombre="diferencias-consumo.csv" label="Registro de diferencias (CSV)" testId="dif-csv" />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <AvisoTotalParcial parcial={lista.data?.partial_total} />
        <QueryState query={lista}>
          {() => (lista.items.length === 0 ? (
            <Vacio icon={Scale} title="Sin líneas en este filtro" description="Las líneas aparecen cuando su material ya debió consumirse, cuando tienen consumo superior o diferencias registradas." />
          ) : (
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="text-xs">Orden · trabajo</TableHead>
                  <TableHead className="text-xs">Artículo</TableHead>
                  <TableHead className="text-right text-xs">Estimado</TableHead>
                  <TableHead className="text-right text-xs">Real</TableHead>
                  <TableHead className="text-right text-xs">Aceptado</TableHead>
                  <TableHead className="text-right text-xs">Pendiente</TableHead>
                  <TableHead className="text-right text-xs">Superior</TableHead>
                  <TableHead className="text-xs">Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.items.map((x) => (
                  <TableRow key={`${x.work_id}|${x.sku.id}`} className="cursor-pointer hover:bg-muted/40" onClick={() => setSel({ work_id: x.work_id, sku_id: x.sku.id })}
                    data-testid="dif-fila" data-linea={`${x.folio}|${x.sku.code}`}>
                    <TableCell>
                      <div className="font-mono text-xs text-primary">{x.folio} · trabajo {x.position}{x.units.length ? ` · ${x.units.map((u) => u.code).join(', ')}` : ''}</div>
                      <div className="truncate text-xs text-muted-foreground">{x.work_name} · versión {x.work_revision}</div>
                    </TableCell>
                    <TableCell className="text-[12px]"><span className="font-mono text-xs">{x.sku.code}</span><div className="truncate text-xs text-muted-foreground">{x.sku.name}</div></TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums">{fmtQty(x.estimated, x.sku.unit)}</TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums">{fmtQty(x.real, x.sku.unit)}</TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums text-emerald-700">
                      {Number(x.accepted) > 0 ? fmtQty(x.accepted, x.sku.unit) : '—'}
                      {Number(x.duplicated) > 0 && <div className="text-xs text-orange-700">vigente {fmtQty(x.accepted_effective, x.sku.unit)}</div>}
                    </TableCell>
                    <TableCell className={cn('text-right font-mono text-[12px] tabular-nums', Number(x.pending) > 0 && 'font-semibold text-amber-700')}
                      title={x.open_unit ? 'No aplica: fuera de D20 (unidad abierta, D7)' : undefined}>{x.open_unit ? 'no aplica' : fmtQty(x.pending, x.sku.unit)}</TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums text-orange-700">{Number(x.excess) > 0 ? fmtQty(x.excess, x.sku.unit) : '—'}</TableCell>
                    <TableCell>
                      <Pill meta={ESTADO_LINEA[x.status]} />
                      {x.coverage_review && <div className={cn('text-xs', x.coverage_review === 'por_revisar' ? 'text-orange-700' : 'text-muted-foreground')}
                        data-testid="dif-fila-cobertura">{x.coverage_review === 'por_revisar' ? 'por revisar' : 'ratificada'}</div>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ))}
        </QueryState>
        <CargarMas nextCursor={lista.nextCursor} onClick={lista.cargarMas} loading={lista.cargandoMas} />
      </div>
      {sel && <LineaDetalle sel={sel} onClose={() => setSel(null)} />}
    </div>
  );
}

function LineaDetalle({ sel, onClose }) {
  const q = useInvQuery(`/inventario/diferencias/linea?work_id=${sel.work_id}&sku_id=${sel.sku_id}`);
  const [dialogo, setDialogo] = useState(null);
  const d = q.data;
  const l = d?.line;
  const enRevisionVigente = d?.differences.some((x) => x.status === 'en_revision' && x.vigente);
  const custodiaPendiente = l && (Number(l.custody?.assigned ?? 0) > 0 || Number(l.custody?.pending ?? 0) > 0);
  const puedeAceptar = d?.permissions.aceptar && l && Number(l.pending) > 0 && !l.open_unit && !enRevisionVigente;
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl" data-testid="dif-detalle">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2 text-base"><Scale className="h-4 w-4 text-primary" /> Línea de material</SheetTitle>
          <SheetDescription className="text-xs">{l ? `${l.folio} · trabajo ${l.position} (${l.work_name}) · versión ${l.work_revision} · ${l.sku.code} ${l.sku.name}` : 'Cargando…'}</SheetDescription>
        </SheetHeader>
        <QueryState query={q}>
          {() => (
            <div className="grid gap-4 px-4 pb-8">
              {/* Una línea fuera de D20 no se presenta como conciliada: sin aceptado ni pendiente que mostrar. */}
              <div className="grid grid-cols-3 gap-2 text-center sm:grid-cols-6">
                {[['Estimado', l.estimated, ''], ['Real', l.real, ''],
                  ...(l.open_unit ? [['Pendiente', null, 'text-blue-700']] : [['Aceptado', l.accepted, 'text-emerald-700'], ['Vigente', l.accepted_effective, Number(l.duplicated) > 0 ? 'text-orange-700' : 'text-emerald-700'],
                    ['Pendiente', l.pending, Number(l.pending) > 0 ? 'text-amber-700' : '']]),
                  ['Superior', l.excess, Number(l.excess) > 0 ? 'text-orange-700' : '']].map(([k, v, tono]) => (
                  <div key={k} className="rounded-md border bg-muted/20 p-2">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">{k}</p>
                    <p className={cn('font-mono text-sm font-semibold tabular-nums', tono)} data-testid={`dif-cantidad-${k.toLowerCase()}`}>{v === null ? 'no aplica' : fmtQty(v, l.sku.unit)}</p>
                  </div>
                ))}
              </div>
              {l.open_unit && (
                <p className="flex items-start gap-1.5 rounded-md border border-blue-200 bg-blue-50 p-2 text-xs text-blue-800" data-testid="dif-fuera-d20">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Fuera de D20 mientras D7 siga sin decidir: el material de esta línea lo atribuyó una unidad abierta (rendimiento estimado, no una medición). No se
                  concilia ni se acepta aquí; el estado de materiales la da por cubierta con la regla de la unidad abierta.
                </p>
              )}
              {Number(l.duplicated) > 0 && (
                <p className="flex items-start gap-1.5 rounded-md border border-orange-200 bg-orange-50 p-2 text-xs text-orange-800" data-testid="dif-cobertura-duplicada">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Cobertura duplicada: un consumo registrado después de aceptar cubrió {fmtQty(l.duplicated, l.sku.unit)} de lo aceptado. La diferencia sigue registrada por
                  {' '}{fmtQty(l.accepted, l.sku.unit)} y su parte vigente es {fmtQty(l.accepted_effective, l.sku.unit)}. El costo de la orden ya es el real.
                  {l.coverage_review === 'por_revisar'
                    ? ' Está por revisar: ratifica la diferencia (la parte vigente sigue) o revócala (deja de contar y lo que falte se vuelve a reservar).'
                    : ' Ya se ratificó con esta cobertura.'}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Pill meta={ESTADO_LINEA[l.status]} />
                {d.reservation && <span className="text-muted-foreground">Reserva abierta {fmtQty(d.reservation.pending, l.sku.unit)} ({RESERVATION_STATUS[d.reservation.status]?.label ?? d.reservation.status}, {d.reservation.warehouse_code})</span>}
                {!d.measurable && <span className="text-amber-700">El criterio del material indica que no puede medirse: la diferencia requiere revisión técnica.</span>}
              </div>
              {custodiaPendiente && (
                <p className="flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800" data-testid="dif-custodia-pendiente">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  En la custodia del trabajo hay {fmtQty(l.custody.assigned, l.sku.unit)} asignados y {fmtQty(l.custody.pending, l.sku.unit)} por resolver: regístralo como consumo,
                  devuélvelo o resuélvelo{l.open_unit ? ' (Almacén lo ve como sobrante si el trabajo ya se entregó).' : ' antes de cerrar la diferencia. Aceptar no libera ese material ni lo vuelve disponible.'}
                </p>
              )}
              {d.requirements.length > 0 && (
                <div className="rounded-md border p-2 text-xs">
                  <p className="mb-1 font-semibold">Requisitos técnicos registrados</p>
                  <ul className="space-y-0.5">{d.requirements.map((r) => <li key={r.codigo}><span className="font-mono">{r.codigo}</span> · {r.descripcion}{r.minimo ? ` · mínimo ${fmtQty(r.minimo, l.sku.unit)}` : ''}{r.referencia ? ` · ${r.referencia}` : ''}</li>)}</ul>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {puedeAceptar && (
                  <Button size="sm" className="h-8 gap-1.5" disabled={custodiaPendiente} onClick={() => setDialogo({ tipo: 'aceptar' })} data-testid="dif-aceptar">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Aceptar diferencia
                  </Button>
                )}
                {!d.permissions.aceptar && Number(l.pending) > 0 && <span className="text-xs text-muted-foreground">Aceptar requiere el permiso «Producción · Aceptar diferencias de material».</span>}
              </div>
              <div>
                <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold"><History className="h-3.5 w-3.5" /> Diferencias registradas</p>
                {d.differences.length === 0 ? <p className="text-xs text-muted-foreground">Ninguna.</p> : (
                  <ul className="space-y-2">
                    {d.differences.map((x) => (
                      <li key={x.id} className="rounded-md border p-2 text-xs" data-testid={`dif-registro-${x.folio}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-semibold">{x.folio}</span>
                          <span className="flex items-center gap-1.5">
                            {!x.vigente && <Pill meta={{ label: `versión ${x.work_revision} (anterior)`, tone: 'orange' }} />}
                            <Pill meta={x.revoked ? { label: 'Revocada', tone: 'red' } : ESTADO_DIF[x.status]} />
                          </span>
                        </div>
                        <p className="mt-1">{x.cause_label} · {fmtQty(x.quantity, x.unit)} · estimado {fmtQty(x.estimated, x.unit)}, consumido al solicitar {fmtQty(x.consumed, x.unit)}</p>
                        <p className="text-muted-foreground">«{x.reason}» — {x.requested_by}, {fmtDateTime(x.requested_at)}{x.previous ? ` · reevalúa ${x.previous.folio}` : ''}</p>
                        {x.review_reasons.length > 0 && <p className="text-muted-foreground">Revisión técnica por {x.review_reasons.map((r) => RAZON[r] ?? r).join(', ')}</p>}
                        {x.substitution && (
                          <p className="text-muted-foreground">Material utilizado: {x.substitution.sku_code} ({x.substitution.consumptions.map((co) => `${co.folio} ${fmtQty(co.quantity, co.unit)}`).join(', ')}) ·
                            sustituye {fmtQty(x.substitution.quantity, x.unit)}{x.substitution.requirement_note ? ` · ${x.substitution.requirement_note}` : ''}</p>
                        )}
                        {x.review && (
                          <p className={x.review.result === 'confirmada' ? 'text-emerald-700' : 'text-orange-700'}>
                            {x.review.result === 'confirmada' ? 'Confirmada' : `No confirmada (${x.review.reason_label})`} por {x.review.by}, {fmtDateTime(x.review.at)}: «{x.review.note}»
                          </p>
                        )}
                        {x.coverage_reviews.map((v) => (
                          <p key={v.at} className={v.outcome === 'revocada' ? 'text-red-700' : 'text-emerald-700'} data-testid={`dif-cobertura-revision-${x.folio}`}>
                            {v.outcome === 'revocada' ? 'Revocada' : 'Ratificada'} con {fmtQty(v.duplicated, x.unit)} de cobertura duplicada por {v.by}, {fmtDateTime(v.at)}: «{v.reason}»
                          </p>
                        ))}
                        {x.review?.below_requirement_reason && (
                          <p className="text-amber-700" data-testid={`dif-debajo-requisito-${x.folio}`}>
                            Debajo del requisito técnico: «{x.review.below_requirement_reason}»
                          </p>
                        )}
                        <div className="mt-1.5 flex gap-2">
                          {x.status === 'en_revision' && d.permissions.revisar && (
                            <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={() => setDialogo({ tipo: 'revisar', x })} data-testid={`dif-revisar-${x.folio}`}>
                              <ShieldCheck className="h-3.5 w-3.5" /> Revisión técnica
                            </Button>
                          )}
                          {x.status === 'aceptada' && x.vigente && !x.revoked && l.coverage_review === 'por_revisar' && d.permissions.aceptar && (
                            <>
                              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setDialogo({ tipo: 'cobertura', x, result: 'ratificada' })}
                                data-testid={`dif-ratificar-${x.folio}`}>Ratificar</Button>
                              <Button size="sm" variant="outline" className="h-7 text-xs text-red-700" onClick={() => setDialogo({ tipo: 'cobertura', x, result: 'revocada' })}
                                data-testid={`dif-revocar-${x.folio}`}>Revocar</Button>
                            </>
                          )}
                          {!x.vigente && x.status !== 'no_confirmada' && d.permissions.aceptar && Number(l.pending) > 0 && !enRevisionVigente && (
                            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={custodiaPendiente} onClick={() => setDialogo({ tipo: 'aceptar', previa: x })}
                              data-testid={`dif-reevaluar-${x.folio}`}>Reevaluar en la versión vigente</Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <p className="mb-1 text-xs font-semibold">Consumos de la versión vigente</p>
                {d.consumptions.length === 0 ? <p className="text-xs text-muted-foreground">Sin consumo registrado.</p> : (
                  <ul className="space-y-0.5 text-xs">
                    {d.consumptions.map((co) => (
                      <li key={co.id}>
                        <span className="font-mono">{co.folio}</span> · {fmtQty(co.quantity, co.unit)} {co.desde_custodia ? 'desde lo entregado' : 'directo'}{co.unit_code ? ` · ${co.unit_code}` : ''}
                        {Number(co.corrected_quantity) > 0 ? ` (capturado ${fmtQty(co.captured_quantity, co.unit)}, corregido ${fmtQty(co.corrected_quantity, co.unit)})` : ''} · {co.registered_by},
                        {' '}{fmtDateTime(co.at)}{Number(co.excess_quantity) > 0 ? ` · superior ${fmtQty(co.excess_quantity, co.unit)} (${co.excess_reason_label})` : ''}
                        {Number(co.covered_accepted_quantity) > 0 ? ` · cubre ${fmtQty(co.covered_accepted_quantity, co.unit)} de lo aceptado (con constancia)` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </QueryState>
        {dialogo?.tipo === 'aceptar' && <AceptarDialog d={d} previa={dialogo.previa ?? null} onClose={() => setDialogo(null)} />}
        {dialogo?.tipo === 'revisar' && <RevisarDialog d={d} x={dialogo.x} onClose={() => setDialogo(null)} />}
        {dialogo?.tipo === 'cobertura' && <CoberturaDialog d={d} x={dialogo.x} result={dialogo.result} onClose={() => setDialogo(null)} />}
      </SheetContent>
    </Sheet>
  );
}

function AceptarDialog({ d, previa, onClose }) {
  const { run, busy } = useInvCommand();
  const l = d.line;
  const cero = Number(l.real) === 0;
  const causas = [cero ? ['no_necesario', 'No fue necesario'] : ['menor_consumo', 'Menor consumo'], ['sustitucion', 'Sustitución por otro material (autorización técnica)']];
  const [v, setV] = useState({ cause: previa?.cause && causas.some(([c]) => c === previa.cause) ? previa.cause : causas[0][0], reason: previa?.reason ?? '',
    sku: '', ids: [], quantity: '', note: '' });
  const set = (k, x) => setV((cur) => ({ ...cur, [k]: x }));
  const candidatos = d.substitute_candidates;
  const skus = [...new Map(candidatos.map((c) => [c.sku_id, c])).values()];
  const sustitucion = v.cause === 'sustitucion';
  const revision = [...(cero ? ['consumo cero'] : []), ...(sustitucion ? ['sustitución'] : []), ...(d.requirements.length ? ['requisito técnico'] : []),
    ...(!d.measurable ? ['material no medible'] : [])];
  const errores = [
    !v.reason.trim() ? 'Escribe el motivo.' : null,
    sustitucion && !v.sku ? 'Elige el material utilizado.' : null,
    sustitucion && !v.ids.length ? 'Elige el consumo real del material utilizado.' : null,
    sustitucion && (!isQty(v.quantity) || Number(v.quantity) > Number(l.pending)) ? `Cantidad sustituida inválida (hasta ${fmtQty(l.pending, l.sku.unit)}).` : null,
  ].filter(Boolean);
  const enviar = async () => {
    const body = { work_id: l.work_id, sku_id: l.sku.id, cause: v.cause, reason: v.reason.trim(), expected_work_revision: l.work_revision, expected_pending: l.pending,
      ...(sustitucion ? { substitution: { sku_id: v.sku, quantity: v.quantity.trim(), consumption_ids: v.ids, requirement_note: v.note.trim() || null } } : {}),
      ...(previa ? { previous_difference_id: previa.id } : {}) };
    const r = await run('/inventario/diferencias', body, {
      success: (x) => (x.status === 'aceptada' ? `Diferencia ${x.folio} aceptada: ${fmtQty(x.quantity, x.unit)} cerrados${x.reservation_released ? `; se liberaron ${fmtQty(x.reservation_released.quantity, x.unit)} de reserva` : ''}`
        : `Diferencia ${x.folio} registrada: espera la revisión técnica`),
      listaFoto: true,
    });
    if (r) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">{previa ? `Reevaluar ${previa.folio} en la versión vigente` : 'Aceptar diferencia'}</DialogTitle>
          <DialogDescription className="text-xs">
            {l.sku.code} · estimado {fmtQty(l.estimated, l.sku.unit)}, real {fmtQty(l.real, l.sku.unit)}, aceptado {fmtQty(l.accepted, l.sku.unit)}. Se cierra
            {sustitucion ? ' la cantidad sustituida' : ` todo el pendiente (${fmtQty(l.pending, l.sku.unit)})`} de la planificación y se libera la reserva que sobra. No crea consumo,
            merma, movimientos ni cargos, y no sustituye la aprobación técnica del producto. Si falta registrar el consumo, regístralo en lugar de aceptar.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-xs">
          <CampoSelect label="Causa" value={v.cause} onChange={(x) => set('cause', x)} options={causas.map(([value, label]) => ({ value, label }))} testId="dif-causa" />
          <Campo label="Motivo"><Textarea value={v.reason} onChange={(x) => set('reason', x.target.value)} className="min-h-[56px] text-xs" data-testid="dif-motivo" /></Campo>
          {sustitucion && (
            <div className="grid gap-2 rounded-md border p-2">
              {skus.length === 0 ? (
                <p className="text-xs text-amber-700">No hay consumo de otro material en este trabajo: registra primero el consumo real del material utilizado.</p>
              ) : (
                <>
                  <CampoSelect label="Material utilizado" value={v.sku} onChange={(x) => setV((cur) => ({ ...cur, sku: x, ids: [] }))} testId="dif-sustituto"
                    options={skus.map((c) => ({ value: c.sku_id, label: `${c.sku_code} · ${c.sku_name}` }))} />
                  {v.sku && (
                    <div className="grid gap-1">
                      <p className="text-xs font-medium">Consumo real del material utilizado</p>
                      {candidatos.filter((c) => c.sku_id === v.sku).map((c) => (
                        <label key={c.id} className="flex items-center gap-2 text-xs">
                          <Checkbox checked={v.ids.includes(c.id)} onCheckedChange={(on) => set('ids', on ? [...v.ids, c.id] : v.ids.filter((x) => x !== c.id))}
                            data-testid={`dif-sustituto-consumo-${c.folio}`} />
                          {c.folio} · {fmtQty(c.quantity, c.unit)}{Number(c.excess_quantity) > 0 ? ` (superior ${fmtQty(c.excess_quantity, c.unit)})` : ''}
                        </label>
                      ))}
                    </div>
                  )}
                  <CampoTexto label={`Cantidad de ${l.sku.code} que sustituye (${l.sku.unit})`} value={v.quantity} onChange={(x) => set('quantity', x)} data-testid="dif-sustituto-cantidad" />
                  <CampoTexto label="Requisito sustituido (opcional)" value={v.note} onChange={(x) => set('note', x)} data-testid="dif-requisito-sustituido" />
                </>
              )}
            </div>
          )}
          {revision.length > 0 && (
            <p className="rounded-md border border-violet-200 bg-violet-50 p-2 text-xs text-violet-800" data-testid="dif-requiere-revision">
              Requiere revisión técnica ({revision.join(', ')}): la línea sigue pendiente hasta que Calidad o el responsable técnico la confirme.
            </p>
          )}
          {errores.length > 0 && <ul className="space-y-0.5 text-xs text-red-700">{errores.map((x) => <li key={x}>{x}</li>)}</ul>}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancelar</Button>
          <Button size="sm" disabled={busy || errores.length > 0} onClick={enviar} data-testid="dif-aceptar-enviar">
            {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{revision.length ? 'Enviar a revisión técnica' : 'Aceptar diferencia'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// AUD-119 (David, 2026-10-08): si el consumo registrado queda debajo de un requisito técnico «mínimo», confirmar exige el motivo;
// la diferencia y la bitácora quedan marcadas «debajo del requisito técnico». El servidor lo vuelve a comprobar con la línea vigente.
function RevisarDialog({ d, x, onClose }) {
  const { run, busy } = useInvCommand();
  const [v, setV] = useState({ result: 'confirmada', reason: '', note: '', reqs: [], debajo: '' });
  const set = (k, y) => setV((cur) => ({ ...cur, [k]: y }));
  const noConfirmar = v.result === 'no_confirmada';
  const faltan = x.requirements.filter((r) => !v.reqs.includes(r.codigo));
  const debajo = x.cause === 'sustitucion' ? [] : x.requirements.filter((r) => r.tipo === 'minimo' && r.minimo && Number(x.consumed) < Number(r.minimo));
  const errores = [
    !v.note.trim() ? 'Escribe la nota de la revisión.' : null,
    noConfirmar && !v.reason ? 'Elige el motivo por el que no se confirma.' : null,
    !noConfirmar && !x.vigente ? 'Es de una versión anterior del trabajo: no la confirmes y reevalúala en la vigente.' : null,
    !noConfirmar && faltan.length ? 'Confirma cada requisito técnico o no confirma la diferencia.' : null,
    !noConfirmar && debajo.length && !v.debajo.trim() ? 'Escribe el motivo para confirmarla debajo del requisito técnico.' : null,
  ].filter(Boolean);
  const enviar = async () => {
    const body = { result: v.result, note: v.note.trim(), ...(noConfirmar ? { reason_code: v.reason } : { requirements_confirmed: v.reqs }),
      ...(!noConfirmar && debajo.length ? { below_requirement_reason: v.debajo.trim() } : {}) };
    const r = await run(`/inventario/diferencias/${x.id}/revision`, body, {
      success: (y) => (y.status === 'aceptada' ? `Diferencia ${y.folio} confirmada: la línea cierra lo aceptado`
        : `Diferencia ${y.folio} no confirmada: regresa a quien la registró y la línea sigue pendiente`),
      listaFoto: true,
    });
    if (r) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">Revisión técnica · {x.folio}</DialogTitle>
          <DialogDescription className="text-xs">
            {x.cause_label} · {fmtQty(x.quantity, x.unit)} de {x.sku_code}. «{x.reason}» ({x.requested_by}). Confirmar cierra el pendiente de planificación; no aprueba el
            producto, que se inspecciona en Calidad como siempre.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-xs">
          {x.substitution && <p className="text-xs">Material utilizado: {x.substitution.sku_code} ({x.substitution.consumptions.map((co) => co.folio).join(', ')}) · sustituye {fmtQty(x.substitution.quantity, x.unit)}</p>}
          <CampoSelect label="Resultado" value={v.result} onChange={(y) => set('result', y)} testId="dif-revision-resultado"
            options={[{ value: 'confirmada', label: 'Confirmar' }, { value: 'no_confirmada', label: 'No confirmar (la solicitud regresa; la línea sigue pendiente)' }]} />
          {noConfirmar && (
            <>
              <CampoSelect label="Motivo por el que no se confirma" value={v.reason} onChange={(y) => set('reason', y)} testId="dif-revision-motivo"
                options={Object.entries(d.no_confirmation_reasons).map(([value, label]) => ({ value, label }))} />
            </>
          )}
          {!noConfirmar && x.requirements.length > 0 && (
            <div className="grid gap-1 rounded-md border p-2">
              <p className="text-xs font-medium">Requisitos técnicos verificados</p>
              {x.requirements.map((r) => (
                <label key={r.codigo} className="flex items-center gap-2 text-xs">
                  <Checkbox checked={v.reqs.includes(r.codigo)} onCheckedChange={(on) => set('reqs', on ? [...v.reqs, r.codigo] : v.reqs.filter((y) => y !== r.codigo))}
                    data-testid={`dif-requisito-${r.codigo}`} />
                  {r.codigo} · {r.descripcion}{r.minimo ? ` (mínimo ${fmtQty(r.minimo, x.unit)})` : ''}
                </label>
              ))}
            </div>
          )}
          {!noConfirmar && debajo.length > 0 && (
            <div className="grid gap-1.5 rounded-md border border-amber-200 bg-amber-50 p-2 text-amber-900" data-testid="dif-revision-debajo">
              <p className="text-xs">
                El consumo registrado ({fmtQty(x.consumed, x.unit)}) queda debajo del requisito técnico {debajo.map((r) => `${r.codigo} (mínimo ${fmtQty(r.minimo, x.unit)})`).join(', ')}.
                Para confirmarla, escribe el motivo: la diferencia y la bitácora quedan marcadas «debajo del requisito técnico».
              </p>
              <Campo label="Motivo para confirmar debajo del requisito técnico">
                <Textarea value={v.debajo} maxLength={1000} onChange={(y) => set('debajo', y.target.value)} className="min-h-[48px] bg-background text-xs"
                  data-testid="dif-revision-debajo-motivo" />
              </Campo>
            </div>
          )}
          <Campo label="Nota de la revisión"><Textarea value={v.note} onChange={(y) => set('note', y.target.value)} className="min-h-[56px] text-xs" data-testid="dif-revision-nota" /></Campo>
          {errores.length > 0 && <ul className="space-y-0.5 text-xs text-red-700">{errores.map((y) => <li key={y}>{y}</li>)}</ul>}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancelar</Button>
          <Button size="sm" disabled={busy || errores.length > 0} onClick={enviar} data-testid="dif-revision-enviar">
            {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{noConfirmar ? 'No confirmar' : 'Confirmar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// D25: ratificar o revocar una diferencia aceptada que un consumo posterior contradice. Se envía la cobertura duplicada que se ve:
// si otro consumo llega antes, el servidor lo detecta.
function CoberturaDialog({ d, x, result, onClose }) {
  const { run, busy } = useInvCommand();
  const l = d.line;
  const [reason, setReason] = useState('');
  const revocar = result === 'revocada';
  const enviar = async () => {
    const r = await run(`/inventario/diferencias/${x.id}/cobertura`, { result, reason: reason.trim(), expected_duplicated: l.duplicated }, {
      success: (y) => (revocar ? `Diferencia ${y.folio} revocada${y.additional_reservation ? `; se reservaron ${fmtQty(y.additional_reservation.quantity, x.unit)}` : ''}`
        : `Diferencia ${y.folio} ratificada`),
      listaFoto: true,
    });
    if (r) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">{revocar ? `Revocar ${x.folio}` : `Ratificar ${x.folio}`}</DialogTitle>
          <DialogDescription className="text-xs">
            {l.sku.code}: un consumo posterior cubrió {fmtQty(l.duplicated, l.sku.unit)} de lo aceptado ({fmtQty(x.quantity, x.unit)}).
            {revocar
              ? ' Al revocarla deja de contar como aceptada; si la línea vuelve a necesitar material, se reserva. La diferencia queda en el historial.'
              : ' Al ratificarla sigue contando su parte vigente. Si otro consumo la vuelve a contradecir, se revisa de nuevo.'}
          </DialogDescription>
        </DialogHeader>
        <Campo label="Motivo"><Textarea value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} className="min-h-[56px] text-xs" data-testid="dif-cobertura-motivo" /></Campo>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancelar</Button>
          <Button size="sm" variant={revocar ? 'destructive' : 'default'} disabled={busy || !reason.trim()} onClick={enviar} data-testid="dif-cobertura-enviar">
            {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{revocar ? 'Revocar' : 'Ratificar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
