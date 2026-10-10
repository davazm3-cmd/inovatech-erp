import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

// Barra horizontal con desplazamiento descubrible (H-44 y AUD-101, etapa 6 de la auditoría del 2026-10-06). Envuelve una barra de
// pestañas o de indicadores que ya existe sin cambiar sus elementos: la barra conserva sus clases, su `role` y su `aria-label`, y
// esto añade lo que faltaba cuando algo no cabe:
//  · flechas ‹ › con el número de elementos fuera de vista a cada lado y un degradado en el borde (solo cuando hay más);
//  · la rueda vertical del ratón desplaza en horizontal (también en Firefox, que mide la rueda en líneas: deltaMode 1);
//  · la pestaña activa (aria-selected, aria-current o data-activa) se trae a la vista cuando cambia.
// Las flechas son ayuda para el ratón: fuera del orden de tabulación y ocultas a los lectores de pantalla (aria-hidden), que
// recorren todas las pestañas; con teclado, cada pestaña ya se desplaza a la vista al recibir el foco.
// No depende de ::-webkit-scrollbar: la barra nativa sigue oculta (no-scrollbar) en todos los navegadores.

// En el servidor (render de presentación de las pruebas) no hay medidas: el efecto de diseño solo corre en el navegador.
const useEfectoDiseno = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const ACTIVA ='[aria-selected="true"],[aria-current="page"],[data-activa="true"]';

// Píxeles de un evento de rueda: Firefox entrega líneas (deltaMode 1) o páginas (2); Chromium y Safari, píxeles (0).
export function pixelesRueda(e, ancho = 400) {
  const factor = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? ancho : 1;
  return { x: e.deltaX * factor, y: e.deltaY * factor };
}

// Elementos (hijos directos) recortados a cada lado de la caja visible. Uno parcialmente visible cuenta como oculto.
export function fueraDeVista(caja, hijos) {
  let izquierda = 0, derecha = 0;
  for (const r of hijos) {
    if (r.width === 0) continue;
    if (r.left < caja.left - 1) izquierda += 1;
    else if (r.right > caja.right + 1) derecha += 1;
  }
  return { izquierda, derecha };
}

