import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import DentalWorkDetails from '@/components/dental/DentalWorkDetails';
import CorreccionOrden from '@/components/ordenes/CorreccionOrden';
import { PORTAL_ORDEN_ESTADO } from '@/components/dentistas/catalogos';
import SolicitudAltaPortal from '@/components/captura/SolicitudAltaPortal';
import { etiquetaContexto, EVENTO_ORDEN_GUARDADA } from '@/components/captura/contextosCaptura.mjs';
import CapturaChatPanel from '@/components/captura/CapturaChatPanel';
import { fecha } from '@/lib/fechas';

// Lo que queda de la antigua alta local (contrato 2) en /ordenes, sin su formulario de alta: la nueva orden se captura en
// la Captura de orden (CapturaOrdenPage). Aquí viven la lista de órdenes por contexto autorizado (P1: el cliente sigue sus
// órdenes), el detalle de seguimiento con el estado que ve la clínica (H-34, AUD-106), «Corregir y reenviar» desde el
// tablero (CorreccionOrden) y la solicitud de usuarios del portal de la clínica.
const control = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm';
// Nombres de tipo de R-60/CA-060.
const categories = { fija: 'Fija', removible: 'Removible', implante: 'Implantes', barras: 'Barras', modelos: 'Modelos' };
const estadoOrden = (code) => PORTAL_ORDEN_ESTADO[code]?.label ?? code;
// La lista es la de la clínica en su portal; el laboratorio sigue sus órdenes en el tablero (David, 2026-10-19).
const esPortal = (c) => ['clinic_admin', 'clinic_staff', 'clinic_dentist', 'independent_dentist'].includes(c?.kind);

