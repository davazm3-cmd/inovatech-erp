import { useCallback, useState } from 'react';
import { Button } from '@/components/ui/button';
import Bandeja from './Bandeja';
import DetalleEvento from './DetalleEvento';
import { urlInicioSesion } from '@/lib/session';

// Contenedor de la bandeja y el detalle. Un 401/403 de cualquier consulta desmonta TODO el contenido
// protegido (estado y peticiones pendientes quedan sin destino) y muestra el motivo. «Volver a
// comprobar» monta una instancia nueva que vuelve a preguntar al servidor, que es la autoridad.
export default function CuarentenaPanel({ eventId, session }) {
  const [access, setAccess] = useState({ status: 'ok', epoch: 0 });
  const onAuth = useCallback((status) => setAccess((old) => ({ status: status === 401 ? 'sin_sesion' : 'denegado', epoch: old.epoch + 1 })), []);
  if (access.status === 'sin_sesion') return <section role="alert" aria-label="Sesión requerida" className="space-y-2 rounded-md border border-red-300 p-3">
    <p>Sesión ausente o vencida. Los datos consultados se retiraron de la pantalla.</p>
    <Button asChild><a href={urlInicioSesion()}>Iniciar sesión</a></Button>
  </section>;
  if (access.status === 'denegado') return <section role="alert" aria-label="Acceso denegado" className="space-y-2 rounded-md border border-red-300 p-3">
    <p>Acceso denegado: esta consulta requiere el permiso inventario.resolver con alcance laboratorio. Los datos consultados se retiraron de la pantalla.</p>
    <Button variant="outline" onClick={() => setAccess((old) => ({ status: 'ok', epoch: old.epoch + 1 }))}>Volver a comprobar acceso</Button>
  </section>;
  return <div key={access.epoch} className="space-y-6">
    <Bandeja onAuth={onAuth} selectedId={eventId} />
    {eventId ? <DetalleEvento key={eventId} eventId={eventId} onAuth={onAuth} session={session} /> : <p>Selecciona un evento de la bandeja para ver su detalle.</p>}
  </div>;
}
