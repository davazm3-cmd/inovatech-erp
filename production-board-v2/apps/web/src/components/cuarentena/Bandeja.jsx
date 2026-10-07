import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useCommand } from '@/lib/useApi';
import { MENSAJE_INCIERTO } from '@/lib/intentos';
import { usePaginator, authStatus } from './consultas';
import { Valor, Instante, ErrorProyectado, SeccionPaginada } from './Valores';

// Textos del reintento definidos por la interfaz (nunca texto crudo del servidor).
export const REINTENTO_TEXTOS = {
  ayuda: 'Reintentar devuelve el evento a la cola del procesador con el contador en cero, sin cambiar su demanda. Úselo cuando la causa ya se corrigió (por ejemplo, un artículo o almacén reactivado, o un error técnico pasajero). Queda en la bitácora con su motivo.',
  hecho: 'Evento reintentado: volvió a la cola del procesador. Si la causa sigue, regresará a cuarentena.',
  ESTADO_CAMBIADO: 'El estado del evento cambió desde la consulta. Actualice la bandeja y vuelva a intentarlo.',
  EVENTO_NO_EN_CUARENTENA: 'El evento ya no está en cuarentena. Actualice la bandeja.',
  EVENTO_PUBLICADO: 'El evento ya fue procesado. Actualice la bandeja.',
  REQUIERE_RESOLUCION: 'Este evento no se reintenta: un trabajo crítico sin demanda se libera con una resolución autorizada.',
  MOTIVO_REQUERIDO: 'Escriba el motivo del reintento.',
};
const textoFallo = (e) => (e?.incierto ? MENSAJE_INCIERTO : REINTENTO_TEXTOS[e?.code] ?? `No se pudo reintentar (${e?.code ?? `HTTP ${e?.status ?? '—'}`}).`);

// Reintento de un evento en cuarentena sin resolución de demanda (POST /inventario/eventos/:id/reintento, H-14). Exige motivo
// y el token de estado leído en la bandeja: si el evento cambió, el servidor lo rechaza (ESTADO_CAMBIADO).
function Reintento({ evento, enviar, onAuth, onHecho }) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [nota, setNota] = useState('');
  const [busy, setBusy] = useState(false);
  if (!evento.retry_admitted) return <span className="text-muted-foreground">{evento.resolution_admitted ? 'Se libera con una resolución' : 'Sin acción'}</span>;
  async function confirmar() {
    if (busy) return;
    if (!motivo.trim()) { setNota(REINTENTO_TEXTOS.MOTIVO_REQUERIDO); return; }
    setBusy(true); setNota('');
    try {
      await enviar(`/inventario/eventos/${evento.event_id}/reintento`, { expected_state_token: evento.state_token, reason: motivo.trim() });
      onHecho(REINTENTO_TEXTOS.hecho);
    } catch (e) {
      const status = authStatus(e);
      if (status) onAuth(status); else setNota(textoFallo(e));
    } finally { setBusy(false); }
  }
  if (!abierto) return <Button variant="outline" size="sm" onClick={() => setAbierto(true)} aria-label={`Reintentar evento ${evento.event_id}`}>Reintentar evento</Button>;
  return <div className="space-y-2" data-reintento={evento.event_id}>
    <p className="text-xs">{REINTENTO_TEXTOS.ayuda}</p>
    <label className="block text-xs">Motivo del reintento
      <textarea className="mt-1 w-full rounded-md border border-input bg-background px-2 py-1 text-sm" maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
    </label>
    {nota && <p role="alert" className="text-xs text-red-700">{nota}</p>}
    <div className="flex flex-wrap gap-2">
      <Button size="sm" disabled={busy} aria-busy={busy} onClick={confirmar}>{busy ? 'Reintentando…' : 'Confirmar reintento'}</Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => { setAbierto(false); setNota(''); }}>Cancelar</Button>
    </div>
  </div>;
}

// Bandeja: GET /inventario/eventos/cuarentena. Sin filtros ni búsqueda: el servidor no los admite.
export default function Bandeja({ onAuth, selectedId }) {
  const [rev, setRev] = useState(0);
  const [aviso, setAviso] = useState('');
  const { enviarComando } = useCommand();
  const path = useCallback((cursor) => `/inventario/eventos/cuarentena?limit=20${cursor ? `&cursor=${cursor}` : ''}`, []);
  const p = usePaginator(`cuarentena|${rev}`, path, onAuth);
  const { load } = p;
  useEffect(() => { load(); }, [load, rev]);
  const hecho = useCallback((texto) => { setAviso(texto); setRev((r) => r + 1); }, []);
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-semibold">Eventos en cuarentena</h2>
      <Button variant="outline" onClick={() => { setAviso(''); setRev((r) => r + 1); }}>Actualizar bandeja</Button>
    </div>
    <p className="text-sm">Cada página se evalúa al pedirla. Un evento que entre en cuarentena después aparece al actualizar la bandeja.</p>
    {aviso && <p role="status" className="rounded-md border border-emerald-300 bg-emerald-50 p-2 text-sm text-emerald-900">{aviso}</p>}
    <SeccionPaginada titulo="Bandeja de cuarentena" naturaleza="Estado actual al instante de cada página" paginator={p} paginatorName="bandeja"
      consultar="Consultar bandeja" vacio="No hay eventos en cuarentena."
      columnas={['Evento', 'Orden', 'Tipo', 'Esquema', 'En cuarentena desde', 'Intentos', 'Error', 'Versión seleccionada', 'Candidatura', 'Acción']}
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
        <td><Reintento key={`${e.event_id}|${e.state_token}`} evento={e} enviar={enviarComando} onAuth={onAuth} onHecho={hecho} /></td>
      </tr>} />
  </div>;
}
