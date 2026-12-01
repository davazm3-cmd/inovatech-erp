import {forwardRef,useCallback,useEffect,useImperativeHandle,useMemo,useRef,useState} from 'react';
import {api,ApiError,csrfVigente,describeError,newKey} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import {clasesAdjuntoCaptura,erroresArchivoCaptura,nombresAbiertosCaptura} from '@/components/captura/CapturaArchivosPanel';
import {errorEnlaceEscaneo} from '../../../../../shared/captura-escaneo.mjs';

function policyForFileCheck(policy){
 if(!policy?.limites_mib)return policy;
 const limits={...policy.limites_mib};
 for(const ext of ['stl','ply','dcm'])if(Number.isFinite(Number(limits[ext]))&&Number(limits[ext])>0)limits[ext]=Math.min(60,Number(limits[ext]));
 return {...policy,limites_mib:limits};
}

const PreparacionArchivosCaptura=forwardRef(function PreparacionArchivosCaptura({contextId,customerId,dentistId,actorSide='clinica',commercialAccess=false,fieldErrors=[],disabled=false,onPendingChange,onHasStaged},ref){
 const [preparationId,setPreparationId]=useState(null),[files,setFiles]=useState([]),[links,setLinks]=useState([]),[queue,setQueue]=useState([]),[visibility,setVisibility]=useState(''),[scan,setScan]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[filePolicy,setFilePolicy]=useState(null);
 const preparation=useRef(null),opening=useRef(null),uploading=useRef(false);
 const {enviarComando}=useCommand();
 const headers=useMemo(()=>({'X-Order-Context':contextId}),[contextId]);
 const effectivePolicy=useMemo(()=>policyForFileCheck(filePolicy),[filePolicy]);
 const classes=clasesAdjuntoCaptura({actorSide,commercialAccess});
 const unresolved=queue.some(item=>['pendiente','subiendo','error','incierto'].includes(item.state));
 useEffect(()=>{onPendingChange?.({pending:queue.filter(f=>f.state==='pendiente').length+(scan.trim()?1:0),uploading:queue.filter(f=>f.state==='subiendo').length,failed:queue.filter(f=>f.state==='error').length,uncertain:queue.filter(f=>f.state==='incierto').length,nombres:nombresAbiertosCaptura(queue)});},[queue,scan,onPendingChange]);
 useEffect(()=>{onHasStaged?.(Boolean(preparationId&&(files.length||links.length)));},[preparationId,files.length,links.length,onHasStaged]);
 const ensure=useCallback(async()=>{
  if(preparation.current)return preparation.current;
  if(opening.current)return opening.current;
  if(!contextId||!customerId||!dentistId)throw new Error('Selecciona cliente y dentista antes de preparar archivos.');
  const work=enviarComando('/captura/preparaciones',{context_id:contextId,customer_id:customerId,requesting_dentist_id:dentistId},{headers}).then(result=>{preparation.current=result.preparation_id;setPreparationId(result.preparation_id);return result.preparation_id;}).finally(()=>{opening.current=null;});
  opening.current=work;return work;
 },[contextId,customerId,dentistId,enviarComando,headers]);
 const load=useCallback(async id=>{
  const result=await api(`/captura/preparaciones/${encodeURIComponent(id)}`,{headers});
  setFiles(result.files??[]);setLinks(result.links??[]);setFilePolicy(result.file_policy??null);
  return result;
 },[headers]);
 const prepareForSubmit=useCallback(async()=>{
  if(unresolved||busy||uploading.current)throw new Error('Completa o quita los archivos pendientes antes de registrar la orden.');
  if(scan.trim())throw new Error('Agrega o borra el enlace de escaneo escrito antes de registrar la orden.');
  const id=await ensure(),current=await load(id);
  if(current.discarded_at)throw new Error('Esta preparación fue descartada. Prepara los archivos de nuevo.');
  if(current.consumed_at)throw new Error('Esta preparación ya se usó. Recupera la orden antes de continuar.');
  return {preparation_id:id,attachment_ids:(current.files??[]).map(file=>file.id),scan_link_ids:(current.links??[]).map(link=>link.id)};
 },[busy,ensure,load,scan,unresolved]);
 useImperativeHandle(ref,()=>({prepareForSubmit,refresh:async()=>preparation.current?load(preparation.current):null}),[prepareForSubmit,load]);
 const chooseFiles=e=>{const next=[...e.target.files].map(file=>{const invalid=erroresArchivoCaptura(file,effectivePolicy);return {id:newKey(),file,visibility,state:invalid.length?'error':'pendiente',error:invalid.join(' '),key:newKey()};});setQueue(current=>[...current,...next]);e.target.value='';};
 const upload=async entry=>{
  if(uploading.current)return;
  uploading.current=true;setBusy(true);setError('');setQueue(items=>items.map(item=>item.id===entry.id?{...item,state:'subiendo',error:''}:item));
  let sent=false;
  try{
   const id=await ensure(),current=await load(id),invalid=erroresArchivoCaptura(entry.file,policyForFileCheck(current.file_policy));
   if(invalid.length)throw new Error(invalid.join(' '));
   const query=new URLSearchParams({nombre:entry.file.name,visibilidad:entry.visibility});
   sent=true;
   const response=await fetch(`/api/v1/captura/preparaciones/${encodeURIComponent(id)}/archivos?${query}`,{method:'POST',credentials:'same-origin',headers:{...headers,Accept:'application/json','Content-Type':'application/octet-stream','X-CSRF-Token':await csrfVigente(),'Idempotency-Key':entry.key},body:entry.file});
   const body=await response.json().catch(e=>{if(response.ok)throw e;return null;});
   if(!response.ok){const failure=new ApiError(response.status,body);failure.incierto=response.status>=500;throw failure;}
   setQueue(items=>items.map(item=>item.id===entry.id?{...item,state:'listo'}:item));await load(id);
  }catch(e){const uncertain=Boolean(e.incierto||sent&&!(e instanceof ApiError));setQueue(items=>items.map(item=>item.id===entry.id?{...item,state:uncertain?'incierto':'error',error:describeError(e),key:uncertain?item.key:newKey()}:item));}
  finally{uploading.current=false;setBusy(false);}
 };
 const addScan=async e=>{
  e.preventDefault();const invalid=errorEnlaceEscaneo(scan);if(invalid){setError(invalid.message);return;}
  setBusy(true);setError('');
  try{const id=await ensure();await enviarComando(`/captura/preparaciones/${encodeURIComponent(id)}/escaneos`,{context_id:contextId,url:scan,additional:false,replaces_link_id:null},{headers});await load(id);setScan('');}
  catch(e){setError(describeError(e));}finally{setBusy(false);}
 };
 const discard=async()=>{
  if(!preparation.current||busy||uploading.current||queue.some(item=>item.state==='incierto'))return;
  setBusy(true);setError('');
  try{await enviarComando(`/captura/preparaciones/${encodeURIComponent(preparation.current)}/descartar`,{context_id:contextId},{headers});preparation.current=null;setPreparationId(null);setFiles([]);setLinks([]);setQueue([]);setScan('');setFilePolicy(null);}
  catch(e){setError(describeError(e));}finally{setBusy(false);}
 };
 return <section data-capture-id="captura.preparacion-archivos-captura.pantalla-01" aria-label="Archivos y escaneos de la nueva orden" data-help-id="captura.archivos">
  <h2>Archivos y escaneos</h2><p>Los archivos y enlaces preparados se incorporan al registrar la orden.</p>
  {error&&<p data-capture-id="captura.preparacion-archivos-captura.error-01" role="alert" className="captura-error">{error}</p>}
  {fieldErrors.map((item,index)=><p data-capture-id="captura.preparacion-archivos-captura.error-02" data-capture-instance={`${item.campo}:${item.mensaje}`} key={`${item.campo}:${index}`} data-field={item.campo} role="alert" className="captura-error">{item.mensaje}</p>)}
  <ul>{files.map(file=><li key={file.id}>{file.file_name} · preparado</li>)}{links.map(link=><li key={link.id}>{link.url} · enlace preparado</li>)}</ul>
  <label>Clase de los archivos a agregar<select data-capture-id="captura.preparacion-archivos-captura.campo-01" value={visibility} onChange={e=>setVisibility(e.target.value)} disabled={disabled||busy}><option value="">Selecciona la clase</option>{classes.map(value=><option key={value} value={value}>{value}</option>)}</select></label>
  <label>Elegir archivos<input data-capture-id="captura.preparacion-archivos-captura.campo-02" type="file" multiple onChange={chooseFiles} disabled={disabled||busy||!visibility}/></label>
  {effectivePolicy?.limites_mib&&<p data-capture-id="captura.preparacion-archivos-captura.mensaje-01" data-capture-kind="mensaje">Límites configurados: {Object.entries(effectivePolicy.limites_mib).map(([ext,n])=>`.${ext}: ${n} MiB`).join('; ')}.</p>}
  <ul aria-label="Estado de las subidas">{queue.map(item=><li data-capture-instance={item.id} key={item.id}>{item.file.name} · {item.state}{item.error&&<p data-capture-id="captura.preparacion-archivos-captura.error-03" role="alert">{item.error}</p>}{['pendiente','error','incierto'].includes(item.state)&&<button type="button" disabled={disabled||busy||queue.some(f=>f.state==='incierto'&&f.id!==item.id)||Boolean(erroresArchivoCaptura(item.file,effectivePolicy).length)} onClick={()=>upload(item)}>{item.state==='incierto'?'Comprobar la misma subida':'Subir archivo'}</button>}{!['subiendo','incierto'].includes(item.state)&&<button type="button" disabled={disabled||busy} onClick={()=>setQueue(items=>items.filter(f=>f.id!==item.id))}>Quitar de la cola</button>}</li>)}</ul>
  <form onSubmit={addScan} noValidate><label>Enlace de escaneo<input data-capture-id="captura.preparacion-archivos-captura.campo-03" placeholder="https://… (escaneo intraoral del dentista)" value={scan} onChange={e=>setScan(e.target.value)} disabled={disabled||busy}/></label><button type="submit" disabled={disabled||busy||!scan.trim()}>Agregar enlace de escaneo</button></form>
  {preparationId&&<button type="button" disabled={disabled||busy||queue.some(item=>item.state==='incierto')} onClick={discard}>Descartar archivos y enlaces preparados</button>}
 </section>;
});
export default PreparacionArchivosCaptura;
