import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

// Barra de vistas de Producción (SPEC-PRODUCCION RP-01 y RP-02, David 2026-11-28): cuatro vistas visibles (Tablero de flujo,
// Capacidad, Riesgo de entrega y Calidad) y las demás en «Más». Calidad agrupa Inspección, No conformidades y Retrabajos en
// pestañas internas (SubpestanasCalidad). La vista de «Más» que está abierta se muestra también en la barra.
// `tabs`: las pestañas que la sesión puede abrir, en el orden de TABS de ProduccionPage. Cada pestaña lleva su `data-tab` una
// sola vez (el menú «Más» queda en el documento, oculto mientras está cerrado); Calidad lleva el de Inspección, su primera
// pestaña interna.
export const PRINCIPALES = ['tablero', 'capacidad', 'riesgo-sla'];
export const CALIDAD = ['inspeccion', 'no-conformidades', 'retrabajos'];

const claseVista = (activa) => cn(
  'relative flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13.5px] transition-colors',
  activa ? 'font-semibold text-primary after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary'
    : 'font-medium text-muted-foreground hover:text-foreground',
);
const Conteo = ({ n }) => (n ? <span className="rounded-full bg-muted px-1.5 font-mono text-[11px] font-semibold text-foreground">{n}</span> : null);

export default function BarraProduccion({ tabs, value, onChange, counts = {}, left, right }) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef(null);
  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = (e) => { if (!caja.current?.contains(e.target)) setAbierto(false); };
    const esc = (e) => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('pointerdown', fuera);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', fuera); document.removeEventListener('keydown', esc); };
  }, [abierto]);

  const principales = tabs.filter((t) => PRINCIPALES.includes(t.id));
  const calidad = tabs.filter((t) => CALIDAD.includes(t.id));
  const mas = tabs.filter((t) => !PRINCIPALES.includes(t.id) && !CALIDAD.includes(t.id));
  const masActiva = mas.find((t) => t.id === value);
  const elegir = (id) => { setAbierto(false); onChange(id); };

  return (
    <div className="flex shrink-0 items-center gap-2 border-b bg-card px-3 sm:px-5">
      {left}
      <nav aria-label="Vistas de Producción" className="flex min-w-0 flex-1 items-stretch overflow-x-auto">
        {principales.map((t) => (
          <button key={t.id} type="button" data-tab={t.id} aria-current={value === t.id ? 'page' : undefined} onClick={() => elegir(t.id)} className={claseVista(value === t.id)}>
            {t.label} <Conteo n={counts[t.id]} />
          </button>
        ))}
        {calidad.length > 0 && (
          <button type="button" data-tab={calidad[0].id} aria-current={CALIDAD.includes(value) ? 'page' : undefined} onClick={() => elegir(calidad[0].id)}
            className={claseVista(CALIDAD.includes(value))}>
            Calidad <Conteo n={counts.inspeccion} />
          </button>
        )}
        {masActiva && <span className={claseVista(true)} aria-current="page">{masActiva.label}</span>}
        {mas.length > 0 && (
          <div ref={caja} className="relative flex items-stretch">
            <button type="button" aria-haspopup="true" aria-expanded={abierto} onClick={() => setAbierto((a) => !a)} data-testid="produccion-mas"
              className={cn(claseVista(false), abierto && 'text-foreground')}>
              Más <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', abierto && 'rotate-180')} aria-hidden="true" />
            </button>
            <ul role="menu" hidden={!abierto} className="fixed z-40 mt-11 min-w-[13rem] rounded-xl border bg-popover p-1.5 shadow-lg">
              {mas.map((t) => {
                const Icono = t.icon;
                return (
                  <li key={t.id} role="none">
                    <button type="button" role="menuitem" data-tab={t.id} onClick={() => elegir(t.id)}
                      className={cn('flex h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-[13.5px] hover:bg-muted', value === t.id && 'font-semibold text-primary')}>
                      {Icono && <Icono className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}{t.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </nav>
      {right}
    </div>
  );
}

// Pestañas internas de Calidad (RP-02), cada una con su conteo.
export function SubpestanasCalidad({ tabs, value, onChange, counts = {} }) {
  const calidad = tabs.filter((t) => CALIDAD.includes(t.id));
  if (!CALIDAD.includes(value) || calidad.length < 2) return null;
  return (
    <div role="tablist" aria-label="Calidad" className="flex shrink-0 gap-1 px-3 pt-3 sm:px-5">
      {calidad.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} data-subtab={t.id} onClick={() => onChange(t.id)}
          className={cn('flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] transition-colors',
            value === t.id ? 'border-primary bg-primary/5 font-semibold text-primary' : 'bg-card text-muted-foreground hover:text-foreground')}>
          {t.label} <Conteo n={counts[t.id]} />
        </button>
      ))}
    </div>
  );
}
