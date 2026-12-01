import { ArrowRight, Check, FileClock, ShieldCheck } from 'lucide-react';

// Acciones de una Unidad de Producción, compartidas por la tarjeta del tablero y el detalle de la unidad (SPEC-PRODUCCION
// RP-13 y RP-14): mismas reglas y permisos en los dos lugares. El servidor vuelve a validar permiso, revisión y compuertas.
export function movimientosUnidad(unit) {
  const nodos = unit.nodes || [];
  const actual = unit.nodeOrdinal ?? 0;
  return {
    posteriores: nodos.filter((n) => n.ordinal > actual + 1),
    anteriores: nodos.filter((n) => n.ordinal < actual),
    enCalidad: unit.stationKind === 'calidad',
    lista: unit.status === 'lista',
  };
}

export function accionPrincipal(unit, can, { onComplete, onDeliver, onInspect }) {
  const { enCalidad, lista } = movimientosUnidad(unit);
  const inspeccionar = can('calidad.inspeccionar');
  if (unit.delivered) return { label: 'Entregada', icon: Check, disabled: true, title: 'Unidad entregada: el tablero la muestra solo para consulta (Configuración › Reglas del tablero).' };
  if (unit.pendiente) return { label: 'Por incorporar', icon: FileClock, disabled: true, title: 'La orden aún no se aprueba o incorpora a producción (Órdenes de trabajo).' };
  if (lista) return { label: 'Entregar', icon: Check, run: () => onDeliver?.(unit), disabled: !can('ordenes.gestionar', 'logistica.operar'), className: 'bg-emerald-600 hover:bg-emerald-700' };
  if (enCalidad) {
    return { label: unit.calidad?.paso === 'RECHAZADO' ? 'Rechazada · ver calidad' : inspeccionar ? 'Inspeccionar' : 'Ver inspección', icon: ShieldCheck,
      run: () => onInspect?.(unit), disabled: !can('calidad.leer', 'calidad.inspeccionar'), variant: inspeccionar ? undefined : 'secondary' };
  }
  return { label: 'Completar estación', icon: ArrowRight, run: () => onComplete?.(unit), disabled: !can('produccion.operar') };
}

// Quién puede iniciar o regresar la unidad en su estación actual.
export function puedeIniciar(unit, can) {
  return can('produccion.operar') && !unit.pendiente && !unit.delivered && !unit.started && unit.status !== 'lista';
}
// CX-04 (David, 2026-11-30): todo regreso de unidad (también la corrección de ubicación) exige produccion.supervisar; sin él
// la acción no se muestra (el servidor responde 403).
export function puedeRegresar(unit, can) {
  return can('produccion.operar') && can('produccion.supervisar') && !unit.pendiente && !unit.delivered && movimientosUnidad(unit).anteriores.length > 0 && unit.status !== 'lista';
}
