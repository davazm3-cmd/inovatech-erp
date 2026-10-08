import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useCommand } from '@/lib/useApi';

const permission = 'payments.manual.record';
const storageKey = 'innovatech.manual-payment-grant.operation';
const scopeLabel = (scope) => `Laboratorio ${scope.laboratory_id}${scope.customer_id ? ` · cliente ${scope.customer_id}` : ''}${scope.order_ids?.length ? ` · órdenes ${scope.order_ids.join(', ')}` : ''}`;

// Stored references are not authority. Every read/retry is authorized again by the server.
function savedAttempt(actor) {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey));
    return value?.actor === actor && typeof value.key === 'string' && typeof value.context === 'string' && typeof value.target === 'string' ? value : null;
  } catch { return null; }
}

// AUD-09 (David, 2026-10-06), facultades: nadie se concede ni se retira a sí mismo la facultad de pago manual. La regla viene
// encendida; se apaga o enciende con motivo obligatorio (configuracion.gestionar), y queda en la bitácora. Con la regla
// encendida, la fila propia (`own`) no ofrece el cambio; con la regla apagada lo ofrece y avisa que quedará como excepción.
// AUD-107 (David, 2026-10-08): apagarla exige además «Política de pagos manuales» (apagar_exige del servidor); sin él no se ofrece
// apagarla y se dice qué permiso falta. Encenderla no lo exige.
function ReglaAutoconcesion({ onChange }) {
  const [regla, setRegla] = useState(null);
  const [motivo, setMotivo] = useState('');
  const [editando, setEditando] = useState(false);
  const { run, busy } = useCommand();
  const cargar = useCallback(() => api('/configuracion/facultades/pago-manual').then(setRegla).catch(() => setRegla(null)), []);
  useEffect(() => { void cargar(); }, [cargar]);
  if (!regla) return null;
  // AUD-107: sin «Política de pagos manuales» no se ofrece apagar una regla encendida (el servidor responde 403).
  const sinPermisoParaApagar = regla.activa && regla.apagar_exige && !regla.apagar_exige.puede;
  const guardar = async () => {
    const r = await run('/configuracion/facultades/pago-manual', { expected_revision: regla.revision, activa: !regla.activa, reason: motivo.trim() },
      { success: (x) => (x.activa ? 'Regla encendida' : 'Regla apagada') });
    await cargar();
    if (r) { setEditando(false); setMotivo(''); onChange?.(); }
  };
  return <div className="space-y-2 rounded border p-3" data-testid="regla-autoconcesion">
    <p><span className="font-medium">Regla:</span> {regla.regla}. <span className={regla.activa ? 'text-emerald-700' : 'text-amber-700'}>{regla.activa ? 'Encendida' : 'Apagada'}</span> · revisión {regla.revision}</p>
    {!regla.activa && <p className="text-amber-800">Con la regla apagada, quien administra puede cambiar su propia facultad; cada cambio así queda en la bitácora como excepción.</p>}
    {regla.versiones?.[0] && <p className="text-muted-foreground">Último cambio: {regla.versiones[0].actor} · {new Date(regla.versiones[0].created_at).toLocaleString('es-MX')} · {regla.versiones[0].reason}</p>}
    {regla.puede_editar && !editando && !sinPermisoParaApagar && <Button variant="outline" disabled={busy} onClick={() => setEditando(true)}>{regla.activa ? 'Apagar regla' : 'Encender regla'}</Button>}
    {regla.puede_editar && sinPermisoParaApagar && <p className="text-muted-foreground" data-testid="regla-autoconcesion-sin-permiso">Apagar esta regla exige el permiso «{regla.apagar_exige.etiqueta}» ({regla.apagar_exige.permiso}), que asigna Administración en Configuración › Roles y permisos.</p>}
    {editando && <div className="space-y-2">
      <label className="block">Motivo (obligatorio{regla.activa ? '; p. ej., el laboratorio no tiene otra persona que administre la concesión' : ''})
        <textarea aria-label="Motivo del cambio de la regla" className="mt-1 block w-full rounded border bg-background p-2" maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      </label>
      <Button disabled={busy || !motivo.trim()} onClick={guardar}>{regla.activa ? 'Confirmar: apagar la regla' : 'Confirmar: encender la regla'}</Button>{' '}
      <Button variant="outline" disabled={busy} onClick={() => { setEditando(false); setMotivo(''); }}>Cancelar</Button>
    </div>}
  </div>;
}

