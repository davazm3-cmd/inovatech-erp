import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

// Barra de pestañas de módulo con «Más» medido (auditoría de UX A3, David 2026-12-05). Igual que la barra principal (TopBar): una fila
// oculta mide cada pestaña, un ResizeObserver recalcula al cambiar el ancho y lo que no cabe pasa a «Más» sin desplazamiento.
// Orden fijo (decisión A5): primero las pestañas `principales` en su orden y las que no caben pasan a «Más» por el final; nunca se
// reordena para meter la activa. Las `siempreMas` van siempre en «Más», después de las principales desbordadas. Si la activa queda en
// «Más», el botón muestra su nombre con ▾ y `aria-current="page"` (el ítem del menú solo lleva `data-activa`).
// Elemento: { id, label, conteo?, icono?, testid?, dataTab?, tab?, activo?, onSelect }. Cada elemento se dibuja una sola vez (en la barra
// o en el menú, que queda en el documento oculto mientras está cerrado), con su testid.

const claseVista = (activa) => cn(
  'relative flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13.5px] transition-colors',
  activa ? 'font-semibold text-primary after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary'
    : 'font-medium text-muted-foreground hover:text-foreground',
);
const Conteo = ({ n }) => (typeof n === 'number' ? n > 0 : Boolean(n))
  ? <span className="rounded-full bg-muted px-1.5 font-mono text-[11px] font-semibold text-foreground">{n}</span> : null;

const ContenidoMas = ({ etiqueta, conteo, abierto }) => (
  <>
    {etiqueta} {conteo !== undefined && <Conteo n={conteo} />}
    <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', abierto && 'rotate-180')} aria-hidden="true" />
  </>
);

// Cuántas principales caben en `disponible` px. `reserva(activaFuera)` es el ancho del botón «Más» (con el nombre de la activa si
// ella quedó dentro). Función pura, exportada para las pruebas.
export function cuantasCaben({ anchos, disponible, anchoMas, anchoMasActiva, indiceActiva, hayMas }) {
  const total = anchos.reduce((a, b) => a + b, 0);
  if (!hayMas && total <= disponible) return anchos.length;
  const codo = (reserva) => {
    let usado = reserva; let n = 0;
    while (n < anchos.length && usado + anchos[n] <= disponible) { usado += anchos[n]; n += 1; }
    return n;
  };
  // «Más» ya existe porque hay elementos fijos en él: si la activa es uno de ellos, el botón lleva su nombre.
  const base = indiceActiva === -2 ? anchoMasActiva : anchoMas;
  if (hayMas && total + base <= disponible) return anchos.length;
  let n = codo(base);
  if (indiceActiva >= 0 && indiceActiva >= n) n = codo(anchoMasActiva);
  return n;
}

