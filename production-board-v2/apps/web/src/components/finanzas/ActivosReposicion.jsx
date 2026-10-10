import { useMemo } from 'react';
import { Building2, ArrowRight, Settings2, CalendarClock, TrendingDown, Wrench, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { useEntorno } from '@/lib/session';
import { money, ApiEstado, EmptyState, DotBadge, ConfigPendienteState, useAlCambiarFinanzas } from './shared';
import { aCentavos, deCentavos, sumaCentavos } from './dinero';

// Activos y reposición (fase 2). Los equipos, su costo, fechas, vida útil y baja son de Equipos (no se copian). Finanzas
// calcula la depreciación con su configuración (finanzas.depreciacion: método, valor residual y fecha base; decisión
// pendiente del laboratorio, FIN-09; solo la semilla de desarrollo trae valores de EJEMPLO) y muestra la recomendación de
// reposición de Equipos (umbrales de equipos.vida_util) junto con el costo de mantenimiento registrado. Ninguna cifra se
// supone: sin dato, «—».
const METODO = { linea_recta: 'Línea recta', saldos_decrecientes: 'Saldos decrecientes' };
const RECOMENDACION = {
  reponer: { label: 'Reponer', tone: 'red' },
  evaluar: { label: 'Evaluar reposición', tone: 'amber' },
  continuar: { label: 'Continuar', tone: 'emerald' },
};
const ESTADO_CALCULO = {
  en_uso: { label: 'En depreciación', tone: 'sky' },
  depreciado: { label: 'Totalmente depreciado', tone: 'violet' },
  retirado: { label: 'Dado de baja', tone: 'slate' },
  sin_costo: { label: 'Sin costo de adquisición', tone: 'amber' },
  sin_fecha: { label: 'Sin fecha de compra/instalación', tone: 'amber' },
  sin_vida_util: { label: 'Sin vida útil', tone: 'amber' },
};
const Meta = ({ meta }) => (meta ? <DotBadge tone={meta.tone}>{meta.label}</DotBadge> : <span className="text-[11px] text-muted-foreground">—</span>);
const mesesTexto = (m) => (m === null || m === undefined ? '—' : `${Math.floor(m / 12)} a ${m % 12} m`);

// Configuración de depreciación vigente. El recuadro solo existe cuando hay configuración guardada: en una instalación real,
// la del laboratorio. Por eso «los valores de la semilla son de EJEMPLO» solo se dice en desarrollo (R11 de la revisión de la
// etapa 3, mismo criterio que EjemploNote); que método, residual y fecha base son decisión pendiente (FIN-09) vale siempre.
export function NotaDepreciacion({ configuracion, vidaUtilDefault, onConfigurar }) {
  const entorno = useEntorno();
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2" data-testid="nota-depreciacion">
      <Info className="h-3.5 w-3.5 text-amber-700" />
      <p className="min-w-0 flex-1 text-[11px] text-amber-900">
        Depreciación con la configuración vigente: <span className="font-semibold">{METODO[configuracion.metodo]}</span>
        {configuracion.metodo === 'saldos_decrecientes' ? ` (factor ${configuracion.factor_saldos_decrecientes})` : ''}, valor residual {configuracion.valor_residual_pct}% y
        fecha base de {configuracion.fecha_base === 'compra' ? 'compra' : 'instalación'}. Método, residual y fecha base son decisión pendiente del laboratorio
        {entorno === 'desarrollo' && ': los valores de la semilla son de EJEMPLO'}. Vida útil del equipo o, si falta, la de Equipos ({vidaUtilDefault ?? '—'} años).
        No es depreciación fiscal.
      </p>
      <Button variant="outline" size="sm" className="h-7 gap-1.5 bg-card text-[11px]" onClick={onConfigurar}><Settings2 className="h-3.5 w-3.5" /> Configurar</Button>
    </div>
  );
}

const ActivosReposicion = ({ onConfigurar, onNavigateModule, canNavigate }) => {
  const activos = useApiQuery('/finanzas/activos');
  const vida = useApiQuery('/equipos/vida-util');
  const financiero = useApiQuery('/equipos/financiero');
  useAlCambiarFinanzas(activos.reload);
  return (
    <ApiEstado query={activos} loadingLabel="Calculando depreciación de activos…" restrictedTitle="Activos restringidos"
      restrictedDescription="Los activos se leen de Equipos y muestran importes: requieren permiso de Finanzas (lectura o activos) y de lectura de Equipos.">
      {(a) => (a.configuracion_pendiente?.length ? (
        <ConfigPendienteState ambito="finanzas.depreciacion" onConfigurar={onConfigurar} />
      ) : (
        <Contenido a={a} vida={vida.data} financiero={financiero.data} onConfigurar={onConfigurar} onNavigateModule={onNavigateModule} canNavigate={canNavigate} />
      ))}
    </ApiEstado>
  );
};

