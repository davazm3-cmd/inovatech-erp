import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet';
import { ArrowLeft, CalendarRange, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useSession } from '@/lib/session';
import { useApiQuery } from '@/lib/useApi';
import Subvistas from '@/components/inventarios/Subvistas';
import BarraInteligencia from './BarraInteligencia';
import { DrilldownPanel } from './shared.jsx';
import Hoy from './Hoy';
import Produccion from './Produccion';
import ProductividadCalidad from './ProductividadCalidad';
import Calidad from './Calidad';
import Rentabilidad from './Rentabilidad';
import Clientes from './Clientes';
import Areas from './Areas';
import Estrategias from './Estrategias';
import SaludDato from './SaludDato';
import Operacional from './Operacional';

// Siete vistas (SPEC-INTELIGENCIA, maqueta aprobada por David 2026-12-03): cinco en la barra y Áreas y Confianza de los datos en «Más».
const TABS = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'produccion', label: 'Producción' },
  { id: 'calidad', label: 'Calidad' },
  { id: 'ventas', label: 'Ventas y clientes' },
  { id: 'metas', label: 'Metas y estrategias' },
  { id: 'areas', label: 'Áreas' },
  { id: 'confianza', label: 'Confianza de los datos' },
];

// Subvistas de cada vista, con su testid `bi-sub-<subclave>`.
const SUBVISTAS = {
  produccion: [{ id: 'flujo', label: 'Flujo y pronóstico' }, { id: 'periodo', label: 'Producción del periodo' }],
  calidad: [{ id: 'calidad', label: 'Calidad' }, { id: 'estacion', label: 'Por estación y persona' }],
  ventas: [{ id: 'rentabilidad', label: 'Rentabilidad' }, { id: 'clientes', label: 'Clientes' }],
};
const SUB_INICIAL = { produccion: 'flujo', calidad: 'calidad', ventas: 'rentabilidad' };

// Claves de dirección y de enlace anteriores → vista y subvista.
const VISTA_DE = {
  operacional: 'produccion', productividad: 'calidad', rentabilidad: 'ventas', clientes: 'ventas',
  finanzas: 'areas', inventario: 'areas', logistica: 'areas', estrategias: 'metas', salud: 'confianza',
};
const SUBVISTA_DE = { operacional: 'flujo', productividad: 'estacion', rentabilidad: 'rentabilidad', clientes: 'clientes' };
export const vistaInteligencia = (key) => {
  const tab = VISTA_DE[key] ?? key;
  if (!TABS.some((t) => t.id === tab)) return null;
  return { tab, sub: SUBVISTA_DE[key] };
};

// Periodo solo donde la lectura lo usa.
const conPeriodo = (tab, sub) => tab === 'areas' || tab === 'calidad' || tab === 'ventas' || (tab === 'produccion' && sub === 'periodo');

// Periodos ofrecidos antes de leer el resumen (las etiquetas definitivas vienen de él).
const PERIODOS_BASE = [
  { id: 'hoy', etiqueta: 'Hoy' }, { id: 'semana', etiqueta: 'Semana en curso' }, { id: 'mes', etiqueta: 'Mes en curso' },
  { id: '30d', etiqueta: 'Últimos 30 días' }, { id: '90d', etiqueta: 'Últimos 90 días' },
];

