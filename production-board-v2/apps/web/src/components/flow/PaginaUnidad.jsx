import { useState } from 'react';
import { RefreshCw, Stethoscope } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FichaRegistro } from '@/components/ui/ficha-registro';
import { SpecialtyBadge } from '@/components/shared/SpecialtyBadge';
import { cn } from '@/lib/utils';
import { SlaChip } from './shared';
import {
  useDatosUnidad, Seccion, SeccionDondeVa, SeccionContenido, SeccionTiempos, SeccionMateriales, SeccionRegresos, SeccionLineaTiempo, AccionesUnidad,
} from './DetalleUnidad';

// Página completa de la Unidad de Producción (Paneles Fase 5, David 2026-12-05): modelo de las fichas de Inventarios y Equipos
// (FichaRegistro). Estaciones (ruta y avance), contenido para la estación, tiempos, materiales, regresos y retrabajos y línea de
// tiempo, con las mismas acciones del panel y de la tarjeta (AccionesUnidad: mismas reglas y permisos; el servidor valida).
// `volver`: { etiqueta, onClick }. La sección abierta no va en la dirección (solo `registro` y `vista`).
const SECCIONES = [
  { id: 'estaciones', label: 'Estaciones' },
  { id: 'contenido', label: 'Contenido' },
  { id: 'tiempos', label: 'Tiempos' },
  { id: 'materiales', label: 'Materiales' },
  { id: 'regresos', label: 'Regresos y retrabajos' },
  { id: 'historia', label: 'Línea de tiempo' },
];

const PaginaUnidad = ({ unit, volver, onOpenOrder, onComplete, onStart, onReturn, onMove, onDeliver, onInspect, onOpenInventarios }) => {
  const [seccion, setSeccion] = useState('estaciones');
  const datos = useDatosUnidad(unit, true);
  if (!unit) return null;
  return (
    <FichaRegistro
      testId="up-pagina"
      volver={{ etiqueta: volver.etiqueta, onClick: volver.onClick, testId: 'up-pagina-volver' }}
      codigo={unit.id}
      insignias={<><SpecialtyBadge category={unit.category} /><SlaChip sla={unit.sla} /></>}
      titulo={<>{unit.tipo}{unit.detalle ? <span className="font-normal text-muted-foreground"> · {unit.detalle}</span> : null}</>}
      subtitulo={(
        <span className="flex flex-wrap items-center gap-x-1.5">
          <span className="text-foreground/80">{unit.paciente}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1"><Stethoscope className="h-3 w-3" /> {unit.dentista}</span>
          <span aria-hidden="true">·</span>
          {onOpenOrder && unit.orderId ? (
            <button type="button" onClick={() => onOpenOrder(unit)} data-testid="abrir-orden-desde-unidad" className="font-medium text-primary underline-offset-2 hover:underline">
              Orden <span className="font-mono">{unit.orderCode}</span> ›
            </button>
          ) : <span>Orden <span className="font-mono">{unit.orderCode}</span></span>}
        </span>
      )}
      acciones={<>
        <AccionesUnidad unit={unit} onComplete={onComplete} onStart={onStart} onReturn={onReturn} onMove={onMove} onDeliver={onDeliver}
          onInspect={onInspect} testIdPrefijo="up-pagina" />
        <Button variant="ghost" size="sm" className="h-9 gap-1.5 text-xs text-muted-foreground" onClick={datos.recargar}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Actualizar contenido y eventos
        </Button>
      </>}
      pestanas={SECCIONES} pestana={seccion} onPestana={setSeccion} idBase="up" etiquetaPestanas="Secciones de la unidad de producción"
      testIdPestana={(id) => `up-pagina-seccion-${id}`} relleno={false}
    >
      {seccion === 'estaciones' && <>
        <SeccionDondeVa unit={unit} datos={datos} />
        <Seccion titulo="Ruta y avance" className="border-b-0">
          <ol className="divide-y rounded-lg border text-[13px]" aria-label="Estaciones de la ruta">
            {datos.route.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-3 py-2" aria-current={s.current ? 'step' : undefined}>
                <span className="w-5 shrink-0 font-mono text-xs text-muted-foreground">{s.id}</span>
                <span className={cn('min-w-0 flex-1', s.current && 'font-semibold')}>{s.label}</span>
                <span className={cn('shrink-0 text-xs', s.done ? 'text-emerald-700' : s.current ? 'font-medium text-primary' : 'text-muted-foreground')}>
                  {s.done ? 'Hecho' : s.current ? 'Aquí está' : 'Pendiente'}
                </span>
              </li>
            ))}
          </ol>
        </Seccion>
      </>}
      {seccion === 'contenido' && <SeccionContenido datos={datos} />}
      {seccion === 'tiempos' && <SeccionTiempos unit={unit} datos={datos} />}
      {seccion === 'materiales' && <SeccionMateriales unit={unit} datos={datos} onOpenInventarios={onOpenInventarios} />}
      {seccion === 'regresos' && <SeccionRegresos datos={datos} />}
      {seccion === 'historia' && <SeccionLineaTiempo datos={datos} />}
    </FichaRegistro>
  );
};

export default PaginaUnidad;
