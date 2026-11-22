// Textos literales de la SPEC de Captura de orden para los archivos de la orden: V-208, V-210 y V-212 (R-144).
// Funciones puras, sin dependencias: las usan el servidor (subida normal y alta directa) y la pantalla.

// V-208 · 422 CONTENIDO_NO_COINCIDE. `tipo`: extensión del archivo (JPG, STL).
export const textoContenidoNoCoincide = ({archivo, tipo}) =>
  `El contenido de ${archivo} no corresponde a un archivo ${String(tipo).toUpperCase()}. Revisa que sea el archivo correcto.`;

// V-210 · 409 LIMITE_ARCHIVOS.
export const textoLimiteArchivos = ({maximo}) => `La orden ya tiene ${maximo} archivos. Retira uno para subir otro.`;

// V-212 · bloqueo en pantalla (sin código HTTP). `lista`: nombres de los archivos que no se subieron.
export const textoSubidasPendientes = ({n, lista}) =>
  `${n} archivo(s) no se subieron: ${Array.isArray(lista) ? lista.join(', ') : String(lista)}. Vuelve a intentarlo o quítalos antes de enviar.`;
