// Retención de la clave de idempotencia por intención (H-01). Lógica pura, sin React ni red: la usa `useCommand`
// (lib/useApi.js), por el que pasan los comandos de la web, y la prueba tests/intentos.test.mjs.
//
// El servidor reproduce el acuse cuando recibe otra vez la misma Idempotency-Key con el mismo cuerpo. Para que reenviar
// un formulario no duplique un alta, la web conserva la clave del MISMO comando (misma ruta y mismo cuerpo serializado)
// mientras no tenga una respuesta definitiva:
//   - definitiva: el servidor respondió 2xx (acuse) o 4xx (rechazo). El siguiente envío es una operación nueva;
//   - incierta: no llegó respuesta (red caída, proxy, pestaña suspendida) o fue 5xx. El COMMIT pudo ocurrir: el siguiente
//     envío con el mismo cuerpo lleva la misma clave y el servidor reproduce el resultado en lugar de aplicarlo otra vez.
// Un cuerpo distinto es otra intención y lleva otra clave. La clave que pasa el llamador (una intención propia) se respeta
// tal cual y no se registra aquí.

// Aviso de resultado incierto: distinto de «sin conexión», porque la operación pudo quedar hecha.
export const MENSAJE_INCIERTO = 'No se pudo confirmar si se guardó. Vuelve a intentarlo con los mismos datos: no se duplicará.';

// Huella de un comando: ruta y cuerpo serializado.
export const huellaComando = (path, body) => `${path} ${JSON.stringify(body ?? {})}`;

// Cuerpo con el que se calcula la huella de una subida: el destino y la identidad del archivo elegido (el contenido lo
// compara el servidor por su SHA-256).
export const firmaArchivo = ({ entidad, id, file, visibilidad = 'interna', categoria = null, solicitudCambio = null, trabajo = null }) => ({
  entidad, id, visibilidad, categoria, solicitudCambio, trabajo, nombre: file?.name ?? null, bytes: file?.size ?? null, modificado: file?.lastModified ?? null, tipo: file?.type ?? null,
});

// Un error es definitivo solo si trae un estado 4xx del servidor; sin estado (red, respuesta ilegible) o con 5xx, es incierto.
export function esIncierto(error) {
  const status = error?.status;
  return !(Number.isInteger(status) && status >= 400 && status < 500);
}

// Registro de intentos pendientes de un emisor (un gancho montado). `nuevaClave` se inyecta en las pruebas.
export function crearIntentos(nuevaClave = () => globalThis.crypto.randomUUID()) {
  const pendientes = new Map();
  return {
    // Clave con la que se envía: la explícita del llamador, la pendiente de la misma huella o una nueva.
    abrir(path, body, explicita) {
      if (explicita) return { clave: explicita, huella: null };
      const huella = huellaComando(path, body);
      if (!pendientes.has(huella)) pendientes.set(huella, nuevaClave());
      return { clave: pendientes.get(huella), huella };
    },
    // Acuse del servidor: el intento terminó y el siguiente envío lleva otra clave.
    resuelto(intento) {
      if (intento.huella) pendientes.delete(intento.huella);
    },
    // Error: si es definitivo (4xx) la clave se libera; si es incierto (red o 5xx) se conserva para el reintento.
    fallido(intento, error) {
      if (intento.huella && !esIncierto(error)) pendientes.delete(intento.huella);
    },
    // Clave pendiente de una huella, o null.
    pendiente(path, body) {
      return pendientes.get(huellaComando(path, body)) ?? null;
    },
  };
}

// Envía un comando con la clave que corresponde a su intención y cierra el intento según el resultado. `enviar` tiene la
// firma de `command(path, body, { key, ...opciones })`; el acuse se devuelve sin cambios. Un error incierto sale marcado
// `incierto: true` (la clave quedó conservada: reintentar con los mismos datos no duplica) para que el aviso lo diga.
export async function enviarConIntentos(intentos, enviar, path, body, { key, ...opciones } = {}) {
  const intento = intentos.abrir(path, body, key);
  let resultado;
  try {
    resultado = await enviar(path, body, { ...opciones, key: intento.clave });
  } catch (error) {
    intentos.fallido(intento, error);
    if (error && typeof error === 'object' && esIncierto(error)) error.incierto = true;
    throw error;
  }
  intentos.resuelto(intento);
  return resultado;
}
