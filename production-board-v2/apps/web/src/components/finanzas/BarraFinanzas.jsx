import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

// Barra de vistas de Finanzas (SPEC-FINANZAS RF-01 y RF-02, maqueta aprobada por David 2026-12-03): cinco vistas principales y
// las demás en «Más». La vista de «Más» abierta se muestra también en la barra. Quien solo abre vistas de «Más» (p. ej. «Pagos y
// costos», que solo ve Nómina productiva) las ve directo en la barra, sin «Más». Cada vista lleva `data-testid="fin-tab-<clave>"`
// y `data-tab`; la marcada lleva `aria-current="page"`.
export const PRINCIPALES = ['cxc', 'pagos', 'estados', 'compras', 'rentabilidad'];

const claseVista = (activa) => cn(
  'relative flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13.5px] transition-colors',
  activa ? 'font-semibold text-primary after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary'
    : 'font-medium text-muted-foreground hover:text-foreground',
);
const Conteo = ({ n }) => (typeof n === 'number' && n > 0 ? <span className="rounded-full bg-muted px-1.5 font-mono text-[11px] font-semibold text-foreground">{n}</span> : null);

export default function BarraFinanzas({ tabs, value, onChange, counts = {}, left, right }) {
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

  const hayPrincipales = tabs.some((t) => PRINCIPALES.includes(t.id));
  const principales = hayPrincipales ? tabs.filter((t) => PRINCIPALES.includes(t.id)) : tabs;
  const mas = hayPrincipales ? tabs.filter((t) => !PRINCIPALES.includes(t.id)) : [];
  const masActiva = mas.find((t) => t.id === value);
  const elegir = (id) => { setAbierto(false); onChange(id); };

  return (
    <div className="flex shrink-0 items-center gap-2 border-b bg-card px-3 sm:px-5" data-testid="barra-pestanas-finanzas">
      {left}
      <nav role="tablist" aria-label="Pestañas de Finanzas" className="flex min-w-0 flex-1 items-stretch overflow-x-auto">
        {principales.map((t) => (
          <button key={t.id} type="button" role="tab" data-tab={t.id} data-testid={`fin-tab-${t.id}`} aria-selected={value === t.id}
            aria-current={value === t.id ? 'page' : undefined} onClick={() => elegir(t.id)} className={claseVista(value === t.id)}>
            {t.label} <Conteo n={counts[t.id]} />
          </button>
        ))}
        {masActiva && <span className={claseVista(true)} aria-current="page">{masActiva.label}</span>}
        {mas.length > 0 && (
          <div ref={caja} className="relative flex items-stretch">
            <button type="button" aria-haspopup="true" aria-expanded={abierto} onClick={() => setAbierto((a) => !a)} data-testid="finanzas-mas"
              className={cn(claseVista(false), abierto && 'text-foreground')}>
              Más <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', abierto && 'rotate-180')} aria-hidden="true" />
            </button>
            <ul role="menu" hidden={!abierto} className="fixed z-40 mt-11 min-w-[13rem] rounded-xl border bg-popover p-1.5 shadow-lg">
              {mas.map((t) => (
                <li key={t.id} role="none">
                  <button type="button" role="menuitem" data-tab={t.id} data-testid={`fin-tab-${t.id}`} onClick={() => elegir(t.id)}
                    className={cn('flex h-10 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-[13.5px] hover:bg-muted', value === t.id && 'font-semibold text-primary')}>
                    {t.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </nav>
      {right}
    </div>
  );
}
