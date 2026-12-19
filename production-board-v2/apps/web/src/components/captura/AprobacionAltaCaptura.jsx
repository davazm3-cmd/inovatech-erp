import {useState} from 'react';

// David (2026-12-18): la orden que levanta el laboratorio nace aceptada. Recepción puede fijar aquí la fecha compromiso de cada
// trabajo; si la deja vacía, el servidor usa la fecha propuesta por los días hábiles del concepto. Una fecha distinta lleva motivo.
export function CompromisosAltaCaptura({works,value,onChange,reasons=[],disabled=false}){
 const set=(id,patch)=>onChange({...value,[id]:{...(value[id]??{}),...patch}});
 return <fieldset className="captura-alta-compromisos" disabled={disabled} data-capture-id="captura.aprobacion-alta.pantalla-01" data-help-id="captura.enviar" aria-label="Fecha compromiso de cada trabajo">
  <legend>Fecha compromiso</legend>
  <p className="captura-barra-nota" data-capture-id="captura.aprobacion-alta.mensaje-01" data-capture-kind="mensaje" data-help-id="captura.enviar">Si la dejas vacía, se usa la fecha propuesta por los días hábiles del trabajo.</p>
  {works.map((w,i)=>{const v=value[w.id]??{};return <div key={w.id} className="captura-alta-compromiso" data-capture-instance={`trabajo-${i+1}`}>
   <label>Trabajo {i+1}<input type="date" data-capture-id="captura.aprobacion-alta.campo-fecha" data-help-id="captura.enviar" value={v.fecha??''} onChange={e=>set(w.id,{fecha:e.target.value})}/></label>
   {v.fecha&&<>
    <label>Motivo<select data-capture-id="captura.aprobacion-alta.campo-motivo" data-help-id="captura.enviar" value={v.motivo??''} onChange={e=>set(w.id,{motivo:e.target.value})}>
     <option value="">Elige el motivo</option>{reasons.map(r=><option key={r.code} value={r.code}>{r.label}</option>)}</select></label>
    <label>Detalle<input type="text" maxLength={500} data-capture-id="captura.aprobacion-alta.campo-detalle" data-help-id="captura.enviar" value={v.texto??''} onChange={e=>set(w.id,{texto:e.target.value})}/></label>
   </>}
  </div>;})}
 </fieldset>;
}

// Lo que falta en las fechas que fijó Recepción (motivo y detalle) y los compromisos que se mandan al servidor.
export function compromisosAltaCaptura(works,value){
 const faltas=[],commitments=[];
 works.forEach((w,i)=>{const v=value[w.id]??{};
  if(v.fecha&&(!v.motivo||!v.texto?.trim()))faltas.push(`Trabajo ${i+1}: la fecha compromiso que fijaste necesita motivo y detalle.`);
  commitments.push({client_work_key:w.id,committed_due_date:v.fecha||null,reason_code:v.fecha?v.motivo||null:null,reason:v.fecha?v.texto?.trim()||null:null});});
 return {faltas,commitments};
}

// «Se solicita aprobación por parte de Coordinación»: el motivo queda en notas internas y la orden queda Por aceptar.
export function SolicitarAprobacionAlta({disabled=false,onSolicitar}){
 const [abierto,setAbierto]=useState(false),[motivo,setMotivo]=useState('');
 if(!abierto)return <button type="button" data-variante="secundario" data-testid="captura-solicitar-aprobacion" disabled={disabled} onClick={()=>setAbierto(true)}>Se solicita aprobación por parte de Coordinación</button>;
 return <div className="captura-solicitar-aprobacion" data-capture-id="captura.aprobacion-alta.pantalla-02" data-help-id="captura.enviar" aria-label="Solicitar aprobación de Coordinación">
  <label>Motivo de la solicitud<textarea data-capture-id="captura.aprobacion-alta.campo-solicitud" data-help-id="captura.enviar" data-testid="captura-solicitud-motivo" maxLength={1000} rows={3} value={motivo} onChange={e=>setMotivo(e.target.value)}/></label>
  <p className="captura-barra-nota" data-capture-id="captura.aprobacion-alta.mensaje-02" data-capture-kind="mensaje" data-help-id="captura.enviar">La orden queda Por aceptar; el motivo va a las notas internas y Coordinación recibe un aviso.</p>
  <div className="captura-barra-acciones">
   <button type="button" data-testid="captura-solicitud-enviar" disabled={disabled||!motivo.trim()} onClick={()=>onSolicitar(motivo.trim())}>Registrar y solicitar aprobación</button>
   <button type="button" data-variante="secundario" onClick={()=>{setAbierto(false);setMotivo('');}}>Cancelar</button>
  </div>
 </div>;
}
