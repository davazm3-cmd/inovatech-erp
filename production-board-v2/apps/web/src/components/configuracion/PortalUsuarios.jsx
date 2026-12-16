import {useState} from 'react';
import {toast} from 'sonner';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {useApiQuery,useCommand} from '@/lib/useApi';
import {api,describeError} from '@/lib/api';
import SelectorBusqueda from '@/components/shared/SelectorBusqueda';

const roles={clinic_admin:'Administrador de clínica',clinic_dentist:'Dentista de clínica',clinic_staff:'Personal de clínica',independent_dentist:'Dentista independiente'};
const ESTADO_ACCESO={activo:'Activo',suspendido:'Suspendido',baja:'Dado de baja'};
const empty={email:'',display_name:'',customer_id:'',kind:'clinic_staff',dentist_id:'',dentist_ids:[],branch_ids:[],reason:''};
const cls='w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs';
export default function PortalUsuarios({onInvitado}={}){
 const {enviarComando}=useCommand();
 const options=useApiQuery('/captura/usuarios-portal/opciones');
 const [busca,setBusca]=useState('');
 const users=useApiQuery(`/captura/usuarios-portal${busca.trim()?`?${new URLSearchParams({q:busca.trim()})}`:''}`);
 const requests=useApiQuery('/captura/usuarios-portal/solicitudes');
 const [form,setForm]=useState(empty),[link,setLink]=useState(null),[sinEnlace,setSinEnlace]=useState(false),[busy,setBusy]=useState(false),[change,setChange]=useState(null),[reason,setReason]=useState('');
 const update=(field,value)=>setForm(f=>({...f,[field]:value}));
 const customer=options.data?.clientes?.find(x=>x.id===form.customer_id);
 // ARR-06: los dentistas del cliente se buscan en el servidor, con límite.
 const buscarDentistas=async q=>{const p=new URLSearchParams({customer_id:form.customer_id,limit:'20'});if(q)p.set('q',q);return (await api(`/captura/usuarios-portal/dentistas?${p}`)).items;};
 const resolverDentista=async id=>(await api(`/captura/usuarios-portal/dentistas?${new URLSearchParams({customer_id:form.customer_id,ids:id})}`)).items[0]??null;
 const branches=(options.data?.sucursales??[]).filter(x=>x.customer_id===form.customer_id);
 const staff=form.kind==='clinic_staff',dentist=form.kind==='clinic_dentist'||form.kind==='independent_dentist';
 const invite=async()=>{
  setBusy(true);
  try{
   const r=await enviarComando('/configuracion/invitaciones',{
    email:form.email.trim(),display_name:form.display_name.trim(),role_ids:[],
    portal:{customer_id:form.customer_id,kind:form.kind,dentist_id:dentist?form.dentist_id:null,
     dentist_ids:staff?form.dentist_ids:[],branch_ids:staff?form.branch_ids:[],
     dentist_restricted:staff&&form.dentist_ids.length>0,branch_restricted:staff&&form.branch_ids.length>0,
     reason:form.reason.trim()}});
   setLink(r.enlace??null);setSinEnlace(!r.enlace);toast.success('Invitación de portal registrada');
   users.reload();requests.reload();onInvitado?.();
  }catch(e){toast.error(describeError(e));}finally{setBusy(false);}
 };
 const changeStatus=async()=>{
  if(!change)return;
  setBusy(true);
  try{
   await enviarComando(`/captura/usuarios-portal/${change.context_id}/estado`,{estado:change.next,motivo:reason.trim()});
   toast.success('Estado del portal actualizado');setChange(null);setReason('');users.reload();
  }catch(e){toast.error(describeError(e));}finally{setBusy(false);}
 };
 const ready=form.email.trim()&&form.display_name.trim()&&form.customer_id&&form.reason.trim()&&(!dentist||form.dentist_id);
 return <section className="mt-6 space-y-4 rounded-lg border p-4" aria-label="Usuarios del portal">
  <div><h3 className="text-sm font-semibold">Usuarios del portal</h3><p className="text-xs text-muted-foreground">El laboratorio invita y administra los accesos de clínicas y dentistas. El enlace se entrega manualmente.</p></div>
  {options.error||users.error?<p role="alert" className="text-xs text-red-700">{describeError(options.error??users.error)}</p>:null}
  <div className="grid gap-2 md:grid-cols-2">
   <label className="text-xs">Correo<Input aria-label="Correo del portal" value={form.email} onChange={e=>update('email',e.target.value)} maxLength={255}/></label>
   <label className="text-xs">Nombre<Input aria-label="Nombre del portal" value={form.display_name} onChange={e=>update('display_name',e.target.value)} maxLength={160}/></label>
   <label className="text-xs">Cliente<select className={cls} value={form.customer_id} onChange={e=>setForm(f=>({...f,customer_id:e.target.value,dentist_id:'',dentist_ids:[],branch_ids:[],kind:(options.data?.clientes??[]).find(x=>x.id===e.target.value)?.kind==='independent_dentist'?'independent_dentist':'clinic_staff'}))}>
    <option value="">Elegir cliente</option>{(options.data?.clientes??[]).map(x=><option key={x.id} value={x.id}>{x.display_name}</option>)}
   </select></label>
   <label className="text-xs">Rol<select className={cls} value={form.kind} onChange={e=>setForm(f=>({...f,kind:e.target.value,dentist_id:'',dentist_ids:[],branch_ids:[]}))}>
    {(customer?.kind==='independent_dentist'?['independent_dentist']:['clinic_admin','clinic_dentist','clinic_staff']).map(x=><option key={x} value={x}>{roles[x]}</option>)}
   </select></label>
   {dentist&&<label className="text-xs">Dentista<SelectorBusqueda ariaLabel="Dentista" clave={form.customer_id} buscar={buscarDentistas} resolver={resolverDentista} etiqueta={x=>x.display_name} vacio="Elegir dentista" value={form.dentist_id} onChange={id=>update('dentist_id',id)} disabled={!form.customer_id}/></label>}
   <label className="text-xs md:col-span-2">Motivo<Input aria-label="Motivo del alta de portal" value={form.reason} onChange={e=>update('reason',e.target.value)} maxLength={500}/></label>
  </div>
  {staff&&<div className="grid gap-3 md:grid-cols-2">
   <fieldset className="rounded border p-2 text-xs"><legend className="px-1 font-medium">Dentistas autorizados</legend>
    <p className="text-muted-foreground">Sin selección: toda la clínica.</p><SelectorBusqueda multiple ariaLabel="Dentistas autorizados" clave={form.customer_id} buscar={buscarDentistas} resolver={resolverDentista} etiqueta={x=>x.display_name} values={form.dentist_ids} onChangeMany={ids=>update('dentist_ids',ids)} disabled={!form.customer_id}/>
   </fieldset>
   <fieldset className="rounded border p-2 text-xs"><legend className="px-1 font-medium">Sucursales autorizadas</legend>
    <p className="text-muted-foreground">Sin selección: toda la clínica.</p>{branches.map(x=><label key={x.id} className="block"><input type="checkbox" checked={form.branch_ids.includes(x.id)} onChange={e=>update('branch_ids',e.target.checked?[...form.branch_ids,x.id]:form.branch_ids.filter(y=>y!==x.id))}/> {x.name}</label>)}
   </fieldset>
  </div>}
  <Button size="sm" disabled={busy||!ready} onClick={invite}>Invitar al portal</Button>
  {sinEnlace&&<p role="alert" className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">La invitación quedó registrada, pero su enlace no se puede mostrar. Genera uno nuevo en la lista de invitaciones.</p>}
  {link&&<div className="rounded border border-amber-300 bg-amber-50 p-2 text-xs"><strong>Enlace de un solo uso: cópialo ahora.</strong><Input readOnly value={link} onFocus={e=>e.target.select()}/><Button size="sm" variant="ghost" onClick={()=>{setLink(null);setForm(empty);}}>Listo</Button></div>}
  <div className="space-y-2"><h4 className="text-xs font-semibold">Accesos registrados</h4>
   {(busca||users.data?.truncated)&&<Input aria-label="Buscar acceso por nombre o correo" placeholder="Buscar por nombre o correo" value={busca} onChange={e=>setBusca(e.target.value)} maxLength={120}/>}
   {users.data?.truncated&&<p role="status" className="text-xs text-amber-900">Se muestran los primeros 200; busca por nombre o correo para ver los demás.</p>}
   {busca&&users.data&&!users.data.items.length&&<p className="text-xs text-muted-foreground">Ningún acceso coincide.</p>}
   {(users.data?.items??[]).map(x=><div key={x.context_id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-xs">
    <span>{x.display_name} · {roles[x.kind]} · {ESTADO_ACCESO[x.status]??x.status}</span><div className="flex gap-1">
     {x.status==='activo'&&<Button size="sm" variant="outline" onClick={()=>setChange({...x,next:'suspendido'})}>Suspender</Button>}
     {x.status==='suspendido'&&<Button size="sm" variant="outline" onClick={()=>setChange({...x,next:'activo'})}>Reactivar</Button>}
     {x.status!=='baja'&&<Button size="sm" variant="outline" onClick={()=>setChange({...x,next:'baja'})}>Dar de baja</Button>}
    </div>
   </div>)}
  </div>
  {change&&<div className="rounded border p-2 text-xs" role="dialog" aria-label="Cambiar estado del portal">
   <p>{change.display_name}: {change.next}. La acción quedará en la bitácora.</p>
   <Input aria-label="Motivo del cambio de estado" value={reason} onChange={e=>setReason(e.target.value)} maxLength={500}/>
   <div className="mt-2 flex gap-2"><Button size="sm" disabled={busy||!reason.trim()} onClick={changeStatus}>Confirmar</Button><Button size="sm" variant="ghost" onClick={()=>{setChange(null);setReason('');}}>Cancelar</Button></div>
  </div>}
  <div className="space-y-1"><h4 className="text-xs font-semibold">Solicitudes de clínicas</h4>{(requests.data?.items??[]).map(x=><p key={x.id} className="rounded border p-2 text-xs">{x.display_name} · {x.email} · {x.reason}</p>)}</div>
 </section>;
}
