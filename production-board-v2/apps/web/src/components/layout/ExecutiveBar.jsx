import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import BarraDesplazable from '@/components/ui/barra-desplazable';
import { FLOW_HISTORY } from '@/data/flow';
import { scoreTone } from '@/lib/flow';
import { Sparkline, CHART, TONE } from '@/components/flow/shared';

// Barra ejecutiva global: la única zona fija de indicadores.
// Muestra solo Producción Diaria, Entregas a Tiempo, Tiempo de Ciclo, Trabajo
// en Proceso, Riesgo de Entrega y el cuello de botella (SPEC-PRODUCCION D-P9), que
// lleva a Capacidad. Desde el rediseño (D-P1) solo se muestra en Producción, con el
// aviso de ajustes pendientes al final (`aviso`, RP-10). Sin ayudas con fórmulas (D-P7).
//
// Dos modos: expandido al entrar (con tendencia diaria real) y compacto al
// hacer scroll (una sola línea). Cada indicador navega a la Torre de Control.
// AUD-65: sin `onNavigate` (la sesión no puede abrir Producción) los indicadores
// se muestran igual, pero sin enlace ni «Ver análisis». Flechas y degradado cuando hay
// indicadores fuera de vista (BarraDesplazable).
//
// AUD-128 (2026-10-08): en pantallas de teléfono (menos de 768 px de ancho) la barra va compacta. El botón Desplegar /
// Compactar y la preferencia por persona (AUD-101) se borraron con D-P14: la barra solo se muestra en Producción, donde nunca
// era plegable.
const IDS = ['throughput', 'otd', 'leadTime', 'wip', 'slaRisk'];

// AUD-128: ancho de teléfono (menos de 768 px, el punto `md` de Tailwind).
export const CONSULTA_TELEFONO = '(max-width: 767.98px)';
const esTelefono = () => {
  try { return typeof window !== 'undefined' && Boolean(window.matchMedia?.(CONSULTA_TELEFONO).matches); } catch { return false; }
};
// true mientras la pantalla mida menos de 768 px; sigue los cambios de tamaño y de orientación.
export function usePantallaTelefono() {
  const [telefono, setTelefono] = useState(esTelefono);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia(CONSULTA_TELEFONO);
    const cambio = () => setTelefono(mq.matches);
    cambio();
    mq.addEventListener?.('change', cambio);
    return () => mq.removeEventListener?.('change', cambio);
  }, []);
  return telefono;
}

// Serie diaria real (sin días sin dato). Termina en el valor vivo cuando el indicador es del día.
const serie = (id, kpi) => {
  const base = FLOW_HISTORY.map((d) => d[id]).filter((v) => v != null);
  if (base.length < 2) return null;
  return kpi?.value == null || !['throughput', 'wip'].includes(id) ? base : [...base.slice(0, -1), kpi.value];
};

const ConstraintBlock = ({ constraint, compact, onNavigate }) => {
  const tone = scoreTone(constraint.constraintScore);
  const t = TONE[tone];
  // Sin capacidad configurada en la estación no hay utilización ni sobrecapacidad que mostrar (A1 de la auditoría de UX).
  const conCapacidad = constraint.capacityTotal > 0;
  const over = conCapacidad && constraint.sobrecapacidad > 0;
  const title = `Cuello de botella: ${constraint.label}`;
  const Contenedor = onNavigate ? 'button' : 'div';
  const enlace = onNavigate ? { type: 'button', onClick: () => onNavigate('constraint'), 'aria-label': `Cuello de botella: ${constraint.label}. Ver capacidad` } : {};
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
        {!compact && <span className={cn('block text-[10px] font-semibold uppercase tracking-[0.08em]', t.text)}>Cuello de botella</span>}
        <span className={cn('font-semibold text-foreground', compact ? 'text-[11px]' : 'text-[13px]')}>
          {compact && <span className={cn('mr-1 text-[10px] font-semibold uppercase tracking-[0.08em]', t.text)}>Cuello de botella</span>}
          {constraint.label}
        </span>
      </span>
      <span className={cn('flex items-center gap-3 border-l pl-3 text-muted-foreground', t.border, compact ? 'text-[10px]' : 'text-[11px]')}>
        {conCapacidad && (
          <span className="whitespace-nowrap">
            Utilización <span className={cn('font-mono font-semibold', over ? 'text-orange-700' : 'text-foreground')}>{constraint.utilization}%</span>
          </span>
        )}
        {over && (
          <span className="whitespace-nowrap rounded-full border border-orange-200 bg-white/70 px-1.5 py-px font-semibold text-orange-700">
            Sobrecapacidad +{constraint.sobrecapacidad} UP
          </span>
        )}
        {onNavigate && (
          <span className="inline-flex items-center gap-0.5 whitespace-nowrap font-medium text-primary group-hover:underline">
            Ver capacidad <ArrowRight className="h-3 w-3" />
          </span>
        )}
      </span>
    </Contenedor>
  );
};

