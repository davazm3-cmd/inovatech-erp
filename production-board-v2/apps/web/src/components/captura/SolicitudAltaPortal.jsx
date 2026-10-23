import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {useApiQuery,useCommand} from '@/lib/useApi';
import {csrfVigente,describeError} from '@/lib/api';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';

export default function SolicitudAltaPortal({contextId,csrfToken}){
 const {enviarComando}=useCommand();
 const history=useApiQuery(contextId?`/captura/usuarios-portal/solicitudes?context_id=${encodeURIComponent(contextId)}`:null,{keepPrevious:false});
 const [name,setName]=useState(''),[email,setEmail]=useState(''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const submit=async()=>{
  if(longitudTexto(reason)>500){setNotice(`El motivo admite hasta 500 caracteres; lleva ${longitudTexto(reason)}.`);return;}
  setBusy(true);setNotice('');
  try{
   await enviarComando('/captura/usuarios-portal/solicitudes',{context_id:contextId,display_name:name.trim(),email:email.trim(),motivo:reason.trim()},
    {headers:{'X-CSRF-Token':await csrfVigente(csrfToken)}});
   setNotice('Solicitud registrada para el laboratorio. El acceso se dará solo cuando el laboratorio invite a la persona.');
   setName('');setEmail('');setReason('');history.reload();
  }catch(e){setNotice(describeError(e));}finally{setBusy(false);}
 };
 return <section data-capture-id="captura.solicitud-alta-portal.pantalla-01" data-help-id="captura.solicitante" className="space-y-2 rounded-md border p-3" aria-label="Solicitar usuario del portal">
  <h2 className="font-semibold">Solicitar acceso para personal de la clínica</h2>
  <p className="text-sm text-muted-foreground">La solicitud no crea un usuario. El laboratorio revisa el alta y fija su alcance.</p>
  <div className="grid gap-2 sm:grid-cols-2">
   <label className="text-sm">Nombre<Input data-capture-id="captura.solicitud-alta-portal.campo-nombre" aria-label="Nombre del personal solicitado" value={name} maxLength={160} onChange={e=>setName(e.target.value)}/></label>
   <label className="text-sm">Correo<Input data-capture-id="captura.solicitud-alta-portal.campo-correo" aria-label="Correo del personal solicitado" type="email" value={email} maxLength={255} onChange={e=>setEmail(e.target.value)}/></label>
   <label className="text-sm sm:col-span-2">Motivo<Input data-capture-id="captura.solicitud-alta-portal.campo-motivo" aria-label="Motivo de solicitud de acceso" value={reason} aria-invalid={longitudTexto(reason)>500} onChange={e=>setReason(e.target.value)}/><small data-capture-id="captura.solicitud-alta-portal.contador-motivo" className={longitudTexto(reason)>500?'text-red-700':'text-muted-foreground'}>{longitudTexto(reason)} / 500 caracteres{longitudTexto(reason)>500?' · Acorte el motivo para enviar':''}</small></label>
  </div>
  <Button type="button" size="sm" disabled={busy||!name.trim()||!email.trim()||!reason.trim()||longitudTexto(reason)>500} onClick={submit}>Solicitar alta</Button>
  {notice&&<p data-capture-id="captura.solicitud-alta-portal.estado-01" data-help-id="captura.solicitante" role="status" className="text-sm">{notice}</p>}
  {history.error&&<p data-capture-id="captura.solicitud-alta-portal.error-01" data-help-id="captura.solicitante" role="alert" className="text-sm">{describeError(history.error)}</p>}
  {(history.data?.items??[]).length>0&&<div className="text-xs"><strong>Solicitudes anteriores</strong><ul className="list-disc pl-5">{history.data.items.map(x=><li key={x.id}>{x.display_name} · {x.email}</li>)}</ul></div>}
 </section>;
}
