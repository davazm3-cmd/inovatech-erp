import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { api, setCsrfToken } from '@/lib/api';
import CuarentenaPanel from '@/components/cuarentena/CuarentenaPanel';
import { urlInicioSesion } from '@/lib/session';

// Incrementos II y III-B · consulta de eventos en cuarentena y resolución de demanda con confirmación; reintento de un evento
// sin resolución de demanda (H-14, auditoría del 2026-10-06). Misma sesión OIDC
// que Órdenes. El servidor decide el permiso (inventario.resolver, alcance laboratorio).
export default function CuarentenaPage() {
  const { eventId } = useParams();
  const [session, setSession] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    // El token CSRF de la sesión también lo usan los comandos de useCommand (el reintento de la bandeja).
    api('/session').then((value) => { if (active) { setCsrfToken(value.csrf_token); setSession(value); } })
      .catch((failure) => { if (active && failure.status !== 401) setError('No se pudo consultar la sesión. Recarga la página.'); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, []);
  return <main className="min-h-screen bg-background text-foreground p-4 md:p-8">
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><Link className="text-sm underline" to="/ordenes">Órdenes</Link><h1 className="text-2xl font-semibold">Mancilla InovvaTech · Cuarentena de inventario</h1></div>
        {session && <span>{session.display_name}</span>}
      </header>
      <p className="rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">Las resoluciones y los reintentos se preparan, revisan y confirman explícitamente; el servidor decide. Esta pantalla nunca publica eventos ni ejecuta el procesador: un reintento solo devuelve el evento a su cola.</p>
      {error && <p role="alert" className="rounded-md border border-red-300 p-3 text-red-700">{error}</p>}
      {!loaded ? <p>Cargando sesión…</p> : !session ? <section className="space-y-3"><p>Sesión ausente o vencida. Identifícate con el proveedor OIDC local de ensayo.</p><Button asChild><a href={urlInicioSesion()}>Iniciar sesión</a></Button></section>
        : <CuarentenaPanel eventId={eventId} session={session} />}
    </div>
  </main>;
}
