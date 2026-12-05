import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { escribirDireccion, leerParametros } from './navegacion';

// Parámetros de navegación de la dirección y su escritura (enmienda de H-45, lib/navegacion.js). Los componentes usan esto, nunca
// `history` ni `useSearchParams` del tablero.
export function useDireccion() {
  const location = useLocation();
  const navigate = useNavigate();
  const parametros = leerParametros(location.search);
  const escribir = useCallback((cambios, opciones) => escribirDireccion(navigate, location, cambios, opciones), [navigate, location]);
  return { parametros, escribir, location, navigate };
}

// Registro abierto en la dirección (`registro`). `pagina`: true si se abre en página completa (agrega entrada: «Atrás» regresa a la
// lista); false si es un panel (reemplaza: recargar lo conserva y «Atrás» no lo cierra; se cierra con Esc o X).
// `abrir(valor)`: código visible o id interno, nunca un nombre. `cerrar()`: en página, si la entrada la agregó este tablero, regresa
// con «Atrás»; si llegó por enlace o recarga, quita el registro sin entrada nueva.
export function useRegistro({ pagina = false } = {}) {
  const { parametros, escribir, location, navigate } = useDireccion();
  const registro = parametros.registro ?? null;
  const abrir = useCallback((valor, extra = {}) => escribir({ registro: valor, ...extra }, pagina ? { nueva: true, marcar: true } : {}), [escribir, pagina]);
  const cerrar = useCallback(() => {
    if (pagina && location.state?.registroEmpujado) navigate(-1);
    else escribir({ registro: null });
  }, [pagina, location.state, navigate, escribir]);
  return { registro, abrir, cerrar, parametros, escribir };
}
