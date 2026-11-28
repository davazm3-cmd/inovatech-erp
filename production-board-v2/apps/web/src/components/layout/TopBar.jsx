import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut, Menu, UserCog } from 'lucide-react';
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
import { ToothMark } from './Sidebar';

const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '·';

// Rótulo bajo el nombre (H-47): puesto o roles para el personal del laboratorio; una cuenta sin permisos del laboratorio ya no se
// presenta como «Usuario del laboratorio»: si está vinculada a un dentista es «Dentista» y, si no, «Sin permisos del laboratorio».
export function rotuloCuenta(session) {
  if (session?.lab_capabilities?.length) return session.position || session.roles?.join(' · ') || 'Usuario del laboratorio';
  return session?.linked_dentist_ids?.length ? 'Dentista' : 'Sin permisos del laboratorio';
}

// `modules`: solo los módulos que la sesión puede consultar (el servidor vuelve a autorizar cada lectura).
// Rediseño (maqueta aprobada por David, 2026-11-27): los módulos van en una sola fila, sin desplazamiento ni segunda fila; los que no
// caben pasan al menú «Más», y el módulo abierto siempre queda a la vista. `conMarca`: la pantalla no lleva panel lateral, así que el
// logotipo del laboratorio va en la barra.
const ANCHO_MAS = 84;

const TopBar = ({ modules, activeModule, onModuleChange, onOpenMobileNav, onOpenCuenta, conMarca = false }) => {
  const { session, logout } = useSession();
  const delLaboratorio = Boolean(session?.lab_capabilities?.length);
  const navRef = useRef(null);
  const medidaRef = useRef(null);
  const [caben, setCaben] = useState(modules.length);

  // Mide el ancho de cada módulo en una fila oculta y calcula cuántos caben; si no caben todos, reserva lugar para «Más».
  useLayoutEffect(() => {
    const nav = navRef.current;
    const medida = medidaRef.current;
    if (!nav || !medida) return undefined;
    const calcular = () => {
      // + 2 px: el espacio (gap-0.5) entre botones de la barra.
      const anchos = [...medida.children].map((el) => el.getBoundingClientRect().width + 2);
      const disponible = nav.clientWidth;
      const total = anchos.reduce((a, b) => a + b, 0);
      if (total <= disponible) { setCaben(anchos.length); return; }
      let usado = ANCHO_MAS;
      let n = 0;
      while (n < anchos.length && usado + anchos[n] <= disponible) { usado += anchos[n]; n += 1; }
      setCaben(Math.max(1, n));
    };
    calcular();
    const ro = new ResizeObserver(calcular);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [modules]);

  let visibles = modules.slice(0, caben);
  let ocultos = modules.slice(caben);
  // El módulo abierto nunca se esconde en «Más»: toma el lugar del último visible.
  const activoOculto = ocultos.find((m) => m.id === activeModule);
  if (activoOculto && visibles.length) {
    const desplazado = visibles[visibles.length - 1];
    visibles = [...visibles.slice(0, -1), activoOculto];
    ocultos = [desplazado, ...ocultos.filter((m) => m.id !== activeModule)];
  }

  const botonModulo = (m, medir = false) => {
    const active = !medir && m.id === activeModule;
    return (
      <button
        key={m.id}
        type="button"
        tabIndex={medir ? -1 : undefined}
        onClick={medir ? undefined : () => onModuleChange(m.id)}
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

      {conMarca && (
        <div className="mr-4 hidden shrink-0 items-center gap-2.5 lg:flex">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <ToothMark className="h-[18px] w-[18px]" />
          </div>
          <div className="leading-tight">
            <p className="max-w-[11rem] truncate text-sm font-bold tracking-tight" data-testid="nombre-laboratorio">{session?.laboratory_name || 'LAB INOVATECH'}</p>
            <p className="text-[11px] font-semibold text-primary">LABDEN 2.0</p>
          </div>
        </div>
      )}

      <div className="relative flex h-full min-w-0 flex-1 items-center overflow-hidden">
        {/* Fila oculta solo para medir: no se ve ni se anuncia. */}
        <div ref={medidaRef} aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 flex h-full whitespace-nowrap">
          {modules.map((m) => botonModulo(m, true))}
        </div>
        <nav ref={navRef} className="flex h-full min-w-0 flex-1 flex-nowrap items-center gap-0.5 overflow-hidden" aria-label="Módulos principales">
          {visibles.map((m) => botonModulo(m))}
          {ocultos.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" data-testid="modulos-mas"
                  className="flex h-full shrink-0 items-center gap-1 whitespace-nowrap px-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground data-[state=open]:text-foreground">
                  Más
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                {ocultos.map((m) => (
                  <DropdownMenuItem key={m.id} onSelect={() => onModuleChange(m.id)} className="gap-2 py-2.5 text-[13px]">
                    <m.icon className="h-4 w-4" strokeWidth={1.9} />
                    {m.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </nav>
      </div>

      {/* H-47: los avisos son del laboratorio (el servidor responde 403 sin un permiso de laboratorio): sin permisos no se piden. */}
      {delLaboratorio && <NotificationsPanel />}

      <div className="mx-1 hidden h-6 w-px bg-border sm:block" />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="flex shrink-0 items-center gap-1 rounded-md px-1 py-1.5 transition-colors hover:bg-muted" aria-label="Cuenta"
            title={[session?.display_name, rotuloCuenta(session)].filter(Boolean).join(' · ')}>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
              {initials(session?.display_name)}
            </span>
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="space-y-0.5">
            <span className="block text-sm">{session?.display_name}</span>
            <span className="block text-[11px] font-normal text-muted-foreground">{rotuloCuenta(session)}</span>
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
