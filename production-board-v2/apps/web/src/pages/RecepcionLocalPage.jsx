import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { marcarCierreSesion } from '@/lib/salidaSesion';
import RecepcionPanel from '@/components/inventarios/RecepcionPanel';

// Página persistente de recepción de materiales (Fase 3.3), con la misma sesión OIDC que Órdenes.
export default function RecepcionLocalPage() {
  const [session, setSession] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api('/session').then((value) => { if (active) setSession(value); })
      .catch((failure) => { if (active && failure.status !== 401) setError(failure.message); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, []);
  async function logout() {
    const response = await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': session.csrf_token } });
    if (response.ok) { marcarCierreSesion(); window.location.assign('/inventario/recepcion'); }
  }
  return <main className="min-h-screen bg-background text-foreground p-4 md:p-8">
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><Link className="text-sm underline" to="/ordenes">Órdenes</Link><h1 className="text-2xl font-semibold">INOVATECH · Recepción de materiales</h1></div>
        {session && <div className="flex items-center gap-3"><span>{session.display_name}</span><Button variant="outline" onClick={logout}>Cerrar sesión</Button></div>}
      </header>
      <p className="rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">Recepción general al inventario: no registra compras, costos, proveedores ni cuentas por pagar.</p>
      {error && <p role="alert" className="rounded-md border border-red-300 p-3 text-red-700">{error}</p>}
      {!loaded ? <p>Cargando sesión…</p> : !session ? <section className="space-y-3"><p>Identifíquese con el proveedor OIDC local de ensayo.</p><Button asChild><a href="/auth/login">Iniciar sesión</a></Button></section>
        : <RecepcionPanel session={session} />}
    </div>
  </main>;
}
