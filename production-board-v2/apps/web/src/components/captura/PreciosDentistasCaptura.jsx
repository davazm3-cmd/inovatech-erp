import {useEffect,useState} from 'react';
import {api,command,describeError} from '@/lib/api';

// Respuesta 27c (David, 2026-10-22): solo la administración de la clínica decide si sus dentistas y asistentes ven los precios.
// Apagada de fábrica; el servidor valida que quien cambia sea administrador de la clínica y deja bitácora.
const ruta='/captura/precios-dentistas';
export default function PreciosDentistasCaptura({contextId}){
 const [estado,setEstado]=useState(null),[error,setError]=useState(''),[ocupado,setOcupado]=useState(false),[aviso,setAviso]=useState('');
  useEffect(()=>{
  let activo=true;setEstado(null);setError('');setAviso('');
  api(`${ruta}?context_id=${encodeURIComponent(contextId)}`).then(r=>{if(activo)setEstado(r);}).catch(e=>{if(activo)setError(describeError(e));});
  return()=>{activo=false;};
 },[contextId]);
 const cambiar=async visible=>{
  setOcupado(true);setError('');setAviso('');
  try{
   const r=await command(ruta,{context_id:contextId,visible,expected_revision:String(estado?.revision??'0')});
   setEstado({dentists_see_prices:r.dentists_see_prices,revision:r.revision});
   setAviso(r.dentists_see_prices?'Sus dentistas y asistentes ya ven los precios.':'Sus dentistas y asistentes ya no ven los precios.');
  }catch(e){setError(describeError(e));}finally{setOcupado(false);}
 };
 return <section data-capture-id="captura.precios-dentistas-captura.pantalla-01" className="captura-acuse" aria-label="Precios para sus dentistas" data-help-id="captura.precios-dentistas" data-testid="captura-precios-dentistas">
  <h2>Precios para sus dentistas</h2>
  {estado?<>
   <label><input data-capture-id="captura.precios-dentistas-captura.campo-01" type="checkbox" style={{display:"inline-block",width:"1rem",height:"1rem",marginRight:".45rem"}} checked={estado.dentists_see_prices===true} disabled={ocupado} onChange={e=>cambiar(e.target.checked)}/> Mis dentistas ven los precios</label>
   <p data-capture-id="captura.precios-dentistas-captura.mensaje-01" data-capture-kind="mensaje">Viene apagada: solo la administración de la clínica ve importes. Al encenderla, los dentistas y asistentes de su clínica ven los precios de sus órdenes, siempre que la política de la clínica en el laboratorio también lo permita.</p>
  </>:error?null:<p data-capture-id="captura.precios-dentistas-captura.mensaje-02" data-capture-kind="mensaje">Consultando…</p>}
  {aviso&&<p data-capture-id="captura.precios-dentistas-captura.mensaje-03" data-capture-kind="mensaje" role="status">{aviso}</p>}
  {error&&<p data-capture-id="captura.precios-dentistas-captura.error-01" role="alert">{error}</p>}
 </section>;
}
