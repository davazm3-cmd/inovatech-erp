import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';

const MODULE_DETAILS = {
  produccion: {
    description: 'Planificación de la carga de trabajo por estación, operario y turno.',
    features: ['Programación de estaciones', 'Tiempos por operario', 'Capacidad diaria'],
  },
  calidad: {
    description: 'Control de calidad final, registro de retrabajos y trazabilidad de cada caso.',
    features: ['Inspección final', 'Registro de retrabajos', 'Trazabilidad de materiales'],
  },
  equipos: {
    description: 'Estado y mantenimiento de fresadoras, escáneres e impresoras del laboratorio.',
    features: ['Estado de fresadoras', 'Mantenimiento programado', 'Historial de incidencias'],
  },
  logistica: {
    description: 'Rutas de reparto, recogidas en clínica y confirmación de entregas.',
    features: ['Rutas de reparto', 'Recogidas en clínica', 'Confirmación de entrega'],
  },
  inventarios: {
    description: 'Stock de materiales, alertas de reposición y control de lotes.',
    features: ['Stock de materiales', 'Alertas de reposición', 'Lotes y caducidades'],
  },
  finanzas: {
    description: 'Cuentas por cobrar, listas de precios y facturación mensual por clínica.',
    features: ['Cuentas por cobrar', 'Listas de precios', 'Facturación mensual'],
  },
  'inteligencia-negocios': {
    description: 'Indicadores y análisis para comprender el rendimiento operativo y comercial del laboratorio.',
    features: ['Indicadores de producción', 'Análisis por clínica', 'Tendencias y reportes'],
  },
  dentistas: {
    description: 'Directorio de clínicas y doctores, con preferencias e historial de casos.',
    features: ['Directorio de clínicas', 'Preferencias por doctor', 'Historial de casos'],
  },
  configuracion: {
    description: 'Usuarios, roles, estaciones del flujo productivo y catálogos del laboratorio.',
    features: ['Usuarios y roles', 'Estaciones y flujos', 'Catálogos del laboratorio'],
  },
};

const ModulePlaceholder = ({ module, volver }) => {
  if (!module) return null;
  // AUD-66: vuelve a Órdenes, o a la pantalla de inicio para quien no ve Órdenes.
  const regreso = volver?.(null);
  const Icon = module.icon;
  const details = MODULE_DETAILS[module.id] || { description: '', features: [] };

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 py-10">
      <div className="w-full max-w-lg text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border bg-card text-primary shadow-sm">
          <Icon className="h-6 w-6" strokeWidth={1.7} />
        </div>
        <h1 className="mt-5 text-xl font-bold tracking-tight">{module.label}</h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
          {details.description}
        </p>

        <div className="mx-auto mt-6 grid max-w-md gap-2 text-left">
          {details.features.map((f) => (
            <div
              key={f}
              className="flex items-center gap-2.5 rounded-lg border bg-card px-3.5 py-2.5 text-[13px] text-foreground/80"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" />
              {f}
            </div>
          ))}
        </div>

        <p className="mt-6 text-xs text-muted-foreground">
          Módulo en preparación — la vista de Órdenes de trabajo está operativa.
        </p>
        {regreso && (
          <Button variant="outline" className="mt-4 gap-2 bg-card" onClick={regreso.ir}>
            <ArrowLeft className="h-4 w-4" />
            {regreso.etiqueta === 'Órdenes' ? 'Volver a órdenes de trabajo' : 'Volver al inicio'}
          </Button>
        )}
      </div>
    </div>
  );
};

export default ModulePlaceholder;
