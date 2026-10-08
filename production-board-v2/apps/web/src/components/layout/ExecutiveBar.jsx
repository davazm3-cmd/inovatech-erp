import { AlertTriangle, ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FLOW_HISTORY } from '@/data/flow';
import { scoreTone } from '@/lib/flow';
import { Sparkline, CHART, TONE } from '@/components/flow/shared';

// Barra ejecutiva global (LABDEN 2.0): la única zona fija de indicadores.
// Muestra solo Producción Diaria, Entregas a Tiempo, Tiempo de Ciclo, Trabajo
// en Proceso, Riesgo de Entrega y la Restricción Activa. La Restricción Activa
// vive aquí y en ningún otro lugar fijo de la pantalla.
//
// Dos modos: expandido al entrar (con tendencia diaria real) y compacto al
// hacer scroll (una sola línea). Cada indicador navega a la Torre de Control.
// AUD-65: sin `onNavigate` (la sesión no puede abrir Producción) los indicadores
// se muestran igual, pero sin enlace ni «Ver análisis».
const IDS = ['throughput', 'otd', 'leadTime', 'wip', 'slaRisk'];

// Serie diaria real (sin días sin dato). Termina en el valor vivo cuando el indicador es del día.
const serie = (id, kpi) => {
  const base = FLOW_HISTORY.map((d) => d[id]).filter((v) => v != null);
  if (base.length < 2) return null;
  return kpi?.value == null || !['throughput', 'wip'].includes(id) ? base : [...base.slice(0, -1), kpi.value];
};

const ConstraintBlock = ({ constraint, compact, onNavigate }) => {
  const tone = scoreTone(constraint.constraintScore);
  const t = TONE[tone];
  const over = constraint.sobrecapacidad > 0;
  const title = [
    `Restricción activa: ${constraint.label} (Teoría de Restricciones)`,
    `Utilización ${constraint.utilization}% = ${constraint.capacityUsed} UP utilizadas ÷ ${constraint.capacityTotal} UP de capacidad total`,
    over ? `Sobrecapacidad: ${constraint.motivoSobrecapacidad}` : null,
    `Índice de Restricción ${constraint.constraintScore}/100`,
  ].filter(Boolean).join('\n');
  const Contenedor = onNavigate ? 'button' : 'div';
  const enlace = onNavigate ? { type: 'button', onClick: () => onNavigate('constraint'), 'aria-label': `Restricción activa: ${constraint.label}. Ver análisis` } : {};
  return (
    <Contenedor
      {...enlace}
      title={title}
      className={cn(
        'group ml-auto flex shrink-0 items-center self-center rounded-lg border text-left transition-colors',
        onNavigate && 'hover:brightness-[0.97]',
        t.border, t.bg,
        compact ? 'gap-2 px-2 py-0.5' : 'gap-3 px-3 py-1.5',
      )}
    >
      <AlertTriangle className={cn('shrink-0', t.text, compact ? 'h-3.5 w-3.5' : 'h-4 w-4')} />
      <span className="min-w-0 leading-tight">
        {!compact && <span className={cn('block text-[9px] font-semibold uppercase tracking-[0.08em]', t.text)}>Restricción activa</span>}
        <span className={cn('font-semibold text-foreground', compact ? 'text-[11px]' : 'text-[13px]')}>
          {compact && <span className={cn('mr-1 text-[9px] font-semibold uppercase tracking-[0.08em]', t.text)}>Restricción activa</span>}
          {constraint.label}
        </span>
      </span>
      <span className={cn('flex items-center gap-3 border-l pl-3 text-muted-foreground', t.border, compact ? 'text-[10px]' : 'text-[11px]')}>
        <span className="whitespace-nowrap">
          Utilización <span className={cn('font-mono font-semibold', over ? 'text-red-700' : 'text-foreground')}>{constraint.utilization}%</span>
        </span>
        {over && (
          <span className="whitespace-nowrap rounded-full border border-red-200 bg-white/70 px-1.5 py-px font-semibold text-red-700">
            Sobrecapacidad +{constraint.sobrecapacidad} UP
          </span>
        )}
        {!compact && (
          <span className="hidden whitespace-nowrap xl:inline">
            Índice <span className={cn('font-mono font-semibold', t.text)}>{constraint.constraintScore}</span>
          </span>
        )}
        {onNavigate && (
          <span className="inline-flex items-center gap-0.5 whitespace-nowrap font-medium text-primary group-hover:underline">
            Ver análisis <ArrowRight className="h-3 w-3" />
          </span>
        )}
      </span>
    </Contenedor>
  );
};

const ExecutiveBar = ({ kpis = [], constraint, onNavigate, compact = false }) => {
  const visible = IDS.map((id) => kpis.find((k) => k.id === id)).filter(Boolean);
  const Indicador = onNavigate ? 'button' : 'div';

  return (
    <div className="shrink-0 border-b bg-card/90 backdrop-blur-sm transition-[padding] duration-200" role="region" aria-label="Barra ejecutiva de flujo">
      <div className={cn('no-scrollbar flex items-stretch overflow-x-auto px-3 sm:px-5', compact ? 'gap-0 py-0.5' : 'gap-1 py-1')}>
        {visible.map((k) => {
          const danger = k.tone === 'danger';
          const data = serie(k.id, k);
          return (
            <Indicador
              key={k.id}
              {...(onNavigate ? { type: 'button', onClick: () => onNavigate(k.id) } : {})}
              title={`${k.label} · ${k.hint}`}
              className={cn(
                'group shrink-0 border-r border-border/60 text-left transition-colors last-of-type:border-r-0',
                onNavigate && 'hover:bg-muted/60',
                compact ? 'flex items-center gap-1.5 px-2.5 py-0.5' : 'flex min-w-[118px] flex-col justify-center gap-0.5 px-3 py-0.5',
              )}
            >
              <span className={cn('whitespace-nowrap font-medium uppercase tracking-[0.06em] text-muted-foreground', compact ? 'text-[9px]' : 'text-[10px]')}>
                {k.label}
              </span>
              <span className="flex items-center gap-2">
                <span className={cn('whitespace-nowrap font-mono font-semibold leading-none tabular-nums tracking-tight', compact ? 'text-[13px]' : 'text-[16px]', danger && 'text-red-600')}>
                  {k.display}
                </span>
                {!compact && data && <Sparkline data={data} height={16} stroke={danger ? CHART.bad : CHART.s1} />}
              </span>
            </Indicador>
          );
        })}

        {constraint && <ConstraintBlock constraint={constraint} compact={compact} onNavigate={onNavigate} />}
      </div>
    </div>
  );
};

export default ExecutiveBar;
