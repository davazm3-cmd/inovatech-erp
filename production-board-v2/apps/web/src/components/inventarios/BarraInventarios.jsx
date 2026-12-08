import { Link } from 'react-router-dom';
import BarraPestanas from '@/components/ui/barra-pestanas';

// Barra de vistas de Inventarios (SPEC-INVENTARIOS RI-01 y RI-03, maqueta aprobada por David 2026-12-03): cinco vistas visibles
// (Existencias, Recepción, Consumo, Compras y Conteos) y las demás en «Más». La vista de «Más» abierta se muestra también en la
// barra. Cada vista lleva su `data-testid="inv-tab-<clave>"` una sola vez; la marcada lleva `aria-current="page"`. Al final de
// «Más», quien resuelve eventos de lectura ve el acceso a la cuarentena de eventos.
export const PRINCIPALES = ['existencias', 'recepcion', 'consumo', 'compras', 'conteos'];

export default function BarraInventarios({ tabs, value, onChange, counts = {}, left, right, cuarentena = false }) {
  const elemento = (t) => ({ id: t.id, label: t.label, conteo: counts[t.id], testid: `inv-tab-${t.id}`, activo: value === t.id, onSelect: () => onChange(t.id) });
  const siempreMas = tabs.filter((t) => !PRINCIPALES.includes(t.id)).map(elemento);
  return (
    <BarraPestanas testid="barra-pestanas-inventarios" etiqueta="Vistas de Inventarios" masTestid="inventarios-mas" left={left} right={right}
      principales={tabs.filter((t) => PRINCIPALES.includes(t.id)).map(elemento)} siempreMas={siempreMas}
      menuExtra={cuarentena && siempreMas.length > 0 ? (cerrar) => (
        <li role="none">
          <Link to="/inventario/cuarentena" role="menuitem" data-testid="inv-cuarentena-eventos" onClick={cerrar}
            className="flex h-10 w-full items-center rounded-lg px-3 text-[13.5px] hover:bg-muted">Cuarentena de eventos</Link>
        </li>
      ) : undefined} />
  );
}
