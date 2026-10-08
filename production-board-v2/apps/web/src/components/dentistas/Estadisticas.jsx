import { useMemo, useState } from 'react';
import { BarChart3, RotateCcw, PackageCheck, Clock, Activity, ShieldAlert, TrendingUp, Timer, Info, Ban, Factory, BadgeDollarSign } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { ESTADO_GENERAL, ESTADO_GENERAL_ORDER, TIPO_CLIENTE, categoriaTrabajo } from './catalogos';
import { QueryState, money, Restringido } from './shared';

const PERIODOS = [
  { id: '30d', label: '30 días' }, { id: '90d', label: '90 días' }, { id: 'anio', label: 'Año en curso' }, { id: '12m', label: '12 meses' }, { id: 'todo', label: 'Todo' },
];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const mesLabel = (m) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;

const Tile = ({ icon: Icon, label, value, sub }) => (
  <div className="flex flex-col rounded-xl border bg-card p-4">
    <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600"><Icon className="h-4 w-4" strokeWidth={1.8} /></span>
    <p className="mt-3 text-xl font-bold tracking-tight tabular-nums">{value}</p>
    <p className="text-[11px] text-muted-foreground">{label}</p>
    {sub && <p className="mt-0.5 text-[11px] text-muted-foreground/80">{sub}</p>}
  </div>
);

