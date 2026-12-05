import { useEffect, useMemo, useState } from 'react';
import { TrendingUp, Search, Info, Package, Users, Coins, Percent, Eye, Ban, Factory, Receipt, BadgeDollarSign } from 'lucide-react';
import { BarChart, Bar, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { useApiQuery, useLecturaConFoto } from '@/lib/useApi';
import ActualizadoHace from '@/components/layout/ActualizadoHace';
import { money, ApiEstado, EmptyState, DotBadge, Badge, useAlCambiarFinanzas } from './shared';
import { FaltaConfigurar, SinAcceso } from '@/components/ui/falta-configurar';

// Rentabilidad por orden (fase 2): ingreso = cargo congelado de la orden − notas de crédito registradas en el periodo (el
// cálculo único de ingreso, AUD-25: cada orden en el periodo de su cargo y cada nota en el suyo; las notas posteriores y las
// notas de cargo son ajustes aparte del periodo en que se registran, y órdenes + ajustes = el ingreso neto de Inteligencia y
// Dentistas); material = cargos de material de la orden (consumos directos y desde la custodia de producción, pérdidas y
// bajas de lo entregado) valorados con el método de costeo de Inventarios; mano de obra = líneas de nómina de destajo de sus
// participaciones; margen = ingreso − material − mano de obra. Sin prorrateos de costos indirectos. Si falta un costo
// (sin consumos registrados, movimientos sin costo, participaciones sin calcular o sin permiso) el margen es «—» y se
// explica por qué. Las órdenes canceladas antes de producción no cuentan en ningún periodo (R-194) y se muestran aparte; las
// canceladas en producción cuentan como venta (son filas, con su marca) y también se muestran aparte (AUD-37). El costo de las
// canceladas que no son filas se muestra aparte (AUD-38), cada costo en la fecha en que se conoce (AUD-57, AUD-70). AUD-70: la fila
// de una cancelada en producción lleva el costo que se conocía al cancelarse; lo de después va en «costo posterior de órdenes
// canceladas en producción», en el periodo en que se conoce. AUD-71 y AUD-81: lo que cobranza decide cobrar de una cancelada antes de
// producción es venta en la fecha de la decisión (y una reversión lo resta en la suya): un ajuste aparte del ingreso neto,
// «cancelada · se cobra (decisión de cobranza)», con sus decisiones y reversiones del periodo. Todo se calcula en el servidor
// (dominio/rentabilidad.js).
// Tipos de cargo de material (inventory_material_charges).
const TIPO_CARGO = {
  consumo: 'Consumo directo',
  consumo_corregido: 'Corrección de consumo directo',
  consumo_custodia: 'Consumo de lo entregado',
  consumo_custodia_corregido: 'Corrección de consumo de lo entregado',
  perdida_custodia: 'Pérdida de lo entregado',
  baja_custodia: 'Baja de lo entregado (no apto)',
};
const ESTADO_MO = {
  final: { label: 'Final (periodo aprobado/pagado)', tone: 'emerald' },
  calculada: { label: 'Calculada (periodo abierto)', tone: 'sky' },
  pendiente: { label: 'Pendiente de cálculo', tone: 'amber' },
  sin_participaciones: { label: 'Sin participaciones', tone: 'slate' },
  sin_permiso: { label: 'Sin permiso', tone: 'slate' },
};
const ESTADO_PART = {
  final: 'Final', calculada: 'Calculada', excluida: 'Excluida (0)', incidencia: 'Incidencia', sin_calculo: 'Sin cálculo',
};
const PERIODOS = [
  { id: 'ultimos30', label: 'Últimos 30 días' },
  { id: 'mes', label: 'Mes en curso' },
  { id: 'mes_anterior', label: 'Mes anterior' },
  { id: 'ultimos90', label: 'Últimos 90 días' },
];
const iso = (d) => d.toISOString().slice(0, 10);
function rango(id, hoy) {
  if (!hoy) return {};
  const h = new Date(`${hoy}T12:00:00Z`);
  const menos = (n) => { const d = new Date(h); d.setUTCDate(d.getUTCDate() - n); return iso(d); };
  if (id === 'ultimos30') return { desde: menos(29), hasta: hoy };
  if (id === 'ultimos90') return { desde: menos(89), hasta: hoy };
  if (id === 'mes') return { desde: `${hoy.slice(0, 7)}-01`, hasta: hoy };
  const ini = new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() - 1, 1));
  const fin = new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth(), 0));
  return { desde: iso(ini), hasta: iso(fin) };
}
// Nombre del permiso como lo dice Configuración › Usuarios (DEC-5).
const ACCESO_COSTOS = 'Pagos y costos';
// Por qué no hay costo (A1 de la auditoría de UX): falta el permiso («Requiere acceso») o el método de costeo («Falta configurar»).
const faltaDeMaterial = (motivo) => (motivo === 'sin_metodo' ? 'configurar' : 'acceso');
function AvisoCosto({ falta, onConfigurarCosteo, testId }) {
  return falta === 'configurar'
    ? <FaltaConfigurar variante="tarjeta" que="Método de costeo" onConfigurar={onConfigurarCosteo} testId={testId} />
    : <SinAcceso variante="tarjeta" acceso={ACCESO_COSTOS} testId={testId} />;
}
const textoFalta = (falta) => (falta === 'configurar' ? 'falta configurar el método de costeo' : `requiere acceso a ${ACCESO_COSTOS}`);
// Celda de la tabla sin costo visible: dice por qué en lugar de «—».
const CeldaSinCosto = ({ falta }) => (
  <span className="whitespace-nowrap font-sans text-[12px] text-muted-foreground">{falta === 'configurar' ? 'Sin configurar' : 'Sin acceso'}</span>
);
const pctTexto = (p) => (p === null || p === undefined ? '—' : `${p}%`);

