import { Activity, AlertCircle, AlertTriangle, Info, Loader2 } from 'lucide-react';
import { useApiQuery } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { MetricTile, SectionLabel, InfoCard } from './shared';

const money = (v) => Number(v).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SEV_ICON = { critica: { icon: AlertCircle, tone: 'text-red-600' }, advertencia: { icon: AlertTriangle, tone: 'text-amber-600' }, info: { icon: Info, tone: 'text-sky-600' } };

// Resumen ejecutivo de Inteligencia en el panel lateral: lectura de solo consulta de /inteligencia/hoy (la misma que la
// vista Hoy). Cada métrica abre su pestaña. Valores en línea; lo pendiente o restringido se muestra como tal.
const InteligenciaSummary = ({ activeKey, onNav }) => {
  const { data, error, loading } = useApiQuery('/inteligencia/hoy');
  const click = (key) => onNav && onNav(key);
  const kpi = (id) => data?.kpis?.find((k) => k.id === id);
  const valor = (k) => (k?.estado === 'ok' ? k.valor : '—');
  const fpy = data?.resumen?.fpy;
  const cobranza = kpi('hoy.cobranza_dia');
  const transito = kpi('hoy.bultos_transito');
  const alertas = (data?.alertas?.items || []).slice(0, 3);

  if (loading && !data) {
    return <div className="flex flex-1 items-center justify-center gap-2 px-4 py-8 text-[11px] text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Consolidando…</div>;
  }
  if (error && !data) return <div className="px-4 py-4 text-[11px] text-red-700">No se pudo leer el resumen: {describeError(error)}</div>;

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
      <SectionLabel>Resumen ejecutivo</SectionLabel>

      <div className="grid grid-cols-2 gap-2" role="group" aria-label="KPIs ejecutivos">
        <MetricTile value={valor(kpi('hoy.ordenes_ingresadas'))} label="Órdenes ingresadas hoy" tone="blue" active={activeKey === 'hoy'} onClick={() => click('hoy')} />
        <MetricTile value={valor(kpi('hoy.ordenes_entregadas'))} label="Entregadas hoy" tone="emerald" active={activeKey === 'logistica'} onClick={() => click('logistica')} />
        <MetricTile value={valor(kpi('hoy.ot_en_produccion'))} label="OT en producción" tone="violet" active={activeKey === 'produccion'} onClick={() => click('produccion')} />
        <MetricTile value={valor(transito)} label="Bultos en tránsito" tone="slate" active={activeKey === 'logistica'} onClick={() => click('logistica')}
          hint={transito?.estado === 'ok' ? 'En ruta · Logística' : transito?.detalle_estado || 'Sin lectura de Logística'} />
        <MetricTile value={valor(kpi('hoy.alertas_criticas'))} label="Alertas críticas" tone="red" active={activeKey === 'hoy'} onClick={() => click('hoy')} />
        <MetricTile value={fpy?.estado === 'ok' ? `${Number(fpy.valor)}%` : '—'} label="Rendimiento 1.er intento" tone="teal" active={activeKey === 'productividad'}
          onClick={() => click('productividad')} hint={fpy ? `${fpy.periodo}${fpy.estado === 'ok' ? '' : ' · sin primeras inspecciones'}` : undefined} />
      </div>

      <InfoCard icon={Activity} title="Cobranza del día">
        <p className="font-mono text-sm font-semibold text-foreground">
          {cobranza?.estado === 'ok' ? money(cobranza.valor) : cobranza?.estado === 'restringido' ? 'Restringido' : '—'}
        </p>
        <p className="mt-1">{cobranza?.estado === 'restringido' ? 'Requiere permiso de economía.' : 'Pagos recibidos hoy. Cobrado ≠ cargado.'}</p>
      </InfoCard>

      <div>
        <SectionLabel>Alertas ejecutivas</SectionLabel>
        <ul className="mt-2.5 space-y-2">
          {alertas.map((a) => {
            const s = SEV_ICON[a.severidad] || SEV_ICON.info;
            return (
              <li key={a.id} className="flex items-start gap-2 text-[11px] leading-snug">
                <s.icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${s.tone}`} />
                <span className="text-foreground/80">{a.titulo}</span>
              </li>
            );
          })}
          {data?.alertas?.configurada === false && <li className="text-[11px] text-muted-foreground">Reglas de alerta sin configurar.</li>}
          {data?.alertas?.configurada && !alertas.length && <li className="text-[11px] text-muted-foreground">Sin alertas vigentes.</li>}
        </ul>
      </div>

      {data?.corte && (
        <p className="pt-1 text-[10px] text-muted-foreground/70">
          Datos en línea · corte {new Date(data.corte).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
        </p>
      )}
    </div>
  );
};

export default InteligenciaSummary;
