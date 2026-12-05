import BarraPestanas from '@/components/ui/barra-pestanas';


// Barra de vistas de Logística (SPEC-LOGISTICA RL-01 y RL-03, maqueta aprobada por David 2026-12-03): cuatro vistas visibles
// (Tablero, Envíos, Rutas y Entregas) y las demás en «Más». La vista de «Más» que está abierta se muestra también en la barra.
// Es el único renglón de encabezado del módulo: a la izquierda «← Órdenes» y a la derecha «Resumen» y «Actualizar».
// Cada vista lleva su `data-testid="tab-<clave>"` una sola vez (el menú «Más» queda en el documento, oculto mientras está
// cerrado); la marcada lleva `aria-current="page"`.
export const PRINCIPALES = ['tablero', 'envios', 'rutas', 'entregas'];

export default function BarraLogistica({ tabs, value, onChange, counts = {}, left, right }) {
  const elemento = (t) => ({ id: t.id, label: t.label, conteo: counts[t.id], testid: `tab-${t.id}`, activo: value === t.id, onSelect: () => onChange(t.id) });
  return (
    <BarraPestanas testid="barra-pestanas-logistica" etiqueta="Vistas de Logística" masTestid="logistica-mas" left={left} right={right}
      principales={tabs.filter((t) => PRINCIPALES.includes(t.id)).map(elemento)}
      siempreMas={tabs.filter((t) => !PRINCIPALES.includes(t.id)).map(elemento)} />
  );
}
