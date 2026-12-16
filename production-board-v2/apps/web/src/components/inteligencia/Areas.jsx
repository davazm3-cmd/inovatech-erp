import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { useApiQuery } from '@/lib/useApi';
import { AvisoTotalParcial } from '@/components/inventarios/ui';
import { KpiGrid, Section, VistaConsulta, AvisoSinDatos, periodoTexto, useConsultaEconomica } from './shared.jsx';

// Áreas: una tarjeta por área (Finanzas, Inventario, Logística, Equipos) con solo sus cifras; el detalle de cada una vive en su módulo.
const Estado = VistaConsulta;

const Tarjeta = ({ id, titulo, descripcion, modulo, etiquetaIr, onNavigateModule, children }) => {
  const { can } = useSession();
  const ir = onNavigateModule && puedeAbrir(modulo, null, can);
  return (
    <div data-area={id}>
      <Section title={titulo} description={descripcion}
        action={ir && (
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => onNavigateModule(modulo)}>
            {etiquetaIr} <ArrowRight className="h-3 w-3" />
          </Button>
        )}>
        {children}
      </Section>
    </div>
  );
};

const Areas = ({ periodo, onDrilldown, onNavigateModule, economia }) => {
  const finanzas = useConsultaEconomica(`/inteligencia/finanzas?periodo=${periodo}`, economia);
  const inventario = useApiQuery(`/inteligencia/inventario?periodo=${periodo}`);
  const logistica = useApiQuery(`/inteligencia/logistica?periodo=${periodo}`);
  return (
    <div className="flex flex-col gap-8 px-4 py-5 sm:px-6">
      <Tarjeta id="finanzas" titulo="Finanzas" descripcion="Cartera y liquidez" modulo="finanzas" etiquetaIr="Ir a Finanzas" onNavigateModule={onNavigateModule}>
        <Estado consulta={finanzas} restringido="Tu sesión no puede ver importes.">
          {(d) => (d.kpis?.length
            ? <KpiGrid kpis={d.kpis} onDrilldown={onDrilldown} fuentes={d.fuentes} columns={4} />
            : <AvisoSinDatos>Sin datos en {periodoTexto(d.periodo)}.</AvisoSinDatos>)}
        </Estado>
      </Tarjeta>

      <Tarjeta id="inventario" titulo="Inventario" descripcion="Existencias, reorden y compras" modulo="inventarios" etiquetaIr="Ir a Inventarios" onNavigateModule={onNavigateModule}>
        <Estado consulta={inventario}>
          {(d) => (d.kpis?.length
            ? <><AvisoTotalParcial parcial={d.partial_total} /><KpiGrid kpis={d.kpis} onDrilldown={onDrilldown} fuentes={d.fuentes} columns={4} /></>
            : <AvisoSinDatos>Sin datos en {periodoTexto(d.periodo)}.</AvisoSinDatos>)}
        </Estado>
      </Tarjeta>

      <Tarjeta id="logistica" titulo="Logística" descripcion="Entregas, despachos y devoluciones" modulo="logistica" etiquetaIr="Ir a Logística" onNavigateModule={onNavigateModule}>
        <Estado consulta={logistica}>
          {(d) => (d.kpis?.length
            ? <KpiGrid kpis={d.kpis} onDrilldown={onDrilldown} fuentes={d.fuentes} columns={4} />
            : <AvisoSinDatos>Sin datos en {periodoTexto(d.periodo)}.</AvisoSinDatos>)}
        </Estado>
      </Tarjeta>

      <Tarjeta id="equipos" titulo="Equipos" descripcion="Estado, fallas, mantenimiento y bloqueos" modulo="equipos" etiquetaIr="Ir a Equipos" onNavigateModule={onNavigateModule}>
        <Estado consulta={logistica}>
          {(d) => (d.equipos?.kpis?.length
            ? <KpiGrid kpis={d.equipos.kpis} onDrilldown={onDrilldown} fuentes={d.fuentes} columns={4} />
            : <AvisoSinDatos>Sin datos de equipos por ahora.</AvisoSinDatos>)}
        </Estado>
      </Tarjeta>
    </div>
  );
};

export default Areas;
