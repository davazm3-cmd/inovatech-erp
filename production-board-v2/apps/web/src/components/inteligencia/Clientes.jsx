import { useApiQuery } from '@/lib/useApi';
import { KpiGrid, Section, VistaConsulta, AvisoSinDatos, money, instante, periodoTexto } from './shared.jsx';

const TIPO = { clinic: 'Clínica', independent_dentist: 'Dentista independiente' };
const ESTADO = { activo: 'Activo', prospecto: 'Prospecto', suspendido: 'Suspendido', inactivo: 'Inactivo' };
const ESTADO_TONE = {
  activo: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  prospecto: 'border-sky-200 bg-sky-50 text-sky-700',
  suspendido: 'border-red-200 bg-red-50 text-red-700',
  inactivo: 'border-slate-200 bg-slate-50 text-slate-600',
};

// Comportamiento de la cartera de clientes responsables (clínicas y dentistas independientes). El ranking usa el
// ingreso cargado solo con permiso de economía; sin él, el número de órdenes del periodo.
const Clientes = ({ periodo, onDrilldown }) => {
  const consulta = useApiQuery(`/inteligencia/clientes?periodo=${periodo}`);
  return (
    <VistaConsulta consulta={consulta}>
      {(data) => {
        const porIngreso = data.top_criterio === 'ingreso_cargado';
        const max = Math.max(...data.top.map((c) => (porIngreso ? Number(c.ingreso_cargado) : c.ot_periodo)), 1);
        return (
          <div className="flex flex-col gap-6 px-4 py-5 sm:px-6">
            <Section title="Clientes" description={`Comportamiento de cartera · ${periodoTexto(data.periodo)} · ${data.periodo.comparador.etiqueta}`}>
              <KpiGrid kpis={data.kpis} onDrilldown={onDrilldown} fuentes={data.fuentes} columns={4} />
            </Section>

            <Section
              title={porIngreso ? 'Top clientes por ingreso cargado' : 'Top clientes por órdenes'}
              description={porIngreso ? 'Ingreso cargado (cargos menos notas de crédito del periodo, cada una en su fecha y sin órdenes canceladas antes de producción) ≠ cobrado · saldo vencido al corte' : 'Sin permiso de economía: el ranking usa el número de órdenes del periodo'}
            >
              {!data.top.length ? <AvisoSinDatos>Sin clientes con órdenes o cargos en el periodo.</AvisoSinDatos> : (
                <div className="overflow-hidden rounded-xl border bg-card">
                  <div className="grid grid-cols-12 gap-2 border-b bg-muted/40 px-3 py-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                    <span className="col-span-4">Cliente</span>
                    <span className="col-span-2 text-right">{porIngreso ? 'Ingreso cargado' : 'Órdenes'}</span>
                    <span className="col-span-2 text-right">{porIngreso ? 'Órdenes' : 'Total histórico'}</span>
                    <span className="col-span-2 text-right">{porIngreso ? 'Saldo vencido' : 'Última orden'}</span>
                    <span className="col-span-2 text-right">Estado</span>
                  </div>
                  <div className="divide-y">
                    {data.top.map((c) => (
                      <div key={c.id} className="grid grid-cols-12 items-center gap-2 px-3 py-2.5 text-[12px]" data-cliente={c.id}>
                        <div className="col-span-4 min-w-0">
                          <p className="truncate font-medium text-foreground">{c.cliente}</p>
                          <p className="text-[10px] text-muted-foreground">{TIPO[c.tipo_cliente]} · {c.segmento || 'sin segmento'}</p>
                          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                            {/* Un ingreso neto negativo no dibuja barra: un ancho negativo no es CSS válido y la barra se veía completa (R2). */}
                            <div className="h-full rounded-full bg-primary/60" style={{ width: `${(Math.max(0, porIngreso ? Number(c.ingreso_cargado) : c.ot_periodo) / max) * 100}%` }} />
                          </div>
                        </div>
                        <span className="col-span-2 text-right tabular-nums text-foreground">{porIngreso ? money(c.ingreso_cargado) : c.ot_periodo}</span>
                        <span className="col-span-2 text-right tabular-nums text-muted-foreground">{porIngreso ? c.ot_periodo : c.ot_total}</span>
                        <span className="col-span-2 text-right tabular-nums text-muted-foreground">{porIngreso ? money(c.saldo_vencido) : instante(c.ultima_orden_at)}</span>
                        <span className="col-span-2 flex justify-end">
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${ESTADO_TONE[c.estado] || ESTADO_TONE.inactivo}`}>{ESTADO[c.estado] || '—'}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <p className="text-[10px] text-muted-foreground">El nivel de riesgo por cliente no se calcula: no hay una regla definida por el laboratorio (decisión pendiente).</p>
            </Section>
          </div>
        );
      }}
    </VistaConsulta>
  );
};

export default Clientes;