// Desglose de la orden en el periodo de la vista: su ingreso resta solo las notas de crédito de ese periodo; las de otro
// periodo se informan aparte (cuentan en el suyo, AUD-25).
function DetalleOrdenSheet({ orden, onClose, onConfigurarCosteo }) {
  const open = Boolean(orden);
  const ventana = orden?.periodo ? `?${new URLSearchParams({ desde: orden.periodo.desde, hasta: orden.periodo.hasta })}` : '';
  const det = useApiQuery(open ? `/finanzas/rentabilidad/ordenes/${orden.order_id}${ventana}` : null, { keepPrevious: false });
  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle className="text-base">Rentabilidad de {orden?.folio}</SheetTitle>
          <SheetDescription className="text-xs">
            {orden?.customer_name} · cargo {orden?.charge_folio} del {orden?.issued_on}{orden?.periodo ? ` · periodo del ${orden.periodo.desde} al ${orden.periodo.hasta}` : ''}
            {orden?.cancelada_el ? ` · cancelada en producción el ${orden.cancelada_el}: cuenta como venta por lo que no se acredite; su fila lleva el costo que se conocía al cancelarse` : ''}
          </SheetDescription>
        </SheetHeader>
        <div className="grid min-w-0 grid-cols-1 gap-4 px-4 py-4 text-[12px]">
          <ApiEstado query={det} loadingLabel="Cargando desglose…">
            {(d) => (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    ['Ingreso', d.orden.ingreso, `cargo ${money(d.orden.cargo)} − notas del periodo ${money(d.orden.notas_credito)}`],
                    ['Material', d.orden.material, d.orden.material_completo ? 'completo' : d.orden.movimientos ? 'incompleto' : 'sin consumos'],
                    ['Mano de obra', d.orden.mano_obra, ESTADO_MO[d.orden.mano_obra_estado]?.label],
                    ['Margen', d.orden.margen, d.orden.margen_pct !== null ? `${d.orden.margen_pct}% del ingreso` : 'no calculable'],
                  ].map(([l, val, sub]) => (
                    <div key={l} className="rounded-lg border bg-card p-2.5">
                      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{l}</p>
                      <p className={cn('font-mono text-[14px] font-semibold tabular-nums', l === 'Margen' && val !== null && Number(val) < 0 && 'text-red-700')}>{money(val)}</p>
                      <p className="text-[10px] leading-tight text-muted-foreground">{sub}</p>
                    </div>
                  ))}
                </div>
                {d.notas_fuera_del_periodo?.notas > 0 && (
                  <p className="rounded-md border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground" data-testid="rent-notas-fuera">
                    Notas de crédito de esta orden registradas fuera de este periodo: {d.notas_fuera_del_periodo.notas} · {money(d.notas_fuera_del_periodo.importe)}.
                    Cuentan en el periodo en que se registraron y no cambian este.
                  </p>
                )}
                {d.orden.motivos.length > 0 && (
                  <ul className="list-disc space-y-0.5 rounded-md border border-amber-200 bg-amber-50 py-2 pl-6 pr-3 text-[11px] text-amber-900">
                    {d.orden.motivos.map((m) => <li key={m}>{m}</li>)}
                  </ul>
                )}
                {/* AUD-70: lo registrado o conocido después de la cancelación no está en la fila: es costo posterior, en el periodo en que se conoce. */}
                {d.orden.cancelada_el && (
                  <p className="rounded-md border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground" data-testid="rent-fila-al-cancelar">
                    Cancelada en producción el {d.orden.cancelada_el}: la fila cuenta el material registrado hasta la cancelación, lo entregado que seguía en custodia y el destajo
                    que se conocía entonces. Lo marcado «después de cancelar» y el destajo calculado después cuentan como costo posterior de órdenes canceladas en producción, en
                    el periodo en que se conocen; este periodo no cambia.
                  </p>
                )}
                <div>
                  <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold"><Package className="h-3.5 w-3.5 text-primary" /> Material cargado a la orden (Inventarios, valorado con {d.visibilidad.metodo || 'el método vigente'})</p>
                  {d.materiales === null ? <AvisoCosto falta={faltaDeMaterial(d.visibilidad?.material_motivo)} onConfigurarCosteo={onConfigurarCosteo} testId="rent-detalle-material-falta" />
                    : d.materiales.length === 0 ? <p className="text-[11px] text-muted-foreground">Sin consumos de material registrados para esta orden.</p> : (
                      <div className="overflow-x-auto rounded-md border">
                        <table className="w-full text-[11px]">
                          <thead className="bg-muted/30 text-[10px] uppercase text-muted-foreground"><tr><th className="px-2 py-1.5 text-left">Tipo</th><th className="px-2 py-1.5 text-left">Artículo · lote</th><th className="px-2 py-1.5 text-left">Trabajo</th><th className="px-2 py-1.5 text-right">Cantidad</th><th className="px-2 py-1.5 text-right">Costo unit.</th><th className="px-2 py-1.5 text-right">Costo</th></tr></thead>
                          <tbody className="divide-y">
                            {d.materiales.map((m, i) => (
                              <tr key={`${m.id}-${i}`} className={cn(m.posterior_a_cancelacion && 'text-muted-foreground')}>
                                <td className="px-2 py-1.5">{TIPO_CARGO[m.movement_type] ?? m.movement_type}
                                  {m.posterior_a_cancelacion && <span className="mt-0.5 block"><Badge tone="amber">después de cancelar · costo posterior</Badge></span>}</td>
                                <td className="px-2 py-1.5">{m.sku_code} · {m.lot_code}</td>
                                <td className="px-2 py-1.5 font-mono">{m.unit_code || '—'}</td>
                                <td className="px-2 py-1.5 text-right font-mono">{m.quantity} {m.unit}</td>
                                <td className="px-2 py-1.5 text-right font-mono">{m.unit_cost ?? 'sin costo'}</td>
                                <td className="px-2 py-1.5 text-right font-mono">{money(m.costo)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  {d.custodia?.length > 0 && (
                    <div className="mt-2 rounded-md border border-violet-200 bg-violet-50/50 p-2 text-[11px]" data-testid="rent-custodia">
                      <p className="font-semibold text-violet-800">En custodia de producción (aún no es costo de la orden)</p>
                      <ul className="mt-1 space-y-0.5">
                        {d.custodia.map((k) => (
                          <li key={k.delivery_movement_id} className="font-mono">{k.sku_code} · {k.lot_code} · {k.quantity} {k.unit}{k.valor ? ` · ${money(k.valor)}` : ''}</li>
                        ))}
                      </ul>
                      <p className="mt-1 text-muted-foreground">El material completo exige registrar su consumo o resolverlo (devolución, pérdida o baja).</p>
                    </div>
                  )}
                </div>
                <div>
                  <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold"><Users className="h-3.5 w-3.5 text-primary" /> Mano de obra (participaciones de destajo)</p>
                  {d.participaciones === null ? <AvisoCosto falta="acceso" testId="rent-detalle-mano-falta" />
                    : d.participaciones.length === 0 ? <p className="text-[11px] text-muted-foreground">Sin participaciones de destajo registradas para esta orden.</p> : (
                      <div className="overflow-x-auto rounded-md border">
                        <table className="w-full text-[11px]">
                          <thead className="bg-muted/30 text-[10px] uppercase text-muted-foreground"><tr><th className="px-2 py-1.5 text-left">Participación</th><th className="px-2 py-1.5 text-left">Trabajo · estación</th><th className="px-2 py-1.5 text-left">Periodo</th><th className="px-2 py-1.5 text-left">Estado</th><th className="px-2 py-1.5 text-right">Monto</th></tr></thead>
                          <tbody className="divide-y">
                            {d.participaciones.map((p) => (
                              <tr key={p.id}>
                                <td className="px-2 py-1.5 font-mono">{p.code}</td>
                                <td className="px-2 py-1.5">{p.unit_code} · {p.station}</td>
                                <td className="px-2 py-1.5">{p.period_code ? `${p.period_code} (${p.period_status})` : '—'}</td>
                                <td className="px-2 py-1.5">{ESTADO_PART[p.estado] || p.estado}</td>
                                <td className="px-2 py-1.5 text-right font-mono">{money(p.monto)}
                                  {d.cancelada_at && p.monto_al_cancelar !== p.monto && (
                                    <span className="block text-[10px] text-amber-700">al cancelarse: {p.monto_al_cancelar === null ? 'sin cálculo' : money(p.monto_al_cancelar)}</span>
                                  )}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                </div>
              </>
            )}
          </ApiEstado>
        </div>
      </SheetContent>
    </Sheet>
  );
}

const Rentabilidad = ({ hoy, onConfigurarCosteo }) => {
  const [periodo, setPeriodo] = useState('ultimos30');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [filtro, setFiltro] = useState('todas');
  const [detalle, setDetalle] = useState(null);
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  const r = rango(periodo, hoy);
  const params = new URLSearchParams();
  if (r.desde) params.set('desde', r.desde);
  if (r.hasta) params.set('hasta', r.hasta);
  if (q) params.set('q', q);
  // Foto compartida de hasta 15 min; «Actualizar» de Finanzas (o un cambio hecho aquí) la pide exacta al momento.
  const datos = useLecturaConFoto(`/finanzas/rentabilidad/ordenes?${params}`);
  useAlCambiarFinanzas(datos.actualizar);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="fin-rentabilidad">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar orden, cargo o cliente…" className="h-8 pl-8 text-xs" aria-label="Buscar órdenes" />
        </div>
        <span className="text-[11px] text-muted-foreground">Periodo:</span>
        <Select value={periodo} onValueChange={setPeriodo}>
          <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Periodo de rentabilidad"><SelectValue /></SelectTrigger>
          <SelectContent>{PERIODOS.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}</SelectContent>
        </Select>
        <span className="text-[11px] text-muted-foreground">Mostrar:</span>
        <Select value={filtro} onValueChange={setFiltro}>
          <SelectTrigger className="h-8 w-[200px] text-xs" aria-label="Filtro de rentabilidad"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas las órdenes</SelectItem>
            <SelectItem value="con_margen">Con margen calculable</SelectItem>
            <SelectItem value="sin_costo">Sin costo completo</SelectItem>
            <SelectItem value="negativo">Margen negativo</SelectItem>
          </SelectContent>
        </Select>
        <ActualizadoHace iso={datos.data?.calculado_en} className="text-[11px] text-muted-foreground" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ApiEstado query={datos} loadingLabel="Calculando rentabilidad por orden…" restrictedTitle="Rentabilidad restringida">
          {(d) => <Contenido d={d} filtro={filtro} onDetalle={setDetalle} onConfigurarCosteo={onConfigurarCosteo} />}
        </ApiEstado>
      </div>
      <DetalleOrdenSheet orden={detalle} onClose={() => setDetalle(null)} onConfigurarCosteo={onConfigurarCosteo} />
    </div>
  );
};

// Una línea del ingreso neto del periodo (importe con signo).
const LineaNeto = ({ label, valor, total = false, testid }) => (
  <div className={cn('flex items-baseline justify-between gap-3', total && 'mt-1 border-t pt-1.5 font-semibold text-foreground')} data-testid={testid}>
    <dt className={cn('text-[11px]', !total && 'text-muted-foreground')}>{label}</dt>
    <dd className="shrink-0 font-mono text-[12px] tabular-nums">{money(valor)}</dd>
  </div>
);

// Ingreso neto del periodo (AUD-25): órdenes del periodo + notas de crédito del periodo sobre órdenes de periodos anteriores
// + notas de cargo + lo decidido «se cobra» menos lo revertido (AUD-71, AUD-81); y aparte, las órdenes canceladas en el periodo:
// antes de producción (fuera del ingreso, R-194) y en producción (dentro del ingreso por su neto, AUD-37), las decisiones «se
// cobra» y sus reversiones del periodo, y el costo de las canceladas que no son filas (AUD-38). Con una búsqueda
// (la que el servidor dice haber aplicado), las cifras son solo de lo que coincide con ella: ya no es el total que muestran
// Inteligencia y Dentistas, y el bloque lo dice.
// AUD-83: cómo se nombra cada movimiento de «cancelada · se cobra» y el conteo de los del periodo (solo lo que hay, y siempre las
// decisiones).
const TIPO_SE_COBRA = { decision: 'decisión «se cobra»', reversion: 'reversión', nota_credito: 'nota de crédito posterior a la decisión',
  reverso_pago: 'reverso de pago posterior a la decisión' };
const conteoSeCobra = (s) => [`${s.decisiones ?? 0} decisión(es)`, s.reversiones ? `${s.reversiones} reversión(es)` : null,
  s.notas_credito ? `${s.notas_credito} nota(s) de crédito posteriores` : null, s.reversos_pago ? `${s.reversos_pago} reverso(s) de pago posteriores` : null]
  .filter(Boolean).join(' · ');

function IngresoNeto({ d, onConfigurarCosteo }) {
  const t = d.totales, a = d.ajustes, k = d.canceladas, p = d.canceladas_en_produccion, sc = d.canceladas_se_cobra, busqueda = d.busqueda;
  return (
    <div className="mt-4 grid gap-3 lg:grid-cols-2 lg:items-start">
      <div className="rounded-xl border bg-card p-4" data-testid="rent-neto">
        <p className="flex items-center gap-1.5 text-[12px] font-semibold"><Coins className="h-3.5 w-3.5 text-primary" /> Ingreso neto del periodo{busqueda ? ` · búsqueda «${busqueda}»` : ''}</p>
        <dl className="mt-2 space-y-1">
          <LineaNeto label={`Órdenes del periodo (${t.ordenes})`} valor={t.ingreso} />
          <LineaNeto label={`Notas de crédito sobre órdenes de periodos anteriores (${a.notas_ordenes_anteriores.notas})`} valor={a.notas_ordenes_anteriores.importe}
            testid="rent-ajuste-anteriores" />
          <LineaNeto label={`Notas de cargo, sin orden (${a.notas_cargo.cargos} cargo(s) · ${a.notas_cargo.notas} nota(s) de crédito)`} valor={a.notas_cargo.importe}
            testid="rent-notas-cargo" />
          {/* AUD-83: los conteos vienen de `canceladas_se_cobra` (decisiones, reversiones, notas de crédito y reversos de pago posteriores);
              el importe, del ajuste (el mismo cálculo y la misma búsqueda). */}
          {a.se_cobra && (sc?.movimientos > 0 || Number(a.se_cobra.importe) !== 0) && (
            <LineaNeto label={`${a.se_cobra.etiqueta} (${conteoSeCobra(sc ?? a.se_cobra)})`} valor={a.se_cobra.importe} testid="rent-se-cobra" />
          )}
          <LineaNeto total label={busqueda ? 'Ingreso neto de lo buscado' : 'Ingreso neto (el mismo de Inteligencia y Dentistas)'} valor={d.ingreso_neto} testid="rent-ingreso-neto" />
        </dl>
        <p className="mt-2 text-[10px] text-muted-foreground">
          Cada nota de crédito cuenta en su propia fecha: una nota registrada después del periodo de su orden no cambia ese periodo; resta aquí, en el suyo.
          {busqueda ? ' Con la búsqueda, el ingreso y las canceladas son solo de lo que coincide; sin ella, el ingreso neto es el mismo de Inteligencia y Dentistas.' : ''}
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="rounded-xl border bg-card p-4" data-testid="rent-canceladas">
          <p className="flex items-center gap-1.5 text-[12px] font-semibold"><Ban className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> Canceladas antes de producción en el periodo: {k.ordenes} orden(es) · {money(k.importe)}</p>
          <p className="mt-1 text-[10px] text-muted-foreground">
            Una orden cancelada antes de producción no cuenta en el ingreso ni en la rentabilidad de ningún periodo, ni su cargo ni sus notas de crédito. Aparece aquí en el periodo de su cancelación.
          </p>
          {k.items.length > 0 && (
            <ul className="mt-2 divide-y rounded-md border text-[11px]">
              {k.items.map((i) => (
                <li key={i.order_id} className="flex items-center justify-between gap-3 px-2.5 py-1.5" data-testid={`rent-cancelada-${i.folio}`}>
                  <span className="min-w-0 truncate">{i.folio} · {i.customer_name}<span className="block text-[10px] text-muted-foreground">cargo {i.charge_folio} · cancelada el {i.cancelada_el}</span></span>
                  <span className="shrink-0 font-mono tabular-nums">{money(i.importe)}</span>
                </li>
              ))}
            </ul>
          )}
          {k.truncado && <p className="mt-1 text-[10px] text-amber-700">Se muestran las primeras {k.items.length}; el total incluye todas.</p>}
        </div>
        <div className="rounded-xl border bg-card p-4" data-testid="rent-canceladas-produccion">
          <p className="flex items-center gap-1.5 text-[12px] font-semibold"><Factory className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> Canceladas en producción en el periodo: {p.ordenes} orden(es) · {money(p.neto)} neto</p>
          <p className="mt-1 text-[10px] text-muted-foreground">
            Una orden cancelada en producción cuenta como venta por lo que Finanzas no acredite: su cargo es una fila del periodo de su emisión y cada nota de crédito resta en el suyo.
            Neto = cargos {money(p.importe)} − notas de crédito {money(p.notas_credito)} a la fecha. Aparece aquí en el periodo de su cancelación.
          </p>
          {p.items.length > 0 && (
            <ul className="mt-2 divide-y rounded-md border text-[11px]">
              {p.items.map((i) => (
                <li key={i.order_id} className="flex items-center justify-between gap-3 px-2.5 py-1.5" data-testid={`rent-cancelada-produccion-${i.folio}`}>
                  <span className="min-w-0 truncate">{i.folio} · {i.customer_name}
                    <span className="block text-[10px] text-muted-foreground">cargo {i.charge_folio} {money(i.importe)} · notas {money(i.notas_credito)} · cancelada el {i.cancelada_el}</span></span>
                  <span className="shrink-0 font-mono tabular-nums">{money(i.neto)}</span>
                </li>
              ))}
            </ul>
          )}
          {p.truncado && <p className="mt-1 text-[10px] text-amber-700">Se muestran las primeras {p.items.length}; el total incluye todas.</p>}
        </div>
        {sc && sc.movimientos > 0 && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4" data-testid="rent-canceladas-se-cobra">
            <p className="flex items-center gap-1.5 text-[12px] font-semibold"><BadgeDollarSign className="h-3.5 w-3.5 shrink-0 text-sky-700" /> {sc.etiqueta} en el periodo: {money(sc.importe)}</p>
            <p className="mt-1 text-[10px] text-muted-foreground">
              Lo que cobranza decidió cobrar de órdenes canceladas antes de producción es venta desde el día de la decisión; una reversión lo resta desde el suyo, sin
              cambiar el periodo de la decisión. Con la decisión vigente, una nota de crédito posterior resta en su fecha y un pago revertido después suma en la suya.
              Ya está en el ingreso neto, como ajuste aparte; la orden no es una fila.
            </p>
            <p className="mt-1 text-[10px] text-muted-foreground" data-testid="rent-se-cobra-conteo">{conteoSeCobra(sc)}</p>
            {sc.items.length > 0 && (
              <ul className="mt-2 divide-y rounded-md border text-[11px]">
                {sc.items.map((i, n) => (
                  <li key={`${i.decision_id}-${i.tipo}-${n}`} className="flex items-center justify-between gap-3 px-2.5 py-1.5" data-testid={`rent-se-cobra-${i.folio}-${i.tipo}`}>
                    <span className="min-w-0 truncate">{i.folio} · {i.customer_name}
                      <span className="block text-[10px] text-muted-foreground">cargo {i.charge_folio} · {TIPO_SE_COBRA[i.tipo] ?? i.tipo} del {i.fecha}</span></span>
                    <span className="shrink-0 font-mono tabular-nums">{money(i.importe)}</span>
                  </li>
                ))}
              </ul>
            )}
            {sc.truncado && <p className="mt-1 text-[10px] text-amber-700">Se muestran los primeros {sc.items.length}; el total incluye todos.</p>}
          </div>
        )}
        <CostoCanceladas c={d.costo_canceladas} onConfigurarCosteo={onConfigurarCosteo} />
        {d.costo_posterior_canceladas_en_produccion && <CostoPosterior c={d.costo_posterior_canceladas_en_produccion} onConfigurarCosteo={onConfigurarCosteo} />}
      </div>
    </div>
  );
}

// AUD-70: «costo posterior de órdenes canceladas en producción». La cancelada en producción con cargo es una fila del periodo de su
// cargo con el costo que se conocía al cancelarse; lo que se le registra o se conoce después (lo entregado que se pierde, el destajo
// que se calcula o se recalcula) cuenta aquí, en el periodo en que se conoce, sin cambiar su fila ni el periodo ya informado. Cada
// parte solo con su permiso, como las columnas de las filas (DEC-5).
function CostoPosterior({ c, onConfigurarCosteo }) {
  if (!c.visible) {
    return (
      <div className="rounded-xl border bg-card p-4" data-testid="rent-costo-posterior">
        <p className="flex items-center gap-1.5 text-[12px] font-semibold"><Factory className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> Costo posterior de órdenes canceladas en producción</p>
        <AvisoCosto falta="acceso" testId="rent-costo-posterior-sin-acceso" />
        {c.material_motivo === 'sin_metodo' && <AvisoCosto falta="configurar" onConfigurarCosteo={onConfigurarCosteo} testId="rent-costo-posterior-falta-configurar" />}
      </div>
    );
  }
  const partes = [c.visibilidad.material ? `material ${money(c.material)}` : `material: ${textoFalta(faltaDeMaterial(c.material_motivo))}`,
    c.visibilidad.mano_obra ? `destajo ${money(c.mano_obra)}` : `destajo: ${textoFalta('acceso')}`];
  return (
    <div className="rounded-xl border bg-card p-4" data-testid="rent-costo-posterior">
      <p className="flex items-center gap-1.5 text-[12px] font-semibold"><Factory className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        Costo posterior de órdenes canceladas en producción: {c.total !== null ? money(c.total) : '—'} · {c.ordenes} orden(es)</p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{partes.join(' · ')}</p>
      <p className="mt-1 text-[10px] text-muted-foreground">
        Lo que se registró o se conoció en este periodo de órdenes canceladas en producción después de su cancelación: lo entregado que se perdió o se dio de baja y el
        destajo que se calculó o se recalculó después. Su fila, en el periodo de su cargo, conserva el costo que se conocía al cancelarse y no cambia. No entra al margen
        de las órdenes del periodo.
      </p>
      {(c.ordenes_con_material_en_custodia > 0 || c.movimientos_sin_costo > 0 || c.participaciones_pendientes > 0) && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[10px] text-amber-700">
          {c.ordenes_con_material_en_custodia > 0 && <li>{c.ordenes_con_material_en_custodia} orden(es) cancelada(s) en producción en este periodo con material entregado aún sin resolver: lo que se resuelva contará en el periodo en que se registre.</li>}
          {c.movimientos_sin_costo > 0 && <li>{c.movimientos_sin_costo} movimiento(s) de material sin costo conocido: no suman.</li>}
          {c.participaciones_pendientes > 0 && <li>{c.participaciones_pendientes} participación(es) de destajo sin cálculo de nómina: no suman.</li>}
        </ul>
      )}
      {c.items.length > 0 && (
        <ul className="mt-2 divide-y rounded-md border text-[11px]">
          {c.items.map((i) => (
            <li key={i.order_id} className="flex items-center justify-between gap-3 px-2.5 py-1.5" data-testid={`rent-costo-posterior-${i.folio}`}>
              <span className="min-w-0 truncate">{i.folio} · {i.customer_name ?? 'sin cliente'}
                <span className="block whitespace-normal text-[10px] text-muted-foreground">
                  cargo {i.charge_folio} del {i.cargo_emitido} · cancelada en producción el {i.cancelada_el}{i.material_en_custodia > 0 ? ' · material entregado sin resolver' : ''}
                </span></span>
              <span className="shrink-0 text-right font-mono tabular-nums">
                {c.visibilidad.material && <span className="block">material {money(i.material)}</span>}
                {c.visibilidad.mano_obra && <span className="block">destajo {money(i.mano_obra)}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {c.truncado && <p className="mt-1 text-[10px] text-amber-700">Se muestran las primeras {c.items.length}; el total incluye todas.</p>}
    </div>
  );
}

// Costo de órdenes canceladas (AUD-38): material y destajo de las canceladas que no son filas (salen de ventas o no tenían
// cargo). AUD-57 y AUD-70: cada costo en la fecha en que se conoce (el destajo, cuando la nómina lo calcula); lo conocido hasta la
// cancelación, en la de la cancelación, así que una orden cancelada en un periodo anterior puede aparecer aquí con lo que se
// conoció en este. Cada parte solo con su permiso, como las columnas de las filas (DEC-5).
function CostoCanceladas({ c, onConfigurarCosteo }) {
  if (!c.visible) {
    return (
      <div className="rounded-xl border bg-card p-4" data-testid="rent-costo-canceladas">
        <p className="flex items-center gap-1.5 text-[12px] font-semibold"><Receipt className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> Costo de órdenes canceladas</p>
        <AvisoCosto falta="acceso" testId="rent-costo-canceladas-sin-acceso" />
        {c.material_motivo === 'sin_metodo' && <AvisoCosto falta="configurar" onConfigurarCosteo={onConfigurarCosteo} testId="rent-costo-canceladas-falta-configurar" />}
      </div>
    );
  }
  const partes = [c.visibilidad.material ? `material ${money(c.material)}` : `material: ${textoFalta(faltaDeMaterial(c.material_motivo))}`,
    c.visibilidad.mano_obra ? `destajo ${money(c.mano_obra)}` : `destajo: ${textoFalta('acceso')}`];
  return (
    <div className="rounded-xl border bg-card p-4" data-testid="rent-costo-canceladas">
      <p className="flex items-center gap-1.5 text-[12px] font-semibold"><Receipt className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        Costo de órdenes canceladas en el periodo: {c.total !== null ? money(c.total) : '—'} · {c.ordenes} orden(es)</p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{partes.join(' · ')}</p>
      <p className="mt-1 text-[10px] text-muted-foreground">
        Material cargado (consumido, perdido o dado de baja) y destajo de las órdenes canceladas que no cuentan como venta: las canceladas antes de producción y las que no
        tenían cargo. Cada costo cuenta en la fecha en que se conoce: lo conocido hasta la cancelación, en el periodo de la cancelación; lo de después (un consumo, una
        pérdida, el destajo cuando la nómina lo calcula o lo recalcula), en el periodo en que se conoce, sin cambiar un periodo ya informado. La cancelada en producción con
        cargo lleva en su fila el costo que se conocía al cancelarse; lo de después va en el costo posterior. Este costo no entra al margen de las órdenes del periodo.
      </p>
      {c.canceladas_antes_del_periodo?.ordenes > 0 && (
        <p className="mt-1 text-[10px] text-muted-foreground" data-testid="rent-costo-canceladas-antes">
          Incluye lo conocido en este periodo de {c.canceladas_antes_del_periodo.ordenes} orden(es) canceladas en periodos anteriores
          {c.visibilidad.material ? ` · material ${money(c.canceladas_antes_del_periodo.material)}` : ''}{c.visibilidad.mano_obra ? ` · destajo ${money(c.canceladas_antes_del_periodo.mano_obra)}` : ''}.
        </p>
      )}
      {(c.ordenes_con_material_en_custodia > 0 || c.movimientos_sin_costo > 0 || c.participaciones_pendientes > 0) && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[10px] text-amber-700">
          {c.ordenes_con_material_en_custodia > 0 && <li>{c.ordenes_con_material_en_custodia} orden(es) cancelada(s) en este periodo con material entregado aún sin resolver: lo que se resuelva contará en el periodo en que se registre.</li>}
          {c.movimientos_sin_costo > 0 && <li>{c.movimientos_sin_costo} movimiento(s) de material sin costo conocido: no suman.</li>}
          {c.participaciones_pendientes > 0 && <li>{c.participaciones_pendientes} participación(es) de destajo sin cálculo de nómina: no suman.</li>}
        </ul>
      )}
      {c.items.length > 0 && (
        <ul className="mt-2 divide-y rounded-md border text-[11px]">
          {c.items.map((i) => (
            <li key={i.order_id} className="flex items-center justify-between gap-3 px-2.5 py-1.5" data-testid={`rent-costo-cancelada-${i.folio}`}>
              <span className="min-w-0 truncate">{i.folio} · {i.customer_name ?? 'sin cliente'}
                <span className="block whitespace-normal text-[10px] text-muted-foreground">
                  {i.en_produccion ? 'cancelada en producción, sin cargo,' : 'cancelada antes de producción'} el {i.cancelada_el}{i.cancelada_antes_del_periodo ? ' · costo conocido después de su cancelación' : ''}{i.material_en_custodia > 0 ? ' · material entregado sin resolver' : ''}
                </span></span>
              <span className="shrink-0 text-right font-mono tabular-nums">
                {c.visibilidad.material && <span className="block">material {money(i.material)}</span>}
                {c.visibilidad.mano_obra && <span className="block">destajo {money(i.mano_obra)}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {c.truncado && <p className="mt-1 text-[10px] text-amber-700">Se muestran las primeras {c.items.length}; el total incluye todas.</p>}
    </div>
  );
}

function Contenido({ d, filtro, onDetalle, onConfigurarCosteo }) {
  // A1 de la auditoría de UX (2026-12-05): sin el dato no se muestra la cifra. Si falta el permiso, «Requiere acceso»; si falta el
  // método de costeo, «Falta configurar» con su botón. El margen necesita los dos costos.
  const faltaMaterial = d.visibilidad.material ? null : d.visibilidad.material_motivo === 'sin_metodo' ? 'configurar' : 'acceso';
  const faltaMano = d.visibilidad.mano_obra ? null : 'acceso';
  const faltaMargen = faltaMaterial === 'acceso' || faltaMano ? 'acceso' : faltaMaterial;
  const t = d.totales;
  const items = useMemo(() => d.items.filter((i) => (filtro === 'con_margen' ? i.margen !== null : filtro === 'sin_costo' ? i.margen === null
    : filtro === 'negativo' ? i.margen !== null && Number(i.margen) < 0 : true)), [d.items, filtro]);
  const grafica = useMemo(() => d.items.filter((i) => i.margen_pct !== null).slice(0, 24).map((i) => ({ folio: i.folio, pct: Number(i.margen_pct) })), [d.items]);
  return (
    <div className="px-4 py-4 sm:px-6">
      <div className="flex items-start gap-2 rounded-lg border bg-muted/30 px-3 py-2">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          Órdenes con cargo emitido del {d.periodo.desde} al {d.periodo.hasta} ({d.periodo.criterio}). Ingreso = cargo congelado − notas de crédito del periodo; las órdenes
          canceladas antes de producción no cuentan y las canceladas en producción sí, con su marca. Material valorado con el método de Inventarios ({d.visibilidad.metodo || 'sin acceso a costos'}); mano de obra = líneas de nómina de destajo.
          Margen directo, sin costos indirectos; «—» cuando falta un costo.
        </p>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          ['ingreso', Coins, 'Ingreso de las órdenes del periodo', money(t.ingreso), `${t.ordenes} orden(es) con cargo`],
          ['material', Package, 'Material registrado', money(t.material_registrado), `${t.sin_consumos} sin consumos · ${t.material_incompleto} incompleta(s)`, faltaMaterial],
          ['mano', Users, 'Mano de obra registrada', money(t.mano_obra_registrada), `${t.mano_obra_pendiente} orden(es) pendientes`, faltaMano],
          ['margen', TrendingUp, 'Margen directo', money(t.margen), `Sobre ${money(t.ingreso_con_margen)} de ingreso con costos completos`, faltaMargen],
          ['cobertura', Percent, 'Margen % · cobertura', pctTexto(t.margen_pct), `${t.con_margen} de ${t.ordenes} orden(es) con margen calculable`, faltaMargen],
        ].map(([id, Icon, label, value, sub, falta]) => (
          <div key={id} className="rounded-xl border bg-card p-4" data-testid={`rent-${id}`}>
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Icon className="h-3.5 w-3.5" />{label}</p>
            {falta === 'acceso' && <SinAcceso variante="tarjeta" acceso={ACCESO_COSTOS} testId={`rent-${id}-sin-acceso`} />}
            {falta === 'configurar' && <FaltaConfigurar variante="tarjeta" que="Método de costeo" onConfigurar={onConfigurarCosteo} testId={`rent-${id}-falta-configurar`} />}
            {!falta && (
              <>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums">{value}</p>
                <p className="text-[11px] text-muted-foreground">{sub}</p>
              </>
            )}
          </div>
        ))}
      </div>
      <IngresoNeto d={d} onConfigurarCosteo={onConfigurarCosteo} />
      {grafica.length > 0 && (
        <div className="mt-4 rounded-xl border bg-card p-4">
          <h2 className="text-sm font-semibold">Margen % por orden (órdenes con costos completos)</h2>
          <div className="mt-2 h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={grafica} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                <XAxis dataKey="folio" tick={{ fontSize: 10 }} interval={0} angle={-35} textAnchor="end" height={42} />
                <YAxis tick={{ fontSize: 10 }} unit="%" />
                <Tooltip formatter={(v) => [`${v}%`, 'Margen']} />
                <Bar dataKey="pct" radius={[3, 3, 0, 0]}>
                  {grafica.map((g) => <Cell key={g.folio} fill={g.pct < 0 ? '#dc2626' : g.pct < 30 ? '#f59e0b' : '#10b981'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
      <div className="mt-4 overflow-hidden rounded-xl border bg-card">
        <p className="px-4 pt-2 text-[11px] text-muted-foreground sm:px-5" data-testid="fin-rent-mostrando">Mostrando {items.length} de {d.items.length} orden(es)</p>
        {items.length === 0 ? <EmptyState icon={TrendingUp} title="Sin órdenes en este filtro" description="Cambia el periodo o el filtro. Las órdenes aparecen al emitirse su cargo (al aprobarlas)." /> : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Orden</TableHead>
                <TableHead className="text-xs">Cargo</TableHead>
                <TableHead className="text-right text-xs">Ingreso</TableHead>
                <TableHead className="text-right text-xs">Material</TableHead>
                <TableHead className="text-right text-xs">Mano de obra</TableHead>
                <TableHead className="text-right text-xs">Margen</TableHead>
                <TableHead className="text-right text-xs">%</TableHead>
                <TableHead className="text-right text-xs" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((i) => (
                <TableRow key={i.order_id} className="cursor-pointer" onClick={() => onDetalle({ ...i, periodo: d.periodo })} data-testid={`rent-orden-${i.folio}`}>
                  <TableCell className="text-[12px] font-medium">{i.folio}<span className="block text-[10px] font-normal text-muted-foreground">{i.customer_name}{i.entregada ? ' · entregada' : ''}</span>
                    {i.cancelada_el && <span className="mt-0.5 block" data-testid={`rent-orden-cancelada-${i.folio}`}><Badge tone="amber">cancelada en producción el {i.cancelada_el}</Badge></span>}
                  </TableCell>
                  <TableCell className="text-[11px]">{i.charge_folio}<span className="block text-[10px] text-muted-foreground">{i.issued_on}</span></TableCell>
                  <TableCell className="text-right font-mono text-[12px] tabular-nums">{money(i.ingreso)}{Number(i.notas_credito) > 0 && <span className="block text-[10px] text-muted-foreground">− notas del periodo {money(i.notas_credito)}</span>}</TableCell>
                  <TableCell className="text-right font-mono text-[12px] tabular-nums">
                    {i.material === null ? (faltaMaterial ? <CeldaSinCosto falta={faltaMaterial} /> : '—') : money(i.material)}
                    {d.visibilidad.material && !i.material_completo && <span className="block"><Badge tone="amber">{i.movimientos ? 'incompleto' : 'sin consumos'}</Badge></span>}
                  </TableCell>
                  <TableCell className="text-right font-mono text-[12px] tabular-nums">
                    {i.mano_obra === null ? (faltaMano ? <CeldaSinCosto falta={faltaMano} /> : '—') : money(i.mano_obra)}
                    {d.visibilidad.mano_obra && i.mano_obra_estado !== 'final' && <span className="block"><DotBadge tone={ESTADO_MO[i.mano_obra_estado]?.tone}>{ESTADO_MO[i.mano_obra_estado]?.label.split(' (')[0]}</DotBadge></span>}
                  </TableCell>
                  <TableCell className={cn('text-right font-mono text-[12px] font-semibold tabular-nums', i.margen !== null && Number(i.margen) < 0 && 'text-red-700')} title={i.motivos.join(' ')}>
                    {i.margen === null ? <span className="text-muted-foreground">sin costo</span> : money(i.margen)}
                  </TableCell>
                  <TableCell className="text-right text-[12px] tabular-nums">{pctTexto(i.margen_pct)}</TableCell>
                  <TableCell className="text-right"><Button variant="ghost" size="sm" className="h-7 px-2" aria-label={`Ver desglose de ${i.folio}`}><Eye className="h-3.5 w-3.5" /></Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {d.truncado && <p className="border-t px-4 py-2 text-[11px] text-amber-700">Se muestran las primeras 500 órdenes; acota el periodo o busca una orden. Los totales sí incluyen todas.</p>}
      </div>
    </div>
  );
}

export default Rentabilidad;
