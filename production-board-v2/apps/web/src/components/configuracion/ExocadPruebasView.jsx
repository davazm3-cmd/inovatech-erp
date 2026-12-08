import{useCallback,useEffect,useRef,useState}from'react';import{api,describeError}from'@/lib/api';import{useSession}from'@/lib/session';import{useCommand}from'@/lib/useApi';
import{PRUEBAS_EXOCAD_ROTULOS,RESULTADOS_PRUEBA_EXOCAD,prepararPruebaExocad}from'../captura/exocadUI.mjs';
import { fechaHora as fechaHoraLab } from '@/lib/fechas';
// Pruebas de apertura en exocad con el laboratorio piloto (decisión 32 de David, 2026-10-21). Nace sin ninguna registrada.
const VACIO={test_kind:'apertura_dentaldb',result:'aprobada',attachment_id:'',reason:''};
export default function ExocadPruebasView(){
 const{can}=useSession(),[estado,setEstado]=useState(null),[form,setForm]=useState(VACIO),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const lock=useRef(false);const{enviarComando}=useCommand();
 const reload=useCallback(async()=>{setEstado(await api('/captura/exocad/pruebas'));},[]);
 useEffect(()=>{reload().catch(e=>setError(describeError(e)));},[reload]);
 const enviar=async()=>{if(lock.current)return;const p=prepararPruebaExocad(form);if(p.error){setError(p.error);return;}lock.current=true;setBusy(true);setError('');try{await enviarComando(p.path,p.body);setForm(VACIO);await reload();}catch(e){setError(describeError(e));}finally{setBusy(false);lock.current=false;}};
 const set=k=>e=>setForm(f=>({...f,[k]:e.target.value}));
 return<section aria-label="Pruebas de exocad con el laboratorio piloto"><h3>Pruebas de exocad con el laboratorio piloto</h3>
  <p>Nada viene precargado: ninguna prueba está registrada de fábrica. Las estructuras (puentes) se liberan cuando la última de cada una de las dos pruebas está aprobada y, además, el sistema ya marca los conectores con la regla confirmada por el puente real; las coronas sueltas se exportan igual.</p>
  {error&&<p role="alert">{error}</p>}
  {estado&&<p role="status">{estado.released?'Las dos pruebas están aprobadas: las estructuras están liberadas.':estado.tests_approved?'Las dos pruebas están aprobadas, pero las estructuras siguen retenidas: falta programar la regla de conectores con el puente real del piloto.':'Las estructuras siguen retenidas: falta aprobar alguna prueba.'}</p>}
  {estado&&<ul>{Object.keys(PRUEBAS_EXOCAD_ROTULOS).map(k=>{const t=estado.tests[k];return<li key={k}>{PRUEBAS_EXOCAD_ROTULOS[k]} · {t?`${RESULTADOS_PRUEBA_EXOCAD[t.result]} (${fechaHoraLab(t.created_at)})`:'Sin registrar'}</li>;})}</ul>}
  {estado&&estado.history.length>0&&<table><thead><tr><th>Prueba</th><th>Resultado</th><th>Archivo</th><th>Motivo</th><th>Fecha</th></tr></thead><tbody>{estado.history.map(t=><tr key={t.id}><td>{PRUEBAS_EXOCAD_ROTULOS[t.test_kind]}</td><td>{RESULTADOS_PRUEBA_EXOCAD[t.result]}</td><td>{t.attachment_id}</td><td>{t.reason}</td><td>{fechaHoraLab(t.created_at)}</td></tr>)}</tbody></table>}
  {can('configuracion.gestionar')?<fieldset disabled={busy}><legend>Registrar una prueba</legend>
   <label>Prueba<select value={form.test_kind} onChange={set('test_kind')}>{Object.entries(PRUEBAS_EXOCAD_ROTULOS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   <label>Resultado<select value={form.result} onChange={set('result')}>{Object.entries(RESULTADOS_PRUEBA_EXOCAD).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   <label>Identificador del archivo (un adjunto ya cargado, p. ej. el archivo exportado)<input value={form.attachment_id} onChange={set('attachment_id')}/></label>
   <label>Motivo o nota del resultado<textarea value={form.reason} maxLength={500} onChange={set('reason')}/></label>
   <button type="button" onClick={enviar}>Registrar prueba</button></fieldset>:<p>Solo Administración registra las pruebas.</p>}
 </section>;
}
