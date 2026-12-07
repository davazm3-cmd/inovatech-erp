import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ClipboardList, LogOut, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import SurtidoPanel from '@/components/surtido/SurtidoPanel';
import OrdenesAutorizadas from '@/components/ordenes/OrdenesAutorizadas';
import { marcarCierreSesion, cerrarSesionYProveedor } from '@/lib/salidaSesion';
import TopBar from '@/components/layout/TopBar';
import MenuNavegacion from '@/components/layout/MenuNavegacion';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { MODULES, canSeeModule } from '@/lib/orderConfig';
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
  const { session, can } = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [menuAbierto, setMenuAbierto] = useState(false);
  // B7 (David, 2026-12-05, «Barra del ERP solo al lab»): el personal del laboratorio ve la barra común del ERP, con Órdenes activo;
  // el dentista conserva la cabecera sencilla («Mancilla InovvaTech · Órdenes», Mi cuenta, Cerrar sesión).
  const delLaboratorio = Boolean(session?.lab_capabilities?.length);
  const modules = useMemo(() => (delLaboratorio ? MODULES.filter((m) => canSeeModule(m.id, can)) : []), [delLaboratorio, can]);
  const irAModulo = (id) => navigate(`/?modulo=${id}`);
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
      else setAviso('No tienes un contexto de captura para el cliente de esa orden: no se puede duplicar.');
    }).catch((failure) => { if (active) setAviso(failure.message); });
    return () => { active = false; };
  }, [esperaContexto, session, cliente, setSearchParams]);

  async function logout() {
    setBusy(true);
    try {
      const destino = await cerrarSesionYProveedor(session.csrf_token);
      // La recarga completa borra los datos del paciente que hubiera en memoria. Como en el laboratorio, cierra también la
      // sesión del proveedor de identidad: si no, «Iniciar sesión» reabre la misma cuenta y pide volver a autenticarse.
      marcarCierreSesion();
      window.location.assign(destino);
    } catch (failure) { setAviso(failure.message); setBusy(false); }
  }

  const lectura = seguimiento || Boolean(corregir);
  // David (2026-10-20): encabezado sencillo y profesional (blanco, accesos como botones discretos, sesión a la derecha).
  const acceso = 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-teal-50 hover:text-teal-800';
  return <div className="min-h-screen bg-card text-foreground">
    {session && delLaboratorio && <>
      <TopBar modules={modules} activeModule="ordenes" onModuleChange={irAModulo} onOpenMobileNav={() => setMenuAbierto(true)}
        onOpenCuenta={() => irAModulo('cuenta')} onInicio={() => navigate('/')} conMarca />
      <Sheet open={menuAbierto} onOpenChange={setMenuAbierto}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Menú de navegación</SheetTitle>
            <SheetDescription>Módulos del laboratorio disponibles para tu sesión</SheetDescription>
          </SheetHeader>
          <MenuNavegacion modules={modules} activeModule="ordenes" onSelect={(id) => { setMenuAbierto(false); irAModulo(id); }} />
        </SheetContent>
      </Sheet>
    </>}
    {session && !delLaboratorio && <header className="border-b bg-card">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
        <div className="flex items-center gap-2.5">
          <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white"><ClipboardList className="h-4 w-4" /></span>
          <h1 className="text-base font-semibold tracking-tight">Mancilla InovvaTech · Órdenes</h1>
        </div>
        {/* H-47: el dentista (sin permisos del laboratorio) no ve un enlace al tablero que lo devuelve aquí; su camino es «Mi cuenta». */}
        <nav aria-label="Accesos" className="flex flex-wrap items-center gap-1">
          <Link className={acceso} to="/?modulo=cuenta"><UserRound className="h-4 w-4" aria-hidden="true" />Mi cuenta</Link>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <span className="flex items-center gap-2 text-sm"><span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-50 text-xs font-semibold text-teal-800">{iniciales(session.display_name)}</span>{session.display_name}</span>
          <Button variant="outline" size="sm" disabled={busy} onClick={logout}><LogOut className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />Cerrar sesión</Button>
        </div>
      </div>
    </header>}
    {aviso && <p role="status" className="mx-auto mt-4 max-w-4xl rounded-md border border-sky-300 bg-sky-50 p-3 text-sm text-sky-900">{aviso}</p>}
    {lectura
      ? session && <OrdenesAutorizadas session={session} />
      : !esperaContexto && <CapturaOrdenPage />}
    {!lectura && !id && session && <OrdenesAutorizadas session={session} />}
    {id && session && <div className="mx-auto max-w-4xl px-4 pb-8 md:px-8"><SurtidoPanel key={id} orderId={id} session={session} /></div>}
  </div>;
}

function iniciales(nombre = '') {
  return nombre.split(/[\s·]+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}

