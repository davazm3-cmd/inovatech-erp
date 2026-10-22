import {useState} from 'react';
import {useCommand} from '@/lib/useApi';
import {describeError} from '@/lib/api';

const MAX_BYTES=70*1048576;
export default function ArchivoSolicitudCambioPanel({orderId,contextId,request,reload,disabled=false}){
 const [file,setFile]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false);
 const {subirArchivo}=useCommand();
 const send=async()=>{
  if(!file||busy)return;
  if(file.size>MAX_BYTES){setError('El archivo supera 70 MiB; consulte el límite menor configurado por el laboratorio.');return;}
  setBusy(true);setError('');
  try{await subirArchivo({entidad:'orden',id:orderId,file,visibilidad:'compartida',solicitudCambio:request.id,headers:{'X-Order-Context':contextId}});setUncertain(false);setFile(null);await reload();}
  catch(e){setUncertain(Boolean(e.incierto));setError(describeError(e));}
  finally{setBusy(false);}
 };
 return <div role="group" aria-label="Archivos de la solicitud de cambio">
  <p>Adjunte archivos compartidos solo a esta solicitud abierta. El laboratorio conserva la decisión sobre el cambio.</p>
  <ul>{(request.attached_after_acceptance??[]).map(row=><li key={row.attachment_id}>{row.file_name} · {row.byte_size} bytes</li>)}</ul>
  <label>Archivo para esta solicitud<input data-capture-id="captura.archivo-solicitud-cambio-panel.campo-01" data-help-id="captura.solicitudes-cambio" type="file" accept=".png,.jpg,.jpeg,.webp,.pdf,.stl,.ply,.dcm" disabled={disabled||busy||uncertain} onChange={e=>{setFile(e.target.files?.[0]??null);setError('');e.target.value='';}}/></label>
  {error&&<p data-capture-id="captura.archivo-solicitud-cambio-panel.error-01" data-help-id="captura.solicitudes-cambio" role="alert">{error}</p>}
  <button type="button" disabled={disabled||busy||!file} onClick={send}>{uncertain?'Comprobar la misma subida':'Adjuntar a esta solicitud'}</button>
 </div>;
}
