import { useEffect } from 'react';
import { AlertTriangle, Wallet, Activity, X, TrendingUp, Loader2, Lock, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { MetricTile, SectionLabel, LoadBar, InfoCard } from './shared';

const ESTADOS = [['activo', 'Activo'], ['inactivo', 'Inactivo'], ['prospecto', 'Prospecto'], ['suspendido', 'Suspendido']];
const ALERT_STYLE = {
  critica: { icon: AlertTriangle, cls: 'text-red-600' },
  advertencia: { icon: AlertTriangle, cls: 'text-amber-600' },
  info: { icon: Activity, cls: 'text-blue-600' },
};
const dinero = (v) => Number(v).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
// Evento que emite el módulo Dentistas tras un cambio confirmado por el servidor (alta, edición, notas…).
export const EVENTO_CAMBIO = 'dentistas:cambio';

// Resumen contextual de Dentistas (barra lateral izquierda). Cifras del servidor (GET /api/v1/dentistas/resumen); cada
// métrica es navegación rápida hacia una pestaña del módulo. Los importes solo aparecen con permiso de economía.
const DentistasSummary = ({ activeKey, onNav }) => {
  const q = useApiQuery('/dentistas/resumen');
  const reload = q.reload;
  useEffect(() => {
    const on = () => reload();
    window.addEventListener(EVENTO_CAMBIO, on);
    return () => window.removeEventListener(EVENTO_CAMBIO, on);
  }, [reload]);
  const click = (key) => onNav && onNav(key);
  const m = q.data;

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
      <div className="flex items-center justify-between">
        <SectionLabel>Resumen de dentistas</SectionLabel>
        {activeKey && (
          <button type="button" onClick={() => click(null)}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            <X className="h-3 w-3" /> Limpiar
          </button>
        )}
      </div>

      {!m ? (
        q.error ? (
          q.error.status === 403 ? (
            <p className="flex items-start gap-2 text-[11px] text-muted-foreground"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Sin permiso para ver el resumen de dentistas.</p>
          ) : (
            <div className="space-y-2 text-[11px] text-muted-foreground">
              <p className="flex items-start gap-2 text-red-600"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {describeError(q.error)}</p>
              <button type="button" onClick={reload} className="inline-flex items-center gap-1 text-primary hover:underline"><RefreshCw className="h-3 w-3" /> Reintentar</button>
            </div>
          )
        ) : (
          <p className="flex items-center gap-2 text-[11px] text-muted-foreground" role="status"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando resumen…</p>
        )
      ) : (
        <>
          <p className="-mt-3 text-[11px] text-muted-foreground/80">Cifras al {m.today}</p>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Métricas de dentistas">
            <MetricTile value={m.clinicas.total} label="Clínicas registradas" tone="blue" active={activeKey === 'clinicas'} onClick={() => click('clinicas')} />
            <MetricTile value={m.doctores.total} label="Doctores registrados" tone="violet" active={activeKey === 'doctores'} onClick={() => click('doctores')} />
            <MetricTile value={m.clinicas.por_estado.activo.n} label="Clínicas activas" tone="emerald" active={activeKey === 'clinicas'} onClick={() => click('clinicas')} />
            <MetricTile value={m.clinicas.por_estado.prospecto.n} label="Prospectos" tone="teal" active={activeKey === 'clinicas'} onClick={() => click('clinicas')} />
            <MetricTile value={m.clinicas.por_estado.suspendido.n} label="Suspendidas" tone="red" active={activeKey === 'clinicas'} onClick={() => click('clinicas')} />
            <MetricTile value={m.ordenes.activas} label="Órdenes activas" tone="amber" active={activeKey === 'historial'} onClick={() => click('historial')} />
            <MetricTile value={m.doctores.en_riesgo} label="Doctores en riesgo" tone="red" active={activeKey === 'doctores'} onClick={() => click('doctores')} />
            <MetricTile value={m.conteos.alertas_abiertas} label="Alertas activas" tone="orange" active={activeKey === 'notas'} onClick={() => click('notas')} />
          </div>

          <div>
            <SectionLabel>Clínicas por estado</SectionLabel>
            <div className="mt-3 space-y-2">
              {ESTADOS.map(([k, label]) => (
                <LoadBar key={k} label={label} count={m.clinicas.por_estado[k].n} max={Math.max(...ESTADOS.map(([e]) => m.clinicas.por_estado[e].n), 1)} bar="bg-primary" />
              ))}
            </div>
          </div>

          {m.economia.visible && (
            <>
              <InfoCard icon={TrendingUp} title="Facturación del año">
                <p className="font-mono text-[11px]">{dinero(m.economia.facturado_anio)}</p>
                {/* AUD-25 y AUD-37: cargos y notas de crédito del año, cada uno en su fecha; las canceladas del año, aparte: las de antes de
                    producción fuera del facturado y las de en producción dentro, por su neto. */}
                <p className="mt-0.5">Cargos menos notas de crédito, cada uno en su fecha · fuera: {m.economia.canceladas_anio.ordenes} cancelada(s) antes de producción, {dinero(m.economia.canceladas_anio.importe)} · dentro: {m.economia.canceladas_en_produccion_anio.ordenes} cancelada(s) en producción, {dinero(m.economia.canceladas_en_produccion_anio.neto)} neto · {m.doctores.en_clinicas_activas} doctores en clínicas activas</p>
              </InfoCard>
              <InfoCard icon={Wallet} title="Saldo por cobrar">
                <p className="font-mono text-[11px]">{dinero(m.economia.saldo)}</p>
                <p className={cn('mt-0.5', Number(m.economia.vencido) > 0 && 'text-red-600')}>Vencido {dinero(m.economia.vencido)} · detalle en Finanzas</p>
                {/* AUD-73: lo por decidir (orden cancelada antes de producción con saldo) no es vencido: su parte vencida va aparte, como en Finanzas. */}
                {m.economia.vencido_por_decidir?.cargos > 0 && (
                  <p className="mt-0.5 text-amber-800" data-testid="dentistas-summary-por-decidir">
                    Aparte, {m.economia.vencido_por_decidir.etiqueta.toLowerCase()}: {dinero(m.economia.vencido_por_decidir.monto)} vencido
                  </p>
                )}
              </InfoCard>
            </>
          )}

          <div>
            <SectionLabel>Alertas y pendientes</SectionLabel>
            <ul className="mt-2.5 space-y-2">
              {[...m.riesgo.doctores, ...m.riesgo.clientes].flatMap((e) => e.alertas.map((a) => ({ ...a, entidad: e.nombre }))).slice(0, 4).map((a) => {
                const s = ALERT_STYLE[a.severidad] || ALERT_STYLE.info;
                const Icon = s.icon;
                return (
                  <li key={a.id} className="flex items-start gap-2 text-[11px] leading-snug">
                    <Icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', s.cls)} />
                    <span className="text-foreground/80"><span className="font-medium">{a.entidad}:</span> {a.texto}</span>
                  </li>
                );
              })}
              {m.conteos.alertas_abiertas === 0 && (
                <li className="flex items-start gap-2 text-[11px] text-muted-foreground"><Activity className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Sin alertas activas</li>
              )}
            </ul>
          </div>
          <p className="pt-1 text-[10px] text-muted-foreground/60">Datos del servidor</p>
        </>
      )}
    </div>
  );
};

export default DentistasSummary;
