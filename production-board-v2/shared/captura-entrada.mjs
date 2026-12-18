// Entrada de la orden (PRO-19 c, laboratorio 2026-12-17; David, 2026-12-18: campo obligatorio y prellenado). La orden dice si
// llega analógica (impresión o modelos físicos) o digital (STL o escaneo). Sin elección propia se propone con lo que trae:
// algo físico marcado en «Lo que envía el dentista/clínica» es analógica; si no, un escaneo la hace digital (la misma regla
// que la recepción solo digital, DEC-CAP-53). El servidor aplica la misma regla y no deja enviar, registrar ni aceptar sin
// entrada. Una sola fuente para el formulario, la API y la impresión.
export const ENTRADAS_ORDEN_CAPTURA=Object.freeze({analogica:['Analógica','impresión o modelos'],digital:['Digital','STL o escaneo']});
export const etiquetaEntradaCaptura=v=>ENTRADAS_ORDEN_CAPTURA[v]?`${ENTRADAS_ORDEN_CAPTURA[v][0]} (${ENTRADAS_ORDEN_CAPTURA[v][1]})`:null;
export const TEXTO_ENTRADA_PENDIENTE='Indica si la orden llega analógica (impresión o modelos) o digital (STL o escaneo).';
export function entradaSugeridaCaptura(form,{conEscaneo=false}={}){
 if((form?.sent_items??[]).length||(form?.works??[]).some(w=>(w.sent_items??[]).length))return 'analogica';
 return conEscaneo?'digital':'';
}
export const faltaEntradaCaptura=(form,opciones)=>form?.header?.entry_mode||entradaSugeridaCaptura(form,opciones)?[]:[TEXTO_ENTRADA_PENDIENTE];
