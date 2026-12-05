import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { api, setCsrfToken } from '@/lib/api';
import CuarentenaPanel from '@/components/cuarentena/CuarentenaPanel';
import './captura-orden.css';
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
  return <main className="captura-orden-page cuarentena-page">
    <header className="captura-encabezado">
      <div className="captura-encabezado-fila">
        <div className="captura-encabezado-texto"><p className="captura-encabezado-ruta">Inventarios</p><h1>Cuarentena de inventario</h1><p>Movimientos de material que no se pudieron aplicar y esperan revisión.</p></div>
        {session && <span className="cuarentena-sesion">{session.display_name}</span>}
      </div>
      <nav className="captura-pestanas" aria-label="Navegación de Inventarios"><Link to="/?modulo=inventarios">Inventarios</Link><span aria-current="page">Cuarentena</span></nav>
    </header>
    {error && <p role="alert" className="cuarentena-aviso" data-tono="error">{error}</p>}
    {!loaded ? <p role="status" className="cuarentena-aviso">Cargando sesión…</p> : !session ? <section className="cuarentena-seccion"><p>Tu sesión venció. Vuelve a iniciar sesión para ver la cuarentena.</p><Button asChild><a href={urlInicioSesion()}>Iniciar sesión</a></Button></section>
      : <CuarentenaPanel eventId={eventId} session={session} />}
  </main>;
}