const BarraDesplazable = ({ className, children, nombre = 'pestañas', fondo = 'from-card', envoltura, testId, ...props }) => {
  const ref = useRef(null);
  const activaPrevia = useRef(null);
  // Se sigue a la pestaña activa (también si los contadores que llegan después ensanchan las pestañas) hasta que la persona
  // desplaza la barra por su cuenta (rueda, arrastre o flechas).
  const seguir = useRef(false);
  const [ocultos, setOcultos] = useState({ izquierda: 0, derecha: 0 });

  const medir = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const sig = fueraDeVista(el.getBoundingClientRect(), [...el.children].map((n) => n.getBoundingClientRect()));
    setOcultos((prev) => (prev.izquierda === sig.izquierda && prev.derecha === sig.derecha ? prev : sig));
  }, []);

  // Trae la pestaña activa a la vista desplazando solo la barra, nunca la página (scrollIntoView movería también los contenedores
  // verticales).
  const traerActiva = useCallback(() => {
    const el = ref.current;
    const activa = el?.querySelector(ACTIVA);
    if (!activa) return;
    // Restos de la etapa 6 (H-114): el margen deja la pestaña activa fuera de la flecha y su degradado (antes 24 px: en el teléfono
    // la flecha la tapaba a medias).
    const caja = el.getBoundingClientRect(), r = activa.getBoundingClientRect(), margen = 64;
    if (r.left < caja.left + margen) el.scrollLeft -= caja.left + margen - r.left;
    else if (r.right > caja.right - margen) el.scrollLeft += r.right - (caja.right - margen);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const cambio = () => {
      if (seguir.current) traerActiva();
      medir();
    };
    cambio();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(cambio) : null;
    ro?.observe(el);
    for (const hijo of el.children) ro?.observe(hijo);
    // Hijos que aparecen o desaparecen (pestañas según permisos, contadores que llegan después).
    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(() => {
      for (const hijo of el.children) ro?.observe(hijo);
      cambio();
    }) : null;
    mo?.observe(el, { childList: true });
    const aMano = () => { seguir.current = false; };
    // Restos de la etapa 6 (Firefox): mientras el ratón está sobre la barra no se la desplaza sola (al llegar los contadores la
    // barra se reacomodaba bajo el puntero y el primer clic caía en otra pestaña). Y si entre apretar y soltar la pestaña bajo el
    // puntero cambió (los contadores ensanchan las pestañas), vale la que se apretó. Ojo: Chromium y Firefox mandan ese clic al
    // ancestro común de las dos pestañas (la barra), no a la otra pestaña; por eso un clic que no cae en ninguna pestaña también
    // abre la que se apretó.
    const alEntrar = (e) => { if (e.pointerType === 'mouse') aMano(); };
    let apretada = null;
    const alApretar = (e) => {
      aMano();
      apretada = { tab: e.target instanceof Element ? e.target.closest('button,[role="tab"],a') : null, t: Date.now() };
    };
    const alClic = (e) => {
      const previa = apretada;
      apretada = null;
      const tab = e.target instanceof Element ? e.target.closest('button,[role="tab"],a') : null;
      if (!previa?.tab || tab === previa.tab || !el.contains(previa.tab) || Date.now() - previa.t > 1500) return;
      e.preventDefault();
      e.stopPropagation();
      previa.tab.click();
    };
    const onWheel = (e) => {
      aMano();
      if (el.scrollWidth <= el.clientWidth) return;
      const { x, y } = pixelesRueda(e, el.clientWidth);
      if (Math.abs(y) <= Math.abs(x)) return; // el trackpad horizontal se respeta tal cual
      const max = el.scrollWidth - el.clientWidth;
      // Solo se intercepta si todavía hay hacia dónde moverse; en el extremo la rueda sigue su curso.
      if ((y < 0 && el.scrollLeft <= 0) || (y > 0 && el.scrollLeft >= max - 1)) return;
      el.scrollLeft = Math.min(max, Math.max(0, el.scrollLeft + y));
      e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerenter', alEntrar);
    el.addEventListener('pointerdown', alApretar);
    el.addEventListener('click', alClic, true);
    el.addEventListener('scroll', medir, { passive: true });
    window.addEventListener('resize', cambio);
    return () => {
      ro?.disconnect();
      mo?.disconnect();
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerenter', alEntrar);
      el.removeEventListener('pointerdown', alApretar);
      el.removeEventListener('click', alClic, true);
      el.removeEventListener('scroll', medir);
      window.removeEventListener('resize', cambio);
    };
  }, [medir, traerActiva]);

  // Pestaña activa a la vista cuando cambia (no en cada redibujo: no se le quita el lugar a quien desplazó a mano).
  useEfectoDiseno(() => {
    const activa = ref.current?.querySelector(ACTIVA);
    if (!activa || activa === activaPrevia.current) return;
    activaPrevia.current = activa;
    seguir.current = true;
    traerActiva();
    medir();
  });

  const desplazar = (dir) => {
    const el = ref.current;
    if (!el) return;
    seguir.current = false;
    el.scrollBy({ left: dir * Math.max(160, el.clientWidth * 0.6), behavior: 'smooth' });
    setTimeout(medir, 450); // respaldo para navegadores sin evento scrollend
  };

  const flecha = (dir) => {
    const n = dir < 0 ? ocultos.izquierda : ocultos.derecha;
    if (!n) return null;
    const Icono = dir < 0 ? ChevronLeft : ChevronRight;
    const lado = dir < 0 ? 'izquierda' : 'derecha';
    return (
      <div className={cn('pointer-events-none absolute inset-y-0 z-10 flex items-center', dir < 0 ? 'left-0 bg-gradient-to-r pr-6' : 'right-0 bg-gradient-to-l pl-6', fondo, 'to-transparent')}
        data-barra-flecha={lado}>
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => desplazar(dir)}
          className="pointer-events-auto mx-1 flex h-6 shrink-0 items-center gap-0.5 rounded-full border border-primary/40 bg-card px-1 text-[10px] font-semibold text-primary shadow-sm transition-colors hover:bg-primary/10"
          title={`${n} ${nombre} más a la ${lado}`}
        >
          {dir < 0 && <Icono className="h-3.5 w-3.5" />}
          <span className="tabular-nums">+{n}</span>
          {dir > 0 && <Icono className="h-3.5 w-3.5" />}
        </button>
      </div>
    );
  };

  return (
    <div className={cn('relative flex min-w-0 shrink-0 flex-col', envoltura)} data-testid={testId}>
      <div ref={ref} className={cn('no-scrollbar overflow-x-auto', className)} {...props}>
        {children}
      </div>
      {flecha(-1)}
      {flecha(1)}
    </div>
  );
};

export default BarraDesplazable;
