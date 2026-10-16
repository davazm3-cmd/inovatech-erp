const mostrar=value=>value===null||value===undefined||value===''?'Sin dato':typeof value==='object'?JSON.stringify(value):String(value);
const sinFecha=value=>value===null||value===undefined||value===''?'Sin fecha':String(value);
export default function PropuestaSolicitudCambio({proposal,catalog=[]}){
 if(!proposal)return null;
 const name=id=>(catalog.find(item=>item.id===id)?.definition??catalog.find(item=>item.id===id))?.display_name??'Concepto de catálogo';
 const header=proposal.header??{};
 return <details><summary>Ver propuesta clínica enviada</summary>
  <dl>
   <dt>Paciente</dt><dd>{mostrar(header.patient_reference)}</dd>
   <dt>Dentición</dt><dd>{mostrar(header.dentition)}</dd>
   <dt>Fecha de recepción</dt><dd>{sinFecha(header.received_at)}</dd>
   <dt>Fecha deseada</dt><dd>{sinFecha(header.requested_due_date)}</dd>
   <dt>Instrucciones generales propuestas</dt><dd>{mostrar(header.instructions)}</dd>
   <dt>Dentista solicitante</dt><dd>{mostrar(header.requesting_dentist_id)}</dd>
   <dt>Motivos clínicos</dt><dd>{mostrar(proposal.motivos??[])}</dd>
  </dl>
  <h4>Trabajos propuestos</h4><ol>{(proposal.works??[]).map((work,index)=><li key={work.client_work_key??index}>
   <strong>Trabajo {index+1}: {name(work.catalog_item_id)}</strong>
   <p>Conjuntos: {mostrar(work.quantity)} · {work.urgent?'Urgente':'Sin urgencia'} · Fecha deseada: {sinFecha(work.requested_due_date)}</p>
   <p>Descripción: {mostrar(work.description)} · Instrucciones: {mostrar(work.instructions)}</p>
   <p>Tipo: {mostrar(work.selected_type)} · Detalles: {mostrar(work.details)} · Pruebas planificadas: {mostrar(work.planned_proofs??[])} · Pruebas retiradas: {mostrar(work.cancelled_proofs??[])}</p>
   <ol>{(work.lines??[]).map((line,lineIndex)=><li key={line.line_key??lineIndex}>
    Línea {line.line_no??lineIndex+1}: {name(line.catalog_item_id)} · Cantidad: {mostrar(line.quantity)} · Dientes: {mostrar(line.teeth)} · Conectores: {mostrar(line.connectors)} · Datos clínicos: {mostrar(line.clinical_data)}
   </li>)}</ol>
  </li>)}</ol>
  <p>Elementos enviados: {mostrar(proposal.sent_items??[])}. Estados dentales: {mostrar(proposal.tooth_states??[])}.</p>
 </details>;
}
