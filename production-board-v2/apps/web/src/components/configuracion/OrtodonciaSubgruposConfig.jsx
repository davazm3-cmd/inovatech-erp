import {useCallback,useEffect,useState} from 'react';
import {api} from '@/lib/api';
import {useSession} from '@/lib/session';
import {useAccionOrdenPendiente} from '../captura/useAccionOrdenPendiente.mjs';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {prepararSubgrupoOrtodoncia} from './ortodonciaSubgruposUI.mjs';

export default function OrtodonciaSubgruposConfig(){
 const{can}=useSession(),[items,setItems]=useState([]),[groups,setGroups]=useState([]),[id,setId]=useState(''),[group,setGroup]=useState(''),[reason,setReason]=useState(''),[error,setError]=useState('');
 const editable=can('catalogo.gestionar');
 const reload=useCallback(async()=>{const [catalog,subgroups]=await Promise.all([api('/captura/catalogo?category=ortodoncia'),api('/configuracion/catalogos/ortodoncia_subgrupos?inactivos=1')]);setItems(catalog.items);setGroups(subgroups.items);setId('');setGroup('');setReason('');setError('');},[]);
 const action=useAccionOrdenPendiente({reload,disabled:!editable});
 useEffect(()=>{reload().catch(e=>setError(e.message||e.code));},[reload]);
 const item=items.find(v=>v.id===id),selected=groups.find(v=>v.code===group);
 return <section aria-label="Subgrupos de aparatos de Ortodoncia"><p>Agregue primero los subgrupos en esta categoría y asigne cada aparato a uno. La clasificación crea una versión nueva; las órdenes históricas conservan su versión.</p>
  {(error||action.error)&&<p role="alert">{error||action.error}</p>}
  {action.uncertain&&<button type="button" disabled={action.busy} onClick={action.retry}>Comprobar el mismo cambio de concepto</button>}
  {action.confirmed&&<button type="button" disabled={action.busy} onClick={action.recover}>Recuperar únicamente el catálogo actualizado</button>}
  <fieldset disabled={action.busy||action.uncertain||Boolean(action.confirmed)}>
   <label>Aparato de Ortodoncia<select value={id} onChange={e=>{const next=items.find(v=>v.id===e.target.value);setId(e.target.value);setGroup(next?.definition?.orthodontic_subgroup_code??'');setReason('');}}><option value="">Seleccione un aparato existente</option>{items.filter(v=>['principal','extra'].includes(v.definition?.concept_class)).map(v=><option key={v.id} value={v.id}>{v.definition.display_name} · versión {v.revision}</option>)}</select></label>
   {item&&<><label>Subgrupo del aparato<select value={group} disabled={!editable||action.blocked} onChange={e=>setGroup(e.target.value)}><option value="">Sin declarar</option>{groups.map(g=><option key={g.code} value={g.code} disabled={!g.active}>{g.label}{g.active?'':' (inactivo)'}</option>)}</select></label>
    <label>Motivo de clasificación<textarea value={reason} disabled={!editable} aria-invalid={longitudTexto(reason)>500} onChange={e=>setReason(e.target.value)}/><small>{longitudTexto(reason)} / 500 caracteres</small></label>
    <button type="button" disabled={!editable||!selected?.active||longitudTexto(reason)>500} onClick={()=>action.start(prepararSubgrupoOrtodoncia(item,selected,reason))}>Guardar nueva versión del aparato</button></>}
  </fieldset>{!editable&&<p>El permiso catalogo.gestionar permite modificar estas declaraciones.</p>}
 </section>;
}
