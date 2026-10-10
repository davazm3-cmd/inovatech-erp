import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, LogOut, Menu, UserCog } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useSession } from '@/lib/session';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import NotificationsPanel from './NotificationsPanel';

const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '·';

// Rótulo bajo el nombre (H-47): puesto o roles para el personal del laboratorio; una cuenta sin permisos del laboratorio ya no se
// presenta como «Usuario del laboratorio»: si está vinculada a un dentista es «Dentista» y, si no, «Sin permisos del laboratorio».
export function rotuloCuenta(session) {
  if (session?.lab_capabilities?.length) return session.position || session.roles?.join(' · ') || 'Usuario del laboratorio';
  return session?.linked_dentist_ids?.length ? 'Dentista' : 'Sin permisos del laboratorio';
}

// `modules`: solo los módulos que la sesión puede consultar (el servidor vuelve a autorizar cada lectura).
const TopBar = ({ modules, activeModule, onModuleChange, onOpenMobileNav, onOpenCuenta }) => {
  const { session, logout } = useSession();
  const delLaboratorio = Boolean(session?.lab_capabilities?.length);
  const scrollRef = useRef(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const updateScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    updateScroll();
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener('scroll', updateScroll, { passive: true });
    window.addEventListener('resize', updateScroll);
    return () => {
      el.removeEventListener('scroll', updateScroll);
      window.removeEventListener('resize', updateScroll);
    };
  }, []);

  const scrollBy = (dir) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 220, behavior: 'smooth' });
  };

  return (
    <header className="flex h-14 shrink-0 items-center gap-1 border-b bg-card pl-2 pr-3 sm:px-4">
      <button
        onClick={onOpenMobileNav}
        className="mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:hidden"
        aria-label="Abrir menú"
      >
        <Menu className="h-5 w-5" />
      </button>

      {/* H-114 (restos de la etapa 6): las flechas tapan el texto con un fondo opaco que se desvanece (antes «E‹quipos» se
          encimaba) y miden 36 px de alto para el dedo. */}
      <div className="relative flex h-full min-w-0 flex-1 items-center">
        {canLeft && (
          <button
            type="button"
            onClick={() => scrollBy(-1)}
            className="absolute left-0 top-1/2 z-10 flex h-9 w-10 -translate-y-1/2 items-center justify-start bg-gradient-to-r from-card from-60% to-card/0 text-muted-foreground transition-colors hover:text-foreground"
            aria-label="Desplazar módulos a la izquierda"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}

        <nav
          ref={scrollRef}
          onScroll={updateScroll}
          className="kanban-scroll flex h-full flex-1 items-center gap-0.5 overflow-x-auto"
          aria-label="Módulos principales"
        >
          {modules.map((m) => {
            const active = m.id === activeModule;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onModuleChange(m.id)}
                // H-108: el módulo activo se anuncia (no solo con el color y la barra inferior).
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex h-full shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-[13px] font-medium transition-colors xl:px-3',
                  active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <m.icon className="h-4 w-4" strokeWidth={1.9} />
                {m.label}
                {active && (
                  <span className="absolute inset-x-2.5 bottom-0 h-0.5 rounded-t-full bg-primary" />
                )}
              </button>
            );
          })}
        </nav>

        {canRight && (
          <button
            type="button"
            onClick={() => scrollBy(1)}
            className="absolute right-0 top-1/2 z-10 flex h-9 w-10 -translate-y-1/2 items-center justify-end bg-gradient-to-l from-card from-60% to-card/0 text-muted-foreground transition-colors hover:text-foreground"
            aria-label="Desplazar módulos a la derecha"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* H-47: los avisos son del laboratorio (el servidor responde 403 sin un permiso de laboratorio): sin permisos no se piden. */}
      {delLaboratorio && <NotificationsPanel />}

      <div className="mx-1 hidden h-6 w-px bg-border sm:block" />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="flex shrink-0 items-center gap-2.5 rounded-md px-1.5 py-1.5 transition-colors hover:bg-muted" aria-label="Cuenta">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
              {initials(session?.display_name)}
            </span>
            <span className="hidden text-left md:block">
              <span className="block max-w-[11rem] truncate text-[13px] font-semibold leading-tight">{session?.display_name}</span>
              <span className="block max-w-[11rem] truncate text-[11px] leading-tight text-muted-foreground">
                {rotuloCuenta(session)}
              </span>
            </span>
            <ChevronDown className="hidden h-4 w-4 text-muted-foreground md:block" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="space-y-0.5">
            <span className="block text-sm">{session?.display_name}</span>
            <span className="block text-[11px] font-normal text-muted-foreground">{session?.roles?.length ? session.roles.join(' · ') : 'Sin rol asignado'}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {onOpenCuenta && (
            <DropdownMenuItem onSelect={onOpenCuenta} className="gap-2"><UserCog className="h-4 w-4" /> Mi cuenta</DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={logout} className="gap-2 text-destructive focus:text-destructive"><LogOut className="h-4 w-4" /> Cerrar sesión</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
};

export default TopBar;
