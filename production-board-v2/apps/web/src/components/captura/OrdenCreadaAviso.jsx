import {useEffect,useRef} from 'react';
import {CheckCircle2} from 'lucide-react';

// Recuadro central al dar de alta la orden (David, 2026-12-18): «Orden creada satisfactoriamente» y un botón para volver a
// las órdenes; «Ver la orden» lo cierra y deja la orden a la vista.
export default function OrdenCreadaAviso({folio,delLaboratorio,pendiente=null,onVolver,onCerrar}){
 const boton=useRef(null);
 useEffect(()=>{boton.current?.focus();const tecla=e=>{if(e.key==='Escape')onCerrar();};window.addEventListener('keydown',tecla);return()=>window.removeEventListener('keydown',tecla);},[onCerrar]);
 return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" data-capture-id="captura.orden-creada.pantalla">
  <div role="dialog" aria-modal="true" aria-labelledby="orden-creada-titulo" className="w-full max-w-sm rounded-2xl border bg-white p-8 text-center shadow-xl">
   <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50"><CheckCircle2 className="h-9 w-9 text-emerald-700" aria-hidden="true"/></div>
   <h2 id="orden-creada-titulo" className="text-xl font-bold text-slate-900">Orden creada satisfactoriamente</h2>
   <p className="mt-2 text-sm text-slate-600">{delLaboratorio?'La orden quedó registrada en el laboratorio.':'La orden ha sido enviada al laboratorio.'}{folio?` Folio ${folio}.`:''}</p>
   {pendiente?.length>0&&<div role="status" data-capture-id="captura.orden-creada.aceptacion-pendiente" data-help-id="captura.enviar" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-left text-sm text-amber-900">
    <p className="font-semibold">Quedó Por aceptar: no se pudo aceptar al registrarla.</p>
    <ul className="mt-1 list-disc pl-5">{pendiente.map((f,i)=><li key={i}>{f.message}</li>)}</ul>
   </div>}
   <button ref={boton} type="button" className="mt-6 w-full rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-800" onClick={onVolver}>Volver a Órdenes</button>
   <button type="button" className="mt-3 text-sm text-slate-600 underline" onClick={onCerrar}>Ver la orden</button>
  </div>
 </div>;
}
