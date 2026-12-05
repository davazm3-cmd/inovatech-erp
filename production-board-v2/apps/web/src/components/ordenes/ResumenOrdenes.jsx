import { useState } from 'react';
import { BarChart3, ChevronDown, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { formatCurrency } from '@/lib/format';
import { ESTADOS_GENERALES, ESTADO_GENERAL_ORDER } from '@/lib/orderConfig';
import { todayLabel } from '@/components/layout/summaries/shared';
import ActualizadoHace from '@/components/layout/ActualizadoHace';

// Rediseño de Órdenes (maqueta v2 aprobada por David, 2026-11-27): el resumen que antes ocupaba el panel lateral se abre desde el
// botón «Resumen», junto a los filtros. Mismos datos que el panel (summary del servidor); cada conteo filtra la lista por su estado.
const TARJETAS = [
  { key: 'all', label: 'Órdenes totales', conteo: (c) => c.all ?? 0 },
  { key: 'en-revision', label: 'En revisión', conteo: (c) => c['en-revision'] || 0 },
  { key: 'aprobada', label: 'Aprobadas', conteo: (c) => c.aprobada || 0 },
  { key: 'en-proceso', label: 'En proceso', conteo: (c) => c['en-proceso'] || 0 },
  { key: 'terminada', label: 'Terminadas', conteo: (c) => c.terminada || 0 },
  { key: 'historial', label: 'Entregadas', conteo: (c) => c.entregada || 0 },
];

export default function ResumenOrdenes({ summary, calculadoEn, estadoActivo, onElegir }) {
  const [abierto, setAbierto] = useState(false);
  const counts = summary?.counts ?? {};
  const total = counts.all ?? 0;
  const economia = summary?.economy_visible ?? false;
  const vencido = summary?.vencido ?? 0;

  const elegir = (key) => {
    onElegir?.(key);
    setAbierto(false);
  };

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" data-testid="abrir-resumen-ordenes"
          className={cn('h-9 shrink-0 gap-1.5 bg-card text-[13px] font-semibold', abierto && 'border-primary/50 bg-primary/5 text-primary')}>
          <BarChart3 className="h-4 w-4" aria-hidden="true" />
          Resumen
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', abierto && 'rotate-180')} aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Resumen de órdenes" className="w-[min(54rem,calc(100vw-2rem))] space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-[15px] font-semibold">Resumen de órdenes</p>
            <p className="text-xs text-muted-foreground">
              <span className="capitalize">{todayLabel()}</span> · incluye entregadas de los últimos 60 días
              {calculadoEn && <> · <ActualizadoHace iso={calculadoEn} className="inline" /></>}
            </p>
          </div>
          <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar resumen"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6" role="group" aria-label="Filtros por estado general">
          {TARJETAS.map((t) => (
            <button key={t.key} type="button" onClick={() => elegir(t.key)} aria-pressed={estadoActivo === t.key}
              className={cn('flex flex-col items-start gap-2 rounded-xl border p-3.5 text-left transition-colors hover:border-primary/50 hover:bg-primary/5',
                estadoActivo === t.key ? 'border-primary bg-primary/5' : 'bg-card')}>
              <span className="font-mono text-2xl font-semibold leading-none">{t.conteo(counts)}</span>
              <span className="text-xs text-muted-foreground">{t.label}</span>
            </button>
          ))}
        </div>

        <div className={cn('grid gap-4', economia && 'md:grid-cols-[1.5fr_1fr]')}>
          <div className="space-y-2.5 rounded-xl border p-4">
            <div className="flex items-baseline justify-between">
              <p className="text-[13px] font-semibold text-muted-foreground">Distribución por estado</p>
              <p className="text-xs text-muted-foreground">{total} {total === 1 ? 'orden' : 'órdenes'}</p>
            </div>
            <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              {ESTADO_GENERAL_ORDER.map((k) => {
                const c = counts[k] || 0;
                return c > 0 && total > 0 ? <span key={k} className={cn('h-full', ESTADOS_GENERALES[k].dot)} style={{ width: `${(c / total) * 100}%` }} /> : null;
              })}
            </div>
            <ul className="grid grid-cols-1 gap-x-5 gap-y-1 sm:grid-cols-3">
              {ESTADO_GENERAL_ORDER.map((k) => {
                const c = counts[k] || 0;
                const pct = total > 0 ? Math.round((c / total) * 100) : 0;
                return (
                  <li key={k}>
                    <button type="button" onClick={() => elegir(k)}
                      className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-[13px] hover:bg-muted">
                      <span className={cn('h-2 w-2 shrink-0 rounded-full', ESTADOS_GENERALES[k].dot)} />
                      <span className="flex-1 truncate">{ESTADOS_GENERALES[k].label}</span>
                      <span className="font-mono font-semibold">{c}</span>
                      <span className="w-9 text-right font-mono text-[11px] text-muted-foreground">{pct}%</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          {economia && (
            <div className="flex flex-col gap-1 rounded-xl border bg-muted/30 p-4">
              <p className="text-[13px] font-semibold text-muted-foreground">Saldo por cobrar (órdenes listadas)</p>
              <p className="font-mono text-2xl font-semibold text-amber-700">{formatCurrency(summary?.saldo)}</p>
              <p className={cn('text-[13px]', vencido > 0 ? 'font-medium text-orange-700' : 'text-muted-foreground')} data-testid="ordenes-summary-vencidas">
                {vencido > 0 ? `${vencido} ${vencido === 1 ? 'orden vencida' : 'órdenes vencidas'}` : 'Sin saldos vencidos'}
              </p>
              <p className="text-xs text-muted-foreground">Cuentas por cobrar · no es conciliación contable</p>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
