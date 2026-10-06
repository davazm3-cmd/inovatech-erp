import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

// Contenedor con desplazamiento del Tablero de Flujo (vertical y horizontal). En Chrome, Edge y Safari, `.board-scroll`
// dibuja sus barras con ::-webkit-scrollbar: la horizontal de 20 px al pie y la vertical de 12 px, siempre visibles. Firefox
// no admite esos estilos y en macOS usa barras superpuestas, delgadas y ocultas hasta desplazarse. Ahí este componente oculta
// las barras nativas del contenedor y dibuja las suyas, con las mismas medidas y colores, siempre visibles y arrastrables.
// La rueda, el trackpad y el teclado siguen desplazando el contenedor nativo.
const soportaWebkit = () => typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('selector(::-webkit-scrollbar)');
// Las pruebas fuerzan las barras propias en Chromium con window.__barrasPropias = true.
const usarPropias = () => (typeof window !== 'undefined' && window.__barrasPropias === true) || !soportaWebkit();
const GROSOR = { h: 20, v: 12 };
const MINIMO = { h: 96, v: 40 };

function Barra({ eje, total, visible, posicion, onMover, etiqueta }) {
  const pista = useRef(null);
  const arrastre = useRef(null);
  const [largo, setLargo] = useState(0);
  useLayoutEffect(() => {
    const el = pista.current;
    if (!el) return undefined;
    const medir = () => setLargo(eje === 'h' ? el.clientWidth : el.clientHeight);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [eje]);
  const maximo = Math.max(0, total - visible);
  const pulgar = Math.min(largo, Math.max(MINIMO[eje], Math.round((largo * visible) / Math.max(total, 1))));
  const recorrido = Math.max(0, largo - pulgar);
  const desde = maximo ? Math.round((recorrido * posicion) / maximo) : 0;
  const punto = (e) => (eje === 'h' ? e.clientX : e.clientY);

  const tomar = (e) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    arrastre.current = { inicio: punto(e), posicion };
  };
  const mover = (e) => {
    const a = arrastre.current;
    if (!a || !recorrido) return;
    onMover(a.posicion + ((punto(e) - a.inicio) * maximo) / recorrido);
  };
  const soltar = (e) => {
    arrastre.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };
  // Clic en la pista (fuera del pulgar): avanza o retrocede casi una pantalla, como la barra nativa.
  const paginar = (e) => {
    if (e.target !== e.currentTarget) return;
    const r = e.currentTarget.getBoundingClientRect();
    const donde = eje === 'h' ? e.clientX - r.left : e.clientY - r.top;
    onMover(posicion + (donde < desde ? -1 : 1) * visible * 0.9);
  };

  return (
    <div ref={pista} role="scrollbar" aria-orientation={eje === 'h' ? 'horizontal' : 'vertical'} aria-label={etiqueta}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={maximo ? Math.round((posicion * 100) / maximo) : 0}
      data-testid={`barra-tablero-${eje}`} onPointerDown={paginar}
      className={cn('barra-propia', eje === 'h' ? 'barra-propia-h' : 'barra-propia-v')}
      style={eje === 'h' ? { height: GROSOR.h } : { width: GROSOR.v }}>
      <div className="barra-propia-pulgar" onPointerDown={tomar} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar}
        style={eje === 'h' ? { left: desde, width: pulgar, top: 4, bottom: 4 } : { top: desde, height: pulgar, left: 3, right: 3 }} />
    </div>
  );
}

export default function DesplazamientoTablero({ className, children }) {
  const ref = useRef(null);
  const [propias] = useState(usarPropias);
  const [m, setM] = useState(null);
  const medir = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setM({ sw: el.scrollWidth, cw: el.clientWidth, sl: el.scrollLeft, sh: el.scrollHeight, ch: el.clientHeight, st: el.scrollTop });
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!propias || !el) return undefined;
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    el.addEventListener('scroll', medir, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', medir);
    };
  }, [propias, medir]);

  if (!propias) return <div ref={ref} className={cn('board-scroll min-h-0 flex-1', className)}>{children}</div>;
  const conH = m && m.sw > m.cw + 1;
  const conV = m && m.sh > m.ch + 1;
  const moverX = (x) => { if (ref.current) ref.current.scrollLeft = x; };
  const moverY = (y) => { if (ref.current) ref.current.scrollTop = y; };
  return (
    <div className={cn('flex min-h-0 flex-1 flex-col', className)} data-barras="propias">
      <div className="flex min-h-0 flex-1">
        <div ref={ref} className="board-scroll board-scroll-propias min-h-0 min-w-0 flex-1">{children}</div>
        {conV && <Barra eje="v" total={m.sh} visible={m.ch} posicion={m.st} onMover={moverY} etiqueta="Desplazamiento vertical del tablero" />}
      </div>
      {conH && (
        <div className="flex">
          <div className="min-w-0 flex-1">
            <Barra eje="h" total={m.sw} visible={m.cw} posicion={m.sl} onMover={moverX} etiqueta="Desplazamiento horizontal del tablero" />
          </div>
          {conV && <div className="barra-propia shrink-0" style={{ width: GROSOR.v }} aria-hidden="true" />}
        </div>
      )}
    </div>
  );
}
