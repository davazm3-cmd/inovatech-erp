import {useState} from 'react';
import {command,describeError} from '@/lib/api';
// Respuesta 9 del cuestionario (David 2026-10-22): la marca y la conexión de implante son una lista que crece. Quien captura
// en el laboratorio agrega la que falta; no edita ni desactiva. La clínica del portal no ve este control.
export default function AltaImplanteCaptura({catalogo,sistema=null,onAdded,disabled=false}){
 const [abierto,setAbierto]=useState(false),[nombre,setNombre]=useState(''),[pendiente,setPendiente]=useState(false),[error,setError]=useState('');
 const etiqueta=catalogo==='implante_sistemas'?'sistema':'conexión';
 if(catalogo==='implante_conexiones'&&!sistema)return null;
 const cerrar=()=>{setAbierto(false);setNombre('');setError('');};
 const guardar=async()=>{
  if(pendiente||!nombre.trim())return;
  setPendiente(true);setError('');
  try{
   const label=nombre.trim(),r=await command('/captura/implante-catalogo',{catalog:catalogo,label,...(catalogo==='implante_conexiones'?{attributes:{sistema}}:{})});
   onAdded({catalog_key:catalogo,code:r.item_code,label,attributes:catalogo==='implante_conexiones'?{sistema}:{},active:true});cerrar();
  }catch(e){setError(describeError(e));}finally{setPendiente(false);}
 };
 return <span className="captura-implante-alta">
  {!abierto&&<button type="button" data-capture-id={`captura.alta-implante-captura.accion-${catalogo==='implante_sistemas'?'sistema':'conexion'}`} disabled={disabled} onClick={()=>setAbierto(true)}>Agregar {etiqueta}…</button>}
  {abierto&&<span><label>{catalogo==='implante_sistemas'?'Nombre del nuevo sistema':'Nombre de la nueva conexión'}<input data-capture-id="captura.alta-implante-captura.campo-nombre" data-help-id="captura.odontograma" value={nombre} maxLength={160} disabled={pendiente} onChange={e=>setNombre(e.target.value)}/></label>
   <button type="button" data-capture-id={`captura.alta-implante-captura.accion-guardar-${catalogo==='implante_sistemas'?'sistema':'conexion'}`} disabled={pendiente||!nombre.trim()} onClick={guardar}>Guardar {etiqueta}</button>
   <button type="button" disabled={pendiente} onClick={cerrar}>Cancelar</button>
   {error&&<small role="alert" data-capture-id="captura.alta-implante-captura.mensaje-error" data-capture-kind="mensaje" data-help-id="captura.odontograma">{error}</small>}</span>}
 </span>;
}
