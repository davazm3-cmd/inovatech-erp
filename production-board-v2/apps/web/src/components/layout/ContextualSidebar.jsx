import { MODULES } from '@/lib/orderConfig';
import { ToothMark } from './Sidebar';
import { useSession } from '@/lib/session';
import OrdenesSummary from './summaries/OrdenesSummary';
import ConfiguracionSummary from './summaries/ConfiguracionSummary';
import ActualizadoHace from './ActualizadoHace';

// Sidebar contextual global: mantiene cabecera (logo + nombre del laboratorio)
// consistente y cambia solo el cuerpo del resumen según el módulo activo.
// Cada métrica es navegación rápida: filtra o abre la vista correspondiente.
// Datos mock marcados como ejemplo en cada panel.
const ContextualSidebar = ({
  activeModule,
  orders,
  ordersSummary,
  summaryFilter,
  onSummaryFilter,
  onQuickNav,
  quickNav,
  flowModel,
  calculadoEn,
  onInicio,
}) => {
  const { session } = useSession();
  const moduleLabel = MODULES.find((m) => m.id === activeModule)?.label || 'Laboratorio';
  const navActiveKey = quickNav && quickNav.module === activeModule ? quickNav.key : null;

  const renderBody = () => {
    switch (activeModule) {
      case 'ordenes':
        return (
          <OrdenesSummary
            orders={orders}
            summary={ordersSummary}
            summaryFilter={summaryFilter}
            onSummaryFilter={onSummaryFilter}
          />
        );
      case 'configuracion':
        return <ConfiguracionSummary activeKey={navActiveKey} onNav={(key) => onQuickNav('configuracion', key)} />;
      default:
        // H-104: «Mi cuenta» no tiene resumen; ya no se muestra el aviso del prototipo («Resumen no disponible» con datos de ejemplo).
        return <div className="flex-1" />;
    }
  };

  return (
    <div className="flex h-full flex-col bg-card">
      {/* Cabecera consistente: logo + nombre del laboratorio */}
      {/* El logo lleva a la pantalla de inicio de la sesión (David, 2026-12-05). */}
      <button type="button" onClick={onInicio} aria-label="Ir al inicio" title="Ir al inicio" data-testid="logo-inicio-panel"
        className="flex h-16 shrink-0 items-center gap-3 border-b px-5 text-left transition-colors hover:bg-muted/40">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
          <ToothMark className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold leading-tight tracking-tight" data-testid="nombre-laboratorio">{session?.laboratory_name || 'Mancilla InovvaTech'}</p>
          <p className="truncate text-[11px] leading-tight text-muted-foreground">
            {moduleLabel}
          </p>
        </div>
      </button>

      {/* Cuerpo contextual por módulo */}
      {renderBody()}
      {/* Los resúmenes del panel son una foto compartida con hasta 1 minuto de atraso (P7 frescura). */}
      <ActualizadoHace
        iso={activeModule === 'ordenes' ? calculadoEn?.ordenes : null}
        className="shrink-0 px-5 pb-2 text-[11px] text-muted-foreground"
      />

    </div>
  );
};

export default ContextualSidebar;