export default function ManualPaymentGrants() {
  const [session, setSession] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [contexts, setContexts] = useState([]);
  const [context, setContext] = useState('');
  const [items, setItems] = useState([]);
  const [rule, setRule] = useState(null);
  const [detail, setDetail] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const sending = useRef(false);
  const generation = useRef(0);
  const headers = { 'X-Order-Context': context };

  function remember(value) {
    setPending(value);
    try {
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else sessionStorage.removeItem(storageKey);
    } catch { /* Recovery remains available in this mounted panel. */ }
  }

  function failure(reason) {
    setError(reason.message || 'No se pudo confirmar el resultado. Consulta la operación antes de intentar otro cambio.');
    setNotice('');
    if (reason.status === 401 || reason.status === 403) {
      setItems([]);
      setDetail(null);
      setConfirmation(null);
    }
  }

  useEffect(() => {
    let active = true;
    api('/session').then(async (value) => {
      const response = await api('/order-contexts');
      if (!active) return;
      setSession(value);
      setContexts(response.items.filter((item) => item.kind === 'lab_admin' && item.permissions.includes('payments.manual.delegate')));
      setPending(savedAttempt(value.user_id));
    }).catch((reason) => { if (active && reason.status !== 401) setError(reason.message); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const current = ++generation.current;
    setItems([]); setDetail(null); setConfirmation(null); setError(''); setNotice('');
    if (!context) return;
    setBusy(true);
    api('/manual-payment-grants', { headers: { 'X-Order-Context': context } })
      .then((value) => { if (generation.current === current) { setItems(value.items); setRule(value.self_grant_rule ?? null); } })
      .catch((reason) => { if (generation.current === current) failure(reason); })
      .finally(() => { if (generation.current === current) setBusy(false); });
  }, [context]);

  async function refresh(target) {
    const [list, selected] = await Promise.all([
      api('/manual-payment-grants', { headers }),
      target ? api(`/manual-payment-grants/${target}`, { headers }) : Promise.resolve(null),
    ]);
    setItems(list.items);
    setRule(list.self_grant_rule ?? null);
    setDetail(selected);
    return selected;
  }

  async function inspect(item) {
    if (sending.current) return;
    sending.current = true; setBusy(true); setError(''); setNotice('');
    try { await refresh(item.context_id); }
    catch (reason) { failure(reason); }
    finally { sending.current = false; setBusy(false); }
  }

  async function perform(attempt, recover = false) {
    if (sending.current || attempt.context !== context) return;
    sending.current = true; setBusy(true); setError(''); setNotice(''); setConfirmation(null);
    try {
      const result = recover
        ? await api(`/manual-payment-grant-operations/${attempt.key}`, { headers })
        : await api(`/manual-payment-grants/${attempt.target}`, {
          method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf_token, 'Idempotency-Key': attempt.key },
          body: JSON.stringify(attempt.body),
        });
      if (!result.operation) {
        setNotice('La operación aún no tiene resultado confirmado. Puedes consultar otra vez o reenviar el mismo intento.');
        return;
      }
      await refresh(attempt.target);
      remember(null);
      setNotice(`Operación ${result.operation.operation_id} confirmada. El estado mostrado corresponde a una consulta posterior; el resultado histórico no reemplaza el estado vigente.`);
    } catch (reason) {
      failure(reason);
      if (reason.status === 409 || reason.status === 400 || reason.status === 422) {
        remember(null);
        try { await refresh(attempt.target); } catch (next) { failure(next); }
      }
    } finally { sending.current = false; setBusy(false); }
  }

  function confirm() {
    if (!confirmation || sending.current) return;
    const attempt = {
      actor: session.user_id, context, target: confirmation.context_id, key: crypto.randomUUID(),
      body: { permission, enabled: !confirmation.enabled, expected_revision: String(confirmation.revision), contract_version: '1' },
    };
    remember(attempt);
    void perform(attempt);
  }

  return <section aria-label="Concesión de pagos manuales" className="space-y-4 rounded-lg border bg-background p-4 text-sm">
    <div><h3 className="font-semibold">Concesión de pagos manuales</h3>
      <p className="mt-1 text-muted-foreground">Configura únicamente la facultad de registrar pagos manuales. Los pagos (efectivo o transferencia) se registran en Finanzas → Pagos y aplicaciones. Esta sección usa la sesión y permisos del servidor.</p></div>
    {session && <ReglaAutoconcesion onChange={() => { if (context && !sending.current) void refresh(null).catch(failure); }} />}
    {!loaded && <p role="status">Comprobando sesión…</p>}
    {loaded && !session && <a className="underline" href="/auth/login">Iniciar sesión para administrar concesiones</a>}
    {session && contexts.length === 0 && <p>No tienes un contexto autorizado para administrar esta concesión.</p>}
    {contexts.length > 0 && <label className="block">Contexto administrativo
      <select aria-label="Contexto administrativo" className="mt-1 block w-full rounded border bg-background p-2" value={context} disabled={busy} onChange={(event) => setContext(event.target.value)}>
        <option value="">Selecciona un contexto autorizado</option>
        {contexts.map((item) => <option key={item.context_id} value={item.context_id}>Administrador de Innovatech · {item.context_id}</option>)}
      </select>
    </label>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {busy && <p role="status">Consultando o confirmando con el servidor…</p>}
    {pending && <div className="space-y-2 rounded border p-3"><p>Operación pendiente de comprobar: {pending.key}. No inicies otro cambio hasta resolverla.</p>
      {context !== pending.context && <p>Selecciona su contexto administrativo: {pending.context}.</p>}
      <Button variant="outline" disabled={busy || context !== pending.context} onClick={() => perform(pending, true)}>Consultar operación pendiente</Button>{' '}
      <Button variant="outline" disabled={busy || context !== pending.context} onClick={() => perform(pending)}>Reenviar el mismo intento</Button>
    </div>}
    {context && !busy && items.length === 0 && !error && <p>No hay usuarios internos gestionables en este contexto.</p>}
    {items.map((item) => <div key={item.context_id} className="space-y-2 rounded border p-3" data-testid={`manual-grant-${item.context_id}`}>
      <p className="font-medium">{item.display_name} <span className="font-normal text-muted-foreground">· {item.user_id}</span></p>
      <p>Contexto {item.context_id} · {item.kind}</p><p>{scopeLabel(item.scope)}</p>
      <p>Facultad: {item.enabled ? 'Concedida' : 'No concedida'} · revisión {item.revision}</p>
      <Button variant="outline" disabled={busy} onClick={() => inspect(item)}>Consultar estado e historial</Button>{' '}
      <Button disabled={busy || Boolean(pending) || (item.own && rule?.active !== false)} onClick={() => { setConfirmation(item); setNotice(''); }}>{item.enabled ? 'Retirar facultad' : 'Conceder facultad'}</Button>
      {item.own && rule?.active !== false && <p className="text-muted-foreground" data-testid="concesion-propia">Es tu propia facultad: la cambia otra persona que administre la concesión. {rule?.text ?? 'Nadie se concede ni se retira a sí mismo la facultad de pago manual'}.</p>}
      {item.own && rule?.active === false && <p className="text-amber-800" data-testid="concesion-propia">Es tu propia facultad y la regla está apagada: el cambio quedará en la bitácora como excepción.</p>}
    </div>)}
    {confirmation && <div role="dialog" aria-modal="true" aria-labelledby="manual-grant-confirm" className="space-y-3 rounded border-2 border-primary bg-background p-4">
      <h4 id="manual-grant-confirm" className="font-semibold">Confirmar cambio de concesión</h4>
      <p>{confirmation.enabled ? 'Retirar' : 'Conceder'} a {confirmation.display_name} ({confirmation.user_id}).</p>
      <p>Permiso: {permission}</p><p>{scopeLabel(confirmation.scope)}</p><p>Contexto {confirmation.context_id} · revisión esperada {confirmation.revision}.</p>
      <Button disabled={busy} onClick={confirm}>Confirmar cambio</Button>{' '}
      <Button variant="outline" disabled={busy} onClick={() => setConfirmation(null)}>Cancelar</Button>
    </div>}
    {detail && <div className="space-y-2 border-t pt-3"><h4 className="font-semibold">Historial de {detail.display_name}</h4>
      <p>Estado consultado: {detail.enabled ? 'Concedida' : 'No concedida'} · revisión {detail.revision}</p>
      {!detail.history?.length && <p>Sin cambios registrados.</p>}
      {detail.history?.map((entry) => <p key={entry.operation_id}>{entry.occurred_at} · {entry.actor_name || entry.actor_id} ({entry.actor_id}) · {entry.before ? 'Concedida' : 'No concedida'} → {entry.after ? 'Concedida' : 'No concedida'} · revisión {entry.revision} · operación {entry.operation_id}</p>)}
    </div>}
  </section>;
}