export default function BarraPestanas({ principales, siempreMas = [], menuExtra, etiqueta, role, testid, masTestid, left, right }) {
  const [abierto, setAbierto] = useState(false);
  const [caben, setCaben] = useState(principales.length);
  const caja = useRef(null);
  const navRef = useRef(null);
  const medidaRef = useRef(null);

  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = (e) => { if (!caja.current?.contains(e.target)) setAbierto(false); };
    const esc = (e) => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('pointerdown', fuera);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', fuera); document.removeEventListener('keydown', esc); };
  }, [abierto]);

  const todas = [...principales, ...siempreMas];
  const activa = todas.find((t) => t.activo);
  const indiceActiva = activa ? (principales.includes(activa) ? principales.indexOf(activa) : -2) : -1;
  const hayMas = siempreMas.length > 0;
  // Lo que cambia el ancho de lo medido: nombres, conteos y cuál está activa.
  const firma = JSON.stringify([principales.map((t) => [t.id, t.label, t.conteo ?? null]), activa ? [activa.id, activa.label, activa.conteo ?? null] : null, hayMas]);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const medida = medidaRef.current;
    if (!nav || !medida) return undefined;
    const calcular = () => {
      const hijos = [...medida.children].map((el) => el.getBoundingClientRect().width);
      const anchoMasActiva = hijos.pop();
      const anchoMas = hijos.pop();
      setCaben(cuantasCaben({ anchos: hijos, disponible: nav.clientWidth, anchoMas, anchoMasActiva, indiceActiva, hayMas }));
    };
    calcular();
    const ro = new ResizeObserver(calcular);
    ro.observe(nav);
    return () => ro.disconnect();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firma]);

  const n = Math.min(caben, principales.length);
  const visibles = principales.slice(0, n);
  const menu = useMemo(() => [...principales.slice(n), ...siempreMas], [principales, siempreMas, n]);
  const activaEnMenu = menu.find((t) => t.activo);
  const elegir = (t) => { setAbierto(false); t.onSelect(); };

  const boton = (t, medir = false) => (
    <button key={t.id} type="button" role={!medir && t.tab ? 'tab' : undefined} tabIndex={medir ? -1 : undefined}
      data-tab={!medir ? t.dataTab : undefined} data-testid={!medir ? t.testid : undefined}
      aria-selected={!medir && t.tab ? Boolean(t.activo) : undefined} aria-current={!medir && t.activo ? 'page' : undefined}
      onClick={medir ? undefined : () => elegir(t)} className={claseVista(!medir && t.activo)}>
      {t.label} <Conteo n={t.conteo} />
    </button>
  );

  return (
    <div className="flex shrink-0 items-center gap-2 border-b bg-card px-3 sm:px-5" data-testid={testid}>
      {left}
      <div className="relative flex min-w-0 flex-1 items-stretch overflow-hidden">
        {/* Fila oculta solo para medir: cada pestaña principal y el botón «Más» (sin nombre y con el de la activa). */}
        <div ref={medidaRef} aria-hidden="true" inert="" className="pointer-events-none invisible absolute left-0 top-0 flex whitespace-nowrap">
          {principales.map((t) => boton(t, true))}
          <span className={claseVista(false)}><ContenidoMas etiqueta="Más" /></span>
          <span className={claseVista(true)}><ContenidoMas etiqueta={activa?.label ?? 'Más'} conteo={activa?.conteo} /></span>
        </div>
        <nav ref={navRef} role={role} aria-label={etiqueta} className="flex min-w-0 flex-1 flex-nowrap items-stretch overflow-hidden">
          {visibles.map((t) => boton(t))}
          {menu.length > 0 && (
            <div ref={caja} className="relative flex items-stretch">
              <button type="button" aria-haspopup="true" aria-expanded={abierto} onClick={() => setAbierto((a) => !a)} data-testid={masTestid}
                aria-current={activaEnMenu ? 'page' : undefined}
                className={cn(claseVista(Boolean(activaEnMenu)), abierto && !activaEnMenu && 'text-foreground')}>
                <ContenidoMas etiqueta={activaEnMenu ? activaEnMenu.label : 'Más'} conteo={activaEnMenu?.conteo} abierto={abierto} />
              </button>
              <ul role="menu" hidden={!abierto} className="fixed z-40 mt-11 min-w-[13rem] rounded-xl border bg-popover p-1.5 shadow-lg">
                {menu.map((t) => {
                  const Icono = t.icono;
                  return (
                    <li key={t.id} role="none">
                      <button type="button" role="menuitem" data-tab={t.dataTab} data-testid={t.testid} data-activa={t.activo ? 'true' : undefined}
                        onClick={() => elegir(t)}
                        className={cn('flex h-10 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-[13.5px] hover:bg-muted', t.activo && 'font-semibold text-primary')}>
                        <span className="flex items-center gap-2">{Icono && <Icono className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}{t.label}</span>
                        <Conteo n={t.conteo} />
                      </button>
                    </li>
                  );
                })}
                {menuExtra?.(() => setAbierto(false))}
              </ul>
            </div>
          )}
        </nav>
      </div>
      {right}
    </div>
  );
}
