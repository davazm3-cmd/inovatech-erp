// Textos literales de la SPEC de Captura de orden para los elementos enviados: V-037, V-179, V-200 a V-203 y V-338 a V-340
// (R-132, R-133, R-135). Funciones puras, sin dependencias: las usan el servidor y la pantalla. Un texto que la SPEC no da
// no se inventa aquí.

const lista = (v) => (Array.isArray(v) ? v.join(', ') : String(v));

// V-037 · límite de «Otro» (100 caracteres).
export const textoLimiteOtro = (actual) => `Lo que escriba en «Otro» admite hasta 100 caracteres; lleva ${actual}.`;

// V-179 · aviso (no bloquea). `tipo`: nombre del tipo de trabajo (la SPEC lo da en minúscula); `elementos`: lista.
export const textoElementosEsperados = ({ tipo, elementos }) =>
  `Para ${String(tipo).toLowerCase()}, el laboratorio pide ${lista(elementos)}. Este pedido no los marca como enviados.`;

// V-200 · 422 ELEMENTO_REQUERIDO.
export const TEXTO_ELEMENTO_REQUERIDO = 'Marque al menos un elemento enviado. El enlace o el archivo de escaneo también cuentan.';
// V-292 · al convertir un presupuesto: «Mensajes de cada campo (por ejemplo, V-200)».
// V-252 › ELEMENTO_REQUERIDO · dentro de ACEPTACION_INCOMPLETA.
export const TEXTO_ELEMENTO_REQUERIDO_ACEPTACION = 'La orden no tiene ningún elemento enviado, enlace ni archivo de escaneo.';

// V-201 · 422 ELEMENTO_NO_VALIDO.
export const textoElementoNoValido = ({ elemento, tipo }) => `${elemento} no está en la lista de elementos de ${lista(tipo)}.`;

// V-202 · 422 CAMPO_OBLIGATORIO («Otro» sin texto).
export const TEXTO_OTRO_VACIO = 'Escriba qué envió en «Otro».';

// V-203 · 409 CONFIGURACION_PENDIENTE. [L] con el tipo; [C] es el de V-007.
// Aviso en «Lo que envía el dentista/clínica» antes de registrar, cuando algún tipo elegido no tiene lista (R-132, CA-005).
export const textoElementosSinLista = ({ tipo, laboratorio = false }) => laboratorio
  ? `Falta configurar la lista de lo que envía el dentista/clínica para ${lista(tipo)} (Configuración › Catálogos técnicos › Lo que envía el dentista/clínica). Mientras tanto, «Otro» no se acepta: la orden se registra solo con un enlace o un archivo de escaneo en «Archivos y escaneos».`
  : 'El laboratorio aún no termina de configurar esta lista. Agregue un enlace o un archivo de escaneo en «Archivos y escaneos», o comuníquese con el laboratorio.';
export const textoListaElementosPendiente = ({ tipo, laboratorio = false }) => laboratorio
  ? `No hay lista de elementos enviados para ${lista(tipo)}. Configúrela en el catálogo.`
  : 'El laboratorio aún no termina de configurar esta función. Comuníquese con el laboratorio.';

// V-338 · 422 ELEMENTOS_RECIBIDOS [C].
export const TEXTO_ELEMENTOS_RECIBIDOS = 'El laboratorio ya recibió el trabajo. Para corregir lo que envió, pídalo al laboratorio.';

// V-339 · 422 CAMPO_OBLIGATORIO (sin solicitante, canal o nota de 1 a 500).
export const TEXTO_CORRECCION_SIN_SOLICITANTE = 'Indique quién pidió corregir los elementos enviados, por qué canal y una nota.';

// V-340 · 422 SOLICITANTE_NO_VALIDO. `persona`: nombre de quien se indicó.
export const textoSolicitanteNoValido = ({ persona }) =>
  `${persona} no puede pedir esta corrección: la pide el dentista de la orden, el administrador de la clínica o el personal de la clínica que tiene acceso a la orden.`;
// 217: en qué trabajos de la orden se marcó un objeto que envió la clínica (vacío en órdenes anteriores).
export const textoTrabajosEnviado = (trabajos) => !trabajos?.length ? ''
  : ` · ${trabajos.length === 1 ? 'trabajo' : 'trabajos'} ${trabajos.length === 1 ? trabajos[0] : `${trabajos.slice(0, -1).join(', ')} y ${trabajos.at(-1)}`}`;
