import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import DentalWorkEditor from '@/components/dental/DentalWorkEditor';
import { dentalVariant, emptyDental, dentalErrors } from '../../../../../shared/dental-model.mjs';
import { CANTIDAD_TRABAJO_AYUDA, CANTIDAD_TRABAJO_PATRON, errorCantidadTrabajo } from '@/lib/cantidadTrabajo';
import { longitudTexto } from '../../../../../shared/captura-textos.mjs';
import { fechaHora } from '@/lib/fechas';

// Corregir y reenviar una orden devuelta con «requiere corrección» (SPEC-02 §9.5.2; PATCH /orders/:id, `corregirOrden`).
// Se eligen los trabajos que se corrigen, los que se retiran y los que se agregan. Retirar conserva la historia del trabajo
// y la orden no puede quedar sin trabajos. De un trabajo corregido se conservan la descripción, las instrucciones y los
// datos dentales, salvo que se capturen de nuevo: este acceso puede no permitir leerlos. La autoridad la decide el
// servidor (captura en el contexto del cliente).
const control = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm';
const MENSAJES = {
  ORDEN_NO_DEVUELTA: 'La orden ya no está devuelta: alguien la revisó o la corrigió. Recarga para ver su estado.',
  REVISION_CAMBIO: 'La orden cambió mientras la corregía. Recarga y vuelve a revisar las observaciones.',
  DEMANDA_PENDIENTE: 'Inventarios aún no procesa la demanda de material de esta orden. Espera unos segundos, o a que la cuarentena de inventario la resuelva, para cambiar producto o cantidad.',
  ORDEN_SIN_TRABAJOS: 'La orden no puede quedar sin trabajos: agrega uno o no retires todos.',
  TRABAJO_RETIRADO: 'Ese trabajo ya estaba retirado. Recarga la orden.',
  SIN_CAMBIOS: 'Un trabajo marcado para corregir no cambia. Desmárcalo o cambia su contenido.',
  CATALOGO_CAMBIO: 'El catálogo cambió. Recarga la página.',
};

