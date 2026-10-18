import { MODULES } from '@/lib/orderConfig';
import { ToothMark } from './Sidebar';
import { useSession } from '@/lib/session';
import OrdenesSummary from './summaries/OrdenesSummary';
import ProduccionSummary from './summaries/ProduccionSummary';
import EquiposSummary from './summaries/EquiposSummary';
import LogisticaSummary from './summaries/LogisticaSummary';
import InventariosSummary from './summaries/InventariosSummary';
import FinanzasSummary from './summaries/FinanzasSummary';
import InteligenciaSummary from './summaries/InteligenciaSummary';
import DentistasSummary from './summaries/DentistasSummary';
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
      case 'produccion':
        return <ProduccionSummary activeKey={navActiveKey} onNav={(key) => onQuickNav('produccion', key)} orders={orders} flowModel={flowModel} />;
      case 'equipos':
        return <EquiposSummary activeKey={navActiveKey} onNav={(key) => onQuickNav('equipos', key)} />;
      case 'logistica':
        return <LogisticaSummary activeKey={navActiveKey} onNav={(key) => onQuickNav('logistica', key)} />;
      case 'inventarios':
        return <InventariosSummary activeKey={navActiveKey} onNav={(key) => onQuickNav('inventarios', key)} />;
      case 'finanzas':
        return <FinanzasSummary activeKey={navActiveKey} onNav={(key) => onQuickNav('finanzas', key)} />;
      case 'inteligencia-negocios':
        return <InteligenciaSummary activeKey={navActiveKey} onNav={(key) => onQuickNav('inteligencia-negocios', key)} />;
      case 'dentistas':
        return <DentistasSummary activeKey={navActiveKey} onNav={(key) => onQuickNav('dentistas', key)} />;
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
      <div className="flex h-16 shrink-0 items-center gap-3 border-b px-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
          <ToothMark className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold leading-tight tracking-tight" data-testid="nombre-laboratorio">{session?.laboratory_name || 'LAB INOVATECH'}</p>
          <p className="truncate text-[11px] leading-tight text-muted-foreground">
            <span className="font-semibold text-primary">LABDEN 2.0</span> · {moduleLabel}
          </p>
        </div>
      </div>

      {/* Cuerpo contextual por módulo */}
      {renderBody()}
      {/* Los resúmenes del panel son una foto compartida con hasta 1 minuto de atraso (P7 frescura). */}
      <ActualizadoHace
        iso={activeModule === 'ordenes' ? calculadoEn?.ordenes : activeModule === 'produccion' ? calculadoEn?.produccion : null}
        className="shrink-0 px-5 pb-2 text-[11px] text-muted-foreground"
      />

      <div className="shrink-0 border-t px-5 py-3.5">
        <p className="text-[11px] text-muted-foreground">LABDEN 2.0 · Sistema Operativo de Flujo · v2.5.0</p>
        <p className="text-[10px] text-muted-foreground">Sistema Operativo de Flujo para laboratorios dentales</p>
      </div>
    </div>
  );
};

export default ContextualSidebar;
