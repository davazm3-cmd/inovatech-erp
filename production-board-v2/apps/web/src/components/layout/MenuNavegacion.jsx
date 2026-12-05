import { cn } from '@/lib/utils';
import { useSession } from '@/lib/session';
import { ToothMark } from './Sidebar';

// Menú de tres rayas (bajo 1024 px; David, 2026-12-05, A4): navegación completa con todos los módulos que la sesión puede ver
// (Configuración incluida si se puede ver) y el abierto marcado. Elegir uno navega igual que la barra y cierra el menú.
const MenuNavegacion = ({ modules, activeModule, onSelect }) => {
  const { session } = useSession();
  return (
    <div className="flex h-full flex-col bg-card">
      <div className="flex h-16 shrink-0 items-center gap-3 border-b px-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
          <ToothMark className="h-5 w-5" />
        </div>
        <p className="min-w-0 truncate text-sm font-bold leading-tight tracking-tight" data-testid="menu-nombre-laboratorio">
          {session?.laboratory_name || 'Mancilla InovvaTech'}
        </p>
      </div>
      <nav aria-label="Módulos" className="min-h-0 flex-1 overflow-y-auto p-2">
        <ul data-testid="menu-navegacion" className="space-y-0.5">
          {modules.map((m) => {
            const activo = m.id === activeModule;
            return (
              <li key={m.id}>
                <button type="button" onClick={() => onSelect(m.id)} data-testid={`menu-modulo-${m.id}`}
                  aria-current={activo ? 'page' : undefined}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium transition-colors',
                    activo ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-muted'
                  )}>
                  <m.icon className="h-4 w-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                  {m.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
};

export default MenuNavegacion;
