import { Gauge, Layers, AlertCircle, AlertTriangle, CheckCircle2, Info, CornerDownRight } from 'lucide-react';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { EmptyState } from '../StateViews';
import { SubHeader } from './comun';

const KpiTile = ({ label, value, sub, tone }) => (
  <div className="rounded-lg border bg-card p-3">
    <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
    <p className={cn('mt-1 text-lg font-bold', tone === 'red' ? 'text-red-700' : tone === 'amber' ? 'text-amber-700' : 'text-foreground')}>{value ?? '—'}</p>
    {sub && <p className="text-[10px] text-muted-foreground">{sub}</p>}
  </div>
);

const ESTADO = {
  restriccion: { label: 'Restricción', cls: 'border-red-200 bg-red-50 text-red-700', icon: AlertTriangle },
  sobrecapacidad: { label: 'Sobrecapacidad', cls: 'border-red-200 bg-red-50 text-red-700', icon: AlertTriangle },
  alta: { label: 'Saturación alta', cls: 'border-amber-200 bg-amber-50 text-amber-700', icon: AlertCircle },
  normal: { label: 'Normal', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', icon: CheckCircle2 },
};

// Supervisión de trabajo en proceso: proyección del modelo de flujo que entrega Producción (prop `model`, mismas cifras
// que Tablero, Capacidad y Restricciones). El estándar por estación es el «minutos estándar» configurado en
// produccion.capacidad (ya no el valor fijo del prototipo); los umbrales de saturación salen de produccion.restricciones.
const SupervisionRutas = ({ model }) => {
  const estaciones = useApiQuery('/produccion/estaciones');
  const ajustes = useApiQuery('/configuracion/ajustes/produccion.restricciones');
  if (!model) {
    return <EmptyState icon={Gauge} title="Sin modelo de flujo" description="La supervisión se calcula con las Unidades de Producción del tablero; aún no hay datos que mostrar." />;
  }
  const { stations, constraint, kpis, capacity } = model;
  const kpi = (id) => kpis?.find((k) => k.id === id);
  const capacidadPorCodigo = Object.fromEntries((estaciones.data?.stations ?? []).map((s) => [s.code, s.capacity]));
  const umbralAlta = ajustes.data?.payload?.saturacion?.alta ?? null;

  const filas = stations.map((s) => {
    const estandar = capacidadPorCodigo[s.id ?? s.code]?.minutos_estandar ?? null;
    const sobreTiempo = estandar !== null && estandar > 0 && s.wip > 0 && s.processMin > estandar * 1.1;
    const estado = s.id === constraint?.id ? 'restriccion' : s.sobrecapacidad > 0 ? 'sobrecapacidad' : umbralAlta !== null && s.utilization >= umbralAlta ? 'alta' : 'normal';
    return { ...s, estandar, sobreTiempo, estado };
  });
  const alertas = [];
  for (const f of filas) {
    if (f.sobrecapacidad > 0) {
      alertas.push({ id: `${f.id}-sc`, estacion: f.label, severidad: 'crítica', mensaje: `Sobrecapacidad: Utilización ${f.utilization}% (${f.capacityUsed} ÷ ${f.capacityTotal} UP).${f.motivoSobrecapacidad ? ` ${f.motivoSobrecapacidad}.` : ''}`, accion: f.accion ? `${f.accion.accion} (${f.accion.impacto}).` : 'Redistribuir carga o elevar capacidad.' });
    } else if (f.estado === 'alta') {
      alertas.push({ id: `${f.id}-al`, estacion: f.label, severidad: 'advertencia', mensaje: `Saturación alta: Utilización ${f.utilization}% (${f.capacityUsed} ÷ ${f.capacityTotal} UP).`, accion: 'Monitorear ingreso de nuevas UP a la estación.' });
    }
    if (f.sobreTiempo) {
      alertas.push({ id: `${f.id}-t`, estacion: f.label, severidad: 'info', mensaje: `Tiempo productivo promedio ${f.processMin} min, ${Math.round((f.processMin / f.estandar - 1) * 100)} % sobre el estándar configurado (${f.estandar} min).`, accion: 'Sin acción inmediata; observar tendencia.' });
    }
  }
  const alertIcon = (sev) => (sev === 'crítica' ? <AlertTriangle className="h-4 w-4 text-red-600" /> : sev === 'advertencia' ? <AlertCircle className="h-4 w-4 text-amber-600" /> : <Info className="h-4 w-4 text-blue-600" />);
  const alertTone = (sev) => (sev === 'crítica' ? 'border-red-200 bg-red-50' : sev === 'advertencia' ? 'border-amber-200 bg-amber-50' : 'border-blue-200 bg-blue-50');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SubHeader icon={Gauge} title="Supervisión de trabajo en proceso, tiempos y restricciones">
        <span className="rounded-full bg-muted px-2 py-1 text-[10px] text-muted-foreground">derivado de las Unidades de Producción</span>
      </SubHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-5">
          <KpiTile label="Trabajo en Proceso" value={kpi('wip')?.display} sub="UP en estados oficiales" />
          <KpiTile label="Tiempo de Ciclo" value={kpi('leadTime')?.display} sub="ingreso → entrega" />
          <KpiTile label="Utilización del sistema" value={capacity ? `${capacity.utilization}%` : '—'} sub={capacity ? `${capacity.used} ÷ ${capacity.total} UP` : undefined} />
          <KpiTile label="Restricción" value={constraint?.label || '—'} sub={constraint ? `Utilización ${constraint.utilization}%` : undefined} tone="red" />
          <KpiTile label="Alertas activas" value={alertas.length} tone={alertas.some((x) => x.severidad === 'crítica') ? 'red' : 'amber'} />
        </div>

        <h3 className="mt-5 flex items-center gap-1.5 text-sm font-semibold"><Layers className="h-4 w-4 text-muted-foreground" /> Trabajo en proceso y capacidad por estación</h3>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          Capacidad Utilizada = procesadas hoy + en proceso · Utilización = Utilizada ÷ Total × 100 · el tiempo productivo se compara contra el estándar configurado de la estación
          {umbralAlta !== null ? ` · saturación alta desde ${umbralAlta} %` : ''}.
        </p>
        <div className="mt-3 overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Estación</th>
                <th className="px-3 py-2 text-right font-medium">Trabajo en Proceso</th>
                <th className="px-3 py-2 text-right font-medium">Utilizada / Total</th>
                <th className="px-3 py-2 text-left font-medium">Utilización</th>
                <th className="px-3 py-2 text-left font-medium">Tiempo prom.</th>
                <th className="px-3 py-2 text-left font-medium">Estándar</th>
                <th className="px-3 py-2 text-left font-medium">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filas.map((e) => {
                const est = ESTADO[e.estado];
                const EIcon = est.icon;
                return (
                  <tr key={e.id} className="hover:bg-muted/30">
                    <td className="px-3 py-2.5 font-medium text-foreground">{e.label}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{e.wip}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-muted-foreground" title={`${e.processedToday} procesadas hoy + ${e.wip} en proceso`}>{e.capacityUsed} / {e.capacityTotal}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
                          <div className={cn('h-full rounded-full', e.saturacion?.tone === 'red' ? 'bg-red-500' : e.saturacion?.tone === 'amber' ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${Math.min(100, e.utilization)}%` }} />
                        </div>
                        <span className={cn('font-mono text-[10px]', e.sobrecapacidad > 0 ? 'font-semibold text-red-700' : 'text-muted-foreground')}>{e.utilization}%</span>
                        {e.sobrecapacidad > 0 && <span className="text-[10px] text-red-700">+{e.sobrecapacidad} UP</span>}
                      </div>
                    </td>
                    <td className={cn('px-3 py-2.5 font-mono', e.sobreTiempo ? 'text-red-700' : 'text-muted-foreground')}>{e.processMin} min</td>
                    <td className="px-3 py-2.5 font-mono text-muted-foreground/70">{e.estandar !== null ? `${e.estandar} min` : 'sin configurar'}</td>
                    <td className="px-3 py-2.5">
                      <span className={cn('inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium', est.cls)}><EIcon className="h-3 w-3" /> {est.label}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <h3 className="mt-5 flex items-center gap-1.5 text-sm font-semibold"><AlertCircle className="h-4 w-4 text-muted-foreground" /> Alertas y cuellos de botella</h3>
        <div className="mt-3 space-y-2">
          {alertas.length === 0 && <p className="text-[11px] text-muted-foreground">Sin alertas: ninguna estación en sobrecapacidad, saturación alta ni sobre estándar.</p>}
          {alertas.map((a) => (
            <div key={a.id} className={cn('flex items-start gap-3 rounded-lg border p-3', alertTone(a.severidad))}>
              <div className="mt-0.5 shrink-0">{alertIcon(a.severidad)}</div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-foreground">{a.estacion}</span>
                  <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium uppercase',
                    a.severidad === 'crítica' ? 'border-red-300 text-red-700' : a.severidad === 'advertencia' ? 'border-amber-300 text-amber-700' : 'border-blue-300 text-blue-700')}>{a.severidad}</span>
                </div>
                <p className="mt-1 text-[12px] text-foreground/90">{a.mensaje}</p>
                <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground"><CornerDownRight className="h-3 w-3" /> {a.accion}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default SupervisionRutas;
