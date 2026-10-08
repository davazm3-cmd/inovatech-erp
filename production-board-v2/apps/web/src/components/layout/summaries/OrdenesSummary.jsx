import { CalendarDays, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatCurrency } from '@/lib/format';
import { ESTADOS_GENERALES, ESTADO_GENERAL_ORDER } from '@/lib/orderConfig';
import { MetricTile, SectionLabel, InfoCard, todayLabel } from './shared';

// Resumen de Órdenes de trabajo — navegación rápida sobre el listado administrativo por estado general, con las
// órdenes reales del servidor. El saldo solo aparece con permiso de economía.
const OrdenesSummary = ({ orders, summaryFilter = 'all', onSummaryFilter }) => {
  const total = orders.length;
  const counts = ESTADO_GENERAL_ORDER.reduce((acc, k) => {
    acc[k] = orders.filter((o) => o.estadoGeneral === k).length;
    return acc;
  }, {});
  const economia = orders.some((o) => o.economiaVisible);
  const saldo = orders.reduce((a, o) => a + (o.saldo || 0), 0);
  // AUD-87 (David, 2026-10-08): lo por decidir (orden cancelada antes de producción con saldo sin decidir) tiene su propio estado,
  // 'por-decidir', y no cuenta como vencida; sigue en el saldo por cobrar.
  const vencido = orders.filter((o) => o.estadoAdmin === 'vencido').length;

  const handle = (key) => {
    if (!onSummaryFilter) return;
    onSummaryFilter(summaryFilter === key && key !== 'all' ? 'all' : key);
  };

  return (
    <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
      <div>
        <SectionLabel>Resumen general</SectionLabel>
        <div className="mt-3 grid grid-cols-2 gap-2" role="group" aria-label="Filtros por estado general">
          <MetricTile value={total} label="Órdenes totales" tone="neutral" active={summaryFilter === 'all'} onClick={() => handle('all')} />
          <MetricTile value={counts['en-revision'] || 0} label="En revisión" tone="revision" active={summaryFilter === 'en-revision'} onClick={() => handle('en-revision')} />
          <MetricTile value={counts.aprobada || 0} label="Aprobadas" tone="aprobada" active={summaryFilter === 'aprobada'} onClick={() => handle('aprobada')} />
          <MetricTile value={counts['en-proceso'] || 0} label="En proceso" tone="proceso" active={summaryFilter === 'en-proceso'} onClick={() => handle('en-proceso')} />
          <MetricTile value={counts.terminada || 0} label="Terminadas" tone="terminada" active={summaryFilter === 'terminada'} onClick={() => handle('terminada')} />
          <MetricTile value={counts.entregada || 0} label="Entregadas" tone="entregada" active={summaryFilter === 'historial'} onClick={() => handle('historial')} />
        </div>
      </div>

      {economia && (
        <div className="space-y-2.5">
          <InfoCard icon={Wallet} title="Saldo por cobrar (órdenes listadas)">
            <p className="font-mono text-sm font-semibold text-amber-700">{formatCurrency(saldo)}</p>
            <p className="mt-1 text-[10px] text-muted-foreground/80" data-testid="ordenes-summary-vencidas">
              {vencido > 0 ? `${vencido} ${vencido === 1 ? 'orden vencida' : 'órdenes vencidas'}` : 'Sin saldos vencidos'}
            </p>
            <p className="mt-1 text-[10px] text-muted-foreground/60">Cuentas por cobrar · no es conciliación contable</p>
          </InfoCard>
        </div>
      )}

      <div>
        <SectionLabel>Distribución por estado</SectionLabel>
        <ul className="mt-3 space-y-2">
          {ESTADO_GENERAL_ORDER.map((k) => {
            const eg = ESTADOS_GENERALES[k];
            const c = counts[k] || 0;
            const pct = total > 0 ? Math.round((c / total) * 100) : 0;
            return (
              <li key={k}>
                <button
                  type="button"
                  onClick={() => handle(k)}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-muted',
                    summaryFilter === k && 'bg-muted',
                  )}
                >
                  <span className={cn('h-2 w-2 shrink-0 rounded-full', eg.dot)} />
                  <span className="flex-1 truncate text-[11px] text-muted-foreground">{eg.label}</span>
                  <span className="font-mono text-[11px] font-semibold">{c}</span>
                  <span className="w-8 text-right font-mono text-[10px] text-muted-foreground/70">{pct}%</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <InfoCard icon={CalendarDays} title="Hoy">
        <p className="capitalize">{todayLabel()}</p>
        <p className="mt-1 text-[10px] text-muted-foreground/70">Incluye entregadas de los últimos 60 días</p>
      </InfoCard>
    </div>
  );
};

export default OrdenesSummary;
