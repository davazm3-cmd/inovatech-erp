import { Navigate, useLocation, useParams } from 'react-router-dom';

// Direcciones anteriores (/captura/ordenes, /alta-local): llevan a /ordenes con la misma orden, consulta y ancla.
// Archivo propio para que App.jsx no cargue toda la Captura solo por redirigir (hoja de ruta, fila 28).
export function RedirigirAOrdenes({ seguimiento = false }) {
  const { id } = useParams();
  const { search, hash } = useLocation();
  return <Navigate replace to={`/ordenes${id ? `${seguimiento ? '/orders' : ''}/${id}` : ''}${search}${hash}`} />;
}
