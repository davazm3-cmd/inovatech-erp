import { useEffect } from 'react';
import {
  Wrench,
  AlertTriangle,
  AlertCircle,
  Info,
  X,
  Clock,
  CalendarClock,
  ShieldAlert,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { MetricTile, SectionLabel, LoadBar, InfoCard, todayLabel } from './shared';

const ALERT_STYLE = {
  alta: { icon: AlertCircle, cls: 'text-red-600' },
  media: { icon: AlertTriangle, cls: 'text-amber-600' },
  baja: { icon: Info, cls: 'text-blue-600' },
};

// Evento que emite el módulo Equipos tras cada comando o «Actualizar» (components/equipos/datos.jsx).
export const EQUIPOS_ACTUALIZADOS = 'equipos:actualizados';

// Resumen contextual de Equipos y Mantenimiento — barra lateral izquierda global.
// Datos reales de GET /api/v1/equipos/resumen (estado derivado, alertas calculadas, uso registrado); cada métrica es
// navegación rápida hacia la vista correspondiente del módulo. Sin permiso de Equipos el panel no muestra cifras.
const EquiposSummary = ({ activeKey, onNav }) => {
  const { data: m, error, loading, reload } = useApiQuery('/equipos/resumen');
  useEffect(() => {
    window.addEventListener(EQUIPOS_ACTUALIZADOS, reload);
    return () => window.removeEventListener(EQUIPOS_ACTUALIZADOS, reload);
  }, [reload]);
  const click = (key) => onNav && onNav(key);

  const encabezado = (
    <>
      <div className="flex items-center justify-between">
        <SectionLabel>Resumen de equipos</SectionLabel>
        {activeKey && (
          <button
            type="button"
            onClick={() => click(null)}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-3 w-3" /> Limpiar
          </button>
        )}
      </div>
      <p className="-mt-3 text-[11px] capitalize text-muted-foreground/80">{todayLabel()}</p>
    </>
  );

  if (!m) {
    return (
      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {encabezado}
        {error ? (
          error.status === 403 ? (
            <p className="text-[11px] text-muted-foreground">Sin permiso para consultar el resumen de equipos.</p>
          ) : (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-[11px] text-red-700">
              <p>No se pudo cargar el resumen: {describeError(error)}</p>
              <button type="button" onClick={reload} className="mt-1.5 inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline">
                <RefreshCw className="h-3 w-3" /> Reintentar
              </button>
            </div>
          )
        ) : (
          <p className="flex items-center gap-2 text-[11px] text-muted-foreground" role="status"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando resumen…</p>
        )}
      </div>
    );
  }

  const usoPorTipo = (m.por_tipo ?? []).map((t) => ({ ...t, horas: Math.round(Number(t.horas_30d)) }));
  const maxUso = Math.max(...usoPorTipo.map((t) => t.horas), 1);
  const proximo = m.proximo_mantenimiento;

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
      {encabezado}

      <div className={cn('grid grid-cols-2 gap-2', loading && 'opacity-70')} role="group" aria-label="Métricas de equipos">
        <MetricTile value={m.registrados + m.retirados} label="Equipos registrados" tone="blue" active={activeKey === 'catalogo'} onClick={() => click('catalogo')}
          hint={`${m.registrados} en servicio · ${m.retirados} dados de baja`} />
        <MetricTile value={m.disponibles} label="Disponibles" tone="emerald" active={activeKey === 'catalogo'} onClick={() => click('catalogo')} />
        <MetricTile value={m.en_mantenimiento} label="En mantenimiento" tone="amber" active={activeKey === 'mantenimiento'} onClick={() => click('mantenimiento')} />
        <MetricTile value={m.con_falla} label="Con falla" tone="red" active={activeKey === 'alertas'} onClick={() => click('alertas')} />
        <MetricTile value={m.bloqueados} label="Bloqueados (prod.)" tone="orange" active={activeKey === 'bloqueos'} onClick={() => click('bloqueos')} />
        <MetricTile value={m.configuracion_pendiente ? '—' : m.mttos_proximos} label="Mttos. próximos" tone="teal" active={activeKey === 'mantenimiento'} onClick={() => click('mantenimiento')}
          hint={m.configuracion_pendiente ? 'Configuración de recordatorios pendiente' : undefined} />
        <MetricTile value={m.mttos_vencidos} label="Mttos. vencidos" tone="red" active={activeKey === 'mantenimiento'} onClick={() => click('mantenimiento')} />
        <MetricTile value={m.alertas_criticas} label="Alertas críticas" tone="red" active={activeKey === 'alertas'} onClick={() => click('alertas')} />
      </div>

      <div>
        <SectionLabel>Uso por tipo de equipo</SectionLabel>
        <div className="mt-3 space-y-2">
          {usoPorTipo.length === 0 && <p className="text-[11px] text-muted-foreground">Sin equipos en servicio.</p>}
          {usoPorTipo.map((t) => (
            <LoadBar key={t.type_code} label={t.type_label} count={t.horas} max={maxUso} bar="bg-primary" />
          ))}
        </div>
        <p className="mt-2 text-[10px] text-muted-foreground/70">Horas registradas en los últimos 30 días (registro de uso)</p>
      </div>

      <InfoCard icon={proximo?.vencido ? CalendarClock : Wrench} title="Próximo mantenimiento importante">
        {proximo ? (
          <>
            <p className="text-foreground/85">{proximo.name}</p>
            <p className="text-[10px]">{proximo.plan_name}</p>
            <p className={cn('mt-0.5 font-mono', proximo.vencido ? 'text-red-600' : 'text-muted-foreground')}>
              {proximo.next_due_on}
              {proximo.vencido && ' · vencido'}
            </p>
          </>
        ) : (
          <p>Sin servicios programados.</p>
        )}
      </InfoCard>

      <InfoCard icon={Clock} title="Disponibilidad operativa">
        <p className="font-mono text-[11px]">
          {m.disponibilidad.disponibles} de {m.disponibilidad.operativos} equipos disponibles
        </p>
        {m.ordenes_abiertas > 0 && <p className="mt-0.5">{m.ordenes_abiertas} orden(es) de mantenimiento abiertas</p>}
      </InfoCard>

      <div>
        <SectionLabel>Alertas activas</SectionLabel>
        <ul className="mt-2.5 space-y-2">
          {(m.alertas_recientes ?? []).map((a) => {
            const s = ALERT_STYLE[a.level] ?? ALERT_STYLE.baja;
            const Icon = s.icon;
            return (
              <li key={a.key} className="flex items-start gap-2 text-[11px] leading-snug">
                <Icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', s.cls)} />
                <span className="text-foreground/80"><span className="font-mono text-[10px] text-muted-foreground">{a.equipment_code}</span> {a.text}</span>
              </li>
            );
          })}
          {(m.alertas_recientes ?? []).length === 0 && (
            <li className="flex items-start gap-2 text-[11px] text-muted-foreground">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Sin alertas activas
            </li>
          )}
          {m.alertas_total > (m.alertas_recientes ?? []).length && (
            <li>
              <button type="button" onClick={() => click('alertas')} className="text-[11px] font-medium text-primary underline-offset-2 hover:underline">
                Ver las {m.alertas_total} alertas
              </button>
            </li>
          )}
        </ul>
      </div>

      <p className="pt-1 text-[10px] text-muted-foreground/60">Datos del laboratorio · entorno local sintético · fecha {m.today}</p>
    </div>
  );
};

export default EquiposSummary;
