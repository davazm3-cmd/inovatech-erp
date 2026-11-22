import {useRef,useState} from 'react';
import {api,describeError} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import {dentistaParecido,palabraDeBusqueda} from './alta-rapida-dentista.mjs';

export default function AltaRapidaDentista({customerId,customerName,contextId,onCreated,onPendingChange,disabled}) {
  const [open,setOpen]=useState(false),[name,setName]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [uncertain,setUncertain]=useState(false),[confirmed,setConfirmed]=useState(null),[meta,setMeta]=useState(null),[branchId,setBranchId]=useState(''),[branchAssigned,setBranchAssigned]=useState(false);
  const attempt=useRef(null),sending=useRef(false);
  const {enviarComando}=useCommand();
  const pending=busy||uncertain||Boolean(confirmed);
  const markPending=value=>onPendingChange?.(value);
  const openForm=async()=>{
    setOpen(true);setBusy(true);markPending(true);setError('');
    try{
      const branches=await api(`/captura/clientes/${customerId}/sucursales`);
      setMeta({required:branches.items.some(b=>b.active),branches:branches.items.filter(b=>b.active)});
    }catch(e){setError(describeError(e));}
    finally{setBusy(false);markPending(false);}
  };
  const recover=async receipt=>{
    setBusy(true);markPending(true);setError('');
    try{
      if(branchId&&!branchAssigned){
        await enviarComando(`/captura/clientes/${customerId}/dentistas/sucursal`,{dentist_id:receipt.dentist_id,branch_id:branchId,reason:'Alta rápida durante captura de orden'});
        setBranchAssigned(true);setUncertain(false);
      }
      // ARR-06: se resuelve solo el dentista creado (por id), sin traer la lista completa.
      const query=new URLSearchParams({context_id:contextId,customer_id:customerId,id:receipt.dentist_id});
      const found=await api(`/captura/dentistas?${query}`,{headers:{'X-Order-Context':contextId}});
      const created=found.items.find(d=>d.id===receipt.dentist_id);
      if (!created) throw new Error('El dentista se creó, pero aún no aparece entre las opciones autorizadas. Revisa el contexto antes de continuar.');
      onCreated(created);
      setConfirmed(null);setOpen(false);setName('');setError('');setMeta(null);setBranchId('');setBranchAssigned(false);markPending(false);
    }catch(e){setUncertain(Boolean(e.incierto));setError(describeError(e));}
    finally{setBusy(false);}
  };
  const send=async()=>{
    if(sending.current||!attempt.current)return;
    sending.current=true;setBusy(true);markPending(true);setError('');
    try {
      const receipt=await enviarComando('/dentistas/doctores',attempt.current);
      attempt.current=null;setUncertain(false);setConfirmed(receipt);
      await recover(receipt);
    } catch(e) {
      setUncertain(Boolean(e.incierto));setError(describeError(e));if(!e.incierto){attempt.current=null;markPending(false);}
    } finally {sending.current=false;setBusy(false);}
  };
  const submit=async()=>{
    if(pending||!meta)return;
    const value=name.trim();if(!value||value.length>160){setError('Escribe el nombre del dentista (1 a 160 caracteres).');return;}
    if(meta.required===true&&!branchId){setError('Selecciona la sucursal obligatoria de este dentista.');return;}
    let similar=null;
    const palabra=palabraDeBusqueda(value);
    if(palabra){
      try{
        const query=new URLSearchParams({context_id:contextId,customer_id:customerId,q:palabra,limit:'50'});
        similar=dentistaParecido(value,(await api(`/captura/dentistas?${query}`,{headers:{'X-Order-Context':contextId}})).items);
      }catch(e){setError(describeError(e));return;}
    }
    if(similar&&!window.confirm(`Ya existe un dentista parecido en ${customerName??'este cliente'}: ${similar.display_name}. ¿Es el mismo?`))return;
    attempt.current={nombre:value,codigo:null,especialidad:null,telefono:null,email:null,canal:null,segmento:null,clinicas:[customerId],cuenta_independiente:null};
    await send();
  };
  return <div data-testid="captura-alta-rapida-dentista">
    {!open&&<button type="button" disabled={disabled} onClick={openForm}>+ Nuevo dentista</button>}
    {open&&<div><label>Nombre del nuevo dentista<input data-capture-id="captura.alta-rapida-dentista.campo-01" data-help-id="captura.solicitante" value={name} maxLength={160} disabled={disabled||pending} onChange={e=>setName(e.target.value)}/></label>
      {meta?.branches.length>0&&<label>Sucursal del nuevo dentista<select data-capture-id="captura.alta-rapida-dentista.campo-02" data-help-id="captura.solicitante" value={branchId} disabled={pending} onChange={e=>setBranchId(e.target.value)}><option value="">{meta.required?'Selecciona la sucursal obligatoria':'Sin sucursal'}</option>{meta.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
      {meta?.required===true&&!meta.branches.length&&<p data-capture-id="captura.alta-rapida-dentista.estado-01" data-help-id="captura.solicitante" role="status">Esta clínica exige sucursal y no tiene una activa. Configura una sucursal antes de crear al dentista.</p>}
      {meta?.required===null&&meta.branches.length>0&&<p data-capture-id="captura.alta-rapida-dentista.estado-02" data-help-id="captura.solicitante" role="status">La clínica tiene sucursales y aún no define si son obligatorias. Completa esa política en Dentistas.</p>}
      {error&&<p data-capture-id="captura.alta-rapida-dentista.error-01" data-help-id="captura.solicitante" role="alert">{error}</p>}
      {confirmed?<button type="button" disabled={busy} onClick={()=>recover(confirmed)}>Recuperar dentista creado</button>
        :<button type="button" disabled={disabled||busy||!meta||meta.required===true&&!meta.branches.length||meta.required===null&&meta.branches.length>0} onClick={uncertain?send:submit}>{uncertain?'Reintentar alta':'Crear y seleccionar dentista'}</button>}
      <button type="button" disabled={busy||uncertain} onClick={()=>{setOpen(false);setName('');setError('');setConfirmed(null);setMeta(null);setBranchId('');setBranchAssigned(false);markPending(false);}}>Cerrar</button>
    </div>}
  </div>;
}
