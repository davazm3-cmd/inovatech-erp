import {useState} from 'react';
import {faltasAvisoCaptura} from '../../../../../shared/captura-textos-configuracion.mjs';

// CA-005 · R-05: al abrir la captura avisa qué falta configurar (calendario, duplicados, repetición y la lista de lo que
// envía la clínica por tipo). Lo trae /captura/referencias, que lee todo el que captura: recepción no necesita permiso
// para leer la configuración.
// David (2026-12-08): el aviso flota al centro, encima de la pantalla, para no empujar el formulario cuando llega; cada falta
// lleva su enlace a la sección de Configuración (en otra pestaña, sin perder la captura) solo si la sesión puede guardarla;
// «Entendido» lo cierra en esta captura. Clínicas y dentistas no lo ven (habilitado solo en contextos del laboratorio).
export default function AvisoConfiguracionCaptura({habilitado=false,pendiente=null,capacidades=[]}){
 const [cerrado,setCerrado]=useState(false);
 const faltas=faltasAvisoCaptura({ambitos:pendiente?.ambitos??[],tiposSinElementos:(pendiente?.tipos_sin_elementos??[]).map(t=>t.label),puede:c=>capacidades.includes(c)});
 if(!habilitado||cerrado||!faltas.length)return null;
 const conEnlace=faltas.some(f=>f.enlace),sinEnlace=faltas.some(f=>!f.enlace);
 return <div className="pointer-events-none fixed inset-x-0 top-20 z-40 flex justify-center px-4">
  <section data-capture-id="captura.aviso-configuracion.mensaje-01" data-help-id="captura.editor" role="status" aria-label="Configuración pendiente" data-validation-code="V-007" className="pointer-events-auto w-full max-w-xl rounded-xl border border-violet-200 bg-white px-4 py-3 text-sm leading-relaxed text-violet-950 shadow-lg ring-1 ring-violet-100">
   <p className="font-semibold">Antes de empezar: falta configurar</p>
   <ul className="mt-1.5 space-y-1.5">{faltas.map(f=><li key={f.clave} data-capture-instance={f.clave}>
    <span>{f.que}</span>{f.sin&&<span className="text-violet-800/80"> · sin esto, la captura no puede {f.sin}.</span>}
    {f.enlace&&<> <a data-capture-id="captura.aviso-configuracion.enlace-01" href={f.enlace} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap font-medium text-violet-700 underline underline-offset-2 hover:text-violet-900">Configurar</a></>}
   </li>)}</ul>
   {sinEnlace&&<p className="mt-2 text-violet-800/80">{conEnlace?'Lo demás lo configura Administración.':'Pide a Administración que lo configure.'}</p>}
   <div className="mt-3 flex justify-end"><button data-capture-id="captura.aviso-configuracion.cerrar-01" type="button" onClick={()=>setCerrado(true)} className="rounded-md bg-violet-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-800">Entendido</button></div>
  </section>
 </div>;
}