// `compact`: modo pedido (Producción lo compacta al hacer scroll); en el teléfono la barra va siempre compacta (usePantallaTelefono),
// y solo ella se vuelve a dibujar al cambiar de tamaño.
const ExecutiveBar = ({ kpis = [], constraint, onNavigate, compact: compactPedida = false, aviso = null }) => {
  const telefono = usePantallaTelefono();
  const compact = telefono || compactPedida;
  const visible = IDS.map((id) => kpis.find((k) => k.id === id)).filter(Boolean);
  const Indicador = onNavigate ? 'button' : 'div';

  return (
    <div className="flex shrink-0 items-stretch border-b bg-card/90 backdrop-blur-sm transition-[padding] duration-200"
      role="region" aria-label="Barra ejecutiva de flujo"
      data-testid="barra-ejecutiva" data-modo={compact ? 'compacta' : 'completa'}>
      <BarraDesplazable envoltura="min-w-0 flex-1" nombre="indicadores" testId="barra-ejecutiva-desplazable"
        className={cn('flex items-stretch px-3 sm:px-5', compact ? 'gap-0 py-0.5' : 'gap-1 py-1')}>
        {visible.map((k) => {
          const danger = k.tone === 'danger';
          const data = serie(k.id, k);
          return (
            <Indicador
              key={k.id}
              {...(onNavigate ? { type: 'button', onClick: () => onNavigate(k.id) } : {})}
              title={k.label}
              className={cn(
                'group shrink-0 border-r border-border/60 text-left transition-colors last-of-type:border-r-0',
                onNavigate && 'hover:bg-muted/60',
                compact ? 'flex items-center gap-1.5 px-2.5 py-0.5' : 'flex min-w-[118px] flex-col justify-center gap-0.5 px-3 py-0.5',
              )}
            >
              <span className={cn('whitespace-nowrap font-medium uppercase tracking-[0.06em] text-muted-foreground', compact ? 'text-[10px]' : 'text-[10px]')}>
                {k.label}
              </span>
              <span className="flex items-center gap-2">
                <span className={cn('whitespace-nowrap font-mono font-semibold leading-none tabular-nums tracking-tight', compact ? 'text-[13px]' : 'text-[16px]', danger && 'text-orange-700')}>
                  {k.display}
                </span>
                {!compact && data && <Sparkline data={data} height={16} stroke={danger ? CHART.bad : CHART.s1} />}
              </span>
            </Indicador>
          );
        })}

        {constraint && <ConstraintBlock constraint={constraint} compact={compact} onNavigate={onNavigate} />}
      </BarraDesplazable>
      {/* El aviso de ajustes faltantes queda fijo a la derecha, fuera del carril que se desplaza: dentro se cortaba
          («Faltan 3 ajustes para calcular lo…», auditoría de UX del 2026-12-05, A1). */}
      {aviso && <div className="flex shrink-0 items-center py-1 pl-2 pr-3 empty:hidden sm:pr-5">{aviso}</div>}
    </div>
  );
};

export default ExecutiveBar;
