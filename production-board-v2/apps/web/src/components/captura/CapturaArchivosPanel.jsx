import {useCallback,useEffect,useRef,useState} from 'react';
import {api,download,describeError} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import {errorEnlaceEscaneo,AVISO_REEMPLAZO_ESCANEO} from '../../../../../shared/captura-escaneo.mjs';
import {textoSubidasPendientes} from '../../../../../shared/captura-textos-archivos.mjs';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
const EXTENSIONES_ADMITIDAS=new Set(['png','jpg','jpeg','webp','pdf','stl','ply','dcm']);
export function clasesAdjuntoCaptura({actorSide='clinica',commercialAccess=false}={}){return actorSide==='laboratorio'?['compartida',...(commercialAccess?['comercial']:[]),'interna']:['compartida',...(commercialAccess?['comercial']:[])];}
export function erroresArchivoCaptura(file,policy){
 const errors=[];if(!file?.size)errors.push('El archivo está vacío.');if(/[\\/]/.test(file?.name??'')||file?.name?.startsWith('.'))errors.push('El nombre del archivo no puede llevar «/» ni «\\» ni empezar con punto.');if(longitudTexto(file?.name)>200)errors.push(`El nombre del archivo admite hasta 200 caracteres; lleva ${longitudTexto(file.name)}. Cámbielo antes de subirlo.`);
 const ext=/\.([a-z0-9]+)$/i.exec(file?.name??'')?.[1]?.toLowerCase();if(policy?.limites_mib){const limit=policy.limites_mib[ext];if(!limit)errors.push(EXTENSIONES_ADMITIDAS.has(ext)?`Falta configurar el límite para .${ext}.`:'El laboratorio no admite este tipo de archivo.');else if(file.size>limit*1048576)errors.push(`El archivo supera el máximo ${limit} MiB para .${ext}.`);}return errors;
}
export function pendientesArchivosCaptura(queue){return {pending:queue.filter(f=>f.state==='pendiente').length,uploading:queue.filter(f=>f.state==='subiendo').length,failed:queue.filter(f=>f.state==='error').length,uncertain:queue.filter(f=>f.state==='incierto').length};}
// V-212: archivos que fallaron o siguen subiendo. {n} y {lista} salen de la cola; los listos no cuentan.
export function mensajeSubidasPendientesCaptura(queue){const open=queue.filter(f=>f.state!=='listo');return textoSubidasPendientes({n:open.length,lista:open.map(f=>f.file.name)});}
export function nombresAbiertosCaptura(queue){return queue.filter(f=>f.state!=='listo').map(f=>f.file.name);}
export function enlaceVisibleCaptura(link){return link.valid!==false&&typeof link.url==='string'&&!errorEnlaceEscaneo(link.url);}
const TIPOS_FOTO=new Set(['image/jpeg','image/png','image/webp']);
function FotoAdjuntaCaptura({file,contextId}){
 const [url,setUrl]=useState(null),[error,setError]=useState(''),dialog=useRef(null);
 useEffect(()=>{
  const controller=new AbortController();let objectUrl=null;const activeDialog=dialog.current;setUrl(null);setError('');
  (async()=>{
   try{
    const response=await fetch(`/api/v1/archivos/${file.id}/contenido?ver=1`,{credentials:'same-origin',headers:contextId?{'X-Order-Context':contextId}:{},signal:controller.signal});
    if(!response.ok)throw new Error('La foto ya no está disponible en este contexto.');
    const mime=response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if(!TIPOS_FOTO.has(mime)||mime!==file.media_type)throw new Error('El contenido de la foto no coincide con su tipo.');
    const blob=await response.blob();
    const digest=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    const sha=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
    const headerSha=response.headers.get('x-content-sha256');
    if(sha!==file.sha256||(headerSha&&sha!==headerSha))throw new Error('La foto recibida no coincide con su huella.');
    if(controller.signal.aborted)return;
    objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);
   }catch(e){if(!controller.signal.aborted)setError(e.message);}
  })();
  return()=>{controller.abort();if(activeDialog?.open)activeDialog.close();if(objectUrl)URL.revokeObjectURL(objectUrl);};
 },[file.id,file.media_type,file.sha256,contextId]);
 const print=()=>{
  const windowForPrint=window.open('','_blank');if(!windowForPrint){setError('Permita abrir la ventana para imprimir la foto.');return;}
  windowForPrint.opener=null;windowForPrint.document.title=file.file_name;
  const photo=windowForPrint.document.createElement('img');photo.alt=file.file_name;photo.src=url;photo.style.maxWidth='100%';photo.onload=()=>windowForPrint.print();
  windowForPrint.document.body.appendChild(photo);
 };
 return <div aria-label={`Foto ${file.file_name}`}>
  {url&&<><button type="button" onClick={()=>dialog.current?.showModal()} aria-label={`Ver foto ${file.file_name}`}><img src={url} alt={`Miniatura de ${file.file_name}`} width="96" height="96" style={{objectFit:'contain'}}/></button>
   <dialog data-capture-id="captura.captura-archivos-panel.pantalla-01" data-help-id="captura.archivos" ref={dialog} aria-label={`Visor de ${file.file_name}`}><img src={url} alt={file.file_name} style={{maxWidth:'100%',maxHeight:'80vh'}}/><button type="button" onClick={print}>Imprimir foto</button><button type="button" onClick={()=>dialog.current?.close()}>Cerrar visor</button></dialog></>}
  {error&&<p data-capture-id="captura.captura-archivos-panel.error-01" data-help-id="captura.archivos" role="alert">{error}</p>}
 </div>;
}
const labels={compartida:'Compartida con la clínica',comercial:'Comercial, sólo quien ve dinero',interna:'Interna del laboratorio',operacional:'Operacional histórica'};
export default function CapturaArchivosPanel({orderId,contextId=null,cycle={},commercialAccess=false,permissions={lab:[],context:[]},actorSide='clinica',actorUserId=null,filePolicy=null,onPendingChange,initialFiles=null,initialLinks=null,trabajos=[],trabajoElegido=''}){
 // 217: con más de un trabajo se elige para cuál es el archivo; sin elegir, es de toda la orden. El panel llega con el
 // trabajo en cuyo paso 9 se abrió.
 // Se ajusta en el mismo render en que el panel cambia de trabajo (sin esperar a un efecto).
 const [trabajo,setTrabajo]=useState(trabajoElegido),[elegidoAntes,setElegidoAntes]=useState(trabajoElegido);
 if(elegidoAntes!==trabajoElegido){setElegidoAntes(trabajoElegido);setTrabajo(trabajoElegido);}
 const [files,setFiles]=useState(initialFiles??[]),[links,setLinks]=useState(initialLinks??[]),[queue,setQueue]=useState([]),[visibility,setVisibility]=useState(''),[scan,setScan]=useState(''),[additional,setAdditional]=useState(false),[replacement,setReplacement]=useState(''),[action,setAction]=useState(null),[reason,setReason]=useState(''),[nextClass,setNextClass]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false);
 const seq=useRef(0),attempt=useRef(null),sending=useRef(false);const {enviarComando,subirArchivo}=useCommand();
 const headers=contextId?{'X-Order-Context':contextId}:{};
 const invalidate=useCallback(()=>{seq.current++;},[]);
 const allowed=actorSide==='laboratorio'?permissions.lab?.some(p=>['ordenes.leer','produccion.leer','calidad.leer'].includes(p)):permissions.context?.includes('orders.read');
 const canReadScan=actorSide==='laboratorio'?permissions.lab?.includes('ordenes.leer'):permissions.context?.includes('orders.read');
 const closed=Boolean(cycle.cancelled_at||cycle.delivered_at||['entregada','cancelada'].includes(cycle.status)),approved=Boolean(cycle.approved_at||cycle.review_status==='revisada_conforme'||['aceptada','en_produccion','terminada'].includes(cycle.status));
 const publishedBudget=Boolean(cycle.published_at&&cycle.review_status==='borrador');
 const canUpload=!closed&&!cycle.discarded_at&&(actorSide==='laboratorio'?permissions.lab?.some(p=>['ordenes.gestionar','produccion.operar','calidad.inspeccionar'].includes(p)):permissions.context?.includes('orders.create')&&!approved&&!publishedBudget);
 const canManage=!closed&&(actorSide==='laboratorio'?permissions.lab?.includes('ordenes.gestionar'):permissions.context?.includes('orders.create')&&!approved&&!publishedBudget);
 const canScanUpload=canUpload&&(actorSide!=='laboratorio'||permissions.lab?.includes('ordenes.gestionar'));
 const canClassify=canManage&&actorSide==='laboratorio';const classes=clasesAdjuntoCaptura({actorSide,commercialAccess}),currentLinks=links.filter(l=>l.current);
 const load=useCallback(async()=>{if(!orderId||!allowed)return;const request=++seq.current;setLoading(true);setError('');
  try{const opts={headers:contextId?{'X-Order-Context':contextId}:{}},[f,l]=await Promise.all([api(`/archivos?entidad=orden&id=${encodeURIComponent(orderId)}&incluir_retirados=1`,opts),canReadScan?api(`/captura/ordenes/${encodeURIComponent(orderId)}/escaneos`,opts):Promise.resolve({items:[]})]);if(request===seq.current){setFiles(f.items);setLinks(l.items);}}
  catch(e){if(request===seq.current){setFiles([]);setLinks([]);setError(describeError(e));}}finally{if(request===seq.current)setLoading(false);}
 },[orderId,contextId,allowed,canReadScan]);
 useEffect(()=>{setFiles(initialFiles??[]);setLinks(initialLinks??[]);setQueue([]);setError('');if(initialFiles===null||initialLinks===null)load();return invalidate;},[load,initialFiles,initialLinks,invalidate]);
 useEffect(()=>{onPendingChange?.({...pendientesArchivosCaptura(queue),nombres:nombresAbiertosCaptura(queue)});},[queue,onPendingChange]);
 const hasPending=queue.some(f=>['pendiente','subiendo','error','incierto'].includes(f.state));
 useEffect(()=>{if(!hasPending&&!uncertain)return;const warn=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[hasPending,uncertain]);
 const sendUpload=async entry=>{if(sending.current)return;sending.current=true;setBusy(true);setQueue(q=>q.map(f=>f.id===entry.id?{...f,state:'subiendo',error:''}:f));
  try{await subirArchivo({entidad:'orden',id:orderId,file:entry.file,visibilidad:entry.visibility,...(entry.work?{trabajo:entry.work}:{}),headers});setQueue(q=>q.map(f=>f.id===entry.id?{...f,state:'listo',error:''}:f));await load();}
  catch(e){setQueue(q=>q.map(f=>f.id===entry.id?{...f,state:e.incierto?'incierto':'error',error:describeError(e)}:f));}
  finally{sending.current=false;setBusy(false);}
 };
 const chooseFiles=e=>{const added=[...e.target.files].map(file=>{const errors=erroresArchivoCaptura(file,filePolicy);return {id:crypto.randomUUID(),file,visibility,work:trabajo||null,state:errors.length?'error':'pendiente',error:errors.join(' ')};});setQueue(q=>[...q,...added]);e.target.value='';};
 const send=async()=>{if(sending.current||!attempt.current)return;sending.current=true;setBusy(true);setError('');try{const a=attempt.current;await enviarComando(a.path,a.body,{headers:a.headers});attempt.current=null;setUncertain(false);setAction(null);setReason('');if(a.type==='scan'){setScan('');setAdditional(false);setReplacement('');}await load();}catch(e){setUncertain(Boolean(e.incierto));setError(describeError(e));if(!e.incierto)attempt.current=null;}finally{sending.current=false;setBusy(false);}};
 const addScan=e=>{e.preventDefault();const invalid=errorEnlaceEscaneo(scan);if(invalid){setError(invalid.message);return;}if(currentLinks.length>1&&!additional&&!replacement){setError('Seleccione cuál de los enlaces vigentes quiere reemplazar.');return;}attempt.current={type:'scan',path:`/captura/ordenes/${orderId}/escaneos`,body:{context_id:contextId,url:scan,additional,replaces_link_id:additional?null:replacement||null},headers};send();};
 const apply=e=>{e.preventDefault();if(!reason.trim()||longitudTexto(reason)>500){setError('Escriba un motivo de 1 a 500 caracteres.');return;}if(action.type==='clase'&&!nextClass){setError('Seleccione la nueva clase del archivo.');return;}attempt.current={type:'action',path:action.type==='enlace'?`/captura/ordenes/${orderId}/escaneos/${action.id}/retiro`:`/captura/ordenes/${orderId}/archivos/${action.id}/${action.type}`,body:{context_id:contextId,reason:reason.trim(),...(action.type==='clase'?{visibility:nextClass}:{})},headers};send();};
 const downloadFile=async file=>{try{await download(`/archivos/${file.id}/descarga`,file.file_name,{headers,method:'POST'});}catch(e){setError(describeError(e));}};
 const unresolved=queue.some(f=>f.state==='incierto'),locked=busy||uncertain||unresolved;
 if(!orderId)return <section data-capture-id="captura.captura-archivos-panel.pantalla-02" data-help-id="captura.archivos" aria-label="Archivos y escaneos"><h2>Archivos y escaneos</h2><p>Guarde el borrador para adjuntar los archivos antes de enviarlo.</p></section>;
 if(!allowed)return null;
 return <section data-capture-id="captura.captura-archivos-panel.pantalla-03" data-help-id="captura.archivos" aria-label="Archivos y escaneos"><h2>Archivos y escaneos</h2>{loading&&<p data-capture-id="captura.captura-archivos-panel.estado-01" role="status">Cargando archivos autorizados…</p>}{error&&<p data-capture-id="captura.captura-archivos-panel.error-02" role="alert">{error}</p>}
  {closed&&<p data-capture-id="captura.captura-archivos-panel.mensaje-01" data-capture-kind="mensaje">La orden está cerrada. Sus archivos y enlaces se conservan en sólo lectura.</p>}
  <ul>{files.map(f=><li key={f.id}><strong>{f.file_name}</strong>{f.work_position&&trabajos.length>1?` · Trabajo ${trabajos.find(t=>t.id===f.work_id)?.n??f.work_position}`:''} · {labels[f.visibility]??f.visibility} · {f.uploader_side==='clinica'?'Clínica':f.uploader_side==='laboratorio'?'Laboratorio':'Origen histórico'} · {f.uploaded_by} · {f.withdrawn?'Retirado':'Activo'}
   {!f.withdrawn&&TIPOS_FOTO.has(f.media_type)&&<FotoAdjuntaCaptura key={`${f.id}:${contextId??''}`} file={f} contextId={contextId}/>}
   {!f.withdrawn&&<button type="button" disabled={busy} onClick={()=>downloadFile(f)}>Descargar {f.file_name}</button>}
   {canManage&&(actorSide==='laboratorio'||actorUserId&&f.uploaded_by_id===actorUserId)&&<button type="button" disabled={locked} onClick={()=>{setAction({id:f.id,type:f.withdrawn?'restauracion':'retiro',name:f.file_name});setReason('');}}> {f.withdrawn?'Restaurar':'Retirar'} {f.file_name}</button>}
   {canClassify&&<button type="button" disabled={locked} onClick={()=>{setAction({id:f.id,type:'clase',name:f.file_name});setReason('');setNextClass('');}}>Reclasificar {f.file_name}</button>}
  </li>)}</ul>
  {canUpload&&<>{trabajos.length>1&&<label>Trabajo de los archivos a agregar<select data-capture-id="captura.captura-archivos-panel.trabajo" value={trabajo} onChange={e=>setTrabajo(e.target.value)} disabled={locked}><option value="">Toda la orden</option>{trabajos.map(t=><option key={t.id} value={t.id}>Trabajo {t.n}</option>)}</select></label>}<label>Clase de los archivos a agregar<select data-capture-id="captura.captura-archivos-panel.campo-01" value={visibility} onChange={e=>setVisibility(e.target.value)} disabled={locked}><option value="">Seleccione la clase</option>{classes.map(c=><option value={c} key={c}>{labels[c]}</option>)}</select></label><label>Elegir archivos<input data-capture-id="captura.captura-archivos-panel.campo-02" type="file" multiple onChange={chooseFiles} disabled={locked||!visibility}/></label>{filePolicy?.limites_mib&&<p data-capture-id="captura.captura-archivos-panel.mensaje-02" data-capture-kind="mensaje">Límites configurados: {Object.entries(filePolicy.limites_mib).map(([ext,n])=>`.${ext}: ${n} MiB`).join('; ')}.</p>}</>}
  <ul aria-label="Estado de las subidas">{queue.map(f=><li data-capture-instance={f.id} key={f.id}>{f.file.name} · {f.state==='listo'?'Listo':f.state==='subiendo'?'Subiendo':f.state==='incierto'?'Resultado incierto':f.state==='error'?'Error':'Pendiente'}<small>Nombre: {longitudTexto(f.file.name)} / 200 caracteres</small>{f.error&&<p data-capture-id="captura.captura-archivos-panel.error-03" role="alert">{f.error}</p>}{['pendiente','error','incierto'].includes(f.state)&&<button type="button" disabled={busy||uncertain||unresolved&&f.state!=='incierto'||Boolean(erroresArchivoCaptura(f.file,filePolicy).length)} onClick={()=>sendUpload(f)}>{f.state==='incierto'?'Comprobar la misma subida':f.state==='pendiente'?'Subir archivo':'Reintentar archivo'}</button>}{!['subiendo','incierto'].includes(f.state)&&<button type="button" disabled={busy} onClick={()=>setQueue(q=>q.filter(x=>x.id!==f.id))}>{f.state==='listo'?'Ocultar resultado':'Quitar archivo de esta captura'}</button>}</li>)}</ul>
  {hasPending&&<p data-capture-id="captura.captura-archivos-panel.estado-02" role="status">{mensajeSubidasPendientesCaptura(queue)}</p>}
  <h3>Enlaces de escaneo</h3><ul>{links.map(l=><li key={l.id}>{enlaceVisibleCaptura(l)?<a href={l.url} target="_blank" rel="noopener noreferrer">{l.url}</a>:<span>Enlace no disponible{l.validation_message?`: ${l.validation_message}`:''}</span>} · {l.current?'Vigente':'Histórico'} · {l.added_by_name} · {l.added_at?<time dateTime={l.added_at}>{new Date(l.added_at).toLocaleString('es-MX')}</time>:'Fecha no disponible'}{canManage&&l.current&&<button type="button" disabled={locked} onClick={()=>{setAction({id:l.id,type:'enlace',name:'Enlace de escaneo'});setReason('');}}>Retirar enlace</button>}</li>)}</ul>
  {canScanUpload&&<form onSubmit={addScan} noValidate><fieldset disabled={locked}><label>Enlace de escaneo<input data-capture-id="captura.captura-archivos-panel.campo-03" placeholder="https://… (escaneo intraoral del dentista)" value={scan} onChange={e=>setScan(e.target.value)} aria-invalid={Boolean(scan&&errorEnlaceEscaneo(scan))}/><small data-capture-id="captura.captura-archivos-panel.mensaje-03" data-capture-kind="mensaje">{longitudTexto(scan).toLocaleString('es-MX')} / 2,048 caracteres</small></label>{currentLinks.length>0&&<><p data-capture-id="captura.captura-archivos-panel.mensaje-04" data-capture-kind="mensaje">{AVISO_REEMPLAZO_ESCANEO}</p><label><input data-capture-id="captura.captura-archivos-panel.campo-04" type="checkbox" checked={additional} onChange={e=>{setAdditional(e.target.checked);setReplacement('');}}/>Agregar como enlace adicional</label>{!additional&&currentLinks.length>1&&<label>Enlace a reemplazar<select data-capture-id="captura.captura-archivos-panel.campo-05" value={replacement} onChange={e=>setReplacement(e.target.value)}><option value="">Seleccione el enlace vigente</option>{currentLinks.map(l=><option key={l.id} value={l.id}>{l.url}</option>)}</select></label>}</>}<button type="submit">Agregar enlace de escaneo</button></fieldset></form>}
  {action&&<form onSubmit={apply} noValidate><fieldset disabled={locked}><h3>{action.type==='clase'?'Reclasificar':action.type==='restauracion'?'Restaurar':'Retirar'}: {action.name}</h3>{action.type==='clase'&&<label>Nueva clase<select data-capture-id="captura.captura-archivos-panel.campo-06" value={nextClass} onChange={e=>setNextClass(e.target.value)}><option value="">Seleccione la clase</option>{classes.map(c=><option key={c} value={c}>{labels[c]}</option>)}</select></label>}<label>Motivo<textarea data-capture-id="captura.captura-archivos-panel.campo-07" value={reason} onChange={e=>setReason(e.target.value)} aria-invalid={longitudTexto(reason)>500}/><small data-capture-id="captura.captura-archivos-panel.mensaje-05" data-capture-kind="mensaje">{longitudTexto(reason).toLocaleString('es-MX')} / 500 caracteres</small></label><button type="submit">Confirmar acción</button><button type="button" onClick={()=>setAction(null)}>Cancelar acción</button></fieldset></form>}
  {uncertain&&<div data-capture-id="captura.captura-archivos-panel.estado-03" role="status"><p data-capture-id="captura.captura-archivos-panel.mensaje-06" data-capture-kind="mensaje">La acción pudo quedar registrada. Reintente exactamente la misma acción.</p><button type="button" disabled={busy} onClick={send}>Comprobar la misma acción</button></div>}
 </section>;
}
