import {resumenEnvioCaptura} from './acuseEnvioCaptura.mjs';
export default function AcuseEnvioCaptura(props){
 const summary=resumenEnvioCaptura(props);if(!summary)return null;
 return <section data-help-id="captura.enviar" aria-label="Resultado del envío">
  <h2>Pedido registrado</h2>
  {!summary.complete?<p role="status">Falta recuperar o completar resultados pendientes antes de confirmar el envío.</p>:<>
   <p>Folio: <strong>{summary.folio}</strong></p><p role="status">{summary.state}</p>
   <ul aria-label="Trabajos registrados">{summary.works.map(w=><li key={w.key}>{w.name} · {w.quantity} conjunto(s) de producción</li>)}</ul>
   {summary.warnings===null?<p role="status">Recuperando los avisos clínicos vigentes…</p>:summary.warnings.length?<ul aria-label="Avisos vigentes del pedido">{summary.warnings.map((w,i)=><li key={i}>{w.work!==undefined&&`Trabajo ${w.work}: `}{w.tooth!==undefined&&`Diente ${w.tooth}: `}{w.message}</li>)}</ul>:<p>Sin avisos clínicos vigentes.</p>}
  </>}
 </section>;
}
