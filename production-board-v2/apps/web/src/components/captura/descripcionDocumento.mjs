export function descripcionDocumentoCaptura(subject){
 if(subject==='clinica')return 'Documento para la clínica con la cotización guardada. Los importes salen solo si tu acceso actual permite verlos. Sin validez fiscal y sin datos fiscales.';
 if(subject==='caso')return 'Caso completo: una hoja de producción por cada trabajo de las órdenes del caso a las que tiene acceso, sin precios ni notas internas.';
 return 'Hoja de producción: una hoja por trabajo, sin precios ni notas internas.';
}
export const AVISO_REGISTRO_DOCUMENTO='La entrega del documento queda registrada; ese registro no acredita una impresión física.';
