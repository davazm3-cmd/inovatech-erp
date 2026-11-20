import {useId,useState} from 'react';
import {GUIAS_CAPTURA,VERSION_AYUDA_CAPTURA,responderAyudaCaptura,MENSAJE_PRIVACIDAD_AYUDA} from '../../../../../shared/captura-ayuda.mjs';
export default function AyudaCaptura({topic='captura.editor',available=true}){
 const [question,setQuestion]=useState(''),[response,setResponse]=useState(null),inputId=useId();
 if(!available)return null;
 const guide=GUIAS_CAPTURA.find(g=>g.id===topic);
 return <aside data-capture-id="captura.ayuda-captura.pantalla-01" data-help-id="captura.ayuda"><details><summary>Ayuda de captura</summary><small>Versión {VERSION_AYUDA_CAPTURA}</small>{guide&&<section id="ayuda-tema-activo" data-guide-id={guide.id}><h2>{guide.title}</h2><p>{guide.text}</p></section>}
 <nav aria-label="Temas de captura">{GUIAS_CAPTURA.map(g=><details id={`ayuda-${g.id}`} data-guide-id={g.id} key={g.id}><summary>{g.title}</summary><p>{g.text}</p></details>)}</nav>
 <section data-capture-id="captura.ayuda-captura.pantalla-02" aria-label="Asistente de ayuda"><h2>Consultar la ayuda</h2><p>{MENSAJE_PRIVACIDAD_AYUDA} Evita escribir información personal.</p><label htmlFor={inputId}>Pregunta sobre el funcionamiento</label><textarea data-capture-id="captura.ayuda-captura.campo-01" id={inputId} value={question} onChange={e=>setQuestion(e.target.value)}/><small>{question.length} / 500 caracteres</small><button type="button" disabled={!question.trim()||question.length>500} onClick={()=>setResponse(responderAyudaCaptura(question,{available}))}>Consultar ayuda publicada</button>{response&&<div data-capture-id="captura.ayuda-captura.estado-01" id="ayuda-respuesta" role="status">{response.message&&<p>{response.message}</p>}{response.items.map(g=><section key={g.id} data-guide-id={g.id}><h3>{g.title}</h3><p>{g.text}</p></section>)}</div>}</section></details></aside>;
}
