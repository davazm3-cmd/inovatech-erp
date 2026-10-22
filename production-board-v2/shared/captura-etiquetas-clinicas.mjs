import {ETIQUETAS_FORMATO_IMPLANTE} from './captura-formato-implante.mjs';
// CA-064 / R-64: una sola fuente de las etiquetas de los campos clínicos por concepto (clinical_fields, SPEC §5 y R-84).
// El editor (OdontogramaCaptura.jsx) y la hoja impresa (hojaProduccion.mjs) las importan de aquí. La SPEC nombra los campos
// («grosor objetivo en milímetros, esquema oclusal, borde, ganchos, color, nivel de protección, espacio interoclusal») sin fijar más
// texto de pantalla; «Ganchos clínicos» y «Color del trabajo» distinguen estos campos de los ganchos y el color por diente.
export const ETIQUETAS_CAMPOS_CLINICOS = Object.freeze({grosor:'Grosor objetivo en mm',esquema_oclusal:'Esquema oclusal',borde:'Borde',ganchos:'Ganchos clínicos',color:'Color del trabajo',nivel_proteccion:'Nivel de protección',espacio_interoclusal:'Espacio interoclusal',...ETIQUETAS_FORMATO_IMPLANTE});
