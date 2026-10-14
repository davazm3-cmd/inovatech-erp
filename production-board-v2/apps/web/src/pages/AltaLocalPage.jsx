import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import DentalWorkEditor from '@/components/dental/DentalWorkEditor';
import DentalWorkDetails from '@/components/dental/DentalWorkDetails';
import {erroresTextosCaptura,longitudTexto} from '../../../../shared/captura-textos.mjs';
import {dentalVariant,emptyDental,dentalErrors} from '../../../../shared/dental-model.mjs';
import { forgetOperation, recalledOperation, recalledOperationContext, rememberOperation } from '@/lib/operations';
import SurtidoPanel from '@/components/surtido/SurtidoPanel';
import CorreccionOrden from '@/components/ordenes/CorreccionOrden';
import { CANTIDAD_TRABAJO_AYUDA, CANTIDAD_TRABAJO_PATRON, CANTIDAD_TRABAJO_RECHAZO, errorCantidadTrabajo } from '@/lib/cantidadTrabajo';
import { PORTAL_ORDEN_ESTADO } from '@/components/dentistas/catalogos';
import SolicitudAltaPortal from '@/components/captura/SolicitudAltaPortal';

const control = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm';
const categories = { fija: 'Fija', removible: 'Removible', implante: 'Implantología', ortodoncia: 'Ortodoncia', guardas: 'Guardas', servicios: 'Servicios' };
const categoryOrder = ['fija', 'removible', 'implante', 'ortodoncia', 'guardas', 'servicios'];
const newWork = () => ({ key: crypto.randomUUID(), item: '', quantity: '1', description: '', instructions: '', dental: null });
// H-34: el servidor manda el estado real de la orden con el nombre que ve la clínica (en_revision, devuelta, aceptada, en_produccion,
// terminada, entregada, cancelada; «Devuelta» y «Aceptada» por AUD-106, R-188); en pantalla, su etiqueta, la misma de la vista previa
// del portal en Dentistas.
const estadoOrden = (code) => PORTAL_ORDEN_ESTADO[code]?.label ?? code;
// H-92 (V-050): la fecha deseada no puede ser anterior a hoy. El servidor decide con el día del laboratorio; aquí se sugiere el
// mínimo con el día del navegador.
const hoyLocal = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

