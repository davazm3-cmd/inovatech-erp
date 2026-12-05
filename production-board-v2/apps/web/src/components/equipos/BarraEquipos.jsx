import BarraPestanas from '@/components/ui/barra-pestanas';


// Barra de vistas de Equipos (SPEC-EQUIPOS, maqueta aprobada por David 2026-12-03): tres vistas visibles (Por atender,
// Equipos y Mantenimiento) y las demás en «Más» (Uso real, Historial, Bloqueos, Vida útil y costos). La vista de «Más» que
// está abierta se muestra también en la barra. Es el único renglón de encabezado del módulo: a la izquierda «← Órdenes» y a
// la derecha el acceso, «Resumen» y «Actualizar» (David 2026-12-03: sin renglón de título aparte).
// Cada vista lleva su `data-tab` una sola vez (el menú «Más» queda en el documento, oculto mientras está cerrado).
export const PRINCIPALES = ['atender', 'equipos', 'mantenimiento'];

export default function BarraEquipos({ tabs, value, onChange, counts = {}, left, right }) {
  const elemento = (t) => ({ id: t.id, label: t.label, conteo: counts[t.id], dataTab: t.id, activo: value === t.id, onSelect: () => onChange(t.id) });
  return (
    <BarraPestanas testid="barra-pestanas-equipos" etiqueta="Vistas de Equipos" masTestid="equipos-mas" left={left} right={right}
      principales={tabs.filter((t) => PRINCIPALES.includes(t.id)).map(elemento)}
      siempreMas={tabs.filter((t) => !PRINCIPALES.includes(t.id)).map(elemento)} />
  );
}
