import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { usePaginator } from './consultas';
import { Valor, Instante, ErrorProyectado, SeccionPaginada } from './Valores';

// Bandeja: GET /inventario/eventos/cuarentena. Sin filtros ni búsqueda: el servidor no los admite.
export default function Bandeja({ onAuth, selectedId }) {
  const [rev, setRev] = useState(0);
  const path = useCallback((cursor) => `/inventario/eventos/cuarentena?limit=20${cursor ? `&cursor=${cursor}` : ''}`, []);
  const p = usePaginator(`cuarentena|${rev}`, path, onAuth);
  const { load } = p;
  useEffect(() => { load(); }, [load, rev]);
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-semibold">Eventos en cuarentena</h2>
      <Button variant="outline" onClick={() => setRev((r) => r + 1)}>Actualizar bandeja</Button>
    </div>
    <p className="text-sm">Cada página se evalúa al pedirla. Un evento que entre en cuarentena después aparece al actualizar la bandeja.</p>
    <SeccionPaginada titulo="Bandeja de cuarentena" naturaleza="Estado actual al instante de cada página" paginator={p} paginatorName="bandeja"
      consultar="Consultar bandeja" vacio="No hay eventos en cuarentena."
      columnas={['Evento', 'Orden', 'Tipo', 'Esquema', 'En cuarentena desde', 'Intentos', 'Error', 'Versión seleccionada', 'Candidatura']}
      fila={(e) => <tr key={e.event_id} data-event-id={e.event_id} aria-current={e.event_id === selectedId ? 'true' : undefined} className="border-t align-top">
        <td><Link className="underline" to={`/inventario/cuarentena/${e.event_id}`} aria-label={`Abrir evento ${e.event_id}`}>{e.event_id}</Link></td>
        <td>{e.order_id}</td>
        <td><Valor value={e.type} field="type" ooc={e.out_of_contract_fields} /></td>
        <td><Valor value={e.schema_version} field="schema_version" ooc={e.out_of_contract_fields} /></td>
        <td><Instante value={e.quarantined_at} /></td>
        <td>{e.attempt_count}</td>
        <td data-error-code={e.error?.code}><ErrorProyectado error={e.error} /></td>
        <td><Valor value={e.selected_resolution_version} empty="Ninguna" /></td>
        <td>{e.resolution_admitted ? 'Candidata (informativo)' : 'No candidata'}</td>
      </tr>} />
  </div>;
}