// Barras horizontales de una sola serie (magnitud, un solo tono). Cada barra lleva su valor y un título con la cifra exacta.
// Un valor negativo (un mes con solo notas de crédito de cargos anteriores, AUD-25) se muestra con su cifra y sin barra.
const Barras = ({ rows, formato = (v) => v, vacio = 'Sin datos en el periodo.' }) => {
  const max = Math.max(...rows.map((r) => Number(r.valor) || 0), 0);
  if (!rows.length || !rows.some((r) => Number(r.valor))) return <p className="text-[11px] text-muted-foreground">{vacio}</p>;
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.key} className="flex items-center gap-2.5" title={`${r.label}: ${formato(r.valor)}${r.detalle ? ` · ${r.detalle}` : ''}`}>
          <span className="w-32 shrink-0 truncate text-[12px] text-muted-foreground">{r.label}</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${Number(r.valor) > 0 ? Math.max(4, (Number(r.valor) / max) * 100) : 0}%` }} />
          </div>
          <span className="w-24 shrink-0 text-right font-mono text-[12px] font-semibold tabular-nums">{formato(r.valor)}</span>
        </div>
      ))}
    </div>
  );
};

const Tarjeta = ({ icon: Icon, title, children, aside }) => (
  <div className="rounded-xl border bg-card">
    <div className="flex items-center justify-between border-b px-4 py-3">
      <div className="flex items-center gap-2"><Icon className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">{title}</h2></div>
      {aside}
    </div>
    <div className="p-4">{children}</div>
  </div>
);

// Estadísticas DERIVADAS de órdenes, unidades de producción, calidad y (con permiso) cuentas por cobrar. No hay cifras
// almacenadas ni inventadas: mientras no llegan datos se muestra el estado de carga. El facturado es el cálculo único de
// ingreso (AUD-25), el mismo de Inteligencia y de Finanzas › Rentabilidad: cargos y notas de crédito del periodo, cada uno
// en su fecha, sin las órdenes canceladas antes de producción y con las canceladas en producción (AUD-37); las dos se
// muestran aparte.
export default function Estadisticas({ perms = {}, opciones, onOpenDoctor, onOpenClinica }) {
  const [periodo, setPeriodo] = useState('anio');
  const [cliente, setCliente] = useState('all');
  const [dentista, setDentista] = useState('all');
  const path = useMemo(() => {
    const p = new URLSearchParams({ periodo });
    if (cliente !== 'all') p.set('cliente', cliente);
    if (dentista !== 'all') p.set('dentista', dentista);
    return `/dentistas/estadisticas?${p}`;
  }, [periodo, cliente, dentista]);
  const q = useApiQuery(path);
  const hasFilters = cliente !== 'all' || dentista !== 'all';

  return (
    <section aria-label="Estadísticas de clínicas y doctores" className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="inline-flex rounded-lg border bg-muted/30 p-0.5" role="group" aria-label="Periodo">
          {PERIODOS.map((p) => (
            <button key={p.id} type="button" onClick={() => setPeriodo(p.id)} aria-pressed={periodo === p.id}
              className={cn('rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors', periodo === p.id ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{p.label}</button>
          ))}
        </div>
        <select value={cliente} onChange={(e) => setCliente(e.target.value)} className="h-8 max-w-[220px] rounded-md border border-input bg-card px-2 text-xs" aria-label="Filtrar por cliente">
          <option value="all">Todas las clínicas y cuentas</option>
          {(opciones?.clientes ?? []).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
        <select value={dentista} onChange={(e) => setDentista(e.target.value)} className="h-8 max-w-[200px] rounded-md border border-input bg-card px-2 text-xs" aria-label="Filtrar por doctor">
          <option value="all">Todos los doctores</option>
          {(opciones?.dentistas ?? []).map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
        </select>
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={() => { setCliente('all'); setDentista('all'); }}><RotateCcw className="h-3 w-3" /> Limpiar</Button>}
      </div>

      <QueryState query={q} loadingLabel="Cargando estadísticas…">
        {(e) => {
          const porEstado = ESTADO_GENERAL_ORDER.map((k) => ({ key: k, label: ESTADO_GENERAL[k].label, valor: e.ordenes.por_estado[k] ?? 0 }));
          const categorias = e.categorias.map((c) => ({ key: c.categoria, label: categoriaTrabajo(c.categoria).label, valor: c.trabajos, detalle: `${c.ordenes} órdenes` }));
          const meses = e.meses.map((m) => ({ key: m.mes, label: mesLabel(m.mes), valor: m.ordenes, detalle: `${m.entregadas} ya entregadas` }));
          const facturadoMes = e.economia.visible ? e.economia.por_mes.map((m) => ({ key: m.mes, label: mesLabel(m.mes), valor: m.facturado })) : [];
          return (
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
              <p className="mb-4 text-[11px] text-muted-foreground">
                Periodo: {e.desde ? `${e.desde} a ${e.hasta}` : `todo hasta ${e.hasta}`} · órdenes por su fecha de envío; facturado por la fecha de cada cargo y de cada nota de crédito (zona del laboratorio).
              </p>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Tile icon={Activity} label="Órdenes del periodo" value={e.ordenes.total} sub={`${e.ordenes.activas} activas`} />
                <Tile icon={PackageCheck} label="Entregadas" value={e.ordenes.entregadas} sub={e.entrega.promedio_dias ? `${e.entrega.promedio_dias} días en promedio` : 'Sin entregas'} />
                <Tile icon={Timer} label="Entregas a tiempo" value={e.entrega.tasa_a_tiempo !== null ? `${e.entrega.tasa_a_tiempo}%` : '—'} sub={`${e.entrega.a_tiempo} de ${e.entrega.con_compromiso} con compromiso`} />
                <Tile icon={TrendingUp} label="Facturado (cargos − notas de crédito)" value={e.economia.visible ? money(e.economia.facturado) : <Restringido className="text-sm" />}
                  sub={e.economia.visible ? `Saldo de las órdenes enviadas en el periodo ${money(e.economia.saldo)}` : 'Requiere permiso de economía'} />
              </div>
              {e.economia.visible && (
                <div className="mt-3 grid gap-2 lg:grid-cols-2">
                  <div className="flex items-start gap-2 rounded-lg border bg-card px-3 py-2 text-[11px] text-muted-foreground" data-testid="dent-canceladas">
                    <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <p>
                      <span className="font-semibold text-foreground">Canceladas antes de producción en el periodo: {e.economia.canceladas.ordenes} orden(es) · {money(e.economia.canceladas.importe)}.</span>{' '}
                      No cuentan como facturado en ningún periodo (ni su cargo ni sus notas de crédito); aparecen aquí en el periodo de su cancelación.
                    </p>
                  </div>
                  <div className="flex items-start gap-2 rounded-lg border bg-card px-3 py-2 text-[11px] text-muted-foreground" data-testid="dent-canceladas-produccion">
                    <Factory className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <p>
                      <span className="font-semibold text-foreground">Canceladas en producción en el periodo: {e.economia.canceladas_en_produccion.ordenes} orden(es) · {money(e.economia.canceladas_en_produccion.neto)} neto.</span>{' '}
                      Cuentan como facturado por lo que Finanzas no acredite: su cargo en su fecha y cada nota de crédito en la suya; aparecen aquí en el periodo de su cancelación.
                    </p>
                  </div>
                  {/* AUD-71, AUD-81 y AUD-83: lo decidido «se cobra» de canceladas antes de producción, dentro del facturado y aparte; aparece con
                      cualquier movimiento del periodo (decisión, reversión, nota de crédito o reverso de pago posteriores). */}
                  {(e.economia.canceladas_se_cobra?.movimientos ?? 0) > 0 && (
                    <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50/50 px-3 py-2 text-[11px] text-muted-foreground" data-testid="dent-canceladas-se-cobra">
                      <BadgeDollarSign className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-700" />
                      <p>
                        <span className="font-semibold text-foreground">{e.economia.canceladas_se_cobra.etiqueta} en el periodo: {money(e.economia.canceladas_se_cobra.importe)}.</span>{' '}
                        Lo que cobranza decidió cobrar de órdenes canceladas antes de producción cuenta como facturado desde el día de la decisión; una reversión lo resta desde la suya.
                        Con la decisión vigente, una nota de crédito posterior resta en su fecha y un pago revertido después suma en la suya.
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <Tarjeta icon={BarChart3} title="Órdenes por estado"><Barras rows={porEstado} /></Tarjeta>
                <Tarjeta icon={BarChart3} title="Trabajos por categoría"><Barras rows={categorias} /></Tarjeta>
                <Tarjeta icon={Clock} title="Órdenes recibidas por mes"><Barras rows={meses} /></Tarjeta>
                {e.economia.visible ? (
                  <Tarjeta icon={TrendingUp} title="Facturado por mes (cargos y notas de crédito en su fecha)"><Barras rows={facturadoMes} formato={money} vacio="Sin facturado en el periodo." /></Tarjeta>
                ) : (
                  <Tarjeta icon={TrendingUp} title="Facturado por mes"><Restringido /></Tarjeta>
                )}
              </div>

              <div className="mt-4">
                <Tarjeta icon={ShieldAlert} title="Calidad y retrabajo">
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
                    {[['Unidades incorporadas', e.calidad.unidades], ['Unidades con retrabajo', e.calidad.unidades_con_retrabajo], ['Retrabajos', e.calidad.retrabajos],
                      ['Tasa de retrabajo', e.calidad.tasa_retrabajo !== null ? `${e.calidad.tasa_retrabajo}%` : '—'], ['Inspecciones', e.calidad.inspecciones],
                      ['Rechazos en inspección', `${e.calidad.rechazos}${e.calidad.tasa_rechazo !== null ? ` (${e.calidad.tasa_rechazo}%)` : ''}`]].map(([k, v]) => (
                      <div key={k}><dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{k}</dt><dd className="mt-0.5 font-mono text-[13px] tabular-nums">{v}</dd></div>
                    ))}
                  </dl>
                </Tarjeta>
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                {e.top_doctores.length > 0 && (
                  <Tarjeta icon={BarChart3} title={e.economia.visible ? 'Doctores por facturación' : 'Doctores por órdenes'}>
                    <table className="w-full text-left text-[12px]">
                      <thead className="text-[10px] uppercase tracking-wide text-muted-foreground"><tr><th className="pb-2 font-medium">Doctor</th><th className="pb-2 text-right font-medium">Órdenes</th>
                        <th className="pb-2 text-right font-medium">Entregadas</th>{e.economia.visible && <th className="pb-2 text-right font-medium">Facturado</th>}</tr></thead>
                      <tbody className="divide-y">
                        {e.top_doctores.map((d) => (
                          <tr key={d.id} className="cursor-pointer hover:bg-muted/20" onClick={() => onOpenDoctor?.(d.id)}>
                            <td className="py-2 pr-2 text-foreground">{d.nombre}</td><td className="py-2 text-right font-mono tabular-nums">{d.ordenes}</td>
                            <td className="py-2 text-right font-mono tabular-nums">{d.entregadas}</td>{e.economia.visible && <td className="py-2 text-right font-mono tabular-nums">{money(d.facturado)}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Tarjeta>
                )}
                {e.top_clientes.length > 0 && (
                  <Tarjeta icon={BarChart3} title={e.economia.visible ? 'Clientes por facturación' : 'Clientes por órdenes'}>
                    <table className="w-full text-left text-[12px]">
                      <thead className="text-[10px] uppercase tracking-wide text-muted-foreground"><tr><th className="pb-2 font-medium">Cliente</th><th className="pb-2 text-right font-medium">Órdenes</th>
                        <th className="pb-2 text-right font-medium">Entregadas</th>{e.economia.visible && <th className="pb-2 text-right font-medium">Facturado</th>}</tr></thead>
                      <tbody className="divide-y">
                        {e.top_clientes.map((c) => (
                          <tr key={c.id} className="cursor-pointer hover:bg-muted/20" onClick={() => onOpenClinica?.(c.id)}>
                            <td className="py-2 pr-2 text-foreground">{c.nombre}<span className="ml-1 text-[10px] text-muted-foreground">{TIPO_CLIENTE[c.tipo]}</span></td>
                            <td className="py-2 text-right font-mono tabular-nums">{c.ordenes}</td><td className="py-2 text-right font-mono tabular-nums">{c.entregadas}</td>
                            {e.economia.visible && <td className="py-2 text-right font-mono tabular-nums">{money(c.facturado)}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Tarjeta>
                )}
              </div>

              <div className="mt-4 rounded-lg border bg-muted/20 px-3 py-2.5 text-[11px] text-muted-foreground">
                <p className="flex items-center gap-1.5 font-semibold text-foreground"><Info className="h-3.5 w-3.5" /> Cómo se calcula</p>
                <ul className="mt-1 space-y-0.5">{Object.entries(e.definiciones).map(([k, v]) => <li key={k}>• {v}</li>)}</ul>
                <p className="mt-1">Definiciones derivadas de los datos registrados; los indicadores de negocio (segmentación, metas) siguen pendientes de definición.</p>
              </div>
            </div>
          );
        }}
      </QueryState>
    </section>
  );
}