export default function OrdenesAutorizadas({ session }) {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const contextId = searchParams.get('context') || '';
  const corregir = searchParams.get('corregir');
  const clienteCorregir = searchParams.get('cliente');
  const [contexts, setContexts] = useState(null);
  const selectedContext = contexts?.find((item) => item.context_id === contextId);
  const targetCustomerId = selectedContext?.customer?.id ?? (selectedContext?.kind === 'lab_staff' && selectedContext.capture_all_customers === true ? clienteCorregir : null);
  const [queryInput, setQueryInput] = useState(''), [query, setQuery] = useState(''), [orderView, setOrderView] = useState('activa');
  const [orders, setOrders] = useState([]), [nextCursor, setNextCursor] = useState(null);
  const [chatPendiente, setChatPendiente] = useState(() => new Map());
  // La captura de esta misma pantalla avisa al guardar o enviar: «Mis órdenes» se vuelve a leer sin recargar la página.
  const [refresco, setRefresco] = useState(0);
  useEffect(() => {
    const alGuardar = () => setRefresco((n) => n + 1);
    window.addEventListener(EVENTO_ORDEN_GUARDADA, alGuardar);
    return () => window.removeEventListener(EVENTO_ORDEN_GUARDADA, alGuardar);
  }, []);
  const [detail, setDetail] = useState(null), [detailKey, setDetailKey] = useState('');
  const [catalog, setCatalog] = useState([]), [solicitantes, setSolicitantes] = useState([]);
  const [referenciasDe, setReferenciasDe] = useState(null); // contexto y cliente cuya lectura para corregir ya terminó
  const [loadingData, setLoadingData] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [corregirMsg, setCorregirMsg] = useState('');
  // O-2: el detalle (con datos dentales autorizados) solo se muestra para la orden y el contexto que lo pidieron.
  const shownDetail = detail && detailKey === `${contextId}|${id || ''}` && detail.order_id === id ? detail : null;

  // La búsqueda se aplica sola al dejar de escribir.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(queryInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [queryInput]);

  useEffect(() => {
    let active = true;
    api('/order-contexts').then((response) => { if (active) setContexts(response.items); })
      .catch((failure) => { if (active && failure.status !== 401) setError(failure.message); });
    return () => { active = false; };
  }, []);

  // Corregir: elige el contexto de captura del cliente de la orden (lectura y alta).
  useEffect(() => {
    if (!corregir || contextId || !contexts) return;
    const ctx = contexts.find((c) => c.can_capture === true && (c.customer?.id === clienteCorregir || c.kind === 'lab_staff' && c.capture_all_customers === true) && c.permissions.includes('orders.read') && c.permissions.includes('orders.create'));
    if (ctx) setSearchParams((prev) => { const p = new URLSearchParams(prev); p.set('context', ctx.context_id); return p; });
    else setCorregirMsg('No tienes un contexto de captura con lectura y alta para el cliente de esa orden: no puedes corregirla.');
  }, [corregir, contextId, contexts, clienteCorregir, setSearchParams]);

  useEffect(() => {
    if (contexts === null) return undefined;
    let active = true;
    setDetail(null); setError(''); setNextCursor(null); setOrders([]); setSolicitantes([]); setCatalog([]); setReferenciasDe(null);
    // Toda lectura va en un contexto elegido explícitamente (cliente responsable).
    if (!selectedContext) return undefined;
    const options = { headers: { 'X-Order-Context': contextId } };
    const canRead = selectedContext.permissions.includes('orders.read');
    setLoadingData(true);
    const tasks = id
      ? [api(`/orders/${encodeURIComponent(id)}`, options).then((value) => { if (active && value?.order_id === id) { setDetail(value); setDetailKey(`${contextId}|${id}`); } })]
      : corregir
        ? (selectedContext.can_capture === true ? [
            ...(targetCustomerId ? [api(`/alta/solicitantes?customer_id=${encodeURIComponent(targetCustomerId)}`, options).then((value) => { if (active) setSolicitantes(value.items); })] : []),
            api('/alta/catalogo', options).then((value) => { if (active) setCatalog(value.items); })] : [])
        : canRead && esPortal(selectedContext) ? [api(`/orders?vista=${orderView}&q=${encodeURIComponent(query)}`, options).then((value) => { if (active) { setOrders(value.items); setNextCursor(value.next_cursor); } })] : [];
    Promise.allSettled(tasks).then((results) => {
      if (!active) return;
      const rejected = results.find((result) => result.status === 'rejected');
      setLoadingData(false); setReferenciasDe(`${contextId}|${targetCustomerId}`);
      // Cualquier denegación o sesión inválida retira el detalle y sus datos dentales.
      if (rejected) { setDetail(null); setDetailKey(''); setError(rejected.reason.message); }
    });
    return () => { active = false; };
  }, [id, contexts, contextId, selectedContext, query, orderView, corregir, targetCustomerId, refresco]);

  async function loadMore() {
    if (!nextCursor || busy) return;
    setBusy(true);
    try { const result = await api(`/orders?vista=${orderView}&q=${encodeURIComponent(query)}&cursor=${nextCursor}`, { headers: { 'X-Order-Context': contextId } }); setOrders((old) => [...old, ...result.items]); setNextCursor(result.next_cursor); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  // Mensajes del laboratorio sin leer en el chat de cada orden listada. La consulta no marca nada como leído.
  const idsVisibles = orders.slice(0, 100).map((o) => o.order_id).join(',');
  useEffect(() => {
    if (!idsVisibles || !contextId) { setChatPendiente(new Map()); return undefined; }
    let active = true;
    api(`/captura/mensajes/no-leidos?order_ids=${idsVisibles}`, { headers: { 'X-Order-Context': contextId } })
      .then((v) => { if (active) setChatPendiente(new Map((v.items ?? []).filter((i) => i.unread_count > 0).map((i) => [i.order_id, i.unread_count]))); })
      .catch(() => { if (active) setChatPendiente(new Map()); });
    return () => { active = false; };
  }, [idsVisibles, contextId]);
  // Terminada la lectura, si falta algo para corregir se dice qué; antes se quedaba en «Cargando…».
  const motivoSinCorregir = !corregir || !selectedContext || referenciasDe !== `${contextId}|${targetCustomerId}` ? ''
    : selectedContext.can_capture !== true ? 'Este contexto solo consulta: elige uno que permita capturar para corregir la orden.'
    : targetCustomerId !== clienteCorregir ? 'Este contexto es de otro cliente: elige el de la orden para corregirla.'
    : error ? 'No se pudo cargar lo necesario para corregir la orden. Recarga la página.'
    : !catalog.length ? 'No hay conceptos activos en el catálogo: pide a Administración que los active para corregir la orden.'
    : 'El cliente no tiene dentistas activos: actívalos en Dentistas para corregir la orden.';
  // David (2026-12-05): bajo la Captura, el personal del laboratorio no ve el selector ni la nota; «Mis órdenes» es de la
  // clínica y el dentista. Un usuario del laboratorio que entra con un contexto de clínica sí la ve.
  if (!id && !corregir && session?.lab_capabilities?.length && !esPortal(selectedContext)) return null;
  return <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-8">
    {error && <p role="alert" className="rounded-md border border-red-300 p-3 text-red-700">{error}</p>}
    <label className="block">Cliente y contexto autorizado<select className={control} aria-label="Cliente y contexto autorizado" value={contextId} disabled={busy} onChange={(event) => {
      setError(''); setDetail(null); setOrders([]);
      setSearchParams(event.target.value ? { context: event.target.value } : {});
    }}><option value="">Selecciona explícitamente</option>{(contexts || []).map((item) => <option key={item.context_id} value={item.context_id}>{etiquetaContexto(item)}</option>)}</select></label>
    {contexts?.length === 0 && <p>No hay contextos autorizados para consultar órdenes. No se atribuye un cliente por defecto.</p>}
    {selectedContext?.kind === 'clinic_admin' && <SolicitudAltaPortal contextId={contextId} csrfToken={session.csrf_token} />}
    {id ? shownDetail ? <section className="space-y-4" aria-label="Detalle persistido">
      <Link className="underline" to={contextId ? `/ordenes?context=${contextId}` : '/ordenes'}>Captura y mis órdenes</Link>
      <h2 className="text-xl font-semibold">Orden persistida</h2>
      {/* Solo la orden registrada en Captura de orden se abre allí (con su chat); la anterior daba «No se encontró el registro…»,
          así que su chat con el laboratorio se muestra en este seguimiento. */}
      {shownDetail.capture_schema === 'captura-v1'
        ? <p><Link className="underline" to={`/ordenes/${shownDetail.order_id}${contextId ? `?context=${contextId}` : ''}`}>Abrir en Captura de orden</Link></p>
        : <p data-testid="orden-heredada" className="text-sm text-muted-foreground">Esta orden se registró antes de Captura de orden: su seguimiento y el chat con el laboratorio están en esta página.</p>}
      <dl className="grid gap-2 sm:grid-cols-2 text-sm">
        <div><dt>Identificador de orden</dt><dd className="break-all">{shownDetail.order_id}</dd></div>
        <div><dt>Paciente</dt><dd>{shownDetail.header.patient_reference}</dd></div>
        <div><dt>Cliente responsable</dt><dd>{shownDetail.customer?.id || 'Sin atribución histórica'}</dd></div>
        <div><dt>Dentista solicitante</dt><dd>{shownDetail.header.requesting_dentist_id}</dd></div>
        <div><dt>Estado</dt><dd data-testid="detalle-estado-orden">{estadoOrden(shownDetail.aggregate_state)}</dd></div>
        <div><dt>Número de revisión de orden / cabecera</dt><dd>{shownDetail.revision} / {shownDetail.header_revision}</dd></div>
        <div><dt>Fecha deseada</dt><dd>{shownDetail.header.requested_due_date ? fecha(shownDetail.header.requested_due_date) : 'Sin fecha'}</dd></div>
        <div><dt>Instrucciones comunes</dt><dd>Contenido libre no incluido en esta proyección de acceso.</dd></div>
      </dl>
      <h3 className="font-semibold">Trabajos de la misma orden ({shownDetail.works.length})</h3>
      {shownDetail.works.map((work, index) => <article className="rounded-md border p-4 space-y-1" key={work.work_id}>
        <h4 className="font-semibold">Trabajo {index + 1} · {categories[work.category] || work.category}</h4>
        <p className="break-all text-xs">{work.work_id}</p>
        <p>Cantidad: {work.quantity} {work.unit}</p><p>Descripción e instrucciones libres no incluidas en esta proyección de acceso.</p>
        {work.clinical_details_status === 'authorized' && work.details && <DentalWorkDetails details={work.details} workRevision={work.work_revision} />}
        {work.clinical_details_status === 'not_authorized' && <p>Este contexto no tiene acceso a los datos dentales.</p>}
        {work.clinical_details_status === 'unavailable' && <p>Los datos dentales guardados no pueden mostrarse porque no cumplen el formato vigente.</p>}
      </article>)}
      {shownDetail.capture_schema !== 'captura-v1' && <CapturaChatPanel key={shownDetail.order_id} orderId={shownDetail.order_id} contextId={contextId} cycle={{ status: shownDetail.aggregate_state }} permissions={{ lab: session?.lab_capabilities ?? [], context: selectedContext?.permissions ?? [] }} />}
    </section> : <p>{error ? 'No se pudo cargar la orden. Puedes volver al listado o recargar.' : !selectedContext ? 'Selecciona el contexto autorizado para consultar esta orden.' : 'Cargando orden autorizada…'}</p> : corregir ? (
      selectedContext?.can_capture === true && targetCustomerId === clienteCorregir && catalog.length && solicitantes.length
        ? <CorreccionOrden orderId={corregir} context={{ ...selectedContext, customer: { id: targetCustomerId } }} session={session} catalog={catalog} solicitantes={solicitantes} />
        : <p role="status">{corregirMsg || motivoSinCorregir || 'Cargando la orden a corregir…'}</p>
    ) : selectedContext && !esPortal(selectedContext) ? <p role="note" className="rounded-md border p-3 text-sm">El personal del laboratorio sigue las órdenes en el <Link className="underline" to="/">tablero de órdenes</Link>. Esta lista es la que ve la clínica en su portal.</p>
    : <section className="space-y-3" aria-label="Órdenes autorizadas"><h2 className="text-xl font-semibold">Mis órdenes</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">Vista de órdenes<select className={control} value={orderView} disabled={busy} onChange={(e) => setOrderView(e.target.value)}><option value="activa">Activas</option><option value="archivada">Archivadas por mí</option><option value="descartada">Borradores que descarté</option><option value="todas">Todas</option></select></label>
        <label className="block">Buscar paciente<Input value={queryInput} onChange={(e) => setQueryInput(e.target.value)} /></label>
      </div>
      {loadingData && <p>Cargando órdenes…</p>}
      {!loadingData && !orders.length && <p>No hay órdenes en esta vista.</p>}
      {orders.length > 0 && <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="border-b text-left"><th className="py-2 pr-3">Folio</th><th className="py-2 pr-3">Paciente</th><th className="py-2 pr-3">Dentista</th><th className="py-2 pr-3">Enviada</th><th className="py-2">Estado</th></tr></thead>
        <tbody>{orders.map((order) => <tr className="border-b" key={order.order_id}>
          <td className="py-2 pr-3 whitespace-nowrap">{order.folio || 'Sin folio'}{chatPendiente.get(order.order_id) ? <Link className="ml-1.5 rounded-full bg-teal-600 px-1.5 py-0.5 text-xs font-semibold text-white no-underline" to={`/ordenes/${order.capture_schema === 'captura-v1' ? '' : 'orders/'}${order.order_id}${contextId ? `?context=${contextId}` : ''}`} title="Mensajes sin leer en el chat de la orden: abrir el chat" data-testid="orden-chat-pendiente">{chatPendiente.get(order.order_id)} sin leer</Link> : null}</td>
          <td className="py-2 pr-3"><Link className="underline" to={`/ordenes/orders/${order.order_id}${contextId ? `?context=${contextId}` : ''}`}>{order.header.patient_reference}</Link></td>
          <td className="py-2 pr-3">{order.dentist_name || '—'}</td>
          <td className="py-2 pr-3 whitespace-nowrap">{order.submitted_at ? fecha(order.submitted_at, { tabla: true }) : 'Sin enviar'}</td>
          <td className="py-2" data-testid="lista-estado-orden">{estadoOrden(order.aggregate_state)}</td>
        </tr>)}</tbody>
      </table></div>}
      {nextCursor && <Button type="button" variant="outline" disabled={busy} onClick={loadMore}>Cargar más órdenes</Button>}
    </section>}
  </div>;
}
