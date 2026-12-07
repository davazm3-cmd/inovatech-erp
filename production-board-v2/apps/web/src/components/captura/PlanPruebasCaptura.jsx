import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {useState} from 'react';
import {ESTADOS_PRUEBA,activosPlanCaptura,proponerPlanCaptura,reemplazarPlanCaptura,cancelarPasoPlanCaptura,erroresPlanCaptura} from './captura-plan-editor.mjs';
export default function PlanPruebasCaptura({workId,workLabel='Trabajo',value=[],available=[],suggestedCodes=[],edited=false,policy=null,onChange,disabled=false,textoLibre=false}){
 // textoLibre (David, 2026-12-06): «Otro» es texto libre y no depende de «Permitir prueba Otro»; el texto sigue siendo obligatorio.
 const policyPlan=textoLibre?{...policy,admite_otro:true}:policy;
 const [confirm,setConfirm]=useState(false),[pending,setPending]=useState(null),[reason,setReason]=useState(''),[error,setError]=useState('');
 const active=activosPlanCaptura(value),max=policy?.maximo_por_trabajo,full=max!=null&&active.length>=max;
 const change=next=>onChange(next,{edited:true});
 const suggest=confirmed=>{const result=reemplazarPlanCaptura(value,proponerPlanCaptura(suggestedCodes,available,workId),{edited,confirmed});if(result.needs_confirmation){setConfirm(true);return;}if(result.error){setError(result.error);return;}setConfirm(false);change(result.items);};
 const add=(kind,option=null)=>change([...value,{client_key:crypto.randomUUID(),kind,...(kind==='otro'?{other_text:'',name:'Otro'}:{proof_code:option.code,name:option.label}),state:'creada'}]);
 return <fieldset data-help-id="captura.plan-pruebas" className="captura-plan-pruebas" disabled={disabled}><legend>Plan de pruebas · {workLabel}</legend><p>No se cobra.</p>
 {!available.length&&<p data-capture-id="captura.plan-pruebas-captura.mensaje-01" data-capture-kind="mensaje">El laboratorio debe configurar las pruebas para este tipo de trabajo.</p>}
 {suggestedCodes.length>0&&<button type="button" onClick={()=>suggest(false)}>Proponer plan del concepto</button>}
 {confirm&&<div data-capture-id="captura.plan-pruebas-captura.error-01" role="alert"><p data-capture-id="captura.plan-pruebas-captura.mensaje-02" data-capture-kind="mensaje">El plan se editó. ¿Reemplazarlo por las pruebas sugeridas del concepto?</p><button type="button" onClick={()=>suggest(true)}>Reemplazar plan</button><button type="button" onClick={()=>setConfirm(false)}>Conservar mi plan</button></div>}
 <ol>{value.map(item=>{const key=item.id??item.client_key,terminal=['aprobada','cancelada','cerrada_por_cancelacion'].includes(item.state);return <li data-capture-instance={key} key={key}><strong>{item.name??available.find(a=>a.code===item.proof_code)?.label??'Prueba guardada'}</strong><span> · {item.cancel_reason?'Cancelación pendiente de guardar':ESTADOS_PRUEBA[item.state]??'Creada'}{item.attempt?` · intento ${item.attempt}`:''}</span>
 {item.kind==='otro'&&!item.id&&<label>Nombre de «Otro»<textarea data-capture-id="captura.plan-pruebas-captura.campo-01" value={item.other_text??''} onChange={e=>change(value.map(i=>i===item?{...i,other_text:e.target.value}:i))}/><small data-capture-id="captura.plan-pruebas-captura.mensaje-03" data-capture-kind="mensaje">{longitudTexto(item.other_text)} / 100 caracteres</small></label>}
 {!terminal&&!item.cancel_reason&&<button type="button" onClick={()=>{if(item.id){setPending(key);setReason('');}else change(value.filter(i=>i!==item));}}>{item.id?'Cancelar prueba':'Quitar prueba del borrador'}</button>}
 {item.events?.length>0&&<details><summary>Historia de la prueba</summary><ol>{item.events.map(e=><li key={e.id??e.seq}>{ESTADOS_PRUEBA[e.kind]??e.kind} · intento {e.attempt}{e.note?` · ${e.note}`:''}</li>)}</ol></details>}
 </li>;})}</ol>
 {pending&&<div><label>Motivo de cancelación<textarea data-capture-id="captura.plan-pruebas-captura.campo-02" value={reason} onChange={e=>setReason(e.target.value)}/><small data-capture-id="captura.plan-pruebas-captura.mensaje-04" data-capture-kind="mensaje">{longitudTexto(reason)} / 500 caracteres</small></label><button type="button" onClick={()=>{const r=cancelarPasoPlanCaptura(value,pending,reason);if(r.error){setError(r.error);return;}change(r.items);setPending(null);}}>Guardar cancelación en el plan</button><button type="button" onClick={()=>setPending(null)}>Conservar prueba</button></div>}
 <label>Agregar prueba del catálogo<select data-capture-id="captura.plan-pruebas-captura.campo-03" value="" disabled={full} onChange={e=>{const option=available.find(i=>i.code===e.target.value);if(option)add('catalogo',option);}}><option value="">Selecciona prueba</option>{available.map(item=><option key={item.code} value={item.code}>{item.label}</option>)}</select></label>
 <button type="button" disabled={full||policyPlan?.admite_otro!==true} onClick={()=>add('otro')}>Agregar «Otro»</button>
 {max!=null&&<small data-capture-id="captura.plan-pruebas-captura.mensaje-05" data-capture-kind="mensaje">{active.length} / {max} pruebas activas en este trabajo</small>}
 {error&&<p data-capture-id="captura.plan-pruebas-captura.error-02" role="alert">{error}</p>}{erroresPlanCaptura(value,policyPlan).map((e,i)=><p data-capture-id="captura.plan-pruebas-captura.error-03" data-capture-instance={e} key={i} role="alert">{e}</p>)}
 </fieldset>;
}
