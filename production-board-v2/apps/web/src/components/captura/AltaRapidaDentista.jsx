import {useEffect,useRef,useState} from 'react';
import {api,describeError} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import {dentistaParecido,palabraDeBusqueda} from './alta-rapida-dentista.mjs';

// David, 2026-12-08: «+ Nuevo dentista» es la primera opción de la lista de «Nombre del doctor» (la abre el padre con `abierto`). El formulario
// pregunta «¿Dónde trabaja?»: en una clínica (flujo con sucursal) o independiente (cuenta propia, como la importación: mismo nombre, estado «activo»).
export default function AltaRapidaDentista({clinicas=[],clinicaInicial='',permitirIndependiente=false,independienteDisponible=true,contextId,abierto=false,onCerrar,onCreated,onPendingChange,disabled}) {
  const [donde,setDonde]=useState('clinica'),[clinicaId,setClinicaId]=useState('');
  const customerId=clinicaId,customerName=clinicas.find(c=>c.id===clinicaId)?.display_name;
  const [name,setName]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [uncertain,setUncertain]=useState(false),[confirmed,setConfirmed]=useState(null),[meta,setMeta]=useState(null),[branchId,setBranchId]=useState(''),[branchAssigned,setBranchAssigned]=useState(false);
  const attempt=useRef(null),sending=useRef(false);
  const {enviarComando}=useCommand();
  const pending=busy||uncertain||Boolean(confirmed);
  const markPending=value=>onPendingChange?.(value);
  const open=abierto;
  const cerrarTodo=()=>{setName('');setError('');setConfirmed(null);setMeta(null);setBranchId('');setBranchAssigned(false);setDonde('clinica');setClinicaId('');markPending(false);onCerrar?.();};
  // Al abrirse propone la clínica del doctor elegido; cada cambio de clínica trae sus sucursales.
  useEffect(()=>{if(abierto)setClinicaId(c=>c||clinicaInicial||(clinicas.length===1?clinicas[0].id:''));},[abierto]);// eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{
    if(!abierto||donde!=='clinica'||!clinicaId){setMeta(null);return undefined;}
    let vivo=true;setBusy(true);markPending(true);setError('');setBranchId('');
    api(`/captura/clientes/${clinicaId}/sucursales`).then(branches=>{if(vivo)setMeta({required:branches.items.some(b=>b.active),branches:branches.items.filter(b=>b.active)});})
      .catch(e=>{if(vivo)setError(describeError(e));}).finally(()=>{if(vivo){setBusy(false);markPending(false);}});
    return()=>{vivo=false;};
  },[abierto,donde,clinicaId]);// eslint-disable-line react-hooks/exhaustive-deps
  const recover=async receipt=>{
    setBusy(true);markPending(true);setError('');
    try{
      const clienteDelAlta=receipt.customer_id??customerId;
      if(branchId&&!branchAssigned&&donde==='clinica'){
        await enviarComando(`/captura/clientes/${customerId}/dentistas/sucursal`,{dentist_id:receipt.dentist_id,branch_id:branchId,reason:'Alta rápida durante captura de orden'});
        setBranchAssigned(true);setUncertain(false);
      }
      // ARR-06: se resuelve solo el dentista creado (por id), sin traer la lista completa.
      const query=new URLSearchParams({context_id:contextId,customer_id:clienteDelAlta,id:receipt.dentist_id});
      const found=await api(`/captura/dentistas?${query}`,{headers:{'X-Order-Context':contextId}});
      const created=found.items.find(d=>d.id===receipt.dentist_id);
      if (!created) throw new Error('El dentista se creó, pero aún no aparece entre las opciones autorizadas. Revisa el contexto antes de continuar.');
      onCreated(created);
      cerrarTodo();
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
    if(pending||(donde==='clinica'&&!meta))return;
    const value=name.trim();if(!value||value.length>160){setError('Escribe el nombre del dentista (1 a 160 caracteres).');return;}
    if(donde==='clinica'&&!clinicaId){setError('Elige la clínica donde trabaja.');return;}
    if(donde==='clinica'&&meta.required===true&&!branchId){setError('Selecciona la sucursal obligatoria de este dentista.');return;}
    let similar=null;
    const palabra=palabraDeBusqueda(value);
    if(palabra){
      try{
        const query=new URLSearchParams({context_id:contextId,q:palabra,limit:'50'});if(donde==='clinica')query.set('customer_id',customerId);
        similar=dentistaParecido(value,(await api(`/captura/dentistas?${query}`,{headers:{'X-Order-Context':contextId}})).items);
      }catch(e){setError(describeError(e));return;}
    }
    if(similar&&!window.confirm(`Ya existe un dentista parecido${donde==='clinica'?` en ${customerName??'este cliente'}`:''}: ${similar.display_name}. ¿Es el mismo?`))return;
    attempt.current={nombre:value,codigo:null,especialidad:null,telefono:null,email:null,canal:null,segmento:null,clinicas:donde==='clinica'?[customerId]:[],cuenta_independiente:donde==='clinica'?null:{nombre:value,estado:'activo',tipo:'independiente'}};
    await send();
  };
  const obligatoria=donde==='clinica'&&meta?.required===true;
  return <div data-testid="captura-alta-rapida-dentista">
    {open&&<section className="captura-alta-recuadro" aria-label="Nuevo dentista" data-capture-id="captura.alta-rapida-dentista.pantalla-01" data-help-id="captura.solicitante">
      <header className="captura-alta-cabecera"><h4>Nuevo dentista</h4><button type="button" className="captura-alta-x" aria-label="Cancelar alta de dentista" disabled={busy||uncertain} onClick={cerrarTodo}>×</button></header>
      {permitirIndependiente&&<div className="captura-alta-campo"><span className="captura-alta-etiqueta" id="alta-donde-rotulo">¿Dónde trabaja?</span>
        <div role="radiogroup" aria-labelledby="alta-donde-rotulo" className="captura-tipos-lista">
          {/* David, 2026-12-18: primero «Independiente» y después «En una clínica». */}
          <label className="captura-tipo-pastilla"><input type="radio" name="alta-donde" data-capture-id="captura.alta-rapida-dentista.campo-04" data-help-id="captura.solicitante" checked={donde==='independiente'} disabled={disabled||pending||!independienteDisponible} onChange={()=>setDonde('independiente')}/>Independiente</label>
          <label className="captura-tipo-pastilla"><input type="radio" name="alta-donde" data-capture-id="captura.alta-rapida-dentista.campo-03" data-help-id="captura.solicitante" checked={donde==='clinica'} disabled={disabled||pending} onChange={()=>setDonde('clinica')}/>En una clínica</label></div>
        {!independienteDisponible&&<p className="captura-simple-ayuda" data-capture-id="captura.alta-rapida-dentista.estado-03" data-help-id="captura.solicitante" role="status">Tu laboratorio no registra dentistas independientes. Pide a Administración que lo active en Configuración.</p>}</div>}
      {donde==='clinica'&&clinicas.length!==1&&<label className="captura-alta-campo"><span className="captura-alta-etiqueta">Clínica del nuevo dentista</span><select data-capture-id="captura.alta-rapida-dentista.campo-05" data-help-id="captura.solicitante" value={clinicaId} disabled={disabled||pending} onChange={e=>setClinicaId(e.target.value)}><option value="">Elige la clínica</option>{clinicas.map(c=><option key={c.id} value={c.id}>{c.display_name}</option>)}</select></label>}
      <label className="captura-alta-campo"><span className="captura-alta-etiqueta">Nombre del nuevo dentista</span><input data-capture-id="captura.alta-rapida-dentista.campo-01" data-help-id="captura.solicitante" value={name} maxLength={160} disabled={disabled||pending} onChange={e=>setName(e.target.value)}/></label>
      {meta?.branches.length>0&&<label className="captura-alta-campo"><span className="captura-alta-etiqueta">Sucursal del nuevo dentista{obligatoria?' (obligatoria)':''}</span><select data-capture-id="captura.alta-rapida-dentista.campo-02" data-help-id="captura.solicitante" aria-required={obligatoria} value={branchId} disabled={pending} onChange={e=>setBranchId(e.target.value)}><option value="">{meta.required?'Selecciona la sucursal':'Sin sucursal'}</option>{meta.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
      {meta?.required===true&&!meta.branches.length&&<p data-capture-id="captura.alta-rapida-dentista.estado-01" data-help-id="captura.solicitante" role="status">Esta clínica exige sucursal y no tiene una activa. Configura una sucursal antes de crear al dentista.</p>}
      {meta?.required===null&&meta.branches.length>0&&<p data-capture-id="captura.alta-rapida-dentista.estado-02" data-help-id="captura.solicitante" role="status">La clínica tiene sucursales y aún no define si son obligatorias. Completa esa política en Dentistas.</p>}
      {error&&<p data-capture-id="captura.alta-rapida-dentista.error-01" data-help-id="captura.solicitante" role="alert">{error}</p>}
      <div className="captura-alta-acciones">
        <button type="button" className="captura-alta-cancelar" disabled={busy||uncertain} onClick={cerrarTodo}>Cancelar</button>
        {confirmed?<button type="button" className="captura-alta-primario" disabled={busy} onClick={()=>recover(confirmed)}>Recuperar dentista creado</button>
          :<button type="button" className="captura-alta-primario" disabled={disabled||busy||donde==='clinica'&&(!meta||meta.required===true&&!meta.branches.length||meta.required===null&&meta.branches.length>0)} onClick={uncertain?send:submit}>{uncertain?'Reintentar alta':'Crear y seleccionar dentista'}</button>}
      </div>
    </section>}
  </div>;
}
