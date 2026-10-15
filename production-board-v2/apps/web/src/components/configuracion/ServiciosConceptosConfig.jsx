import {useCallback,useEffect,useState} from 'react';
import {api} from '@/lib/api';
import {useSession} from '@/lib/session';
import {useAccionOrdenPendiente} from '../captura/useAccionOrdenPendiente.mjs';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {prepararGrupoServicio} from './serviciosCatalogoUI.mjs';

export default function ServiciosConceptosConfig(){
 const{can}=useSession(),[items,setItems]=useState([]),[id,setId]=useState(''),[group,setGroup]=useState(''),[reason,setReason]=useState(''),[error,setError]=useState(''),[avisos,setAvisos]=useState([]);
 const editable=can('catalogo.gestionar');
 const reload=useCallback(async()=>{const data=await api('/captura/catalogo?category=servicios');setItems(data.items);setId('');setGroup('');setReason('');setError('');},[]);
 const action=useAccionOrdenPendiente({reload,disabled:!editable,onCompleted:r=>setAvisos(r?.warnings??[])});
 useEffect(()=>{reload().catch(e=>setError(e.message||e.code));},[reload]);
 const item=items.find(v=>v.id===id);
 return <section aria-label="Clasificación de conceptos de Servicios"><p>Declare si cada servicio es digital o actúa sobre un trabajo existente. Esta versión no cambia las órdenes históricas.</p>
  {(error||action.error)&&<p role="alert">{error||action.error}</p>}
  {avisos.map(a=><p key={a.item_id} role="status">{a.message}</p>)}
  {action.uncertain&&<button type="button" disabled={action.busy} onClick={action.retry}>Comprobar el mismo cambio de concepto</button>}
  {action.confirmed&&<button type="button" disabled={action.busy} onClick={action.recover}>Recuperar únicamente el catálogo actualizado</button>}
  <fieldset disabled={action.busy||action.uncertain||Boolean(action.confirmed)}>
   <label>Concepto de Servicios<select value={id} onChange={e=>{const next=items.find(v=>v.id===e.target.value);setId(e.target.value);setGroup(next?.definition?.service_group??'');setReason('');}}><option value="">Seleccione un concepto existente</option>{items.filter(v=>['principal','extra'].includes(v.definition?.concept_class)).map(v=><option key={v.id} value={v.id}>{v.definition.display_name} · versión {v.revision}</option>)}</select></label>
   {item&&<><label>Grupo del servicio<select value={group} disabled={!editable||action.blocked} onChange={e=>setGroup(e.target.value)}><option value="">Sin declarar</option><option value="digital">Servicio digital</option><option value="trabajo_existente">Servicio sobre trabajo existente</option></select></label>
    <label>Motivo de clasificación<textarea value={reason} disabled={!editable} aria-invalid={longitudTexto(reason)>500} onChange={e=>setReason(e.target.value)}/><small>{longitudTexto(reason)} / 500 caracteres</small></label>
    <button type="button" disabled={!editable||!group||longitudTexto(reason)>500} onClick={()=>action.start(prepararGrupoServicio(item,group,reason))}>Guardar nueva versión del concepto</button></>}
  </fieldset>{!editable&&<p>El permiso catalogo.gestionar permite modificar estas declaraciones.</p>}
 </section>;
}
