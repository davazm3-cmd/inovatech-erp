import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet';
import { ArrowLeft, CalendarRange, Eye, Lock, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import BarraDesplazable from '@/components/ui/barra-desplazable';
import { useSession } from '@/lib/session';
import { useApiQuery } from '@/lib/useApi';
import { DrilldownPanel } from './shared.jsx';
import Hoy from './Hoy';
import Produccion from './Produccion';
import ProductividadCalidad from './ProductividadCalidad';
import Calidad from './Calidad';
import Rentabilidad from './Rentabilidad';
import Clientes from './Clientes';
import Finanzas from './Finanzas';
import InventarioCompras from './InventarioCompras';
import LogisticaActivos from './LogisticaActivos';
import Estrategias from './Estrategias';
import SaludDato from './SaludDato';
import Operacional from './Operacional';

const TABS = [
  { id: 'operacional', label: 'Inteligencia Operacional' },
  { id: 'hoy', label: 'Hoy' },
  { id: 'produccion', label: 'Producción', periodo: true },
  { id: 'productividad', label: 'Productividad y calidad', periodo: true },
  { id: 'calidad', label: 'Calidad', periodo: true },
  { id: 'rentabilidad', label: 'Rentabilidad', periodo: true },
  { id: 'clientes', label: 'Clientes', periodo: true },
  { id: 'finanzas', label: 'Finanzas', periodo: true },
  { id: 'inventario', label: 'Inventario/Compras', periodo: true },
  { id: 'logistica', label: 'Logística/Activos', periodo: true },
  { id: 'estrategias', label: 'Estrategias' },
  { id: 'salud', label: 'Salud del dato' },
];
// Periodos ofrecidos antes de leer el resumen del servidor (las etiquetas definitivas vienen de él).
const PERIODOS_BASE = [
  { id: 'hoy', etiqueta: 'Hoy' }, { id: 'semana', etiqueta: 'Semana en curso' }, { id: 'mes', etiqueta: 'Mes en curso' },
  { id: '30d', etiqueta: 'Últimos 30 días' }, { id: '90d', etiqueta: 'Últimos 90 días' },
];

// Inteligencia de Negocios: capa transversal DERIVADA y de solo lectura sobre los hechos del laboratorio. Cada pestaña
// consulta su lectura en /api/v1/inteligencia/*; lo operativo «ahora» (flujo, capacidad, restricción) usa el modelo de
// flujo real del tablero (`flowModel`). Permisos: inteligencia.leer para ver; inteligencia.gestionar para metas,
// estrategias y pronósticos; la economía de ventas solo con ordenes.economia o finanzas.leer y los costos de inventario
// solo con inventario.costos (el servidor los omite sin el permiso que corresponde).
const InteligenciaPage = ({ volver, quickNav, flowModel, onNavigateModule }) => {
  const { can } = useSession();
  const [tab, setTab] = useState('operacional');
  const [periodo, setPeriodo] = useState(null);
  const [drill, setDrill] = useState({ kpi: null, open: false, filtros: null });
  const resumen = useApiQuery('/inteligencia/resumen');
  const economia = can('ordenes.economia', 'finanzas.leer');
  const costos = can('inventario.costos');
  const gestionar = can('inteligencia.gestionar');
  // Sin resumen (error de lectura) se usa 30 días como preferencia de presentación; el servidor valida el periodo.
  const periodoActual = periodo ?? resumen.data?.periodo_default ?? (resumen.error ? '30d' : null);
  const periodos = resumen.data?.periodos ?? PERIODOS_BASE;
  const tabDef = TABS.find((t) => t.id === tab);

  // Navegación rápida desde el panel lateral contextual.
  useEffect(() => {
    if (quickNav && quickNav.module === 'inteligencia-negocios' && quickNav.key) setTab(quickNav.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickNav?.nonce]);

  const openDrill = (kpi, filtros = null) => setDrill({ kpi, open: true, filtros });
  const props = { periodo: periodoActual, onDrilldown: openDrill, resumen: resumen.data, economia, costos, gestionar, onNavigateModule };
  // AUD-66: «← Órdenes», o «← Inicio» para quien no ve Órdenes; no aparece en su pantalla de inicio.
  const regreso = volver?.(tab);

  const renderTab = () => {
    // Las pestañas con periodo esperan el periodo por defecto configurado (o el elegido) antes de consultar.
    if (tabDef?.periodo && !periodoActual) return null;
    switch (tab) {
      case 'operacional': return <Operacional model={flowModel} {...props} />;
      case 'hoy': return <Hoy {...props} />;
      case 'produccion': return <Produccion {...props} model={flowModel} />;
      case 'productividad': return <ProductividadCalidad {...props} />;
      case 'calidad': return <Calidad {...props} />;
      case 'rentabilidad': return <Rentabilidad {...props} />;
      case 'clientes': return <Clientes {...props} />;
      case 'finanzas': return <Finanzas {...props} />;
      case 'inventario': return <InventarioCompras {...props} />;
      case 'logistica': return <LogisticaActivos {...props} />;
      case 'estrategias': return <Estrategias {...props} />;
      case 'salud': return <SaludDato {...props} />;
      default: return null;
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Inteligencia de Negocios · LAB INOVATECH</title>
        <meta
          name="description"
          content="Inteligencia Operacional y tablero ejecutivo BI derivados de los hechos del laboratorio: hoy, producción, calidad, rentabilidad, clientes, finanzas, inventario, logística, estrategias y salud del dato, con fórmula, periodo, comparador, frescura, cobertura y hechos autorizados."
        />
      </Helmet>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          {regreso && (
            <>
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-muted-foreground" onClick={regreso.ir} data-testid="modulo-volver">
                <ArrowLeft className="h-4 w-4" /> {regreso.etiqueta}
              </Button>
              <div className="hidden h-5 w-px bg-border sm:block" />
            </>
          )}
          <div>
            <h1 className="text-base font-bold tracking-tight">Inteligencia de Negocios</h1>
            <p className="text-[11px] text-muted-foreground">Inteligencia Operacional · capa transversal derivada · datos en línea del laboratorio</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <CalendarRange className="h-3.5 w-3.5 text-muted-foreground" />
            <Select value={periodoActual ?? ''} onValueChange={setPeriodo} disabled={!tabDef?.periodo}>
              <SelectTrigger className="h-8 w-[180px] text-xs" aria-label="Periodo de análisis">
                {tabDef?.periodo ? <SelectValue placeholder="Periodo" /> : <span className="text-muted-foreground">Al corte (sin periodo)</span>}
              </SelectTrigger>
              <SelectContent>
                {periodos.map((p) => <SelectItem key={p.id} value={p.id}>{p.etiqueta}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <span
            className={cn('inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium',
              economia ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-800')}
            title={economia ? 'Tu perfil ve importes (economía de órdenes o finanzas).' : 'Tu perfil no ve importes: el servidor omite la información económica.'}
          >
            {economia ? <ShieldCheck className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            {economia ? 'Con economía' : 'Sin economía'}
          </span>
          <span
            className={cn('inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium',
              costos ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-800')}
            title={costos ? 'Tu perfil ve costos de inventario (valuación y compras).' : 'Tu perfil no ve costos de inventario: el servidor los omite.'}
            data-costos={costos ? 'si' : 'no'}
          >
            {costos ? <ShieldCheck className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            {costos ? 'Con costos' : 'Sin costos'}
          </span>
        </div>
      </div>

      <BarraDesplazable className="flex shrink-0 items-center gap-0.5 border-b bg-card px-3 sm:px-5" role="tablist" aria-label="Vistas de Inteligencia" testId="barra-pestanas-inteligencia">
        {TABS.map((t) => {
          const active = t.id === tab;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={cn('relative flex h-10 shrink-0 items-center whitespace-nowrap px-3 text-[13px] font-medium transition-colors',
                active ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}
            >
              {t.label}
              {active && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-t-full bg-primary" />}
            </button>
          );
        })}
      </BarraDesplazable>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground sm:px-6">
        <Eye className="h-3.5 w-3.5 shrink-0" />
        <p>
          BI es una capa transversal derivada: solo lee hechos autorizados. No captura, corrige ni modifica operación.
          No ejecuta decisiones automáticas.
        </p>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{renderTab()}</div>

      <DrilldownPanel kpi={drill.kpi} open={drill.open} filtros={drill.filtros} periodo={periodoActual} onClose={() => setDrill((d) => ({ ...d, open: false }))} />
    </div>
  );
};

export default InteligenciaPage;
