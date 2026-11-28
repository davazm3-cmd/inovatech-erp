// Textos literales de la SPEC de Captura de orden para la cotización: V-080 a V-085 y V-319 (R-102 a R-105, R-222, R-235).
// Funciones puras, sin dependencias: las usan el motor de cotización, el servidor y la pantalla. Un texto que la SPEC no da
// no se inventa aquí.

const lista = (v) => (Array.isArray(v) ? v.join(', ') : String(v));

// Importe en pesos desde texto decimal con dos decimales («1500.00» → «$1,500.00»); sin pasar por flotantes.
export function importeEnPesos(valor) {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(valor));
  if (!m) return String(valor);
  const entero = m[2].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${m[1] ? '-' : ''}$${entero}.${(m[3] ?? '').padEnd(2, '0')}`;
}

// V-080 · 409 ACEPTACION_INCOMPLETA › PRECIOS_PENDIENTES. `conceptos`: lista de nombres (o texto ya unido).
// Con economía: «No se puede aceptar: {n} concepto(s) no tienen precio: {lista}. Completa sus precios en el catálogo.»
// Sin economía: «No se puede aceptar: falta el precio de {lista}. Avisa a quien administra los precios.»
// `n` se toma de la lista cuando es arreglo.
export function textoPreciosFaltantes({ conceptos, n, economia = true }) {
  const cuantos = n ?? (Array.isArray(conceptos) ? conceptos.length : 1);
  return economia
    ? `No se puede aceptar: ${cuantos} concepto(s) no tienen precio: ${lista(conceptos)}. Completa sus precios en el catálogo.`
    : `No se puede aceptar: falta el precio de ${lista(conceptos)}. Avisa a quien administra los precios.`;
}

// V-081 [L] · precio $0 que el concepto no declara «sin cargo»; se trata como sin precio.
export function textoPrecioCeroSinDeclarar({ concepto }) {
  return `${concepto} tiene precio $0 sin declararse «sin cargo». Corrige el precio, márcalo «sin cargo» o decláralo «incluido» en ${concepto} (versión nueva del concepto con unidad «incluido») en el catálogo.`;
}

// V-082 · 422 DESCUENTO_DOBLE.
export const textoDescuentoDoble = () => 'Usa porcentaje o monto en el descuento, no los dos.';

// V-083 · 422 DESCUENTO_MAYOR_QUE_LINEA. `descuento` y `restante` son importes en texto decimal («1500.00»).
export function textoDescuentoMayorQueLinea({ descuento, concepto, restante }) {
  return `El descuento (${importeEnPesos(descuento)}) es mayor que lo que queda de la línea «${concepto}» (${importeEnPesos(restante)}). Escribe un descuento de hasta ${importeEnPesos(restante)}.`;
}

// V-083, variante de un descuento o ajuste heredado al guardar o recotizar.
export function textoDescuentoHeredadoMayorQueLinea({ descuento, concepto }) {
  return `Con el nuevo precio, el descuento de ${importeEnPesos(descuento)} de «${concepto}» deja la línea en negativo. Quita o cambia el descuento.`;
}

// V-084 · 400 FORMATO_INVALIDO.
export const textoPorcentajeInvalido = () => 'El porcentaje va de 0 a 100, con hasta 4 decimales.';

// V-085 · 400 FORMATO_INVALIDO: monto de descuento con signo o con más de 2 decimales.
export const textoMontoDescuentoInvalido = () => 'Escribe el monto en pesos, con hasta 2 decimales y sin signo.';

// V-324 · 422 MOTIVO_REQUERIDO: descuento por línea sin motivo de la lista.
export const textoDescuentoSinMotivo = ({ concepto }) => `Elige el motivo del descuento de «${concepto}».`;

// V-319 [L] · aviso antes de guardar: el descuento de una línea cuyo concepto, material o celda cambió se quita (R-235).
// `que`: texto («el concepto») o arreglo de cambios («el concepto», «el material»), unidos con « y ».
export function textoDescuentoSeQuitara({ linea, que }) {
  return `El descuento de ${linea} se quitará porque cambió ${Array.isArray(que) ? que.join(' y ') : que}.`;
}

// C5 (David, 2026-11-10): ya no hay descuento por línea ni ajuste «−»; lo que una línea traía guardado o heredado se quita
// al cotizar y se avisa. El 10 % por pago anticipado es la única rebaja.
export const textoDescuentoLineaRetirado = ({ linea }) =>
  `Se quitó el descuento de ${linea}: el descuento por línea ya no existe. La única rebaja es el 10 % por pago anticipado.`;
// D5 (David, 2026-11-27): un precio conservado de un segmento histórico se descarta; la línea queda sin precio.
export const textoPrecioSegmentoRetirado = ({ linea }) =>
  `El precio de «${linea}» venía de un segmento que ya no existe; la línea queda sin precio.`;
export const textoAjusteMenosRetirado = ({ linea }) =>
  `Se quitó el ajuste «−» de ${linea}: el ajuste solo puede sumar. La única rebaja es el 10 % por pago anticipado.`;

// Ajuste de línea sin motivo · 422 MOTIVO_REQUERIDO (decisión de David, 2026-10-21, punto 20).
export const textoAjusteSinMotivo = () => 'Escribe el motivo del ajuste.';

// Punto 21 (decisión de David, 2026-10-21): rótulos de la cotización.
export const textoRotuloVersionConcepto = ({ concepto, version }) => `${concepto} · versión ${version}`;
export const textoCotizacionInicial = () => 'Cotización inicial';
export const textoCotizacionActual = () => 'Cotización actual';

// Punto 23 (decisión de David, 2026-10-21): aviso de urgencia fijada para quien ve los importes de la orden.
export const textoAvisoUrgenciaFijadaTitulo = ({ folio }) => `Urgencia fijada · ${folio}`;
export const textoAvisoUrgenciaFijadaCuerpo = ({ pct, trabajo }) => `${pct} % en ${trabajo}`;

// V-325 · 422 MOTIVO_FUERA_DE_LISTA: el código no está en la lista del sistema (descuento por línea o fecha compromiso).
export const textoMotivoFueraDeLista = () => 'Ese motivo no está en la lista. Elige uno de la lista o «Otro».';

// V-326 · 422 MOTIVO_REQUERIDO: «Otro» sin texto (descuento por línea o fecha compromiso).
export const textoOtroSinTexto = () => 'Eligió «Otro»: escribe el motivo (hasta 500 caracteres).';

// V-087 · 409 ACEPTACION_INCOMPLETA › URGENCIA_SIN_PORCENTAJE. `n` es el número del trabajo en la orden.
export const textoUrgenciaSinPorcentaje = ({ n }) =>
  `El trabajo ${n} es urgente y no tiene % de recargo. Escribe el % de este trabajo; no hay un % por defecto.`;

// R-76 (decisión 11, 2026-10-21) · pendiente PIEZA_ADICIONAL_SIN_CONCEPTO: el laboratorio no ha elegido el concepto de pieza adicional.
export const textoPiezaAdicionalSinConcepto = ({ n, cantidad }) =>
  `El trabajo ${n} lleva ${cantidad} ${cantidad === '1' ? 'pieza' : 'piezas'} por encima de las incluidas y el laboratorio no ha elegido el concepto de pieza adicional en Configuración.`;

// V-088 · 422 URGENCIA_NO_MARCADA.
export const textoUrgenciaNoMarcada = ({ n }) => `El trabajo ${n} no está marcado como urgente; no lleva recargo.`;

// V-089 · 400 FORMATO_INVALIDO.
export const textoPorcentajeUrgenciaInvalido = () => 'El % de recargo va de 0 a 100, con hasta 2 decimales.';

// V-320 [L] · aviso antes de guardar: quitar la urgencia de un trabajo que ya tiene % quita su recargo. `pct` en texto decimal.
export const textoQuitarUrgencia = ({ n, pct }) => `Al quitar la urgencia del trabajo ${n} se quita su recargo de ${pct} %.`;
