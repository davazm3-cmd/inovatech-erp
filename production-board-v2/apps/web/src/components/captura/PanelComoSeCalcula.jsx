import {PARRAFO_COMUN_COMO_SE_CALCULA,TITULO_COMO_SE_CALCULA,textosPorTipoCaptura} from './textos-como-se-calcula.mjs';

// Panel «¿Cómo se calcula?» (R-90, SPEC §10.15): el texto fijo del tipo de cada trabajo y el párrafo común.
// No calcula nada: solo explica el modelo; los importes los trae el servidor en el desglose.
export default function PanelComoSeCalcula({works=[],instance='cotizacion'}){
 const tipos=textosPorTipoCaptura(works);
 return <details data-capture-id="captura.cotizacion-captura.panel-01" data-capture-instance={instance} data-help-id="captura.cotizacion"><summary>{TITULO_COMO_SE_CALCULA}</summary>
  {tipos.map(t=><p key={t.tipo} data-capture-id="captura.cotizacion-captura.mensaje-06" data-capture-kind="mensaje" data-capture-instance={t.tipo}><strong>{t.nombre}.</strong> {t.texto}</p>)}
  <p data-capture-id="captura.cotizacion-captura.mensaje-07" data-capture-kind="mensaje">{PARRAFO_COMUN_COMO_SE_CALCULA}</p>
 </details>;
}
