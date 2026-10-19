import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import SurtidoPanel from '@/components/surtido/SurtidoPanel';
import OrdenesAutorizadas from '@/components/ordenes/OrdenesAutorizadas';
import CapturaOrdenPage from './CapturaOrdenPage';

// /ordenes: la captura de órdenes es la Captura de orden (SPEC de captura). La antigua alta local (contrato 2) se retiró
// (decisión de David, 2026-10-18); de ella quedan la lista de órdenes por contexto, el detalle de seguimiento
// (/ordenes/orders/:id) y «Corregir y reenviar» (OrdenesAutorizadas).
//  · /ordenes y /ordenes/:id: Captura de orden (nueva o existente) y, sin orden abierta, la lista de órdenes.
//  · /ordenes/orders/:id: detalle de seguimiento con el estado que ve la clínica (H-34, AUD-106).
//  · ?corregir=<orden>&cliente=<cliente>: corrección de la orden devuelta, desde el tablero.
//  · ?duplicar=<orden>&cliente=<cliente> sin contexto: elige el contexto de captura del cliente y abre la Captura.
export default function OrdenesCapturaPage({ seguimiento = false }) {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const corregir = searchParams.get('corregir');
  const duplicar = searchParams.get('duplicar');
  const cliente = searchParams.get('cliente');
  const contextId = searchParams.get('context');
  const { session } = useSession();
  const [busy, setBusy] = useState(false);
  const [aviso, setAviso] = useState('');

  // Duplicar desde el tablero: la Captura duplica dentro de un contexto; se usa el del cliente de la orden o la recepción.
  const esperaContexto = Boolean(duplicar && !contextId);
  useEffect(() => {
    if (!esperaContexto || !session) return undefined;
    let active = true;
    api('/captura/contextos').then((value) => {
      if (!active) return;
      // Solo un contexto que permite capturar y leer (la duplicación exige ambos): el del cliente o la recepción del laboratorio.
      const items = (value.items ?? []).filter((c) => c.can_capture === true && c.permissions?.includes('orders.read'));
      const ctx = items.find((c) => cliente && c.customer?.id === cliente) ?? items.find((c) => c.kind === 'lab_staff' && !c.customer);
      if (ctx) setSearchParams((prev) => { const p = new URLSearchParams(prev); p.set('context', ctx.context_id); p.delete('cliente'); return p; }, { replace: true });
      else setAviso('No tiene un contexto de captura para el cliente de esa orden: no se puede duplicar.');
    }).catch((failure) => { if (active) setAviso(failure.message); });
    return () => { active = false; };
  }, [esperaContexto, session, cliente, setSearchParams]);

  async function logout() {
    setBusy(true);
    try {
      const response = await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': session.csrf_token } });
      if (!response.ok) throw new Error('No se pudo cerrar la sesión.');
      // La recarga completa borra los datos del paciente que hubiera en memoria.
      window.location.assign('/ordenes');
    } catch (failure) { setAviso(failure.message); setBusy(false); }
  }

  const lectura = seguimiento || Boolean(corregir);
  return <div className="min-h-screen bg-background text-foreground">
    {session && <header className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 pt-4 md:px-8">
      {/* H-47: el dentista (sin permisos del laboratorio) no ve un enlace al tablero que lo devuelve aquí; su camino es «Mi cuenta». */}
      <div>{!session.lab_capabilities?.length
        ? <Link className="text-sm underline" to="/?modulo=cuenta">Mi cuenta</Link>
        : <Link className="text-sm underline" to="/">Tablero del laboratorio</Link>}{session.capabilities?.includes('inventario.resolver') && <Link className="ml-3 text-sm underline" to="/inventario/cuarentena">Cuarentena de inventario</Link>}<h1 className="text-2xl font-semibold">INOVATECH · Órdenes</h1></div>
      <div className="flex items-center gap-3"><span>{session.display_name}</span><Button variant="outline" disabled={busy} onClick={logout}>Cerrar sesión</Button></div>
    </header>}
    {aviso && <p role="status" className="mx-auto mt-4 max-w-4xl rounded-md border border-sky-300 bg-sky-50 p-3 text-sm text-sky-900">{aviso}</p>}
    {lectura
      ? session && <OrdenesAutorizadas session={session} />
      : !esperaContexto && <CapturaOrdenPage />}
    {!lectura && !id && session && <OrdenesAutorizadas session={session} />}
    {id && session && <div className="mx-auto max-w-4xl px-4 pb-8 md:px-8"><SurtidoPanel key={id} orderId={id} session={session} /></div>}
  </div>;
}

// Direcciones anteriores (/captura/ordenes, /alta-local): llevan a /ordenes con la misma orden, consulta y ancla.
export function RedirigirAOrdenes({ seguimiento = false }) {
  const { id } = useParams();
  const { search, hash } = useLocation();
  return <Navigate replace to={`/ordenes${id ? `${seguimiento ? '/orders' : ''}/${id}` : ''}${search}${hash}`} />;
}
