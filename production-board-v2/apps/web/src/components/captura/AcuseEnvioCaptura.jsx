import {resumenEnvioCaptura} from './acuseEnvioCaptura.mjs';
export default function AcuseEnvioCaptura(props){
 const summary=resumenEnvioCaptura(props);if(!summary)return null;
 return <section data-capture-id="captura.acuse-envio-captura.pantalla-01" data-help-id="captura.enviar" aria-label="Resultado del envío">
  <h2>Pedido registrado</h2>
  {!summary.complete?<p data-capture-id="captura.acuse-envio-captura.estado-01" role="status">Falta recuperar o completar resultados pendientes antes de confirmar el envío.</p>:<>
   <p data-capture-id="captura.acuse-envio-captura.mensaje-01" data-capture-kind="mensaje">Folio: <strong>{summary.folio}</strong></p><p data-capture-id="captura.acuse-envio-captura.estado-02" role="status">{summary.state}</p>
   <ul aria-label="Trabajos registrados">{summary.works.map(w=><li key={w.key}>{w.name} · {w.quantity} conjunto(s) de producción</li>)}</ul>
   {summary.warnings===null?<p data-capture-id="captura.acuse-envio-captura.estado-03" role="status">Recuperando los avisos clínicos vigentes…</p>:summary.warnings.length?<ul aria-label="Avisos vigentes del pedido">{summary.warnings.map((w,i)=><li key={i}>{w.work!==undefined&&`Trabajo ${w.work}: `}{w.tooth!==undefined&&`Diente ${w.tooth}: `}{w.message}</li>)}</ul>:<p data-capture-id="captura.acuse-envio-captura.mensaje-02" data-capture-kind="mensaje">Sin avisos clínicos vigentes.</p>}
  </>}
 </section>;
}
