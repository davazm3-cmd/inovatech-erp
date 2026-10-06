import { useMemo } from 'react';
import { groupUnitsByStation } from '@/lib/flow';
import StationColumn from './StationColumn';

// Tablero de Flujo: las estaciones se mantienen (Escaneo → Entrega), pero lo
// que fluye son Unidades de Producción y cada columna expone sus métricas.
//
// El contenedor que hace scroll (vertical y horizontal) es el padre
// (`.board-scroll` en ProduccionPage): así los encabezados de estación pueden
// ser sticky y la barra horizontal gruesa queda siempre al pie del área visible.
// Las columnas se estiran a la altura de la más larga (items-stretch): así el
// encabezado de una estación con pocas UP también permanece visible al bajar.
const FlowBoard = ({ units, stations, constraintId, onComplete, onMove, onReturn, onOpenTimeline, onOpenStation, onStart, onDeliver, onInspect }) => {
  const grouped = useMemo(() => groupUnitsByStation(units), [units]);
  return (
    <div className="flex min-w-max items-stretch gap-3.5 px-4 pb-4 pt-3 sm:px-6">
      {stations.map((st) => (
        <StationColumn
          key={st.id}
          station={st}
          units={grouped[st.id] || []}
          isConstraint={st.id === constraintId}
          onComplete={onComplete}
          onMove={onMove}
          onReturn={onReturn}
          onOpenTimeline={onOpenTimeline}
          onOpenStation={onOpenStation}
          onStart={onStart}
          onDeliver={onDeliver}
          onInspect={onInspect}
        />
      ))}
    </div>
  );
};

export default FlowBoard;
