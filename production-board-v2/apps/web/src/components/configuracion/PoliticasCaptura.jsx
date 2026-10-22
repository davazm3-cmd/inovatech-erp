import {useEffect, useState} from 'react';
import {useApiQuery, useCommand} from '@/lib/useApi';
import {describeError} from '@/lib/api';
import {politicasPortalPendientes,textoPoliticasPortalPendientesL} from '../../../../../shared/captura-textos-configuracion.mjs';

const visibility=[['ordenes','Órdenes'],['estado_cuenta','Estado de cuenta'],['historial','Historial'],['tipos_trabajo','Tipos de trabajo'],['alertas','Alertas']];
const cls='w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs';

export default function PoliticasCaptura(){
 const options=useApiQuery('/captura/politicas/opciones');
 const [customer,setCustomer]=useState(''),[draft,setDraft]=useState(null),[reason,setReason]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const policy=useApiQuery(customer?`/captura/clientes/${customer}/politicas`:null,{keepPrevious:false});
 const {enviarComando}=useCommand();
 useEffect(()=>{setDraft(policy.data?.policy??null);setReason('');setError('');},[policy.data,customer]);
 const set=(key,value)=>setDraft(p=>({...p,[key]:value}));
 const save=async e=>{
  e.preventDefault();if(!draft||!reason.trim())return;
  setError('');setNotice('');
  try{
   const saved=await enviarComando(`/captura/clientes/${customer}/politicas`,{
    who_creates_orders:draft.who_creates_orders,clinic_approves_orders:draft.clinic_approves_orders,
    visibility:draft.visibility,budget_visibility:draft.budget_visibility,
    budget_user_id:draft.budget_visibility==='designada'?draft.budget_user_id:null,
    branch_required:draft.branch_required,expected_revision:draft.revision,reason:reason.trim()});
   setNotice(`Política guardada en versión ${saved.revision}.`);policy.reload();
  }catch(err){setError(describeError(err));}
 };
 const recipients=(options.data?.destinatarios??[]).filter(x=>x.customer_id===customer);
 // V-304 [L] (decisión de David, 2026-10-21): aviso en la ficha de la clínica; no bloquea la captura del laboratorio.
 const clinica=(options.data?.clientes??[]).find(x=>x.id===customer)?.display_name??'la clínica';
 const pendientes=policy.data?politicasPortalPendientes(policy.data.policy):[];
 return <section aria-label="Políticas de captura" className="space-y-3 text-xs">
  <p>Solo quien tiene <code>configuracion.gestionar</code> cambia las políticas. Cada cambio exige motivo y crea una versión; la clínica no puede cambiarlas.</p>
  {options.error&&<p role="alert">{describeError(options.error)}</p>}
  <label className="block">Clínica<select className={cls} value={customer} onChange={e=>{setNotice('');setCustomer(e.target.value);}}><option value="">Seleccione una clínica</option>{(options.data?.clientes??[]).map(x=><option key={x.id} value={x.id}>{x.display_name}</option>)}</select></label>
  {policy.error&&<p role="alert">{describeError(policy.error)}</p>}
  {draft&&<form onSubmit={save} className="space-y-3 rounded border p-3">
   <p>Versión vigente: {draft.revision}</p>
   {pendientes.length>0&&<p role="status" data-testid="politicas-portal-pendientes" className="rounded border border-amber-400 bg-amber-50 p-2 text-amber-900">{textoPoliticasPortalPendientesL({clinica,politicas:pendientes})} El laboratorio sigue capturando para esta clínica; solo su portal espera estas políticas.</p>}
   <label className="block">Quién crea órdenes<select className={cls} value={draft.who_creates_orders} onChange={e=>set('who_creates_orders',e.target.value)}><option value="dentistas">Dentistas</option><option value="solo_clinica">Solo clínica</option><option value="ambos">Ambos</option></select></label>
   <label className="block">¿La clínica aprueba órdenes?<select className={cls} value={draft.clinic_approves_orders===null?'':String(draft.clinic_approves_orders)} onChange={e=>set('clinic_approves_orders',e.target.value==='true')}><option value="">Seleccione</option><option value="true">Sí</option><option value="false">No</option></select></label>
   <fieldset className="rounded border p-2"><legend>Secciones visibles en el portal</legend>{visibility.map(([id,label])=><label key={id} className="block"><input type="checkbox" checked={draft.visibility.includes(id)} disabled={id==='ordenes'} onChange={e=>set('visibility',e.target.checked?[...draft.visibility,id]:draft.visibility.filter(x=>x!==id))}/> {label}</label>)}</fieldset>
   <label className="block">Quién ve presupuestos<select className={cls} value={draft.budget_visibility??''} onChange={e=>{set('budget_visibility',e.target.value);set('budget_user_id',null);}}><option value="">Seleccione</option><option value="todos">Actores autorizados</option><option value="designada">Persona designada</option></select></label>
   {draft.budget_visibility==='designada'&&<label className="block">Persona designada<select className={cls} value={draft.budget_user_id??''} onChange={e=>set('budget_user_id',e.target.value||null)}><option value="">Seleccione una persona</option>{recipients.map(x=><option key={x.id} value={x.id}>{x.display_name}</option>)}</select></label>}
   <label className="block">¿Exigir sucursal?<select className={cls} value={draft.branch_required===null?'':String(draft.branch_required)} onChange={e=>set('branch_required',e.target.value==='true')}><option value="">Seleccione</option><option value="true">Sí</option><option value="false">No</option></select></label>
   <label className="block">Motivo del cambio<textarea className={cls} value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label>
   <button type="submit" className="rounded bg-slate-900 px-3 py-2 text-white" disabled={!reason.trim()||draft.clinic_approves_orders===null||draft.branch_required===null||!draft.budget_visibility||draft.budget_visibility==='designada'&&!draft.budget_user_id}>Guardar nueva versión</button>
  </form>}
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 </section>;
}