// Inteligencia de negocios: lectura de solo consulta sobre los datos del laboratorio. Cada vista consulta su lectura en
// /api/v1/inteligencia/*; lo operativo «ahora» usa el modelo de flujo del tablero (`flowModel`). Metas y estrategias solo se
// editan con inteligencia.gestionar; los importes con ordenes.economia o finanzas.leer.
const InteligenciaPage = ({ volver, quickNav, flowModel, onNavigateModule }) => {
  const { can } = useSession();
  const [tab, setTab] = useState('hoy');
  const [sub, setSub] = useState({});
  const [version, setVersion] = useState(0);
  const [periodo, setPeriodo] = useState(null);
  const [drill, setDrill] = useState({ kpi: null, open: false, filtros: null });
  const resumen = useApiQuery('/inteligencia/resumen');
  const economia = can('ordenes.economia', 'finanzas.leer');
  const costos = can('inventario.costos');
  const gestionar = can('inteligencia.gestionar');
  const subActual = sub[tab] ?? SUB_INICIAL[tab];
  const usaPeriodo = conPeriodo(tab, subActual);
  // Sin resumen (error de lectura) se usa 30 días como preferencia; el servidor valida el periodo.
  const periodoActual = periodo ?? resumen.data?.periodo_default ?? (resumen.error ? '30d' : null);
  const periodos = resumen.data?.periodos ?? PERIODOS_BASE;

  // Navegación rápida desde el panel lateral y enlaces de otros módulos.
  useEffect(() => {
    if (!quickNav || quickNav.module !== 'inteligencia-negocios' || !quickNav.key) return;
    const v = vistaInteligencia(quickNav.key);
    if (!v) return;
    setTab(v.tab);
    const destino = v.sub ?? SUB_INICIAL[v.tab];
    if (destino) setSub((s) => ({ ...s, [v.tab]: destino }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickNav?.nonce]);

  const openDrill = (kpi, filtros = null) => setDrill({ kpi, open: true, filtros });
  const props = { periodo: periodoActual, onDrilldown: openDrill, resumen: resumen.data, economia, costos, gestionar, onNavigateModule };
  // AUD-66: «← Órdenes», o «← Inicio» para quien no ve Órdenes; no aparece en su pantalla de inicio.
  const regreso = volver?.(tab);
  const subvistas = SUBVISTAS[tab];

  const renderVista = () => {
    // Las vistas con periodo esperan el periodo por defecto (o el elegido) antes de consultar.
    if (usaPeriodo && !periodoActual) return null;
    switch (tab) {
      case 'hoy': return <Hoy {...props} />;
      case 'produccion': return subActual === 'periodo' ? <Produccion {...props} model={flowModel} /> : <Operacional model={flowModel} {...props} />;
      case 'calidad': return subActual === 'estacion' ? <ProductividadCalidad {...props} /> : <Calidad {...props} flowModel={flowModel} />;
      case 'ventas': return subActual === 'clientes' ? <Clientes {...props} /> : <Rentabilidad {...props} />;
      case 'metas': return <Estrategias {...props} />;
      case 'areas': return <Areas {...props} />;
      case 'confianza': return <SaludDato {...props} />;
      default: return null;
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Inteligencia de Negocios · Mancilla InovvaTech</title>
        <meta
          name="description"
          content="Inteligencia de negocios del laboratorio: qué pasa hoy, producción, calidad, ventas y clientes, metas y estrategias, áreas y qué tan confiables son los datos."
        />
      </Helmet>

      {/* Un solo renglón: regreso, vistas, periodo (solo donde aplica) y Actualizar. */}
      <BarraInteligencia
        tabs={TABS}
        value={tab}
        onChange={setTab}
        left={regreso && (
          <Button variant="ghost" size="sm" className="h-8 gap-1 px-2 text-muted-foreground" onClick={regreso.ir} data-testid="modulo-volver"
            title={regreso.etiqueta === 'Órdenes' ? 'Volver a Órdenes de trabajo' : 'Volver a tu pantalla de inicio'} aria-label={regreso.etiqueta}>
            <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">{regreso.etiqueta}</span>
          </Button>
        )}
        right={(
          <div className="flex shrink-0 items-center gap-1.5">
            {usaPeriodo && (
              <div className="flex items-center gap-1.5">
                <CalendarRange className="h-3.5 w-3.5 text-muted-foreground" />
                <Select value={periodoActual ?? ''} onValueChange={setPeriodo}>
                  <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Periodo de análisis">
                    <SelectValue placeholder="Periodo" />
                  </SelectTrigger>
                  <SelectContent>
                    {periodos.map((p) => <SelectItem key={p.id} value={p.id}>{p.etiqueta}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <Button variant="ghost" size="sm" className="h-8 shrink-0 gap-1.5 px-2 text-xs text-muted-foreground" onClick={() => setVersion((v) => v + 1)}
              data-testid="inteligencia-actualizar">
              <RefreshCw className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Actualizar</span>
            </Button>
          </div>
        )}
      />

      {subvistas && (
        <Subvistas ariaLabel={TABS.find((t) => t.id === tab)?.label} value={subActual} onChange={(v) => setSub((s) => ({ ...s, [tab]: v }))}
          opciones={subvistas.map((o) => ({ ...o, testId: `bi-sub-${o.id}` }))} />
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto" key={`${tab}-${subActual ?? ''}-${version}`}>{renderVista()}</div>

      <DrilldownPanel kpi={drill.kpi} open={drill.open} filtros={drill.filtros} periodo={periodoActual} onClose={() => setDrill((d) => ({ ...d, open: false }))} />
    </div>
  );
};

export default InteligenciaPage;