export default function AltaLocalPage() {
  const { id } = useParams();
  const location = useLocation();
  const basePath=location.pathname.startsWith('/ordenes')?'/ordenes':'/alta-local';
  const [query,setQuery]=useState(''),[orderView,setOrderView]=useState('activa');
  const [nextCursor,setNextCursor]=useState(null);
  const [loadingData,setLoadingData]=useState(false);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const contextId = searchParams.get('context') || '';
  const [contexts, setContexts] = useState(null);
  const selectedContext = contexts?.find((item) => item.context_id === contextId);
  const [session, setSession] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [solicitantes, setSolicitantes] = useState([]);
  const [customerChoices, setCustomerChoices] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const displayedCatalog = [
    ...categoryOrder.flatMap((category) => catalog.filter((item) => item.category === category)),
    ...catalog.filter((item) => !categoryOrder.includes(item.category)),
  ];
  // FUN-12 (H-23): las variantes con datos dentales del catálogo de prueba (dental-v1, materiales «demo») solo se ofrecen en
  // desarrollo; en otra instalación quedan deshabilitadas y el servidor las rechaza (CATALOGO_DENTAL_DE_PRUEBA). Esta página
  // vive fuera del SessionProvider del tablero: el entorno sale de su propia sesión (GET /api/v1/session).
  const entorno = session?.environment ?? null;
  const dentalDePrueba = (item) => entorno !== null && entorno !== 'desarrollo' && Boolean(dentalVariant(item?.details_schema_version));
  const hayDentalDePrueba = catalog.some(dentalDePrueba);
  const [orders, setOrders] = useState([]);
  const [detail, setDetail] = useState(null);
  // O-2: el detalle (con datos dentales autorizados) solo se muestra para la orden y el contexto que lo pidieron.
  const [detailKey, setDetailKey] = useState('');
  const currentDetailKey = `${contextId}|${id || ''}`;
  const shownDetail = detail && detailKey === currentDetailKey && detail.order_id === id ? detail : null;
  const [patient, setPatient] = useState('');
  const [dentist, setDentist] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [works, setWorks] = useState([newWork()]);
  const [pending, setPending] = useState(null);
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const attempt = useRef(null);
  const sending = useRef(false);
  // «Duplicar orden» desde el tablero: borrador NUEVO precargado con paciente, solicitante y trabajos de una orden
  // existente del mismo cliente (solo lo que la proyección autorizada devuelve; el envío es un alta normal).
  const duplicar = searchParams.get('duplicar');
  const clienteDuplicado = searchParams.get('cliente');
  const [duplicadoMsg, setDuplicadoMsg] = useState('');
  // «Corregir y reenviar» desde el tablero: misma orden devuelta, corregida en el contexto de captura de su cliente.
  const corregir = searchParams.get('corregir');
  const clienteCorregir = searchParams.get('cliente');
  const targetCustomerId = selectedContext?.customer?.id ?? (selectedContext?.kind === 'lab_staff' && selectedContext.capture_all_customers === true ? clienteCorregir : null);
  useEffect(() => {
    if (!selectedContext?.capture_all_customers) { setCustomerChoices([]); return undefined; }
    let active = true;
    api(`/captura/referencias?context_id=${encodeURIComponent(contextId)}`, {headers:{'X-Order-Context':contextId}})
      .then((value) => { if (active) setCustomerChoices(value.customers ?? []); })
      .catch(() => { if (active) setCustomerChoices([]); });
    return () => { active = false; };
  }, [contextId, selectedContext]);
  const [corregirMsg, setCorregirMsg] = useState('');
  const recoveryOptions = () => {
    // El acuse se consulta en el contexto con el que se envió (o, si no se recuerda, en el elegido).
    const savedContext = (session && recalledOperationContext(session.user_id)) || contextId;
    return savedContext ? { headers: { 'X-Order-Context': savedContext } } : {};
  };

  useEffect(() => {
    let active = true;
    api('/session').then((value) => {
      if (!active) return;
      setSession(value);
      setPending(recalledOperation(value.user_id));
      return api('/order-contexts').then((response) => { if (active) setContexts(response.items); });
    }).catch((failure) => {
      if (active && failure.status !== 401) setError(failure.message);
    }).finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!session || contexts === null) return;
    let active = true;
    setDetail(null);
    setError('');
    setNextCursor(null);
    setOrders([]);
    setSolicitantes([]);
    setCatalog([]);
    // Toda captura y lectura va en un contexto elegido explícitamente (cliente responsable).
    if (!selectedContext) return;
    const options = { headers: { 'X-Order-Context': contextId } };
    const canRead = selectedContext.permissions.includes('orders.read');
    const canCreate = selectedContext.can_capture === true;
    setLoadingData(true);
    const tasks = id
      ? [api(`/orders/${encodeURIComponent(id)}`, options).then((value) => { if (active && value?.order_id === id) {setDetail(value);setDetailKey(`${contextId}|${id}`);} })]
      : [
          ...(canRead ? [api(`/orders?vista=${orderView}&q=${encodeURIComponent(query)}`, options).then((value) => { if (active) {setOrders(value.items);setNextCursor(value.next_cursor);} })] : []),
          ...(canCreate ? [...(targetCustomerId ? [api(`/alta/solicitantes?customer_id=${encodeURIComponent(targetCustomerId)}`, options).then((value) => { if (active) setSolicitantes(value.items); })] : []),
            api('/alta/catalogo', options).then((value) => { if (active) setCatalog(value.items); })] : []),
        ];
    Promise.allSettled(tasks).then((results) => {
      if (!active) return;
      const rejected = results.find((result) => result.status === 'rejected');
      setLoadingData(false);
      // Cualquier denegación o sesión inválida retira el detalle y sus datos dentales.
      if (rejected) {setDetail(null);setDetailKey('');setError(rejected.reason.message);if(rejected.reason.status===401){setSession(null);setContexts(null);}}
    });
    return () => { active = false; };
  }, [session, id, contexts, contextId, selectedContext, query, orderView, targetCustomerId]);

  // Duplicar (1/2): elige el contexto de captura del cliente de la orden de origen.
  useEffect(() => {
    if (!duplicar || contextId || !contexts) return;
    const ctx = contexts.find((c) => c.can_capture === true && (c.customer?.id === clienteDuplicado || c.kind === 'lab_staff' && c.capture_all_customers === true) && c.permissions.includes('orders.read') && c.permissions.includes('orders.create'));
    if (ctx) setSearchParams((prev) => { const p = new URLSearchParams(prev); p.set('context', ctx.context_id); return p; });
    else setDuplicadoMsg('No tiene un contexto de captura con lectura y alta para el cliente de esa orden: no se puede duplicar.');
  }, [duplicar, contextId, contexts, clienteDuplicado, setSearchParams]);
  // Corregir: elige el contexto de captura del cliente de la orden (lectura y alta), como al duplicar.
  useEffect(() => {
    if (!corregir || contextId || !contexts) return;
    const ctx = contexts.find((c) => c.can_capture === true && (c.customer?.id === clienteCorregir || c.kind === 'lab_staff' && c.capture_all_customers === true) && c.permissions.includes('orders.read') && c.permissions.includes('orders.create'));
    if (ctx) setSearchParams((prev) => { const p = new URLSearchParams(prev); p.set('context', ctx.context_id); return p; });
    else setCorregirMsg('No tiene un contexto de captura con lectura y alta para el cliente de esa orden: no puede corregirla.');
  }, [corregir, contextId, contexts, clienteCorregir, setSearchParams]);
  // Duplicar (2/2): con catálogo y solicitantes cargados, lee la orden de origen y precarga el formulario.
  useEffect(() => {
    if (!duplicar || id || !selectedContext || !catalog.length || !solicitantes.length) return;
    let active = true;
    api(`/orders/${encodeURIComponent(duplicar)}`, { headers: { 'X-Order-Context': contextId } }).then((origen) => {
      if (!active) return;
      setPatient(origen.header?.patient_reference || '');
      setDentist(solicitantes.some((s) => s.requesting_dentist_id === origen.header?.requesting_dentist_id) ? origen.header.requesting_dentist_id : '');
      setWorks((origen.works || []).map((w) => {
        const item = catalog.find((c) => c.catalog_item_id === w.catalog_item_id);
        const variant = dentalVariant(item?.details_schema_version);
        return { ...newWork(), item: item ? item.catalog_item_id : '', quantity: w.quantity || '1',
          dental: variant ? (w.clinical_details_status === 'authorized' && w.details ? w.details : emptyDental(variant)) : null };
      }));
      setDuplicadoMsg('Borrador NUEVO a partir de una orden existente: revise paciente, trabajos, datos dentales e instrucciones antes de enviarlo.');
      setSearchParams((prev) => { const p = new URLSearchParams(prev); p.delete('duplicar'); return p; });
    }).catch((failure) => { if (active) setDuplicadoMsg(`No se pudo leer la orden a duplicar: ${failure.message}`); });
    return () => { active = false; };
  }, [duplicar, id, selectedContext, catalog, solicitantes, contextId, setSearchParams]);

  function confirmed(result, fromSend = false) {
    forgetOperation(session.user_id);
    setPending(null);
    attempt.current = null;
    setPatient('');
    setDentist('');
    setInstructions('');
    setDueDate('');
    setWorks([newWork()]);
    setRecoveryMessage(`Envío confirmado. Orden: ${result.order_id}. Operación: ${result.operation_id}.`);
    // Presentation only: the server rechecks authorization for every detail request.
    if (selectedContext && fromSend && selectedContext.permissions.includes('orders.read')) navigate(`${basePath}/orders/${result.order_id}?context=${contextId}`);
  }

  async function recover() {
    if (sending.current || !pending) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await api(`/operations/${pending}`, recoveryOptions());
      if (result.status === 'confirmed') confirmed(result.result);
      else if (result.status === 'rejected') {
        forgetOperation(session.user_id);
        setPending(null);
        attempt.current = null;
        setRecoveryMessage('El servidor rechazó el envío sin crear la orden. Puede corregir y enviar una operación nueva.');
        setError(result.result?.message || 'Envío rechazado.');
      } else setRecoveryMessage('Resultado todavía desconocido o en curso. Consulte otra vez o busque en sus órdenes. No cree otra alta a ciegas.');
    } catch (failure) { setError(failure.message); }
    finally { sending.current = false; setBusy(false); }
  }

  async function submit(event) {
    event.preventDefault();
    if (sending.current || pending || !session || !selectedContext || !targetCustomerId) return;
    const erroresTexto=erroresTextosCaptura({patient,instructions,works});
    if(erroresTexto.length){setError(erroresTexto[0]);return;}
    for(const work of works){const item=catalog.find(x=>x.catalog_item_id===work.item);if(!item){setError('Seleccione una variante por trabajo.');return;}if(dentalVariant(item.details_schema_version)&&(!work.dental||dentalErrors(work.dental).length)){setError('Revise los datos dentales de cada trabajo.');return;}}
    // AUD-01: la misma regla de cantidad que el servidor (máximo dos decimales); el servidor decide.
    for(const [i,work] of works.entries()){const motivo=errorCantidadTrabajo(work.quantity);if(motivo){setError(`La cantidad del trabajo ${i+1} ${motivo}.`);return;}}
    const operationId = crypto.randomUUID();
    const payload = {
      contract_version: '2', context_id: selectedContext.context_id, customer_id: targetCustomerId,
      header: {
        patient_reference: patient.trim(), requesting_dentist_id: dentist,
        origin_channel: 'captura_local_ensayo', origin_reference: null, received_at: null,
        requested_due_date: dueDate || null, instructions: instructions.trim(),
      },
      works: works.map((work) => {
        const item = catalog.find((entry) => entry.catalog_item_id === work.item);
        if (!item) throw new Error('Seleccione una variante para cada trabajo.');
        return {
          client_work_key: work.key, category: item.category,
          catalog_item_id: item.catalog_item_id, catalog_item_version: item.catalog_item_version,
          description: work.description.trim(), quantity: work.quantity, unit: item.unit,
          instructions: work.instructions.trim(), details_schema_version: item.details_schema_version, details: work.dental || {},
        };
      }),
    };
    try {
      // A failed browser-storage write prevents a send whose recovery reference would be lost.
      rememberOperation(session.user_id, operationId, selectedContext?.context_id);
      attempt.current = { operationId, body: JSON.stringify(payload) };
      setPending(operationId);
      await transmit();
    } catch (failure) { setError(failure.message); }
  }

  async function transmit() {
    if (sending.current || !attempt.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await api('/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf_token, 'Idempotency-Key': attempt.current.operationId },
        body: attempt.current.body,
      });
      confirmed(result, true);
    } catch (failure) {
      if ([400, 404, 409, 422].includes(failure.status)) {
        forgetOperation(session.user_id);
        setPending(null);
        attempt.current = null;
        setRecoveryMessage('Solicitud rechazada. Revise los datos y su autorización antes de volver a enviar.');
      } else setRecoveryMessage('No se confirmó la respuesta. Conserve esta operación y consulte su resultado antes de reintentar.');
      setError(failure.code === 'CANTIDAD_INVALIDA' ? CANTIDAD_TRABAJO_RECHAZO : failure.message);
    } finally { sending.current = false; setBusy(false); }
  }

  async function logout() {
    setBusy(true);
    try {
      const response = await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': session.csrf_token } });
      if (!response.ok) throw new Error('No se pudo cerrar la sesión.');
      // Full reload clears all patient data and in-memory payloads.
      window.location.assign(basePath);
    } catch (failure) { setError(failure.message); setBusy(false); }
  }

  function editWork(key, field, value) {
    if(field==='item') {
      const old=works.find(w=>w.key===key);
      if(old?.dental&&(old.dental.positions.length||Object.values(old.dental.colors).some(c=>c.guide))&&!window.confirm('Cambiar variante retirará los detalles dentales de este trabajo. ¿Continuar?'))return;
      const variant=dentalVariant(catalog.find(i=>i.catalog_item_id===value)?.details_schema_version);
      setWorks(current=>current.map(w=>w.key===key?{...w,item:value,dental:variant?emptyDental(variant):null}:w));return;
    }
    setWorks((current) => current.map((work) => work.key === key ? { ...work, [field]: value } : work));
  }
  async function loadMore(){
    if(!nextCursor||busy)return;setBusy(true);
    try{const result=await api(`/orders?vista=${orderView}&q=${encodeURIComponent(query)}&cursor=${nextCursor}`,{headers:{'X-Order-Context':contextId}});setOrders(old=>[...old,...result.items]);setNextCursor(result.next_cursor);}catch(e){setError(e.message);}finally{setBusy(false);}
  }

  return <main className="min-h-screen bg-background text-foreground p-4 md:p-8">
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        {/* H-47: el dentista (sin permisos del laboratorio) no ve un enlace al tablero que lo devuelve aquí; su camino es «Mi cuenta». */}
        <div>{session && !session.lab_capabilities?.length
          ? <Link className="text-sm underline" to="/?modulo=cuenta">Mi cuenta</Link>
          : <Link className="text-sm underline" to="/">Tablero del laboratorio</Link>}{session?.capabilities?.includes('inventario.resolver') && <Link className="ml-3 text-sm underline" to="/inventario/cuarentena">Cuarentena de inventario</Link>}<h1 className="text-2xl font-semibold">INOVATECH · Órdenes</h1></div>
        {session && <div className="flex items-center gap-3"><span>{session.display_name}</span><Button variant="outline" disabled={busy} onClick={logout}>Cerrar sesión</Button></div>}
      </header>
      <p className="rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">Alta por cliente y contexto autorizado (contrato 2). No incorpora a producción ni muestra importes o saldos.</p>
      {error && <p role="alert" className="rounded-md border border-red-300 p-3 text-red-700">{error}</p>}
      {recoveryMessage && <p role="status">{recoveryMessage}</p>}
      {duplicadoMsg && <p role="status" className="rounded-md border border-sky-300 bg-sky-50 p-3 text-sm text-sky-900">{duplicadoMsg}</p>}
      {!loaded ? <p>Cargando sesión…</p> : !session ? <section className="space-y-3"><p>Identifíquese con el proveedor OIDC local de ensayo.</p><Button asChild><a href="/auth/login">Iniciar sesión</a></Button></section> : <>
        <label className="block">Cliente y contexto autorizado<select className={control} aria-label="Cliente y contexto autorizado" value={contextId} disabled={busy || Boolean(pending)} onChange={(event) => {
          setDentist(''); setError(''); setDetail(null); setOrders([]);
          setSearchParams(event.target.value ? { context: event.target.value } : {});
        }}><option value="">Seleccione explícitamente</option>{(contexts || []).map((item) => <option key={item.context_id} value={item.context_id}>{item.customer?.display_name || (item.capture_all_customers ? 'Recepción · todos los clientes' : 'Órdenes asignadas')} · {item.kind}</option>)}</select></label>
        {selectedContext?.capture_all_customers && <label className="block">Cliente de la orden<select className={control} aria-label="Cliente de la orden" value={targetCustomerId ?? ''} disabled={busy || Boolean(pending) || Boolean(corregir || duplicar)} onChange={(event) => {
          setDentist(''); setSolicitantes([]);
          setSearchParams((prev) => { const p = new URLSearchParams(prev); if(event.target.value)p.set('cliente',event.target.value);else p.delete('cliente'); return p; });
        }}><option value="">Seleccione explícitamente</option>{customerChoices.map((item) => <option key={item.id} value={item.id}>{item.display_name}</option>)}</select></label>}
        {contexts?.length === 0 && <p>No hay contextos autorizados para una nueva alta. No se atribuye un cliente por defecto.</p>}
        {selectedContext?.kind === 'clinic_admin' && <SolicitudAltaPortal contextId={contextId} csrfToken={session.csrf_token} />}
        {pending && <section aria-label="Recuperación de envío" className="rounded-md border p-4 space-y-3">
          <h2 className="font-semibold">Envío pendiente de confirmar</h2><p className="break-all text-sm">Operación: {pending}</p>
          <p className="text-sm">No se almacenan datos del paciente en el navegador. Tras recargar, solo se conserva esta referencia de recuperación.</p>
          <Button disabled={busy} onClick={recover}>Consultar resultado del envío</Button>
          <a className="ml-3 text-sm underline" href="/auth/login">Renovar sesión para recuperar</a>
          {attempt.current && <Button variant="outline" disabled={busy} onClick={async () => {
            // Always consult before sending the exact same in-memory command again.
            try {
              const result = await api(`/operations/${pending}`, recoveryOptions());
              if (result.status === 'confirmed') confirmed(result.result);
              else if (result.status === 'unknown') await transmit();
              else await recover();
            } catch (failure) { setError(failure.message); }
          }}>Reintentar el mismo envío</Button>}
          {!attempt.current && <p>No hay payload en memoria: el alta queda bloqueada mientras se verifica el resultado. Consulte sus órdenes autorizadas.</p>}
        </section>}
        {id ? shownDetail ? <section className="space-y-4" aria-label="Detalle persistido">
          <Link className="underline" to={contextId ? `${basePath}?context=${contextId}` : basePath}>Captura y mis órdenes</Link>
          <h2 className="text-xl font-semibold">Orden persistida</h2>
          <dl className="grid gap-2 sm:grid-cols-2 text-sm">
            <div><dt>Identificador de orden</dt><dd className="break-all">{shownDetail.order_id}</dd></div>
            <div><dt>Paciente</dt><dd>{shownDetail.header.patient_reference}</dd></div>
            <div><dt>Cliente responsable</dt><dd>{shownDetail.customer?.id || 'Sin atribución histórica'}</dd></div>
            <div><dt>Dentista solicitante</dt><dd>{shownDetail.header.requesting_dentist_id}</dd></div>
            <div><dt>Estado</dt><dd data-testid="detalle-estado-orden">{estadoOrden(shownDetail.aggregate_state)}</dd></div>
            <div><dt>Revisión de orden / cabecera</dt><dd>{shownDetail.revision} / {shownDetail.header_revision}</dd></div>
            <div><dt>Fecha solicitada</dt><dd>{shownDetail.header.requested_due_date || 'Sin indicar'}</dd></div>
            <div><dt>Instrucciones comunes</dt><dd>Contenido libre no incluido en esta proyección de acceso.</dd></div>
          </dl>
          <h3 className="font-semibold">Trabajos de la misma orden ({shownDetail.works.length})</h3>
          {shownDetail.works.map((work, index) => <article className="rounded-md border p-4 space-y-1" key={work.work_id}>
            <h4 className="font-semibold">Trabajo {index + 1} · {categories[work.category] || work.category}</h4>
            <p className="break-all text-xs">{work.work_id}</p>
            <p>Cantidad: {work.quantity} {work.unit}</p><p>Descripción e instrucciones libres no incluidas en esta proyección de acceso.</p>
            {work.clinical_details_status==='authorized'&&work.details&&<DentalWorkDetails details={work.details} workRevision={work.work_revision}/>}
            {work.clinical_details_status==='not_authorized'&&<p>Este contexto no tiene acceso a los datos dentales.</p>}
            {work.clinical_details_status==='unavailable'&&<p>Los datos dentales guardados no pueden mostrarse porque no cumplen el formato vigente.</p>}
            <p>Revisión del laboratorio: pendiente. Incorporación: pendiente.</p><p>Línea y ruta: sin definición operativa en este ensayo. Sin ejecución productiva.</p>
          </article>)}
        </section> : <p>{error?'No se pudo cargar la orden. Puede volver al listado o recargar.':!selectedContext?'Seleccione el contexto autorizado para consultar esta orden.':'Cargando orden autorizada…'}</p> : corregir ? (
          selectedContext?.can_capture === true && targetCustomerId === clienteCorregir && catalog.length && solicitantes.length
            ? <CorreccionOrden orderId={corregir} context={{...selectedContext,customer:{id:targetCustomerId}}} session={session} catalog={catalog} solicitantes={solicitantes} />
            : <p role="status">{corregirMsg || 'Cargando la orden a corregir…'}</p>
        ) : <>
          {selectedContext && selectedContext.can_capture !== true && <p role="status">Este contexto conserva lectura de órdenes anteriores, pero no autoriza una nueva captura. Elija un contexto de recepción explícito.</p>}
          {selectedContext?.can_capture === true && <form onSubmit={submit} className="space-y-4" aria-label="Capturar orden">
            <h2 className="text-xl font-semibold">Capturar y enviar al laboratorio</h2>
            {!solicitantes.length && <p>No hay solicitantes autorizados disponibles. Se requiere vínculo y concesión explícita del servidor.</p>}
            {hayDentalDePrueba && <p role="note" data-testid="alta-dental-prueba-no-disponible" className="rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">Las variantes con datos dentales usan un catálogo de prueba no aprobado: en esta instalación no se ofrecen.</p>}
            <fieldset disabled={busy || Boolean(pending) || !solicitantes.length || !catalog.length} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="space-y-1 block">Paciente (referencia)<Input required aria-label="Paciente (referencia)" value={patient} aria-describedby="contador-paciente" aria-invalid={longitudTexto(patient)>300} onChange={(event) => setPatient(event.target.value)} /><span id="contador-paciente" className="block text-xs">{longitudTexto(patient)} / 300 caracteres</span></label>
                <label className="space-y-1 block">Dentista solicitante<select aria-label="Dentista solicitante" required className={control} value={dentist} onChange={(event) => setDentist(event.target.value)}><option value="">Seleccione un solicitante autorizado</option>{solicitantes.map((item) => <option key={item.requesting_dentist_id} value={item.requesting_dentist_id}>{item.display_name} ({item.capture_contexts.join(', ')})</option>)}</select></label>
                <label className="space-y-1 block">Fecha solicitada (opcional)<Input type="date" min={hoyLocal()} value={dueDate} onChange={(event) => setDueDate(event.target.value)} /><span className="block text-xs text-muted-foreground">Hoy o una fecha posterior.</span></label>
              </div>
              <label className="space-y-1 block">Instrucciones comunes (opcional)<textarea className={control} aria-label="Instrucciones comunes (opcional)" value={instructions} aria-describedby="contador-instrucciones" aria-invalid={longitudTexto(instructions)>10000} onChange={(event) => setInstructions(event.target.value)} /><span id="contador-instrucciones" className="block text-xs">{longitudTexto(instructions)} / 10,000 caracteres</span></label>
              {works.map((work, index) => <fieldset key={work.key} className="rounded-md border p-4 space-y-3">
                <legend className="px-1 font-semibold">Trabajo {index + 1}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label>Variante del trabajo {index + 1}<select aria-label={`Variante del trabajo ${index + 1}`} className={control} required value={work.item} onChange={(event) => editWork(work.key, 'item', event.target.value)}><option value="">Seleccione categoría / variante</option>{displayedCatalog.map((item) => <option key={item.catalog_item_id} value={item.catalog_item_id} disabled={dentalDePrueba(item)}>{categories[item.category] || item.category} · {item.display_name}{dentalDePrueba(item) ? ' · catálogo dental de prueba (no disponible)' : ''}</option>)}</select></label>
                  <label>Cantidad del trabajo {index + 1}<Input required inputMode="decimal" pattern={CANTIDAD_TRABAJO_PATRON} title={CANTIDAD_TRABAJO_AYUDA} value={work.quantity} onChange={(event) => editWork(work.key, 'quantity', event.target.value)} /></label>
                  <label>Descripción del trabajo {index + 1} (opcional)<Input aria-label={`Descripción del trabajo ${index + 1} (opcional)`} value={work.description} aria-describedby={`contador-description-${work.key}`} aria-invalid={longitudTexto(work.description)>10000} onChange={(event) => editWork(work.key, 'description', event.target.value)} /><span id={`contador-description-${work.key}`} className="block text-xs">{longitudTexto(work.description)} / 10,000 caracteres</span></label>
                  <label>Instrucciones del trabajo {index + 1} (opcional)<textarea className={control} aria-label={`Instrucciones del trabajo ${index + 1} (opcional)`} value={work.instructions} aria-describedby={`contador-instructions-${work.key}`} aria-invalid={longitudTexto(work.instructions)>10000} onChange={(event) => editWork(work.key, 'instructions', event.target.value)} /><span id={`contador-instructions-${work.key}`} className="block text-xs">{longitudTexto(work.instructions)} / 10,000 caracteres</span></label>
                </div>
                {work.dental?<DentalWorkEditor key={`${work.key}-${work.item}`} title={`Trabajo ${index+1}`} value={work.dental} onChange={value=>editWork(work.key,'dental',value)}/>:<p className="text-sm text-muted-foreground">Esta variante conserva captura básica; no incluye editor dental completo.</p>}
                <p className="text-sm">Este conjunto avanza unido. Para avances independientes, agregue trabajos separados.</p>
                <Button type="button" variant="outline" disabled={works.length === 1} onClick={() => setWorks((current) => current.filter((entry) => entry.key !== work.key))}>Quitar trabajo {index + 1}</Button>
              </fieldset>)}
              <div className="flex flex-wrap gap-3"><Button type="button" variant="outline" onClick={() => setWorks((current) => [...current, newWork()])}>Agregar trabajo</Button><Button type="submit">Enviar orden al laboratorio</Button></div>
            </fieldset>
          </form>}
          <section className="space-y-3" aria-label="Órdenes autorizadas"><h2 className="text-xl font-semibold">Mis órdenes persistidas</h2><label>Vista de órdenes<select value={orderView} disabled={busy} onChange={e=>setOrderView(e.target.value)}><option value="activa">Activas en mi vista</option><option value="archivada">Archivadas en mi vista</option><option value="descartada">Borradores descartados propios</option><option value="todas">Todas las autorizadas</option></select></label><label className="block">Buscar paciente<Input value={query} onChange={e=>setQuery(e.target.value)} /></label>{loadingData&&<p>Cargando órdenes…</p>}
            <Button variant="outline" disabled={busy || !selectedContext?.permissions.includes('orders.read')} onClick={() => api(`/orders?vista=${orderView}&q=${encodeURIComponent(query)}`, { headers: { 'X-Order-Context': contextId } }).then((value) => {setOrders(value.items);setNextCursor(value.next_cursor);}).catch((failure) => setError(failure.message))}>Actualizar órdenes</Button>
            {!orders.length && <p>No hay órdenes visibles en esta consulta.</p>}
            <ul className="space-y-2">{orders.map((order) => <li className="rounded-md border p-3" key={order.order_id}><Link className="underline" to={`${basePath}/orders/${order.order_id}${contextId ? `?context=${contextId}` : ''}`}>{order.header.patient_reference}</Link><p className="text-sm break-all">{order.order_id} · <span data-testid="lista-estado-orden">{estadoOrden(order.aggregate_state)}</span></p></li>)}</ul>{nextCursor&&<Button type="button" variant="outline" disabled={busy} onClick={loadMore}>Cargar más órdenes</Button>}
          </section>
        </>}
        {/* Surtido de la orden: independiente de la lectura del detalle; el servidor comprueba inventario.surtir y el alcance. */}
        {id && <SurtidoPanel key={id} orderId={id} session={session} />}
      </>}
    </div>
  </main>;
}