function Contenido({ a, vida, financiero, onConfigurar, onNavigateModule, canNavigate }) {
  const recomendacion = useMemo(() => new Map((vida?.items || []).map((x) => [x.id, x])), [vida]);
  const mant = useMemo(() => new Map((financiero?.items || []).map((x) => [x.id, x])), [financiero]);
  const items = a.items.map((i) => ({ ...i, vida: recomendacion.get(i.id) || null, mant: mant.get(i.id) || null }));
  // Plan de reposición: lo que Equipos recomienda reponer o evaluar, más lo que termina su vida útil en 24 meses.
  const limite = new Date(`${a.hoy}T12:00:00Z`);
  limite.setUTCMonth(limite.getUTCMonth() + 24);
  const corte = limite.toISOString().slice(0, 10);
  const plan = items.filter((i) => !i.retirado && (['reponer', 'evaluar'].includes(i.vida?.recommendation) || (i.fin_vida && i.fin_vida <= corte)))
    .sort((x, y) => (x.vida?.recommendation === 'reponer' ? 0 : 1) - (y.vida?.recommendation === 'reponer' ? 0 : 1) || String(x.fin_vida).localeCompare(String(y.fin_vida)));
  const reponer = items.filter((i) => !i.retirado && i.vida?.recommendation === 'reponer').length;
  const evaluar = items.filter((i) => !i.retirado && i.vida?.recommendation === 'evaluar').length;
  const referenciaPlan = deCentavos(sumaCentavos(plan.map((i) => i.acquisition_cost)));
  const t = a.totales;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6" data-testid="fin-activos">
      <NotaDepreciacion configuracion={a.configuracion} vidaUtilDefault={a.vida_util_default_anios} onConfigurar={onConfigurar} />

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          ['Costo histórico (parque activo)', money(t.costo), `${t.calculados} de ${t.equipos} equipo(s) con cálculo`, ''],
          ['Depreciación acumulada', money(t.depreciacion_acumulada), `${t.depreciados} totalmente depreciado(s)`, 'text-orange-700'],
          ['Valor en libros', money(t.valor_libros), t.sin_datos ? `${t.sin_datos} equipo(s) sin datos suficientes` : 'Costo − depreciación acumulada', 'text-blue-700'],
          ['Depreciación del mes', money(t.depreciacion_mes), `Ejercicio: ${money(t.depreciacion_ejercicio)}`, ''],
          ['Reposición sugerida (Equipos)', `${reponer} · ${evaluar}`, 'reponer · evaluar', reponer ? 'text-red-700' : ''],
        ].map(([label, value, sub, tone]) => (
          <div key={label} className="rounded-xl border bg-card p-4">
            <p className="text-[11px] text-muted-foreground">{label}</p>
            <p className={cn('mt-1 font-mono text-xl font-bold tabular-nums', tone)}>{value}</p>
            <p className="text-[11px] text-muted-foreground">{sub}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-2.5">
          <CalendarClock className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Plan de reposición</h2>
          <span className="text-[11px] text-muted-foreground">Recomendación de Equipos (umbrales de vida útil y desgaste) y fin de vida en los próximos 24 meses</span>
          {canNavigate?.('equipos', 'vidautil') && (
            <Button variant="outline" size="sm" className="ms-auto h-7 gap-1.5 bg-card text-[11px]" onClick={() => onNavigateModule?.('equipos', 'vidautil')}>
              Vida útil en Equipos <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
        {!vida && <p className="px-4 py-3 text-[11px] text-muted-foreground">Consultando la recomendación de Equipos…</p>}
        {vida?.configuracion_pendiente && <p className="px-4 py-2 text-[11px] text-amber-700">Equipos no tiene configurada la vida útil (equipos.vida_util): sin recomendación de reposición.</p>}
        {plan.length === 0 ? <EmptyState icon={Building2} title="Sin reposiciones sugeridas" description="Ningún equipo activo supera los umbrales de Equipos ni termina su vida útil en los próximos 24 meses." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]" data-testid="activos-plan">
              <thead className="bg-muted/20 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Equipo</th>
                  <th className="px-3 py-2 text-left font-medium">Recomendación (Equipos)</th>
                  <th className="px-3 py-2 text-left font-medium">Fin de vida</th>
                  <th className="px-3 py-2 text-right font-medium">Valor en libros</th>
                  <th className="px-3 py-2 text-right font-medium">Mantenimiento 12 m</th>
                  <th className="px-3 py-2 text-right font-medium">Costo histórico (referencia)</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {plan.map((i) => (
                  <tr key={i.id} data-testid={`activos-plan-${i.code}`}>
                    <td className="px-3 py-2 font-medium">{i.name}<span className="block font-mono text-[10px] font-normal text-muted-foreground">{i.code}</span></td>
                    <td className="px-3 py-2"><Meta meta={RECOMENDACION[i.vida?.recommendation]} />{i.vida?.motivos?.length > 0 && <span className="mt-0.5 block max-w-xs text-[10px] text-muted-foreground">{i.vida.motivos.join(' ')}</span>}</td>
                    <td className="px-3 py-2 text-[11px]">{i.fin_vida || '—'}{i.meses_restantes !== null && <span className="block text-[10px] text-muted-foreground">restan {mesesTexto(i.meses_restantes)}</span>}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{money(i.valor_libros)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{i.mant ? money(i.mant.costo_periodo) : '—'}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{money(i.acquisition_cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t px-4 py-2 text-[10px] text-muted-foreground">
              Referencia de reposición a costo histórico: {money(referenciaPlan)}. El precio de reposición actual no existe en el sistema (pendiente del negocio); no se estima.
              {financiero?.estimacion_activa ? ` Reserva mensual estimada por Equipos para el parque activo: ${money(financiero.totales.reserva_mensual_estimada)}.` : ''}
            </p>
          </div>
        )}
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-2.5">
          <TrendingDown className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Depreciación por equipo</h2>
          {canNavigate?.('equipos', 'financiero') && (
            <Button variant="ghost" size="sm" className="ms-auto h-7 gap-1.5 text-[11px] text-primary" onClick={() => onNavigateModule?.('equipos', 'financiero')}>
              <Wrench className="h-3.5 w-3.5" /> Costos de mantenimiento en Equipos
            </Button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]" data-testid="activos-tabla">
            <thead className="bg-muted/20 text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Equipo</th>
                <th className="px-3 py-2 text-right font-medium">Costo</th>
                <th className="px-3 py-2 text-left font-medium">Base · vida</th>
                <th className="px-3 py-2 text-right font-medium">Transcurrido</th>
                <th className="px-3 py-2 text-right font-medium">Dep. del mes</th>
                <th className="px-3 py-2 text-right font-medium">Acumulada</th>
                <th className="px-3 py-2 text-right font-medium">Valor en libros</th>
                <th className="px-3 py-2 text-left font-medium">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((i) => (
                <tr key={i.id} className={cn(i.retirado && 'bg-muted/20 text-muted-foreground')} data-testid={`activo-${i.code}`}>
                  <td className="px-3 py-2 font-medium">{i.name}<span className="block font-mono text-[10px] font-normal text-muted-foreground">{i.code}{i.type_code ? ` · ${i.type_code}` : ''}</span></td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{money(i.acquisition_cost)}<span className="block text-[10px] text-muted-foreground">residual {money(i.valor_residual)}</span></td>
                  <td className="px-3 py-2 text-[11px]">{i.fecha_base || '—'}{i.fecha_base_origen && <span className="text-muted-foreground"> ({i.fecha_base_origen})</span>}<span className="block text-[10px] text-muted-foreground">{i.vida_anios ? `${i.vida_anios} años (${i.vida_origen === 'equipo' ? 'del equipo' : 'configuración de Equipos'})` : 'sin vida útil'}</span></td>
                  <td className="px-3 py-2 text-right text-[11px] tabular-nums">{mesesTexto(i.meses_transcurridos)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{money(i.depreciacion_mes)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{money(i.depreciacion_acumulada)}
                    {i.pct_depreciado !== null && (
                      <span className="mt-1 block h-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-orange-500/70" style={{ width: `${Math.min(100, Number(i.pct_depreciado))}%` }} /></span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{money(i.valor_libros)}</td>
                  <td className="px-3 py-2"><Meta meta={ESTADO_CALCULO[i.estado_calculo]} />{i.retirado && i.retirement_reason && <span className="block text-[10px]">{i.retirement_reason}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t px-4 py-2 text-[10px] text-muted-foreground">
          Meses completos desde la fecha base hasta hoy ({a.hoy}) o hasta la baja. Equipos dados de baja: su cálculo se congela en la fecha de baja y no suman al parque activo
          (valor en libros al darse de baja: {money(t.valor_libros_retirados)}). Sin costo, fecha o vida útil el equipo se muestra sin cálculo.
          {aCentavos(t.depreciacion_ejercicio) > 0 ? ` Depreciación del ejercicio ${a.hoy.slice(0, 4)}: ${money(t.depreciacion_ejercicio)}.` : ''}
        </p>
      </div>
    </div>
  );
}

export default ActivosReposicion;
