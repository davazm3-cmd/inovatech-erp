import { useState } from 'react';
import { Info, AlertTriangle, Gauge, ShieldCheck, Wrench, Package, Users, Layers } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { KpiGrid, Section, VistaConsulta, EstadoSeccion, money, num, pct, periodoTexto } from './shared.jsx';

const FilterSelect = ({ label, value, onChange, options, disabled, title }) => (
  <div className="flex flex-col gap-1" title={title}>
    <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      aria-label={label}
      className="h-8 rounded-md border border-input bg-card px-2 text-xs text-foreground outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
    >
      {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  </div>
);

const MuestraTag = ({ suficiente, minima }) => (
  suficiente == null ? <span className="text-[10px] text-muted-foreground" title="Muestra mínima no configurada">—</span> : (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium',
      suficiente ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700')}
    title={suficiente ? 'Muestra suficiente para comparar' : 'Muestra insuficiente: referencia, no posición'}>
      {suficiente ? `Muestra OK (≥${minima})` : `Muestra baja (<${minima})`}
    </span>
  )
);

const ADV_TONE = {
  muestra: 'border-amber-200 bg-amber-50 text-amber-800',
  contexto: 'border-sky-200 bg-sky-50 text-sky-800',
  'deteccion-causa': 'border-violet-200 bg-violet-50 text-violet-800',
  'regreso-retrabajo': 'border-blue-200 bg-blue-50 text-blue-800',
  tiempo: 'border-teal-200 bg-teal-50 text-teal-800',
};

// Qué toma BI de cada módulo para esta vista (estado de la conexión en esta fase).
const FUENTES_PROD = [
  { modulo: 'Producción', icon: Gauge, aporte: 'Eventos de la UP: entrada, inicio y salida de cada estación, técnico registrado y regresos con su tipo.', estado: 'Conectado' },
  { modulo: 'Calidad', icon: ShieldCheck, aporte: 'Inspecciones (intentos), no conformidades con la estación donde se detectaron y retrabajos con su estación.', estado: 'Conectado' },
  { modulo: 'Destajo', icon: Users, aporte: 'Participaciones por UP, estación y persona (responsable con 100 − Σ % de colaboradores), complejidad, completitud y tiempo registrado.', estado: 'Conectado' },
  { modulo: 'Inventarios', icon: Package, aporte: 'Consumo registrado por estación y por persona; su costo solo con «Pagos y costos» (valuación de Inventarios).', estado: 'Conectado' },
  { modulo: 'Equipos', icon: Wrench, aporte: 'Equipos operativos y disponibles por estación, con el estado derivado que calcula Equipos.', estado: 'Conectado' },
];
const COMPLEJIDAD = (p) => [p.complejidad_simple && `${p.complejidad_simple} simple`, p.complejidad_media && `${p.complejidad_media} media`,
  p.complejidad_alta && `${p.complejidad_alta} alta`, p.complejidad_sin_dato && `${p.complejidad_sin_dato} sin dato`].filter(Boolean).join(' · ') || '—';

const ProductividadCalidad = ({ periodo, onDrilldown, resumen }) => {
  const [estacion, setEstacion] = useState('all');
  const [linea, setLinea] = useState('all');
  const [empleado, setEmpleado] = useState('all');
  const [especialidad, setEspecialidad] = useState('all');
  const params = new URLSearchParams({ periodo });
  if (estacion !== 'all') params.set('estacion', estacion);
  if (linea !== 'all') params.set('linea', linea);
  if (empleado !== 'all') params.set('empleado', empleado);
  if (especialidad !== 'all') params.set('especialidad', especialidad);
  const consulta = useApiQuery(`/inteligencia/productividad?${params}`, { keepPrevious: true });
  const filtros = { estacion: estacion === 'all' ? null : estacion, linea: linea === 'all' ? null : linea };
  const umbral = resumen?.umbrales?.tasa_retrabajo_linea_pct ?? null;
  const hasFilters = estacion !== 'all' || linea !== 'all' || empleado !== 'all' || especialidad !== 'all';

  return (
    <VistaConsulta consulta={consulta}>
      {(data) => {
        const minima = data.muestra_minima;
        const rankables = data.por_estacion.filter((e) => e.muestra_suficiente);
        const extremo = (campo, mayor = true) => (rankables.length >= 2 ? rankables.reduce((a, b) => ((mayor ? b[campo] > a[campo] : b[campo] < a[campo]) ? b : a)) : null);
        const masProd = extremo('pasos'), menosProd = extremo('pasos', false), masRet = extremo('retrabajos'), masNc = extremo('nc_detectadas');
        const tonoTasa = (t) => {
          if (t == null || !umbral) return 'bg-slate-400';
          const v = Number(t);
          return v > umbral.critico ? 'bg-red-500' : v > umbral.advertencia ? 'bg-amber-500' : 'bg-emerald-500';
        };
        const maxTasa = Math.max(...data.por_linea.map((x) => Number(x.tasa_retrabajo ?? 0)), 1);
        return (
          <div className="flex flex-col gap-6 px-4 py-5 sm:px-6">
            <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2.5 text-[11px] text-sky-800">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                Esta vista agrega hechos de <strong>Producción y Calidad</strong>. No confundir detección con causa, regreso con retrabajo, ni tiempo
                en estación con tiempo trabajado. Los destacados solo se publican entre estaciones con muestra suficiente.
              </p>
            </div>

            <div className="rounded-xl border bg-card p-3">
              <div className="flex flex-wrap items-end gap-3">
                <FilterSelect label="Estación" value={estacion} onChange={setEstacion}
                  options={[{ id: 'all', label: 'Todas las estaciones' }, ...data.opciones.estaciones]} />
                <FilterSelect label="Línea (tipo de trabajo)" value={linea} onChange={setLinea}
                  options={[{ id: 'all', label: 'Todas las líneas' }, ...data.opciones.lineas]} />
                <FilterSelect label="Empleado" value={empleado} onChange={setEmpleado} disabled={data.por_persona.estado !== 'ok'}
                  title={data.por_persona.estado === 'ok' ? 'Filtra la tabla «Por empleado» (Destajo)' : data.por_persona.detalle}
                  options={[{ id: 'all', label: data.por_persona.estado === 'ok' ? 'Todas las personas' : 'Restringido' }, ...(data.por_persona.opciones?.empleados ?? [])]} />
                <FilterSelect label="Especialidad" value={especialidad} onChange={setEspecialidad} disabled={data.por_persona.estado !== 'ok'}
                  title={data.por_persona.estado === 'ok' ? 'Especialidades registradas de la persona (Configuración del personal)' : data.por_persona.detalle}
                  options={[{ id: 'all', label: data.por_persona.estado === 'ok' ? 'Todas las especialidades' : 'Restringido' },
                    ...(data.por_persona.opciones?.especialidades ?? []).map((e) => ({ id: e, label: e }))]} />
                {hasFilters && (
                  <button type="button" onClick={() => { setEstacion('all'); setLinea('all'); setEmpleado('all'); setEspecialidad('all'); }}
                    className="h-8 self-end rounded-md border border-input bg-card px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted">
                    Limpiar filtros
                  </button>
                )}
                <div className="ml-auto self-end text-[10px] text-muted-foreground">Periodo: <span className="font-medium text-foreground">{periodoTexto(data.periodo)}</span></div>
              </div>
            </div>

            <Section title="Indicadores de operación" description={`Pasos completados, rendimiento a primera pasada y retrabajo · ${data.periodo.comparador.etiqueta}`}>
              <KpiGrid kpis={data.kpis} onDrilldown={(k) => onDrilldown(k, filtros)} fuentes={data.fuentes} columns={4} />
            </Section>

            <Section title="Por estación" description="Pasos completados, tiempo en estación, NC detectadas y retrabajos dirigidos a la estación. Detección ≠ causa.">
              <div className="overflow-x-auto rounded-xl border bg-card">
                <table className="w-full min-w-[900px] text-[12px]" data-tabla="por-estacion">
                  <thead>
                    <tr className="border-b bg-muted/40 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 text-left">Estación</th>
                      <th className="px-3 py-2 text-right">Pasos compl.</th>
                      <th className="px-3 py-2 text-right">UP</th>
                      <th className="px-3 py-2 text-right" title="Promedio entrada → salida (incluye espera)">Horas en estación</th>
                      <th className="px-3 py-2 text-right" title="Promedio inicio registrado → salida">Horas desde inicio</th>
                      <th className="px-3 py-2 text-right">NC detectadas</th>
                      <th className="px-3 py-2 text-right" title="La estación de origen confirmada aún no se registra">NC origen confirm.</th>
                      <th className="px-3 py-2 text-right">Retrabajos</th>
                      <th className="px-3 py-2 text-right" title="Consumos registrados en la estación (Inventarios); costo solo con «Pagos y costos»">Consumo material</th>
                      <th className="px-3 py-2 text-right" title="Disponibles / operativos según el estado derivado de Equipos">Equipos disp.</th>
                      <th className="px-3 py-2 text-center">Muestra</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.por_estacion.map((e) => (
                      <tr key={e.estacion} className="hover:bg-muted/30" data-estacion={e.estacion}>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-foreground">{e.label}</span>
                            {masProd?.estacion === e.estacion && <span className="rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">+ pasos</span>}
                            {menosProd?.estacion === e.estacion && <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">− pasos</span>}
                            {masRet?.estacion === e.estacion && e.retrabajos > 0 && <span className="rounded-full border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-medium text-red-700">+ retrabajos</span>}
                            {masNc?.estacion === e.estacion && e.nc_detectadas > 0 && <span className="rounded-full border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-[10px] font-medium text-orange-700">+ NC detectadas</span>}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-foreground">{e.pasos}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{e.ups}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{e.horas_estacion == null ? '—' : `${num(e.horas_estacion)} h`}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground" title={`${e.con_inicio} de ${e.pasos} pasos con inicio registrado`}>
                          {e.horas_desde_inicio == null ? 'sin registro' : `${num(e.horas_desde_inicio)} h`}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{e.nc_detectadas}</td>
                        <td className="px-3 py-2.5 text-right text-[10px] text-muted-foreground">sin dato</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-foreground">{e.retrabajos}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground" data-consumos={e.consumos}>
                          <p>{e.consumos} reg.</p>
                          {e.consumo_costo != null && <p className="text-[10px]">{money(e.consumo_costo)}</p>}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground" data-equipos={e.equipos ? `${e.equipos.disponibles}/${e.equipos.operativos}` : ''}>
                          {e.equipos ? `${e.equipos.disponibles}/${e.equipos.operativos}` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-center"><MuestraTag suficiente={e.muestra_suficiente} minima={minima} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-2 flex items-start gap-1.5 text-[10px] text-muted-foreground">
                <Info className="mt-0.5 h-3 w-3 shrink-0" />
                <p>
                  <strong>NC detectadas</strong>: estación donde se registró la NC (normalmente Calidad). El <strong>origen confirmado</strong> aún no se captura.
                  <strong> Consumo</strong>: registros de consumo hechos en la estación (Inventarios); el surtido sin estación no se atribuye y el costo solo se muestra con «Pagos y costos».
                  <strong> Equipos</strong>: disponibles / operativos según Equipos{data.equipos_estado !== 'ok' ? ' (sin lectura de Equipos para tu perfil)' : ''}. Los destacados ± solo aparecen entre estaciones con muestra suficiente.
                </p>
              </div>
            </Section>

            <Section title="Por empleado" description="Participaciones de Destajo por persona, contexto de trabajo y calidad de las UP en que participó. No es un ranking.">
              <EstadoSeccion seccion={data.por_persona}>
                {(pp) => (
                  <div className="space-y-2">
                    <p className="text-[11px] text-muted-foreground" data-resumen-personas={pp.total}>
                      {pp.participaciones} participación(es) vigentes · {pp.anuladas} anulada(s) excluida(s) · {pp.total} persona(s)
                      {pp.items.length !== pp.total ? ` · ${pp.items.length} con los filtros` : ''}
                    </p>
                    {!pp.items.length ? (
                      <div className="rounded-xl border border-dashed bg-muted/20 px-3 py-6 text-[11px] text-muted-foreground">Sin participaciones en el periodo con estos filtros.</div>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border bg-card">
                        <table className="w-full min-w-[980px] text-[12px]" data-tabla="por-persona">
                          <thead>
                            <tr className="border-b bg-muted/40 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                              <th className="px-3 py-2 text-left">Persona</th>
                              <th className="px-3 py-2 text-left">Estaciones · líneas</th>
                              <th className="px-3 py-2 text-right" title="Responsable / colaborador">Particip.</th>
                              <th className="px-3 py-2 text-right">UP</th>
                              <th className="px-3 py-2 text-right" title="Σ porcentaje de participación ÷ 100 (responsable: 100 − Σ colaboradores)">Pasos equiv.</th>
                              <th className="px-3 py-2 text-right" title="Minutos registrados como responsable">Tiempo</th>
                              <th className="px-3 py-2 text-left">Complejidad</th>
                              <th className="px-3 py-2 text-right" title="Participaciones en una segunda visita o posterior a la misma estación">Revisitas</th>
                              <th className="px-3 py-2 text-right" title="UP en que participó aprobadas en su primera inspección (no implica causa)">1.ª pasada (UP)</th>
                              <th className="px-3 py-2 text-right" title="Consumos registrados a su nombre en Inventarios">Consumo</th>
                              <th className="px-3 py-2 text-center">Muestra</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y">
                            {pp.items.map((p) => (
                              <tr key={p.staff_id} className="hover:bg-muted/30" data-persona={p.codigo} data-participaciones={p.participaciones}>
                                <td className="px-3 py-2.5">
                                  <p className="font-medium text-foreground">{p.nombre}{p.activo ? '' : ' (inactivo)'}</p>
                                  <p className="text-[10px] text-muted-foreground">{p.codigo}{p.puesto ? ` · ${p.puesto}` : ''}{p.especialidades?.length ? ` · ${p.especialidades.join(', ')}` : ' · sin especialidad'}</p>
                                </td>
                                <td className="px-3 py-2.5 text-[11px] text-muted-foreground">{p.estaciones.join(', ') || '—'}<p className="text-[10px]">{p.lineas.join(', ')}</p></td>
                                <td className="px-3 py-2.5 text-right tabular-nums text-foreground">{p.participaciones}<p className="text-[10px] text-muted-foreground">{p.como_responsable}/{p.como_colaborador}</p></td>
                                <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{p.ups}</td>
                                <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{num(p.pasos_equivalentes)}</td>
                                <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground" title={`${p.con_tiempo} de ${p.como_responsable} participaciones como responsable con tiempo`}>
                                  {p.minutos_registrados == null ? 'sin registro' : `${num(p.minutos_registrados)} min`}
                                </td>
                                <td className="px-3 py-2.5 text-[11px] text-muted-foreground">{COMPLEJIDAD(p)}</td>
                                <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{p.en_revisitas}</td>
                                <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground" title={`${p.ups_aprobadas_primera} de ${p.ups_inspeccionadas} UP inspeccionadas`}>
                                  {p.fpy_ups == null ? '—' : pct(p.fpy_ups)}<p className="text-[10px]">n={p.ups_inspeccionadas}</p>
                                </td>
                                <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{p.consumos} reg.{p.consumo_costo != null && <p className="text-[10px]">{money(p.consumo_costo)}</p>}</td>
                                <td className="px-3 py-2.5 text-center"><MuestraTag suficiente={p.muestra_suficiente} minima={minima} /></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <p className="text-[10px] text-muted-foreground">
                      Sin montos: el pago por destajo es de Nómina y la mano de obra con costo, de Finanzas. Los «retrabajos confirmados por persona» no existen porque Calidad no registra la causa
                      confirmada; la 1.ª pasada de las UP en que alguien participó es contexto, no atribución.
                    </p>
                  </div>
                )}
              </EstadoSeccion>
            </Section>

            <Section title="Retrabajo por línea de producción" description="UP inspeccionadas vs. retrabajos abiertos en el periodo. El color sigue los umbrales configurados en Inteligencia.">
              <div className="overflow-hidden rounded-xl border bg-card">
                <div className="grid grid-cols-12 border-b bg-muted/40 px-3 py-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  <span className="col-span-4">Línea</span>
                  <span className="col-span-3 text-right">Inspeccionadas</span>
                  <span className="col-span-2 text-right">Retrabajos</span>
                  <span className="col-span-3 text-right">Tasa retrabajo</span>
                </div>
                <div className="divide-y">
                  {data.por_linea.map((t) => (
                    <div key={t.linea} className="grid grid-cols-12 items-center gap-2 px-3 py-2.5 text-[12px]" data-linea={t.linea}>
                      <span className="col-span-4 font-medium text-foreground">{t.label}</span>
                      <span className="col-span-3 text-right tabular-nums text-muted-foreground">{t.inspeccionadas}</span>
                      <span className="col-span-2 text-right tabular-nums text-foreground">{t.retrabajos}</span>
                      <div className="col-span-3 flex items-center justify-end gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
                          <div className={cn('h-full rounded-full', tonoTasa(t.tasa_retrabajo))} style={{ width: `${(Number(t.tasa_retrabajo ?? 0) / maxTasa) * 100}%` }} />
                        </div>
                        <span className="w-12 text-right tabular-nums text-foreground">{pct(t.tasa_retrabajo)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              {!umbral && <p className="text-[10px] text-muted-foreground">Umbrales de tasa de retrabajo no configurados: las barras se muestran sin color de estado.</p>}
            </Section>

            <Section title="Advertencias y contexto" description="Generadas con los datos del periodo; se muestran como advertencia, no como ranking.">
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {data.advertencias.map((a) => (
                  <div key={a.id} className={cn('flex items-start gap-2 rounded-lg border px-3 py-2.5 text-[11px]', ADV_TONE[a.tipo] || 'border-slate-200 bg-slate-50 text-slate-700')}>
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <div>
                      <p className="font-semibold">{a.titulo}</p>
                      <p className="mt-0.5 leading-relaxed opacity-90">{a.detalle}</p>
                    </div>
                  </div>
                ))}
              </div>
            </Section>

            <Section title="Fuentes autorizadas" description="Qué hechos toma BI de cada módulo para esta vista y su estado de conexión.">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {FUENTES_PROD.map((f) => (
                  <div key={f.modulo} className="rounded-lg border bg-card p-3">
                    <div className="flex items-center gap-2">
                      <f.icon className="h-4 w-4 text-primary" />
                      <span className="text-[12px] font-semibold text-foreground">{f.modulo}</span>
                      <span className={cn('ml-auto rounded-full border px-1.5 py-0.5 text-[10px] font-medium',
                        f.estado === 'Conectado' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-sky-200 bg-sky-50 text-sky-700')}>{f.estado}</span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">{f.aporte}</p>
                  </div>
                ))}
              </div>
            </Section>

            <div className="flex items-start gap-2 rounded-lg border bg-muted/30 px-3 py-2.5 text-[10px] text-muted-foreground">
              <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <p>BI es una capa transversal derivada: agrega hechos autorizados. No captura, corrige ni modifica operación. Fórmula, periodo, cobertura y frescura se muestran en cada indicador.</p>
            </div>
          </div>
        );
      }}
    </VistaConsulta>
  );
};

export default ProductividadCalidad;
