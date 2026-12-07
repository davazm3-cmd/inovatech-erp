import {fechaDiaTexto} from './fechas-texto.js';
// Textos literales de la SPEC de Captura de orden para las pruebas: V-230, V-231, V-233, V-235, V-331 a V-336 (R-136 a R-140),
// más V-003 y V-013 que remiten a esas filas. Funciones puras: las usan el servidor y la pantalla. Un texto que la SPEC no da
// no se inventa aquí (p. ej. el motivo al cancelar una prueba no tiene texto propio).

export const ESTADOS_PRUEBA_OPERATIVA = Object.freeze({creada:'Creada',enviada:'Enviada al dentista',de_regreso:'De regreso en el laboratorio',aprobada:'Aprobada',requiere_ajuste:'Requiere ajuste',cancelada:'Cancelada',cerrada_por_cancelacion:'Cerrada por cancelación'});
export const ACCIONES_PRUEBA = Object.freeze({enviada:'Enviar al dentista',de_regreso:'Registrar regreso al laboratorio',aprobada:'Aprobar prueba',requiere_ajuste:'Pedir ajuste',cancelada:'Cancelar prueba'});

// §10.3 (Volver a hacer): el nombre de la cosa es «Ajuste de prueba»; «Pedir ajuste» es el botón literal de §10.19 (V-233) y no se cambia.
export const NOMBRE_AJUSTE_PRUEBA = 'Ajuste de prueba';
export const tituloAccionPrueba = accion => accion === 'requiere_ajuste' ? NOMBRE_AJUSTE_PRUEBA : (ACCIONES_PRUEBA[accion] ?? accion);

// V-230 · 422 PRUEBA_NO_VALIDA. `tipoYSubtipo` se escribe «Fija · Corona» (decisión de David, 2026-10-21).
export const textoPruebaNoValida = ({prueba, tipoYSubtipo}) => `${prueba} no está en el catálogo de pruebas de ${tipoYSubtipo}.`;
// V-231 [L] · 409 CONFIGURACION_PENDIENTE (tipo sin catálogo de pruebas).
export const textoSinCatalogoPruebas = ({tipo}) => `No hay catálogo de pruebas para ${tipo}. Quien administra el catálogo puede crearlo.`;
// V-233 · 422 MOTIVO_REQUERIDO (pedir ajuste sin nota).
export const textoAjusteSinNota = () => 'Escribe qué hay que ajustar.';
// V-235 · 409 TRANSICION_INVALIDA, literal de la SPEC (decisión de David, 2026-10-21). `estado` y `accion` son claves de ESTADOS_PRUEBA_OPERATIVA y ACCIONES_PRUEBA.
export const textoTransicionPrueba = ({estado, accion}) => {
  const e = (ESTADOS_PRUEBA_OPERATIVA[estado] ?? estado).toLowerCase();
  const a = ACCIONES_PRUEBA[accion] ?? accion;
  return `La prueba ya está ${e}: no se puede ${a.charAt(0).toLowerCase()}${a.slice(1)}. Actualiza la pantalla.`;
};
// V-331 · 422 OTRO_NO_ADMITIDO.
export const textoOtroNoAdmitido = () => 'El laboratorio no admite «Otro» en las pruebas. Elige una prueba de su catálogo.';
// V-332 [L] · 409 CONFIGURACION_PENDIENTE («Otro» sin política configurada).
export const textoOtroSinConfigurar = () => 'Falta configurar si las pruebas admiten «Otro».';
// V-333 · 422 CAMPO_OBLIGATORIO («Otro» sin texto).
export const textoOtroSinTexto = () => 'Escribe qué prueba es en «Otro».';
// V-334 · 422 LIMITE_PRUEBAS. `n`: número del trabajo en la orden.
export const textoMaterialSinPruebas = ({n, material}) => `El material del trabajo ${n} (${material}) no lleva pruebas.`;
export const textoPruebaNoSugerida = ({n, material}) => `Esa prueba no está entre las que ofrece el material del trabajo ${n} (${material}).`;
export const textoLimitePruebas = ({n, maximo}) => `El trabajo ${n} admite hasta ${maximo} pruebas en su plan. Quita una para agregar otra.`;
// V-335 [L] · 422 DENTISTA_CON_PORTAL.
export const textoDentistaConPortal = ({dentista}) => `${dentista} tiene cuenta en el portal: solo él puede aprobar o pedir ajuste de sus pruebas.`;
// V-336 · 422 CAMPO_OBLIGATORIO (respuesta de un dentista sin portal sin canal).
export const textoCanalRespuesta = ({dentista}) => `Elige por qué canal respondió ${dentista}.`;
// V-003 · 403 NO_AUTORIZADO.
export const textoNoAutorizado = () => 'No tienes permiso para esta acción.';
// V-013 · 409 ORDEN_CERRADA. `estado`: «entregada» o «cancelada».
export const textoOrdenCerrada = ({estado}) => `La orden está ${estado}: ya no admite cambios ni mensajes.`;
// CAP-01 (R-142): motivo del recorrido de la fecha compromiso por una prueba y aviso a la clínica.
export const textoMotivoRecorridoPrueba=({prueba,intento,dias})=>`${prueba}, intento ${intento}: ${dias} ${dias===1?'día hábil':'días hábiles'} con el dentista.`;
// R-125 (David, 2026-12-04): sin calendario laboral la fecha no se recorre y se avisa que falta configurarlo.
export const TITULO_COMPROMISO_SIN_CALENDARIO='Falta el calendario laboral';
export const textoCompromisoSinCalendario=({prueba})=>`Volvió «${prueba}», pero la fecha compromiso no se recorrió porque no hay calendario laboral. Configúralo en Configuración › Captura de órdenes › Calendario laboral.`;
export const TITULO_COMPROMISO_RECORRIDO='Fecha compromiso recorrida por la prueba';
export const textoCompromisoRecorrido=({n,antes,despues,motivo})=>`Trabajo ${n}: la fecha compromiso pasó del ${fechaDiaTexto(antes)} al ${fechaDiaTexto(despues)}. Motivo: ${motivo}`;
