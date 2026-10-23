import {useState} from 'react';
import {useApiQuery, useCommand} from '@/lib/useApi';
import {describeError} from '@/lib/api';

const cls='w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs';
export const TIPO_CLIENTE_URGENCIA={clinic:'Clínica y sus dentistas',independent_dentist:'Dentista independiente'};

// Decisión de David (2026-10-19): «Urgente» se enciende por cliente y está apagada hasta que el laboratorio la encienda.
export default function UrgenciaClientes(){
 const lista=useApiQuery('/captura/urgencia-clientes');
 const {enviarComando}=useCommand();
 const [editando,setEditando]=useState(null),[reason,setReason]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const abrir=item=>{setEditando(item);setReason('');setError('');setNotice('');};
 const guardar=async e=>{
  e.preventDefault();if(!editando||!reason.trim()||busy)return;
  setBusy(true);setError('');
  try{
   await enviarComando(`/captura/clientes/${editando.id}/urgencia`,{urgent_allowed:!editando.urgent_allowed,expected_revision:editando.revision,reason:reason.trim()});
   setNotice(`${editando.display_name}: urgencia ${editando.urgent_allowed?'apagada':'encendida'}.`);setEditando(null);lista.reload();
  }catch(err){setError(describeError(err));}finally{setBusy(false);}
 };
 const items=lista.data?.items??[];
 return <section aria-label="Urgencia por cliente" className="space-y-3 text-xs">
  <p>Solo quien tiene <code>configuracion.gestionar</code> cambia este ajuste. La clínica cubre a todos sus dentistas. Apagarla no quita la urgencia de los trabajos que ya la tenían.</p>
  {lista.error&&<p role="alert">{describeError(lista.error)}</p>}
  {!lista.error&&!items.length&&!lista.loading&&<p role="status">No hay clientes activos.</p>}
  {items.length>0&&<table className="w-full border-collapse"><thead><tr className="text-left"><th className="border-b p-2">Cliente</th><th className="border-b p-2">Tipo</th><th className="border-b p-2">Urgencia</th><th className="border-b p-2"><span className="sr-only">Acción</span></th></tr></thead>
   <tbody>{items.map(item=><tr key={item.id}><td className="border-b p-2">{item.display_name}</td><td className="border-b p-2">{TIPO_CLIENTE_URGENCIA[item.kind]??item.kind}</td>
    <td className="border-b p-2">{item.urgent_allowed?'Encendida':item.por_segmento?'Por segmento':'Apagada'}</td>
    <td className="border-b p-2 text-right"><button type="button" className="rounded border px-2 py-1" onClick={()=>abrir(item)}>{item.urgent_allowed?'Apagar':'Encender'}</button></td></tr>)}</tbody></table>}
  {editando&&<form onSubmit={guardar} className="space-y-2 rounded border p-3" aria-label={`Cambiar urgencia de ${editando.display_name}`}>
   <p>{editando.urgent_allowed?'Apagar':'Encender'} la urgencia para <strong>{editando.display_name}</strong>.</p>
   <label className="block">Motivo del cambio<textarea className={cls} value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label>
   <div className="flex gap-2"><button type="submit" className="rounded bg-slate-900 px-3 py-2 text-white" disabled={!reason.trim()||busy}>Guardar</button><button type="button" className="rounded border px-3 py-2" onClick={()=>setEditando(null)}>Cancelar</button></div>
  </form>}
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 </section>;
}
