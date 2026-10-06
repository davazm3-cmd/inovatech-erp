import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { TONE } from '@/components/flow/shared';
import { KpiGrid, Section, VistaConsulta, AvisoSinDatos, num, periodoTexto } from './shared.jsx';

// Carga del sistema «ahora» desde el modelo de flujo del tablero (capacidad configurada + hechos de las UP). Se
// presenta como indicador con sus filas locales (por estación) para el panel de hechos.
export function kpiUtilizacion(model) {
  const estaciones = (model?.stations || []).filter((s) => s.configurada);
  const base = {
    id: 'produccion.utilizacion', label: 'Carga del sistema', unidad: '%', bueno: 'flat', fuente: 'produccion', fuente_label: 'Producción (modelo de flujo del tablero)',
    formula: 'Capacidad utilizada (UP procesadas hoy + UP en proceso) ÷ capacidad diaria configurada × 100, sumando todas las estaciones.',
    periodo: 'Ahora', economico: false, estimado: false, comparador: null, meta: null, nota: null,
  };
  if (!estaciones.length) {
    return { ...base, estado: 'configuracion_pendiente', valor: null, hechos: false, detalle_estado: 'Sin capacidad configurada por estación (produccion.capacidad).' };
  }
  return {
    ...base, estado: 'ok', valor: String(model.capacity.utilization), hechos: true,
    cobertura: `${estaciones.length} estación(es) con capacidad configurada · ${model.capacity.used} de ${model.capacity.total} UP`,
    filasLocales: {
      modulo: 'Producción',
      columnas: [{ id: 'estacion', etiqueta: 'Estación' }, { id: 'utilizada', etiqueta: 'Utilizada', tipo: 'numero' }, { id: 'total', etiqueta: 'Capacidad', tipo: 'numero' },
        { id: 'pct', etiqueta: 'Utilización', tipo: 'pct' }, { id: 'wip', etiqueta: 'En proceso', tipo: 'numero' }],
      filas: estaciones.map((s) => ({ estacion: s.label, utilizada: s.capacityUsed, total: s.capacityTotal, pct: s.utilization, wip: s.wip })),
    },
  };
}

const Produccion = ({ periodo, onDrilldown, model }) => {
  const consulta = useApiQuery(`/inteligencia/produccion?periodo=${periodo}`);
  const estaciones = (model?.stations || []).filter((s) => s.configurada);
  return (
    <VistaConsulta consulta={consulta}>
      {(data) => {
        const max = Math.max(...data.embudo.map((f) => Number(f.valor)), 1);
        return (
          <div className="flex flex-col gap-6 px-4 py-5 sm:px-6">
            <Section title="Producción" description={`Conceptos no mezclables: recibido · producido · liberado · entregado · ${periodoTexto(data.periodo)} · ${data.periodo.comparador.etiqueta}`}>
              <KpiGrid kpis={[...data.kpis, kpiUtilizacion(model)]} onDrilldown={onDrilldown} fuentes={data.fuentes} columns={4} />
            </Section>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Section title="Embudo de Unidades de Producción" description="Cada etapa es un hecho distinto del periodo (en UP); no se suman ni mezclan">
                <div className="space-y-2 rounded-xl border bg-card p-4">
                  {data.embudo.map((f) => (
                    <div key={f.etapa}>
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-medium text-foreground">{f.etapa}</span>
                        <span className="tabular-nums text-muted-foreground">{num(f.valor)} UP <span className="text-muted-foreground/70">· {f.concepto}</span></span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary/70" style={{ width: `${(Number(f.valor) / max) * 100}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </Section>

              <Section title="Carga por estación" description="Ahora · utilización con la capacidad configurada; el color sigue los umbrales de saturación configurados en Producción">
                {!estaciones.length ? (
                  <AvisoSinDatos>Sin capacidad configurada por estación: la carga no se calcula hasta configurarla en Producción.</AvisoSinDatos>
                ) : (
                  <div className="space-y-2 rounded-xl border bg-card p-4">
                    {estaciones.map((e) => (
                      <div key={e.id} className="flex items-center gap-3" data-estacion={e.id}>
                        <span className="w-24 shrink-0 truncate text-[12px] font-medium text-foreground">{e.label}</span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                          <div className={cn('h-full rounded-full', TONE[e.saturacion.tone]?.bar ?? 'bg-primary/70')} style={{ width: `${Math.min(100, e.utilization)}%` }} />
                        </div>
                        <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground" title={e.saturacion.label}>{e.utilization}%</span>
                        <span className="w-16 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">{e.wip} UP</span>
                      </div>
                    ))}
                  </div>
                )}
              </Section>
            </div>
          </div>
        );
      }}
    </VistaConsulta>
  );
};

export default Produccion;
