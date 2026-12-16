import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { RESERVATION_STATUS } from '@/components/inventarios/meta';
import { useEventHeader, usePaginator } from './consultas';
import { Valor, Instante, ErrorProyectado, Naturaleza, SeccionPaginada } from './Valores';
import PrepararResolucion from './PrepararResolucion';

const STATE_TEXT = {
  procesado: 'Procesado: todos los consumidores registrados del tipo tienen entrega. No significa envío a un broker externo.',
  cuarentena: 'En cuarentena: el procesador no volverá a tomarlo sin intervención.',
  backoff: 'Esperando reintento: no se tomará antes del próximo intento indicado; el momento real depende del ciclo del procesador.',
  pendiente: 'Pendiente: elegible para el procesador. No indica que se esté procesando.',
  diferido: 'Tipo diferido: espera a que exista un consumidor para su tipo. No es un error.',
};
const SNAPSHOT_TEXT = { valido: 'Válido', invalido: 'Inválido', no_aplica: 'No aplica a este tipo de evento' };
const q = (path, cursor, limit) => `${path}?limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`;
const Campos = ({ label, children }) => <div><dt className="text-sm text-muted-foreground">{label}</dt><dd>{children}</dd></div>;

// Detalle por secciones. Se monta con key=eventId: otro evento es otra instancia. Las secciones se
// consultan bajo demanda y su identidad incluye la revisión de la cabecera que las originó.
export default function DetalleEvento({ eventId, onAuth, session }) {
  const header = useEventHeader(eventId, onAuth);
  const h = header.data;
  const base = h ? `${eventId}|${header.rev}` : null;
  const headerToken = h?.state.state_token ?? null;
  const root = `/inventario/eventos/${eventId}`;
  const [work, setWork] = useState(null);
  const [version, setVersion] = useState(null);
  useEffect(() => { setWork(null); setVersion(null); }, [header.rev]);

  const works = usePaginator(base && `${base}|trabajos`, useCallback((c) => q(`${root}/trabajos`, c, 20), [root]), onAuth);
  const lines = usePaginator(base && work !== null ? `${base}|lineas|${work}` : null, useCallback((c) => q(`${root}/trabajos/${work}/lineas`, c, 50), [root, work]), onAuth);
  const versions = usePaginator(base && `${base}|resoluciones`, useCallback((c) => q(`${root}/resoluciones`, c, 10), [root]), onAuth);
  const content = usePaginator(base && version !== null ? `${base}|version|${version}` : null, useCallback((c) => q(`${root}/resoluciones/${version}/lineas`, c, 50), [root, version]), onAuth);
  const audits = usePaginator(base && `${base}|auditoria`, useCallback((c) => q(`${root}/auditoria`, c, 20), [root]), onAuth);
  const reservations = usePaginator(base && `${base}|reservas`, useCallback((c) => q(`${root}/reservas`, c, 20), [root]), onAuth);
  const { load: loadLines } = lines;
  const { load: loadContent } = content;
  useEffect(() => { if (work !== null) loadLines(); }, [work, base, loadLines]);
  useEffect(() => { if (version !== null) loadContent(); }, [version, base, loadContent]);

  const stale = headerToken && [works, lines, versions, content, audits, reservations].some((p) => p.tokens.some((t) => t !== headerToken));
  // El flujo de resolución ocupa SIEMPRE la primera posición: su estado sobrevive a los refrescos y
  // a los fallos de la cabecera (una autorización confirmada no se pierde por una lectura fallida).
  const flow = session ? <PrepararResolucion key="resolucion" session={session} eventId={eventId} header={header} onAuth={onAuth} /> : null;
  if (header.loading) return <div className="space-y-4">{flow}<p role="status">Consultando evento…</p></div>;
  if (header.error) return <div className="space-y-4">{flow}<div role="alert" className="space-y-2 rounded-md border border-red-300 p-3 text-red-700"><p>{header.error}</p><Button variant="outline" onClick={header.load}>Reintentar</Button></div></div>;
  if (!h) return <div className="space-y-4">{flow}</div>;
  const ooc = h.out_of_contract_fields;
  const common = { headerToken };
  return <div className="space-y-4">{flow}<article aria-label={`Evento ${eventId}`} data-state-token={headerToken} className="space-y-4">
    <div className="cuarentena-bloque-cabecera">
      <h2 title={h.event.event_id}>Evento #{h.event.sequence ?? h.event.event_id}</h2>
      <Button variant="outline" onClick={header.load}>Actualizar evento</Button>
    </div>
    <p className="text-sm">Evaluado: <Instante value={h.evaluated_at} /></p>
    {stale && <p role="alert" className="rounded-md border border-amber-400 bg-amber-50 p-3">El estado del evento cambió; actualiza.</p>}

    <section aria-label="Estado actual" className="space-y-2 rounded-md border p-3">
      <h3 className="font-semibold">Estado actual</h3><Naturaleza>Actual al instante de evaluación</Naturaleza>
      <p data-event-state={h.state.state}>{STATE_TEXT[h.state.state] ?? h.state.state}</p>
      <dl className="grid gap-2 sm:grid-cols-2">
        <Campos label="Procesador del tipo">{h.state.processor.registered ? 'Con consumidor registrado' : 'Sin consumidor registrado'}{h.state.processor.deferred ? ' · tipo diferido' : ''}</Campos>
        <Campos label="Intentos">{h.state.attempt_count}</Campos>
        <Campos label="Próximo intento no antes de"><Instante value={h.state.next_attempt_at} empty="No programado" /></Campos>
        <Campos label="En cuarentena desde"><Instante value={h.state.quarantined_at} empty="No está en cuarentena" /></Campos>
        <Campos label="Procesado el"><Instante value={h.state.published_at} empty="No procesado" /></Campos>
        <Campos label="Versión de resolución seleccionada"><Valor value={h.state.selected_resolution_version} empty="Ninguna" /></Campos>
        <Campos label="Error"><span data-error-code={h.error?.code}><ErrorProyectado error={h.error} /></span></Campos>
        <Campos label="Contadores">Resoluciones {h.totals.resolutions} · auditorías {h.totals.audits} · cierres de intención {h.totals.closures} · reservas {h.totals.reservations} · entregas {h.totals.deliveries}</Campos>
      </dl>
      <p className="text-sm">{h.resolution_admitted ? 'Candidata a resolución (informativo).' : 'No es candidata a resolución.'} La candidatura no autoriza nada: una resolución se prepara, se revisa y se confirma explícitamente, y el servidor decide.</p>
      {h.retry_admitted && <p className="text-sm" data-retry-admitted="true">Su error no se resuelve con una resolución de demanda: si la causa ya se corrigió, se puede reintentar desde la bandeja, con motivo.</p>}
    </section>

    <section aria-label="Datos del evento" className="space-y-2 rounded-md border p-3">
      <h3 className="font-semibold">Datos del evento</h3><Naturaleza>Histórico</Naturaleza>
      <dl className="grid gap-2 sm:grid-cols-2">
        <Campos label="Orden">{h.event.order_id}</Campos>
        <Campos label="Tipo"><Valor value={h.event.type} field="type" ooc={ooc} /></Campos>
        <Campos label="Esquema"><Valor value={h.event.schema_version} field="schema_version" ooc={ooc} /></Campos>
        <Campos label="Creado"><Instante value={h.event.created_at} /></Campos>
        <Campos label="Snapshot">{SNAPSHOT_TEXT[h.snapshot.status] ?? h.snapshot.status}{h.snapshot.error ? <> · <ErrorProyectado error={h.snapshot.error} /></> : null}</Campos>
        <Campos label="Trabajos y líneas del snapshot"><Valor value={h.snapshot.works_total} empty="No calculable" /> trabajos · <Valor value={h.snapshot.lines_total} empty="No calculable" /> líneas</Campos>
      </dl>
    </section>

    <section aria-label="Entregas" className="space-y-2 rounded-md border p-3">
      <h3 className="font-semibold">Entregas</h3><Naturaleza>Histórico</Naturaleza>
      <p className="text-sm">La API devuelve las entregas de los consumidores registrados para este tipo ({h.deliveries.length} de {h.totals.deliveries} entregas del evento).
        {h.totals.deliveries > h.deliveries.length ? ' Esta lista no es la historia completa de entregas.' : ''}</p>
      {h.deliveries.length === 0 ? <p>Sin entregas de consumidores registrados.</p> : <ul className="space-y-1">{h.deliveries.map((d, i) => <li key={i} data-delivery-consumer={d.consumer ?? ''}>
        <Valor value={d.consumer} field="consumer" ooc={ooc} /> · <Instante value={d.delivered_at} /> · estado <Valor value={d.outcome.status} empty="No informado" /> · versión <Valor value={d.outcome.resolution_version} empty="Sin resolución" /> · reservadas <Valor value={d.outcome.reserved} empty="No informado" /> · faltantes <Valor value={d.outcome.shortages} empty="No informado" />
      </li>)}</ul>}
    </section>

    <SeccionPaginada {...common} titulo="Trabajos del snapshot" naturaleza="Histórico" paginator={works} paginatorName="trabajos" consultar="Consultar trabajos" vacio="El snapshot no tiene trabajos consultables."
      columnas={['Posición', 'Trabajo', 'Categoría', 'Avisos', 'Líneas', '']}
      fila={(w) => <tr key={w.ordinal} data-ordinal={w.ordinal} className="border-t align-top">
        <td>{w.ordinal}</td><td><Valor value={w.work_id} field="work_id" invalid={w.invalid_fields} /></td>
        <td><Valor value={w.category} field="category" invalid={w.invalid_fields} /></td>
        <td>{w.warnings.length ? w.warnings.join(', ') : 'Ninguno'}{w.warnings_unrecognized ? ` · ${w.warnings_unrecognized} no reconocidos` : ''}{w.invalid_fields.includes('warnings') ? ' · Valor inválido' : ''}</td>
        <td>{w.lines_status === 'lista' ? w.lines_total : w.lines_status === 'ausente' ? 'Sin lista de líneas' : 'Valor inválido'}</td>
        <td>{w.element_status === 'objeto' && w.lines_status === 'lista' && <Button variant="outline" size="sm" aria-pressed={work === w.ordinal} onClick={() => setWork(w.ordinal)}>Ver líneas del trabajo {w.ordinal}</Button>}
          {w.element_status !== 'objeto' && <span data-value-state="invalido" className="text-red-700">Elemento inválido</span>}</td>
      </tr>} />
    {work !== null && <SeccionPaginada {...common} titulo={`Líneas del trabajo ${work}`} naturaleza="Histórico" paginator={lines} paginatorName="lineas" consultar="Consultar líneas" vacio="El trabajo no tiene líneas."
      columnas={['Posición', 'SKU', 'Código', 'Cantidad', 'Unidad', 'Por unidad', 'Nodo de ruta']}
      fila={(l) => <tr key={l.ordinal} data-ordinal={l.ordinal} className="border-t">
        <td>{l.ordinal}{l.element_status !== 'objeto' ? ' · Elemento inválido' : ''}</td>
        {['sku_id', 'sku_code', 'quantity', 'unit', 'per_unit', 'route_node'].map((f) => <td key={f} data-field={f}><Valor value={l[f]} field={f} invalid={l.invalid_fields} ooc={l.out_of_contract_fields} /></td>)}
      </tr>} />}

    <SeccionPaginada {...common} titulo="Versiones de resolución" naturaleza="Histórico; «seleccionada» es el estado actual" paginator={versions} paginatorName="resoluciones" consultar="Consultar versiones" vacio="El evento no tiene resoluciones."
      columnas={['Versión', 'Seleccionada actualmente', 'Autorizada por', 'Motivo', 'Autorizada el', 'Trabajos', 'Líneas', 'Rectificaciones', '']}
      fila={(v) => <tr key={v.version} data-version={v.version} className="border-t align-top">
        <td>{v.version}</td><td>{v.selected ? 'Sí' : 'No'}</td>
        <td><Valor value={v.authorized_by.display_name} field="authorized_by.display_name" ooc={v.out_of_contract_fields} /></td>
        <td><Valor value={v.reason} field="reason" ooc={v.out_of_contract_fields} /></td>
        <td><Instante value={v.authorized_at} /></td>
        <td><Valor value={v.works_total} empty="No calculable" /></td><td><Valor value={v.lines_total} empty="No calculable" /></td>
        <td>{v.rectifications_total}</td>
        <td><Button variant="outline" size="sm" aria-pressed={version === v.version} onClick={() => setVersion(v.version)}>Ver contenido de la versión {v.version}</Button></td>
      </tr>} />
    {version !== null && <SeccionPaginada {...common} titulo={`Contenido de la versión ${version}`} naturaleza="Histórico (demanda autorizada)" paginator={content} paginatorName="version" consultar="Consultar contenido" vacio="La versión no tiene contenido."
      columnas={['Trabajo', 'Identificador', 'Línea', 'SKU', 'Cantidad', 'Unidad']}
      fila={(l) => <tr key={`${l.work_ordinal}-${l.line_ordinal ?? 0}`} data-row={`${l.work_ordinal}-${l.line_ordinal ?? 0}`} className="border-t">
        <td>{l.work_ordinal}</td><td><Valor value={l.work_id} field="work_id" invalid={l.invalid_fields} /></td>
        <td>{l.kind === 'trabajo_sin_lineas' ? 'Trabajo sin líneas' : l.line_ordinal}</td>
        {['sku_id', 'quantity', 'unit'].map((f) => <td key={f} data-field={f}><Valor value={l[f]} field={f} invalid={l.invalid_fields} ooc={l.out_of_contract_fields} empty={l.kind === 'trabajo_sin_lineas' ? 'No aplica' : 'Sin valor'} /></td>)}
      </tr>} />}

    <SeccionPaginada {...common} titulo="Auditoría de reanudaciones" naturaleza="Histórico: autorizaciones, reintentos y cierres de intención" paginator={audits} paginatorName="auditoria" consultar="Consultar auditoría" vacio="Sin reanudaciones ni cierres registrados."
      columnas={['Registrada', 'Tipo', 'Actor', 'Motivo', 'Versión anterior → nueva', 'Intentos previos', 'Cuarentena previa', 'Error previo']}
      fila={(a) => a.kind === 'reintento'
        ? <tr key={`reintento-${a.entry_id}`} data-retry-id={a.entry_id} className="border-t align-top">
          <td><Instante value={a.created_at} /></td><td>Reintento (sin resolución de demanda; el evento volvió a la cola)</td>
          <td><Valor value={a.actor.display_name} field="actor.display_name" ooc={a.out_of_contract_fields} /></td>
          <td><Valor value={a.reason} field="reason" ooc={a.out_of_contract_fields} /></td>
          <td>No aplica</td><td>{a.previous_attempt_count}</td><td><Instante value={a.previous_quarantined_at} empty="No estaba en cuarentena" /></td>
          <td data-error-code={a.previous_error?.code}><ErrorProyectado error={a.previous_error} /></td>
        </tr>
        : a.kind === 'cierre_intencion'
        ? <tr key={`cierre-${a.actor.user_id}-${a.entry_id}`} data-closure-id={a.entry_id} data-closure-actor={a.actor.user_id} className="border-t align-top">
          <td><Instante value={a.created_at} /></td><td>Cierre de intención (la clave no puede ejecutarse; el evento no queda resuelto)</td>
          <td><Valor value={a.actor.display_name} field="actor.display_name" ooc={a.out_of_contract_fields} /></td>
          <td><Valor value={a.reason} field="reason" ooc={a.out_of_contract_fields} /></td>
          <td>No aplica</td><td>No aplica</td><td>No aplica</td><td>No aplica</td>
        </tr>
        : <tr key={a.audit_id} data-audit-id={a.audit_id} className="border-t align-top">
          <td><Instante value={a.created_at} /></td><td>Autorización</td><td><Valor value={a.actor.display_name} field="actor.display_name" ooc={a.out_of_contract_fields} /></td>
          <td><Valor value={a.reason} field="reason" ooc={a.out_of_contract_fields} /></td>
          <td><Valor value={a.previous_selected_version} empty="Ninguna" /> → {a.new_selected_version}</td>
          <td>{a.previous_attempt_count}</td><td><Instante value={a.previous_quarantined_at} empty="No estaba en cuarentena" /></td>
          <td data-error-code={a.previous_error?.code}><ErrorProyectado error={a.previous_error} /></td>
        </tr>} />

    <SeccionPaginada {...common} titulo="Reservas del evento" naturaleza="Identidad y cantidad históricas; estado y surtido actuales al instante de cada página" paginator={reservations} paginatorName="reservas" consultar="Consultar reservas" vacio="El evento no ha creado reservas."
      columnas={['Reserva', 'Posición', 'SKU', 'Cantidad', 'Surtido', 'Unidad', 'Estado']}
      fila={(r) => <tr key={r.reservation_id} data-reservation-id={r.reservation_id} className="border-t">
        <td>{r.reservation_id}</td><td>{r.work_position}</td><td><Valor value={r.sku_code} field="sku_code" ooc={r.out_of_contract_fields} /></td>
        <td data-field="quantity">{r.quantity}</td><td data-field="fulfilled">{r.fulfilled}</td><td><Valor value={r.unit} field="unit" ooc={r.out_of_contract_fields} /></td><td>{RESERVATION_STATUS[r.status]?.label ?? r.status}</td>
      </tr>} />
  </article></div>;
}
