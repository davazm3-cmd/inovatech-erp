import { Coins, Info, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { RECOMENDACION_META } from './meta';
import { useEquipos, useConsultaEquipos } from './datos';
import {
  EquipoIcon,
  money,
  toneBadge,
  EstadoConsulta,
  RestrictedState,
  IncompleteState,
} from './shared';

// Apartado financiero: costos de mantenimiento REALES registrados en órdenes y una estimación OPERATIVA (no contable)
// con la configuración `equipos.vida_util`. La depreciación contable y las provisiones las gobierna Finanzas.
const Financiero = ({ onNavigateModule }) => {
  const { verEconomia } = useEquipos();
  if (!verEconomia) {
    return <RestrictedState title="Información económica restringida" description="Los costos y montos de equipos solo se muestran con permiso de Finanzas (finanzas.leer o finanzas.activos)." />;
  }
  return <FinancieroDatos onNavigateModule={onNavigateModule} />;
};

const FinancieroDatos = ({ onNavigateModule }) => {
  const { can } = useSession();
  // AUD-65: «Ir a Finanzas · Activos y reposición», solo a quien puede abrir esa pestaña (lectura de Finanzas y de Equipos).
  const irActivos = onNavigateModule && puedeAbrir('finanzas', 'activos', can);
  const q = useConsultaEquipos('/equipos/financiero');
  const d = q.data;
  const pendientes = (d?.items ?? []).filter((e) => e.recommendation === 'evaluar' || e.recommendation === 'reponer');

  return (
    <EstadoConsulta query={q} loadingLabel="Cargando información financiera…" restrictedDescription="Los costos de equipos requieren permiso de Finanzas.">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs text-blue-800">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Costos reales de mantenimiento + estimación operativa · sin duplicar Finanzas</p>
            <p className="mt-0.5 text-blue-800/80">
              Los costos vienen de las refacciones, mano de obra y servicios registrados en las órdenes de mantenimiento de los últimos {d?.meses ?? 12} meses.
              El remanente y la reserva son una estimación operativa lineal sin valor residual (no contable): la depreciación contable, las provisiones y
              el presupuesto de reposición los gobierna Finanzas → Activos y reposición.
            </p>
          </div>
        </div>
        {d?.configuracion_pendiente && <div className="mb-4"><IncompleteState description="Sin configuración de vida útil: la estimación operativa no se calcula." /></div>}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <FinCard label="Costo de adquisición (equipos en servicio)" value={money(d?.totales.adquisicion)} tone="blue" />
          <FinCard label={`Costo de mantenimiento · ${d?.meses ?? 12} meses`} value={money(d?.totales.costo_periodo)} tone="amber"
            detalle={`Preventivo ${money(d?.totales.preventivo_periodo)} · correctivo ${money(d?.totales.correctivo_periodo)}`} />
          <FinCard label="Remanente estimado (operativo)" value={d?.estimacion_activa ? money(d?.totales.remanente_estimado) : '—'} tone="emerald" />
          <FinCard label="Reserva de reposición sugerida / mes" value={d?.estimacion_activa ? money(d?.totales.reserva_mensual_estimada) : '—'} tone="violet" />
        </div>

        <div className="mt-4 overflow-hidden rounded-xl border bg-card">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <div className="flex items-center gap-2"><Coins className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">Costos por equipo</h2></div>
            <span className="text-[10px] text-muted-foreground">Importes registrados · {d?.meses ?? 12} meses</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Equipo</th>
                  <th className="px-3 py-2 text-right font-medium">Adquisición</th>
                  <th className="px-3 py-2 text-right font-medium">Preventivo</th>
                  <th className="px-3 py-2 text-right font-medium">Correctivo</th>
                  <th className="px-3 py-2 text-right font-medium">Total periodo</th>
                  <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Órdenes cerradas</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {(d?.items ?? []).map((e) => (
                  <tr key={e.id} className={cn(e.retired && 'text-muted-foreground')}>
                    <td className="px-3 py-2"><span className="font-mono text-[11px]">{e.code}</span> <span className="text-muted-foreground">{e.name}</span>{e.retired && ' (baja)'}
                      {e.lineas_sin_costo > 0 && <span className="ml-1 text-[10px] text-amber-700">· {e.lineas_sin_costo} refacción(es) sin costo</span>}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{money(e.acquisition_cost)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{money(e.preventivo_periodo)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{money(e.correctivo_periodo)}</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{money(e.costo_periodo)}</td>
                    <td className="hidden px-3 py-2 text-right font-mono tabular-nums md:table-cell">{e.ordenes_cerradas_periodo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-4 rounded-xl border bg-card">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <div className="flex items-center gap-2"><Coins className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">Equipos con recomendación de reposición</h2></div>
            <span className="text-[10px] text-muted-foreground">Resumen técnico · ver detalle en Finanzas</span>
          </div>
          {pendientes.length === 0 ? (
            <p className="px-4 py-6 text-center text-[11px] text-muted-foreground">Ningún equipo con recomendación de evaluación o reposición.</p>
          ) : (
            <div className="divide-y">
              {pendientes.map((e) => (
                <div key={e.id} className="flex items-center gap-3 px-4 py-2.5">
                  <EquipoIcon tipo={e.type_code} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-medium text-foreground">{e.name}</p>
                    <p className="font-mono text-[10px] text-muted-foreground">{e.code}</p>
                  </div>
                  <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-medium', toneBadge(RECOMENDACION_META[e.recommendation].tone))}>
                    {RECOMENDACION_META[e.recommendation].label}
                  </span>
                  <span className="hidden font-mono text-[11px] tabular-nums text-muted-foreground sm:inline" title="Remanente estimado (operativo)">
                    {e.remanente_estimado ? money(e.remanente_estimado) : '—'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[13px] font-semibold">Depreciación contable, provisiones y reposición</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              La gestión financiera completa de activos vive en Finanzas → Activos y reposición. Equipos no calcula depreciación contable.
            </p>
          </div>
          {irActivos && (
            <Button variant="outline" size="sm" className="shrink-0 gap-1.5" onClick={() => onNavigateModule('finanzas', 'activos')}>
              Ir a Finanzas · Activos y reposición <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>

        <p className="mt-4 text-center text-[11px] text-muted-foreground">
          Importes en MXN calculados en el servidor (numeric).
        </p>
      </div>
    </EstadoConsulta>
  );
};

const FinCard = ({ label, value, tone = 'slate', detalle }) => (
  <div className="rounded-xl border bg-card p-4">
    <span className={cn('flex h-9 w-9 items-center justify-center rounded-lg border', toneBadge(tone))}>
      <Coins className="h-4 w-4" strokeWidth={1.8} />
    </span>
    <p className="mt-3 text-xl font-bold tracking-tight tabular-nums">{value}</p>
    <p className="text-[11px] text-muted-foreground">{label}</p>
    {detalle && <p className="mt-0.5 text-[10px] text-muted-foreground">{detalle}</p>}
  </div>
);

export default Financiero;
