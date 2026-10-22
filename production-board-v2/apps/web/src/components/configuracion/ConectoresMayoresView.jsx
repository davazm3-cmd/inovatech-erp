import{useCallback,useEffect,useRef,useState}from'react';import{api,describeError}from'@/lib/api';import{useCommand}from'@/lib/useApi';
// Catálogo de conectores mayores del removible, por arcada (decisión 10 de David, 2026-10-21). Nace vacío.
const ARCADAS={superior:'Superior',inferior:'Inferior'};
export default function ConectoresMayoresView(){
 const[items,setItems]=useState([]),[arch,setArch]=useState('superior'),[name,setName]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[cargado,setCargado]=useState(false);
 const lock=useRef(false);const{enviarComando}=useCommand();
 const reload=useCallback(async()=>{const d=await api('/captura/configuracion/conectores-mayores');setItems(d.connectors);setCargado(true);},[]);
 useEffect(()=>{reload().catch(e=>setError(describeError(e)));},[reload]);
 const enviar=async body=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await enviarComando('/captura/configuracion/conectores-mayores',body);await reload();return true;}catch(e){setError(describeError(e));return false;}finally{setBusy(false);lock.current=false;}};
 const alta=async()=>{if(await enviar({action:'crear',arch,name:name.trim()}))setName('');};
 return<section><h3>Conectores mayores del removible</h3>
  <p>Cada conector pertenece a una arcada. La captura lo ofrece en la línea de Removible; elegirlo no es obligatorio.</p>
  {error&&<p role="alert">{error}</p>}
  {cargado&&items.length===0&&<p>Todavía no hay conectores dados de alta; la línea de Removible no ofrece ninguno.</p>}
  <ul>{items.map(k=><li key={k.id}>{k.name} · arcada {ARCADAS[k.arch]} · {k.active?'Activo':'Inactivo'}
   <button type="button" disabled={busy} onClick={()=>enviar({action:'editar',connector_id:k.id,name:k.name,active:!k.active})}>{k.active?'Dar de baja':'Reactivar'}</button></li>)}</ul>
  <fieldset disabled={busy}><legend>Nuevo conector mayor</legend>
   <label>Arcada<select value={arch} onChange={e=>setArch(e.target.value)}><option value="superior">Superior</option><option value="inferior">Inferior</option></select></label>
   <label>Nombre<input value={name} maxLength={120} onChange={e=>setName(e.target.value)}/></label>
   <button type="button" disabled={busy||!name.trim()} onClick={alta}>Agregar conector</button></fieldset>
 </section>;
}
