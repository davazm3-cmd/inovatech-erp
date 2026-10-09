import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '@/lib/utils';
import BarraDesplazable from '@/components/ui/barra-desplazable';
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
//
// AUD-101 (David, 2026-10-08; H-115): completa en Producción y Órdenes; en los
// demás módulos, compacta (una línea) con un botón para desplegarla, y cada
// persona encuentra la barra como la dejó (preferencia en su navegador, por
// usuario). Siempre, flechas y degradado cuando hay indicadores fuera de vista
// (BarraDesplazable). En Producción se conserva el modo compacto al hacer scroll.
//
// AUD-128 (2026-10-08): en pantallas de teléfono (menos de 768 px de ancho) la barra va compacta en todos los módulos, también
// Órdenes y Producción, y sin el botón de desplegar (la preferencia de cada persona vale en pantallas más anchas). En escritorio,
// como decidieron AUD-101 y AUD-124. H-114 sigue: debajo de 640 px los módulos de barra plegable no la muestran.
const IDS = ['throughput', 'otd', 'leadTime', 'wip', 'slaRisk'];

// Módulos con la barra completa (AUD-101).
export const MODULOS_BARRA_COMPLETA = ['produccion', 'ordenes'];

// Modo de la barra: `{ compacta, plegable }` (y `fija: true` en el teléfono). `desplegada`: preferencia de la persona para los demás módulos; `scrollCompacto`:
// el encabezado de Producción se compactó al hacer scroll (comportamiento previo, que no cambia); `telefono`: pantalla de menos de
// 768 px (AUD-128): compacta en todos los módulos y `fija` (sin botón para desplegarla).
export function modoBarra(modulo, { desplegada = false, scrollCompacto = false, telefono = false } = {}) {
  const plegable = !MODULOS_BARRA_COMPLETA.includes(modulo);
  if (telefono) return { compacta: true, plegable, fija: true };
  if (!plegable) return { compacta: modulo === 'produccion' && scrollCompacto, plegable };
  return { compacta: !desplegada, plegable };
}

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

// Preferencia «desplegada» en el navegador, por usuario. Sin almacenamiento disponible (ventana privada, bloqueo) se usa la de
// fábrica: compacta.
const clavePreferencia = (usuario) => `labden.barra-ejecutiva.${usuario || 'anonimo'}`;
export function leerPreferenciaBarra(usuario) {
  try { return window.localStorage.getItem(clavePreferencia(usuario)) === 'desplegada'; } catch { return false; }
}
export function guardarPreferenciaBarra(usuario, desplegada) {
  try { window.localStorage.setItem(clavePreferencia(usuario), desplegada ? 'desplegada' : 'compacta'); } catch { /* sin almacenamiento */ }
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
        {!compact && <span className={cn('block text-[10px] font-semibold uppercase tracking-[0.08em]', t.text)}>Restricción activa</span>}
        <span className={cn('font-semibold text-foreground', compact ? 'text-[11px]' : 'text-[13px]')}>
          {compact && <span className={cn('mr-1 text-[10px] font-semibold uppercase tracking-[0.08em]', t.text)}>Restricción activa</span>}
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

// `plegable`: muestra el botón para desplegar o compactar (`onAlternar`); `compact` es el modo actual.
// H-114 (restos de la etapa 6): en el teléfono (menos de 640 px) la barra plegable (los módulos que no son Producción ni Órdenes)
// no se muestra: ocupaba el inicio de la pantalla, p. ej. en Almacén móvil, con indicadores de Producción que ahí no se usan.
// `fija` (AUD-128, teléfono): compacta sin el botón para desplegarla. La barra sigue el ancho de la pantalla (usePantallaTelefono) y
// en el teléfono va compacta y fija (lo mismo que modoBarra con `telefono`) en cualquier módulo: solo ella se vuelve a dibujar.
const ExecutiveBar = ({ kpis = [], constraint, onNavigate, compact: compactPedida = false, plegable = false, fija: fijaPedida = false, onAlternar }) => {
  const telefono = usePantallaTelefono();
  const compact = telefono || compactPedida;
  const fija = telefono || fijaPedida;
  const visible = IDS.map((id) => kpis.find((k) => k.id === id)).filter(Boolean);
  const Indicador = onNavigate ? 'button' : 'div';

  return (
    <div className={cn('shrink-0 items-stretch border-b bg-card/90 backdrop-blur-sm transition-[padding] duration-200', plegable ? 'hidden sm:flex' : 'flex')}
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
              title={`${k.label} · ${k.hint}`}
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
                <span className={cn('whitespace-nowrap font-mono font-semibold leading-none tabular-nums tracking-tight', compact ? 'text-[13px]' : 'text-[16px]', danger && 'text-red-700')}>
                  {k.display}
                </span>
                {!compact && data && <Sparkline data={data} height={16} stroke={danger ? CHART.bad : CHART.s1} />}
              </span>
            </Indicador>
          );
        })}

        {constraint && <ConstraintBlock constraint={constraint} compact={compact} onNavigate={onNavigate} />}
      </BarraDesplazable>
      {plegable && !fija && (
        <button type="button" onClick={onAlternar} aria-expanded={!compact} data-testid="barra-ejecutiva-alternar"
          aria-label={compact ? 'Desplegar la barra de indicadores' : 'Compactar la barra de indicadores'}
          className="flex shrink-0 items-center gap-1 border-l border-border/60 px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
          title={compact ? 'Mostrar los indicadores completos, con su tendencia' : 'Mostrar los indicadores en una sola línea'}>
          {compact ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">{compact ? 'Desplegar' : 'Compactar'}</span>
        </button>
      )}
    </div>
  );
};

export default ExecutiveBar;
