import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

// Barra de vistas de Inventarios (SPEC-INVENTARIOS RI-01 y RI-03, maqueta aprobada por David 2026-12-03): cinco vistas visibles
// (Existencias, Recepción, Consumo, Compras y Conteos) y las demás en «Más». La vista de «Más» abierta se muestra también en la
// barra. Cada vista lleva su `data-testid="inv-tab-<clave>"` una sola vez; la marcada lleva `aria-current="page"`. Al final de
// «Más», quien resuelve eventos de lectura ve el acceso a la cuarentena de eventos.
export const PRINCIPALES = ['existencias', 'recepcion', 'consumo', 'compras', 'conteos'];

const claseVista = (activa) => cn(
  'relative flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13.5px] transition-colors',
  activa ? 'font-semibold text-primary after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary'
    : 'font-medium text-muted-foreground hover:text-foreground',
);
const Conteo = ({ n }) => (n ? <span className="rounded-full bg-muted px-1.5 font-mono text-[11px] font-semibold text-foreground">{n}</span> : null);

export default function BarraInventarios({ tabs, value, onChange, counts = {}, left, right, cuarentena = false }) {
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
  const mas = tabs.filter((t) => !PRINCIPALES.includes(t.id));
  const masActiva = mas.find((t) => t.id === value);
  const elegir = (id) => { setAbierto(false); onChange(id); };

  return (
    <div className="flex shrink-0 items-center gap-2 border-b bg-card px-3 sm:px-5" data-testid="barra-pestanas-inventarios">
      {left}
      <nav aria-label="Vistas de Inventarios" className="flex min-w-0 flex-1 items-stretch overflow-x-auto">
        {principales.map((t) => (
          <button key={t.id} type="button" data-testid={`inv-tab-${t.id}`} aria-current={value === t.id ? 'page' : undefined} onClick={() => elegir(t.id)} className={claseVista(value === t.id)}>
            {t.label} <Conteo n={counts[t.id]} />
          </button>
        ))}
        {masActiva && <span className={claseVista(true)} aria-current="page">{masActiva.label} <Conteo n={counts[masActiva.id]} /></span>}
        {mas.length > 0 && (
          <div ref={caja} className="relative flex items-stretch">
            <button type="button" aria-haspopup="true" aria-expanded={abierto} onClick={() => setAbierto((a) => !a)} data-testid="inventarios-mas"
              className={cn(claseVista(false), abierto && 'text-foreground')}>
              Más <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', abierto && 'rotate-180')} aria-hidden="true" />
            </button>
            <ul role="menu" hidden={!abierto} className="fixed z-40 mt-11 min-w-[13rem] rounded-xl border bg-popover p-1.5 shadow-lg">
              {mas.map((t) => (
                <li key={t.id} role="none">
                  <button type="button" role="menuitem" data-testid={`inv-tab-${t.id}`} onClick={() => elegir(t.id)}
                    className={cn('flex h-10 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-[13.5px] hover:bg-muted', value === t.id && 'font-semibold text-primary')}>
                    {t.label} <Conteo n={counts[t.id]} />
                  </button>
                </li>
              ))}
              {cuarentena && (
                <li role="none">
                  <Link to="/inventario/cuarentena" role="menuitem" data-testid="inv-cuarentena-eventos" onClick={() => setAbierto(false)}
                    className="flex h-10 w-full items-center rounded-lg px-3 text-[13.5px] hover:bg-muted">Cuarentena de eventos</Link>
                </li>
              )}
            </ul>
          </div>
        )}
      </nav>
      {right}
    </div>
  );
}
