import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { CHART, ChartTip } from '@/components/flow/shared';
import { RetrabajoAhora } from './Operacional.jsx';
import { KpiGrid, Section, VistaConsulta, AvisoSinDatos, pct, periodoTexto, fechaCorta } from './shared.jsx';

const AXIS = { fontSize: 11, fill: CHART.muted }; // H-109: ejes a 11 px
const SEVERIDAD = { critica: 'Crítica', mayor: 'Mayor', menor: 'Menor' };
const semana = (s) => `${new Date(`${s.inicio}T12:00:00`).toLocaleDateString('es-MX', { day: '2-digit', month: 'short' }).replace('.', '')}${s.en_curso ? '*' : ''}`;

// Dos medidas de escala distinta (rendimiento en % y número de NC) en dos gráficos, nunca en un eje doble.
const MiniBarras = ({ titulo, data, dataKey, color, formato, dominio }) => (
  <div className="rounded-xl border bg-card p-4">
    <p className="text-[11px] font-medium text-muted-foreground">{titulo}</p>
    <div className="mt-2 h-36">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <CartesianGrid stroke={CHART.grid} vertical={false} />
          <XAxis dataKey="semana" tick={AXIS} tickLine={false} axisLine={false} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} domain={dominio} allowDecimals={false} />
          <Tooltip content={<ChartTip formatter={formato} />} cursor={{ fill: 'hsl(214 24% 93% / 0.5)' }} />
          <Bar dataKey={dataKey} name={titulo} fill={color} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  </div>
);

const Calidad = ({ periodo, onDrilldown, onNavigateModule, flowModel, resumen }) => {
  const { can } = useSession();
  const consulta = useApiQuery(`/inteligencia/calidad?periodo=${periodo}`);
  return (
    <VistaConsulta consulta={consulta}>
      {(data) => {
        const tendencia = (data.tendencia_semanal || []).map((s) => ({ semana: semana(s), fpy: s.fpy == null ? null : Number(s.fpy), nc: s.nc, primeras: s.primeras }));
        const maxInsp = Math.max(...data.por_linea.map((l) => l.inspeccionadas), 1);
        return (
          <div className="flex flex-col gap-6 px-4 py-5 sm:px-6">
            <Section title="Calidad" description={`Integrada en el flujo productivo · ${periodoTexto(data.periodo)} · ${data.periodo.comparador.etiqueta}`}>
              <KpiGrid kpis={data.kpis} onDrilldown={onDrilldown} fuentes={data.fuentes} columns={4} />
            </Section>

            <Section title="Tendencia semanal" description="Últimas 8 semanas (inicio de semana configurado) · * semana en curso · las semanas sin primeras inspecciones no tienen rendimiento">
              {data.tendencia_estado !== 'ok' ? (
                <AvisoSinDatos>Falta definir el día en que empieza la semana para agrupar por semana.</AvisoSinDatos>
              ) : (
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <MiniBarras titulo="Rendimiento a primera pasada (%)" data={tendencia} dataKey="fpy" color={CHART.s1} formato={(v) => (v == null ? 'sin inspecciones' : `${v}%`)} dominio={[0, 100]} />
                  <MiniBarras titulo="No conformidades registradas" data={tendencia} dataKey="nc" color={CHART.s2} formato={(v) => `${v} no conformidades`} dominio={[0, 'dataMax + 1']} />
                </div>
              )}
            </Section>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Section title="No conformidades por línea" description="Trabajos inspeccionados y no conformidades registradas en el periodo, por línea de producción">
                <div className="space-y-3 rounded-xl border bg-card p-4">
                  {data.por_linea.map((l) => (
                    <div key={l.linea} data-linea={l.linea}>
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-medium text-foreground">{l.label}</span>
                        <span className="tabular-nums text-muted-foreground">{l.nc} no conformidades de {l.inspeccionadas} inspeccionados · tasa {pct(l.tasa_nc)}</span>
                      </div>
                      <div className="mt-1 flex h-2 overflow-hidden rounded-full bg-muted">
                        <div className="h-full bg-primary/40" style={{ width: `${(l.inspeccionadas / maxInsp) * 100}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </Section>

              <Section title="No conformidades por severidad" description="Registradas en el periodo · abiertas = sin cerrar">
                {!data.por_severidad.length ? <AvisoSinDatos>Sin no conformidades en el periodo.</AvisoSinDatos> : (
                  <div className="overflow-hidden rounded-xl border bg-card">
                    <table className="w-full text-[12px]">
                      <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                        <tr><th className="px-3 py-2 text-left">Severidad</th><th className="px-3 py-2 text-right">Registradas</th><th className="px-3 py-2 text-right">Abiertas</th></tr>
                      </thead>
                      <tbody className="divide-y">
                        {data.por_severidad.map((s) => (
                          <tr key={s.severidad}><td className="px-3 py-2">{SEVERIDAD[s.severidad] || s.severidad}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{s.total}</td><td className="px-3 py-2 text-right tabular-nums">{s.abiertas}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="text-[10px] text-muted-foreground">Corte: {fechaCorta(data.hoy)}.</p>
                {onNavigateModule && puedeAbrir('produccion', 'no-conformidades', can) && (
                  <Button variant="outline" size="sm" className="h-7 w-fit gap-1.5 text-[11px]" onClick={() => onNavigateModule('produccion', 'no-conformidades')}>
                    Gestionar en Producción › No conformidades
                  </Button>
                )}
              </Section>
            </div>

            <RetrabajoAhora model={flowModel} resumen={resumen} />
          </div>
        );
      }}
    </VistaConsulta>
  );
};

export default Calidad;