export default function CorreccionOrden({ orderId, context, session, catalog, solicitantes }) {
  const [tablero, setTablero] = useState(null);
  const [orden, setOrden] = useState(null);
  const [error, setError] = useState('');
  const [patient, setPatient] = useState('');
  const [dentist, setDentist] = useState('');
  const [edits, setEdits] = useState({});
  const [retiros, setRetiros] = useState([]);
  const [altas, setAltas] = useState([]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const intento = useRef(null);

  const cargar = () => {
    setError('');
    Promise.all([api(`/tablero/ordenes/${orderId}`), api(`/orders/${orderId}`, { headers: { 'X-Order-Context': context.context_id } })])
      .then(([t, o]) => {
        setTablero(t); setOrden(o); setPatient(o.header.patient_reference); setDentist(o.header.requesting_dentist_id); setEdits({}); setRetiros([]); setAltas([]);
        intento.current = null;
      })
      .catch((e) => setError(e.message));
  };
  useEffect(cargar, [orderId, context.context_id]);

  const itemDe = (id) => catalog.find((i) => i.catalog_item_id === id);
  // FUN-12 (H-23): fuera de desarrollo no se ofrece el catálogo dental de prueba (dental-v1); el servidor lo rechaza. El entorno
  // sale de la sesión que entrega la página de captura (fuera del SessionProvider del tablero).
  const entorno = session?.environment ?? null;
  const dentalDePrueba = (item) => entorno !== null && entorno !== 'desarrollo' && Boolean(dentalVariant(item?.details_schema_version));
  const etiqueta = (item) => `${item.display_name}${dentalDePrueba(item) ? ' · catálogo dental de prueba (no disponible)' : ''}`;
  const observacion = [...(tablero?.reviews || [])].reverse().find((r) => r.outcome === 'requiere_correccion');
  const editar = (work, cambios) => setEdits((cur) => ({ ...cur, [work.work_id]: { ...cur[work.work_id], ...cambios } }));
  const marcar = (work, on) => setEdits((cur) => {
    const next = { ...cur };
    if (!on) delete next[work.work_id];
    else next[work.work_id] = { item: work.catalog_item_id, quantity: work.quantity, recapturar: false, description: '', instructions: '',
      dental: work.clinical_details_status === 'authorized' && work.details ? work.details : null };
    return next;
  });
  // Conservar los datos actuales solo es posible si la variante elegida usa el mismo esquema que la vigente.
  const mismoEsquema = (work, e) => itemDe(e.item)?.details_schema_version === itemDe(work.catalog_item_id)?.details_schema_version;
  const recaptura = (work, e) => e.recapturar || !mismoEsquema(work, e);
  // Retirar excluye corregir el mismo trabajo; un trabajo agregado se captura como en el alta.
  const retirar = (work, on) => {
    setRetiros((cur) => (on ? [...cur, work.work_id] : cur.filter((id) => id !== work.work_id)));
    if (on) marcar(work, false);
  };
  const editarAlta = (key, cambios) => setAltas((cur) => cur.map((a) => (a.key === key ? { ...a, ...cambios } : a)));
  const vigentesTras = orden ? orden.works.length - retiros.length + altas.length : 0;

  async function enviar(event) {
    event.preventDefault();
    if (busy || !orden) return;
    setError('');
    const longitudMotivo = longitudTexto(reason);
    if (!longitudMotivo || longitudMotivo > 500) {
      setError(longitudMotivo > 500
        ? `El motivo admite hasta 500 caracteres; lleva ${longitudMotivo}. Acórtalo para guardar.`
        : 'Escribe el motivo de la corrección.');
      return;
    }
    const works = [];
    for (const work of orden.works) {
      const e = edits[work.work_id];
      if (!e) continue;
      const item = itemDe(e.item);
      if (!item) { setError(`Selecciona la variante del trabajo ${work.position}.`); return; }
      const variant = dentalVariant(item.details_schema_version);
      const nueva = recaptura(work, e);
      const dental = nueva && variant ? (e.dental?.variant === variant ? e.dental : emptyDental(variant)) : null;
      if (dental && dentalErrors(dental).length) { setError(`Revisa los datos dentales del trabajo ${work.position}.`); return; }
      const motivo = errorCantidadTrabajo(e.quantity.trim());
      if (motivo) { setError(`La cantidad del trabajo ${work.position} ${motivo}.`); return; }
      works.push({ work_id: work.work_id, category: item.category, catalog_item_id: item.catalog_item_id, catalog_item_version: item.catalog_item_version,
        quantity: e.quantity.trim(), unit: item.unit, details_schema_version: item.details_schema_version,
        ...(nueva ? { description: e.description.trim() || null, instructions: e.instructions.trim() || null, details: dental || {} } : {}) });
    }
    const added_works = [];
    for (const [i, a] of altas.entries()) {
      const item = itemDe(a.item);
      if (!item) { setError(`Selecciona la variante del trabajo agregado ${i + 1}.`); return; }
      const variant = dentalVariant(item.details_schema_version);
      const dental = variant ? (a.dental?.variant === variant ? a.dental : emptyDental(variant)) : null;
      if (dental && dentalErrors(dental).length) { setError(`Revisa los datos dentales del trabajo agregado ${i + 1}.`); return; }
      const motivo = errorCantidadTrabajo(a.quantity.trim());
      if (motivo) { setError(`La cantidad del trabajo agregado ${i + 1} ${motivo}.`); return; }
      added_works.push({ client_work_key: a.key, category: item.category, catalog_item_id: item.catalog_item_id, catalog_item_version: item.catalog_item_version,
        description: a.description.trim() || null, quantity: a.quantity.trim(), unit: item.unit, instructions: a.instructions.trim() || null,
        details_schema_version: item.details_schema_version, details: dental || {} });
    }
    if (vigentesTras < 1) { setError(MENSAJES.ORDEN_SIN_TRABAJOS); return; }
    const header = {
      ...(patient.trim() !== orden.header.patient_reference ? { patient_reference: patient.trim() } : {}),
      ...(dentist !== orden.header.requesting_dentist_id ? { requesting_dentist_id: dentist } : {}),
    };
    if (!works.length && !Object.keys(header).length && !added_works.length && !retiros.length) { setError('No hay cambios que enviar.'); return; }
    const body = JSON.stringify({ contract_version: '2', customer_id: context.customer.id, context_id: context.context_id, expected_revision: tablero.revision,
      reason: reason.trim(), header, works, added_works, withdrawn_work_ids: retiros });
    // La clave de operación se conserva mientras se reintenta el MISMO contenido: un reintento no corrige dos veces.
    if (intento.current?.body !== body) intento.current = { key: crypto.randomUUID(), body };
    setBusy(true);
    try {
      const r = await api(`/orders/${orderId}`, { method: 'PATCH', body,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf_token, 'Idempotency-Key': intento.current.key, 'X-Order-Context': context.context_id } });
      intento.current = null;
      setDone(r);
    } catch (e) {
      if (e.status && e.status < 500) intento.current = null;
      setError([e.message, MENSAJES[e.code]].filter(Boolean).join(' '));
    } finally { setBusy(false); }
  }

  if (done) return <section className="space-y-3" aria-label="Corrección enviada">
    <p role="status" className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
      Orden {done.folio} corregida y reenviada a revisión.
      {done.added_works?.length ? ` Trabajos agregados: ${done.added_works.map((a) => a.position).join(', ')}.` : ''}
      {done.withdrawn_works?.length ? ` Trabajos retirados: ${done.withdrawn_works.map((w) => w.position).join(', ')} (conservan su historia).` : ''}
      {done.reservations_cancelled ? ` Se reemplazó la demanda de material (${done.reservations_cancelled} reservas canceladas; las nuevas se reservan en unos segundos).` : ''}
      {done.material_pending?.length ? ` Material ya entregado queda pendiente de evaluación en Inventarios y no disponible para uso (Calidad decide si se conserva para el trabajo corregido; Almacén registra lo consumido, perdido o devuelto): ${done.material_pending
        .map((m) => `trabajo ${m.position}, ${Number(m.quantity)} ${m.unit} de ${m.sku_code}${m.covered !== '0.0000' ? ` (cubre ${Number(m.covered)} de la demanda corregida)` : ''}`).join('; ')}.` : ''}
    </p>
    <Link className="underline" to="/">Volver al tablero</Link>
  </section>;
  if (error && !orden) return <p role="alert" className="rounded-md border border-red-300 p-3 text-red-700">{error}</p>;
  if (!orden || !tablero) return <p>Cargando la orden…</p>;
  if (tablero.review_status !== 'requiere_correccion') return <section className="space-y-3">
    <p role="status" className="rounded-md border p-3 text-sm">La orden {tablero.folio} no está devuelta con «requiere corrección»: no se corrige aquí.</p>
    <Link className="underline" to="/">Volver al tablero</Link>
  </section>;

  return <form onSubmit={enviar} className="space-y-4" aria-label="Corregir orden">
    <h2 className="text-xl font-semibold">Corregir y reenviar la orden {tablero.folio}</h2>
    {observacion && <section className="rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950" aria-label="Observaciones de la revisión">
      <p className="font-semibold">Observaciones de la revisión</p>
      <p className="whitespace-pre-wrap" data-testid="correccion-observaciones">{observacion.observations}</p>
      <p className="text-xs">{observacion.actor} · {fechaHora(observacion.at)}</p>
    </section>}
    {error && <p role="alert" className="rounded-md border border-red-300 p-3 text-red-700">{error}</p>}
    <fieldset disabled={busy} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 block">Paciente (referencia)<Input required value={patient} onChange={(e) => setPatient(e.target.value)} /></label>
        <label className="space-y-1 block">Dentista solicitante<select aria-label="Dentista solicitante" required className={control} value={dentist} onChange={(e) => setDentist(e.target.value)}>
          {!solicitantes.some((s) => s.requesting_dentist_id === dentist) && <option value={dentist}>Solicitante actual</option>}
          {solicitantes.map((s) => <option key={s.requesting_dentist_id} value={s.requesting_dentist_id}>{s.display_name}</option>)}</select></label>
      </div>
      <p className="text-sm text-muted-foreground">La fecha deseada y las instrucciones comunes se cambian con el cambio controlado de la orden, no aquí.</p>
      {orden.works.map((work) => {
        const e = edits[work.work_id];
        const actual = itemDe(work.catalog_item_id);
        const elegido = e ? itemDe(e.item) : null;
        const variant = elegido ? dentalVariant(elegido.details_schema_version) : null;
        return <fieldset key={work.work_id} className="rounded-md border p-4 space-y-3" data-testid={`correccion-trabajo-${work.position}`}>
          <legend className="px-1 font-semibold">Trabajo {work.position} · {actual?.display_name || 'variante'} · {work.quantity} {work.unit}</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(e)} disabled={retiros.includes(work.work_id)}
              onChange={(ev) => marcar(work, ev.target.checked)} />Corregir el trabajo {work.position}</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={retiros.includes(work.work_id)}
              onChange={(ev) => retirar(work, ev.target.checked)} />Retirar el trabajo {work.position}</label>
          </div>
          {retiros.includes(work.work_id) && <p className="text-sm text-amber-800" data-testid={`correccion-retiro-${work.position}`}>Se retirará de la orden: deja de fabricarse y de cotizarse, y conserva su historia.</p>}
          {e && <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label>Variante del trabajo {work.position}<select aria-label={`Variante del trabajo ${work.position}`} className={control} required value={e.item}
                onChange={(ev) => editar(work, { item: ev.target.value })}><option value="">Selecciona la variante</option>
                {catalog.map((i) => <option key={i.catalog_item_id} value={i.catalog_item_id} disabled={dentalDePrueba(i)}>{etiqueta(i)}</option>)}</select></label>
              <label>Cantidad del trabajo {work.position}<Input required inputMode="decimal" pattern={CANTIDAD_TRABAJO_PATRON} title={CANTIDAD_TRABAJO_AYUDA} value={e.quantity}
                onChange={(ev) => editar(work, { quantity: ev.target.value })} /></label>
            </div>
            {mismoEsquema(work, e)
              ? <label className="flex items-center gap-2"><input type="checkbox" checked={e.recapturar} onChange={(ev) => editar(work, { recapturar: ev.target.checked })} />
                Capturar de nuevo descripción, instrucciones{variant ? ' y datos dentales' : ''} del trabajo {work.position} (si no, se conservan los actuales
                {work.clinical_details_status === 'not_authorized' ? ', que este acceso no muestra' : ''})</label>
              : <p className="text-sm">La variante elegida usa otros datos: capture de nuevo su descripción, instrucciones{variant ? ' y datos dentales' : ''}.</p>}
            {recaptura(work, e) && <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label>Descripción del trabajo {work.position} (opcional)<Input value={e.description} onChange={(ev) => editar(work, { description: ev.target.value })} /></label>
                <label>Instrucciones del trabajo {work.position} (opcional)<textarea className={control} value={e.instructions} onChange={(ev) => editar(work, { instructions: ev.target.value })} /></label>
              </div>
              {variant && <DentalWorkEditor key={`${work.work_id}-${e.item}`} title={`Trabajo ${work.position}`}
                value={e.dental?.variant === variant ? e.dental : emptyDental(variant)} onChange={(value) => editar(work, { dental: value })} />}
            </div>}
          </div>}
        </fieldset>;
      })}
      {altas.map((a, i) => {
        const elegido = itemDe(a.item);
        const variant = elegido ? dentalVariant(elegido.details_schema_version) : null;
        return <fieldset key={a.key} className="rounded-md border border-sky-300 p-4 space-y-3" data-testid={`correccion-alta-${i + 1}`}>
          <legend className="px-1 font-semibold">Trabajo agregado {i + 1} (nuevo, sin revisar)</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>Variante del trabajo agregado {i + 1}<select aria-label={`Variante del trabajo agregado ${i + 1}`} className={control} required value={a.item}
              onChange={(ev) => editarAlta(a.key, { item: ev.target.value, dental: null })}><option value="">Selecciona la variante</option>
              {catalog.map((x) => <option key={x.catalog_item_id} value={x.catalog_item_id} disabled={dentalDePrueba(x)}>{etiqueta(x)}</option>)}</select></label>
            <label>Cantidad del trabajo agregado {i + 1}<Input required inputMode="decimal" pattern={CANTIDAD_TRABAJO_PATRON} title={CANTIDAD_TRABAJO_AYUDA} value={a.quantity}
              onChange={(ev) => editarAlta(a.key, { quantity: ev.target.value })} /></label>
            <label>Descripción del trabajo agregado {i + 1} (opcional)<Input value={a.description} onChange={(ev) => editarAlta(a.key, { description: ev.target.value })} /></label>
            <label>Instrucciones del trabajo agregado {i + 1} (opcional)<textarea className={control} value={a.instructions}
              onChange={(ev) => editarAlta(a.key, { instructions: ev.target.value })} /></label>
          </div>
          {variant && <DentalWorkEditor key={`${a.key}-${a.item}`} title={`Trabajo agregado ${i + 1}`}
            value={a.dental?.variant === variant ? a.dental : emptyDental(variant)} onChange={(value) => editarAlta(a.key, { dental: value })} />}
          <Button type="button" variant="outline" onClick={() => setAltas((cur) => cur.filter((x) => x.key !== a.key))}>Quitar el trabajo agregado {i + 1}</Button>
        </fieldset>;
      })}
      <Button type="button" variant="outline" onClick={() => setAltas((cur) => [...cur, { key: crypto.randomUUID(), item: '', quantity: '1', description: '', instructions: '', dental: null }])}>
        Agregar trabajo</Button>
      {vigentesTras < 1 && <p role="alert" className="text-sm text-red-700">{MENSAJES.ORDEN_SIN_TRABAJOS}</p>}
      <label className="space-y-1 block">Motivo de la corrección<textarea aria-label="Motivo de la corrección" required aria-invalid={longitudTexto(reason)>500} className={control} value={reason}
        onChange={(e) => setReason(e.target.value)} /><small className={longitudTexto(reason)>500?'text-red-700':''}>{longitudTexto(reason)} / 500 caracteres{longitudTexto(reason)>500?' · Acorte el motivo para guardar.':''}</small></label>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={!reason.trim() || longitudTexto(reason)>500 || vigentesTras < 1}>Enviar corrección y reenviar a revisión</Button>
        <Button type="button" variant="outline" onClick={cargar}>Recargar la orden</Button>
        <Link className="self-center underline" to="/">Volver al tablero</Link>
      </div>
    </fieldset>
  </form>;
}
