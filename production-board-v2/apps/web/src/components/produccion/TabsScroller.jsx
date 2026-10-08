import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, LayoutList } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { pixelesRueda } from '@/components/ui/barra-desplazable';

// Barra de pestañas con desplazamiento horizontal descubrible. Ninguna pestaña
// puede quedar inaccesible:
//  · botones ‹ › siempre presentes, con el número de pestañas ocultas a cada lado
//  · degradados que indican contenido oculto
//  · barra de desplazamiento horizontal permanente (clase tabs-scroll)
//  · rueda del ratón (vertical → horizontal), trackpad (nativo) y arrastre
//  · menú "Todas" que lista todas las pestañas, también las que están fuera de vista
//  · la pestaña activa se mantiene a la vista
const TabsScroller = ({ tabs, value, onChange, counts = {}, left, right, compact = false, className }) => {
  const ref = useRef(null);
  const drag = useRef(null);
  const suppressClick = useRef(false);
  const [hidden, setHidden] = useState({ left: [], right: [] });

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const next = { left: [], right: [] };
    for (const node of el.querySelectorAll('[data-tab]')) {
      const r = node.getBoundingClientRect();
      // Oculta = recortada más de 1 px (una pestaña parcialmente visible cuenta como oculta).
      if (r.left < box.left - 1) next.left.push(node.dataset.tab);
      else if (r.right > box.right + 1) next.right.push(node.dataset.tab);
    }
    setHidden((prev) => (prev.left.join() === next.left.join() && prev.right.join() === next.right.join() ? prev : next));
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    update();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);
    window.addEventListener('resize', update);
    // Rueda: el desplazamiento vertical se convierte en horizontal. El trackpad
    // (deltaX) se respeta de forma nativa. H-44: Firefox mide la rueda en líneas
    // (deltaMode 1); sin convertirlas a píxeles, cada giro movía 3 px.
    const onWheel = (e) => {
      const { x, y } = pixelesRueda(e, el.clientWidth);
      if (Math.abs(y) > Math.abs(x) && el.scrollWidth > el.clientWidth) {
        el.scrollLeft += y;
        e.preventDefault();
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    // Recalcular las pestañas ocultas durante y al final de cualquier desplazamiento
    // (rueda, trackpad, arrastre, botones o desplazamiento suave programático).
    el.addEventListener('scroll', update, { passive: true });
    el.addEventListener('scrollend', update);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', update);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scroll', update);
      el.removeEventListener('scrollend', update);
    };
  }, [update, tabs.length, compact]);

  // Mantener la pestaña activa visible.
  useEffect(() => {
    const el = ref.current?.querySelector(`[data-tab="${value}"]`);
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [value]);

  const scrollBy = (dir) => {
    ref.current?.scrollBy({ left: dir * Math.max(200, (ref.current?.clientWidth || 400) * 0.6), behavior: 'smooth' });
    setTimeout(update, 450); // respaldo para navegadores sin evento scrollend
  };

  // Arrastre con el puntero (ratón o táctil). Un arrastre no activa la pestaña.
  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag.current = { x: e.clientX, left: ref.current.scrollLeft, moved: false, id: e.pointerId };
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) > 5) {
      d.moved = true;
      ref.current.setPointerCapture?.(d.id);
    }
    if (d.moved) ref.current.scrollLeft = d.left - dx;
  };
  const endDrag = () => {
    if (drag.current?.moved) {
      suppressClick.current = true;
      setTimeout(() => { suppressClick.current = false; }, 0);
    }
    drag.current = null;
  };

  const canLeft = hidden.left.length > 0;
  const canRight = hidden.right.length > 0;
  const tabH = compact ? 'h-8' : 'h-10';

  const arrow = (dir) => {
    const n = dir < 0 ? hidden.left.length : hidden.right.length;
    const Icon = dir < 0 ? ChevronLeft : ChevronRight;
    return (
      <button
        type="button"
        onClick={() => scrollBy(dir)}
        disabled={n === 0}
        className={cn(
          'relative z-20 flex shrink-0 items-center gap-0.5 self-center rounded-full border px-1.5 text-[10px] font-semibold transition-colors',
          compact ? 'h-6' : 'h-7',
          n > 0 ? 'border-primary/40 bg-primary/10 text-primary shadow-sm hover:bg-primary/15' : 'border-transparent text-muted-foreground/40',
        )}
        aria-label={dir < 0 ? `Desplazar pestañas a la izquierda · ${n} oculta(s)` : `Desplazar pestañas a la derecha · ${n} oculta(s)`}
        title={n > 0 ? `${n} pestaña(s) más ${dir < 0 ? 'a la izquierda' : 'a la derecha'}` : 'No hay más pestañas en esta dirección'}
      >
        {dir < 0 && <Icon className="h-4 w-4" />}
        {n > 0 && <span className="tabular-nums">+{n}</span>}
        {dir > 0 && <Icon className="h-4 w-4" />}
      </button>
    );
  };

  return (
    <div className={cn('flex shrink-0 items-stretch border-b bg-card', className)}>
      {left && <div className="flex shrink-0 items-center border-r border-border/60 pl-2 pr-1">{left}</div>}

      <div className="flex min-w-0 flex-1 items-stretch gap-1 pl-1.5 pr-1">
        {arrow(-1)}
        <div className="relative min-w-0 flex-1">
          {canLeft && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-gradient-to-r from-card to-card/0" />}
          <nav
            ref={ref}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onLostPointerCapture={endDrag}
            className="tabs-scroll flex h-full select-none items-end gap-0.5 overflow-x-scroll"
            aria-label="Pestañas de Producción"
            style={{ cursor: 'grab' }}
          >
            {tabs.map((t) => {
              const active = t.id === value;
              const count = counts[t.id];
              return (
                <button
                  key={t.id}
                  type="button"
                  data-tab={t.id}
                  onClick={() => { if (!suppressClick.current) onChange(t.id); }}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 font-medium transition-colors',
                    tabH,
                    compact ? 'text-[12px]' : 'text-[13px]',
                    active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t.icon && <t.icon className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} strokeWidth={1.9} />}
                  {t.label}
                  {typeof count === 'number' && (
                    <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-semibold', active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>
                      {count}
                    </span>
                  )}
                  {active && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-t-full bg-primary" />}
                </button>
              );
            })}
          </nav>
          {canRight && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 z-10 w-12 bg-gradient-to-l from-card via-card/80 to-card/0" />}
        </div>
        {arrow(1)}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={cn(
                'flex shrink-0 items-center gap-1 self-center rounded-md border bg-card px-2 text-[11px] font-medium text-muted-foreground shadow-sm transition-colors hover:text-foreground',
                compact ? 'h-6' : 'h-7',
              )}
              aria-label={`Todas las pestañas (${tabs.length})`}
              title="Ver todas las pestañas"
            >
              <LayoutList className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Todas</span>
              <span className="font-mono tabular-nums">{tabs.length}</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuLabel className="text-[11px] text-muted-foreground">Pestañas de Producción</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {tabs.map((t) => {
              const offscreen = hidden.left.includes(t.id) || hidden.right.includes(t.id);
              const count = counts[t.id];
              return (
                <DropdownMenuItem key={t.id} onSelect={() => onChange(t.id)} className="gap-2 text-[12px]">
                  {t.icon && <t.icon className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.9} />}
                  <span className={cn('flex-1', t.id === value && 'font-semibold text-primary')}>{t.label}</span>
                  {offscreen && <span className="rounded-full bg-amber-50 px-1.5 text-[9px] font-medium text-amber-800">fuera de vista</span>}
                  {typeof count === 'number' && <span className="font-mono text-[10px] text-muted-foreground">{count}</span>}
                  {t.id === value && <Check className="h-3.5 w-3.5 text-primary" />}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {right && <div className="flex shrink-0 items-center gap-2 border-l border-border/60 pl-2 pr-3">{right}</div>}
    </div>
  );
};

export default TabsScroller;
