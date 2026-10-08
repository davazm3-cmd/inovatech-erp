import { useEffect } from 'react';
import { Truck, Banknote, AlertCircle, Loader2, RotateCcw } from 'lucide-react';
import { useApiQuery } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { EVENTO_CAMBIO, ETAPAS, ETAPA_ORDER } from '@/components/logistica/constantes';
import { MetricTile, SectionLabel, InfoCard } from './shared';

// Resumen de Logística con datos del servidor (/api/v1/logistica/resumen). Cada métrica abre su vista del módulo.
// Se actualiza al cambiar algo en Logística (evento del módulo) y cada minuto. Lo que el usuario no puede ver
// (efectivo en custodia sin permiso de caja) no se muestra: el servidor lo devuelve vacío. AUD-65: «Cobros en custodia» abre Caja
// solo si la sesión puede abrir esa pestaña.
const LogisticaSummary = ({ activeKey, onNav }) => {
  const { can } = useSession();
  const { data: m, loading, error, reload } = useApiQuery('/logistica/resumen');
  useEffect(() => {
    window.addEventListener(EVENTO_CAMBIO, reload);
    const t = setInterval(reload, 60000);
    return () => { window.removeEventListener(EVENTO_CAMBIO, reload); clearInterval(t); };
  }, [reload]);

  const click = (key) => onNav && onNav(key);
  const v = (x) => (m ? x : '—');

  if (error && !m) {
    return (
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        <SectionLabel>Resumen logístico</SectionLabel>
        <InfoCard icon={AlertCircle} title={error.status === 403 ? 'Sin acceso al resumen logístico' : 'No se pudo cargar el resumen'}>
          <p>{error.status === 403 ? 'Tu perfil no tiene permiso de Logística.' : describeError(error)}</p>
          {error.status !== 403 && (
            <button type="button" onClick={reload} className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-primary">
              <RotateCcw className="h-3 w-3" /> Reintentar
            </button>
          )}
        </InfoCard>
      </div>
    );
  }

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4" data-testid="resumen-logistica">
      <SectionLabel action={loading ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" /> : null}>Resumen logístico</SectionLabel>

      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Métricas de logística">
        <MetricTile value={v(m?.en_transito)} label="En tránsito (envíos en ruta)" tone="blue" active={activeKey === 'mensajero'} onClick={() => click('mensajero')} />
        <MetricTile value={v(m?.por_etapa?.consolidar)} label="Por consolidar" tone="teal" active={activeKey === 'consolidador'} onClick={() => click('consolidador')} />
        <MetricTile value={v(m?.empaque)} label="Empaque pendiente" tone="amber" active={activeKey === 'empaque'} onClick={() => click('empaque')} />
        <MetricTile value={v(m?.almacen)} label="Celdas ocupadas" tone="slate" active={activeKey === 'almacen'} onClick={() => click('almacen')} />
        <MetricTile value={v(m?.despacho)} label="Despacho pendiente" tone="violet" active={activeKey === 'despacho'} onClick={() => click('despacho')} />
        <MetricTile value={v(m?.recepcion)} label="Recepciones pendientes" tone="orange" active={activeKey === 'recepcion'} onClick={() => click('recepcion')}
          hint={m ? `${m.recolecciones_pendientes} recolecciones y ${m.acuses_abiertos} acuses abiertos` : undefined} />
        {m?.caja !== null && m?.caja !== undefined && puedeAbrir('logistica', 'caja', can) && (
          <MetricTile value={m.caja} label="Cobros en custodia" tone="emerald" active={activeKey === 'caja'} onClick={() => click('caja')} />
        )}
        <MetricTile value={v(m?.alertas)} label="Alertas críticas" tone="red" active={activeKey === 'alertas'} onClick={() => click('alertas')} />
      </div>

      <div>
        <SectionLabel>Trabajo por etapa</SectionLabel>
        <ul className="mt-2.5 space-y-1.5">
          {ETAPA_ORDER.map((etapa) => (
            <li key={etapa} className="flex items-center justify-between text-[11px]">
              <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => click(ETAPAS[etapa].tab ?? 'centro')}>{ETAPAS[etapa].label}</button>
              <span className="font-mono font-semibold">{m ? m.por_etapa?.[etapa] ?? 0 : '—'}</span>
            </li>
          ))}
        </ul>
      </div>

      <InfoCard icon={Banknote} title="Custodia en caja">
        <p className="font-mono">Cobro en custodia ≠ conciliación financiera.</p>
        {m?.efectivo_en_custodia !== null && m?.efectivo_en_custodia !== undefined && (
          <p className="mt-1">En custodia de mensajeros: <span className="font-mono font-semibold">{formatCurrency(Number(m.efectivo_en_custodia), { currency: 'MXN', locale: 'es-MX' })}</span></p>
        )}
      </InfoCard>

      <InfoCard icon={Truck} title="Listos para despacho">
        <p>Solo salen envíos con liberación técnica de Calidad, bultos sellados y ubicados y ventana confirmada.</p>
        {m?.por_vincular > 0 && <p className="mt-1 text-amber-700">{m.por_vincular} recolección(es) recibida(s) sin orden vinculada.</p>}
      </InfoCard>

      <p className="pt-1 text-[10px] text-muted-foreground/60">Datos del laboratorio{m?.today ? ` · ${m.today}` : ''}</p>
    </div>
  );
};

export default LogisticaSummary;
