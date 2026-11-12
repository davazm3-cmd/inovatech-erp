import CampoFormatoImplante from './CampoFormatoImplante.jsx';
import {esCampoFormatoImplante} from '../../../../../shared/captura-formato-implante.mjs';
import {ETIQUETAS_CAMPOS_CLINICOS} from '../../../../../shared/captura-etiquetas-clinicas.mjs';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {avisosEditorCaptura} from '../../../../../shared/captura-reporte-clinico.mjs';
import {useEffect,useId,useRef,useState} from 'react';
import {nombreTipoCaptura} from '../../../../../shared/captura-declaraciones.mjs';
import {arcadaFDI,dientesDenticion,ordenBoca,posicionFDI,seleccionarRango,deducirRemovible,validarCapturaOdontograma,claveCantidadLineaCaptura} from '../../../../../shared/captura-odontograma.mjs';
import AltaImplanteCaptura from './AltaImplanteCaptura.jsx';
import {posicionArcada} from './arcadaGeometria.mjs';
import './odontograma-captura.css';

const names={unidad:'Unidad',pilar_puente:'Pilar de puente',pontico:'Póntico',diente_repuesto:'Diente repuesto',pilar_removible:'Pilar de removible',anclaje_componente:'Anclaje o componente'};
const types={definitiva:'Definitiva',provisional:'Provisional',no_aplica:'No aplica'};
const DENTICIONES=[['adulta','Adulta'],['infantil','Infantil'],['mixta','Mixta']];
const ACCIONES_TRABAJO=[['marcar','Marcar en el trabajo'],['seleccion','Seleccionar varios']],ACCIONES_BOCA=[['normal','Boca: Normal'],['ausente','Ausente'],['implante','Implante']];
const GUIAS_ACCION={seleccion:'Toque varios dientes y use «Aplicar a la selección».',normal:'Toque un diente para devolverlo a su estado normal en la boca. No cobra.',ausente:'Toque un diente para marcarlo ausente en la boca. No cobra.',implante:'Toque un diente para marcar un implante en la boca. No cobra.'};
const catalogKey=i=>`${i.id??i.item_id??i.catalog_item_id}/${i.version??i.current_version??i.revision??i.catalog_item_version}`;
export function catalogoEditor(items){return new Map((items??[]).map(i=>{const d=i.definition??i;return [catalogKey({...i,...d}),{...d,id:i.id??d.item_id??d.catalog_item_id,category:i.category??d.category,roles:i.roles??d.roles??[],cells:i.cells??d.cells??[]}];}));}
export function quitarPuenteEditor(value,workId,lineKey){const next=structuredClone(value),work=next.works.find(w=>w.id===workId),line=work?.lines.find(l=>l.line_key===lineKey);if(!line)return value;if(line.line_no>1)work.lines=work.lines.filter(l=>l.line_key!==lineKey);else{line.teeth=[];line.connectors=[];}return next;}
export function actualizarLineaEditor(value,workId,lineKey,fn){const next=structuredClone(value);const line=next.works.find(w=>w.id===workId)?.lines.find(l=>l.line_key===lineKey);if(line)fn(line);return next;}
export function estadoDienteEditor(value,tooth,state){const next=structuredClone(value);next.tooth_states=next.tooth_states.filter(s=>s.tooth!==tooth);
 if(state!=='normal')next.tooth_states.push({tooth,state});return next;}
export function alternarDienteEditor(value,workId,lineKey,tooth,role){return actualizarLineaEditor(value,workId,lineKey,l=>{
 const exists=l.teeth.some(t=>t.tooth===tooth);
 if(exists){l.teeth=l.teeth.filter(t=>t.tooth!==tooth);l.connectors=l.connectors.filter(c=>c.tooth_a!==tooth&&c.tooth_b!==tooth);}
 else l.teeth.push({tooth,...(role?{role}:{})});
 const mouth=ordenBoca(l.teeth.map(t=>t.tooth));l.teeth=l.teeth.map(t=>({...t,mouth_order:mouth.indexOf(t.tooth)+1}));
 // La selección nunca confirma ni inventa conectores, materiales, color ni tipo de póntico.
});}
export function proponerConectoresEditor(line){const ns=ordenBoca(line.teeth.map(t=>t.tooth));return ns.slice(1).map((n,i)=>({tooth_a:ns[i],tooth_b:n}));}
export function rangoEditor(value,a,b){
  // En mixta, los extremos explícitos fijan una misma generación para ese rango.
  // Un rango que cruza generaciones requiere selección individual por posición.
  if(value.dentition==='mixta'&&(a>50)!==(b>50))return [];
  const dentition=value.dentition==='mixta'?(a>50?'infantil':'adulta'):value.dentition;
  return seleccionarRango(a,b,dentition);
}
export function aplicarSeleccionEditor(value,{workId,lineKey,teeth,role,meta}){
 const work=value.works.find(w=>w.id===workId),line=work?.lines.find(l=>l.line_key===lineKey);
 const applied=[],rejected=[];
 if(!line||!meta)return {value,applied,rejected:teeth.map(tooth=>({tooth,reason:'Falta concepto o papel del diente.'}))};
 const next=structuredClone(value);
 for(const tooth of ordenBoca([...new Set(teeth)])){
  const state=value.tooth_states.find(s=>s.tooth===tooth)?.state??'normal';
  const initialRole=role||(['unidad_puente','papel_puente'].includes(meta.charge_unit)?state==='ausente'?'pontico':'pilar_puente':null);
  const rule=meta.roles?.find(r=>r.role===initialRole);
  let reason=null;
  if(!dientesDenticion(value.dentition).includes(tooth))reason='No pertenece a la dentición de la orden.';
  else if(value.works.some(w=>w.lines.some(l=>l.teeth.some(t=>t.tooth!==tooth&&posicionFDI(t.tooth)===posicionFDI(tooth)))))reason='La posición ya usa otro número dental.';
  else if(line.teeth.some(t=>t.tooth===tooth))reason='Ya está en esta línea.';
  else if(!initialRole)reason='Falta concepto o papel del diente.';
  else if(!rule)reason='El concepto no admite ese papel.';
  else if(!rule[`admits_${state}`])reason=state==='ausente'?'El diente está ausente.':state==='implante'?'El concepto no admite implante.':'El concepto no admite este estado.';
  if(reason){rejected.push({tooth,reason});continue;}
  const target=next.works.find(w=>w.id===workId).lines.find(l=>l.line_key===lineKey);
  target.teeth.push({tooth,role:initialRole});applied.push(tooth);
 }
 const target=next.works.find(w=>w.id===workId).lines.find(l=>l.line_key===lineKey);
 const order=ordenBoca(target.teeth.map(t=>t.tooth));target.teeth=target.teeth.map(t=>({...t,mouth_order:order.indexOf(t.tooth)+1}));
 return {value:next,applied,rejected};
}
// V-127: «Se aplicó «{concepto}» a {k} de {n} dientes.» y un renglón «No se aplicó a: {diente}: {motivo}.» por diente rechazado.
export function avisoAplicacionEditor(concepto,k,n,rejected=[]){
 return [`Se aplicó «${concepto??'Concepto sin configurar'}» a ${k} de ${n} dientes.`,...rejected.map(r=>`No se aplicó a: ${r.tooth}: ${String(r.reason).replace(/\.$/,'')}.`)].join('\n');}
export function copiarDienteEditor(value,{workId,lineKey,source,destinations,meta}){
 const line=value.works.find(w=>w.id===workId)?.lines.find(l=>l.line_key===lineKey),origin=line?.teeth.find(t=>t.tooth===source);
 if(!origin)return {value,applied:[],rejected:destinations.map(tooth=>({tooth,reason:'El diente origen no está en la línea.'}))};
 const result=aplicarSeleccionEditor(value,{workId,lineKey,teeth:destinations,role:origin.role,meta});
 const next=structuredClone(result.value),target=next.works.find(w=>w.id===workId).lines.find(l=>l.line_key===lineKey);
 for(const tooth of result.applied){const copied=target.teeth.find(t=>t.tooth===tooth);for(const key of ['shade_catalog','shade_code','shade_other','pontic_type','abutment_type'])if(origin[key]!=null)copied[key]=origin[key];}
 return {...result,value:next};
}
const samePosition=(a,b)=>posicionFDI(a)===posicionFDI(b);
// R-53: botones de zona. En mixta se toma solo el diente elegido en cada posición (los ya usados en la boca o las líneas).
export function zonaEditor(dentition,zona,elegidos=[]){
 const base=dientesDenticion(dentition).filter(n=>zona.tipo==='cuadrante'?Math.floor(n/10)===zona.cuadrante:zona.tipo==='arcada'?arcadaFDI(n)===zona.arcada:true);
 if(dentition!=='mixta')return ordenBoca(base);
 const usados=new Set(elegidos);return ordenBoca(base.filter(n=>usados.has(n)));}
// David (2026-10-18): la arcada solo se elige en conceptos que la usan (removibles o cobro por
// arcada). En los demás se deduce de los dientes marcados: una sola arcada la fija; dientes en las dos la dejan sin especificar.
export function arcadaManualEditor(meta){return Boolean(meta)&&(meta.category==='removible'||meta.charge_unit==='arcada');}
export function conArcadaDeducidaEditor(value,workId,lineKey,meta){
 if(!meta||arcadaManualEditor(meta))return value;
 const line=value?.works?.find(w=>w.id===workId)?.lines.find(l=>l.line_key===lineKey);if(!line)return value;
 const arcos=[...new Set(line.teeth.map(t=>arcadaFDI(t.tooth)))],arch=arcos.length===1?arcos[0]:null;
 if((line.arch??null)===arch)return value;
 const next=structuredClone(value);next.works.find(w=>w.id===workId).lines.find(l=>l.line_key===lineKey).arch=arch;return next;}
export function cuadrantesDenticion(dentition){return [...new Set(dientesDenticion(dentition).map(n=>Math.floor(n/10)))];}
// R-48: lo que falta en el diente de la línea (material del concepto o tipo de póntico).
export function faltantesDienteEditor(meta,line,tooth){
 const out=[];if(!line||!meta)return out;
 if(meta.material_mode==='pide_material'&&!line.material_item_id)out.push('falta material');
 const t=line.teeth.find(x=>x.tooth===tooth);if(t?.role==='pontico'&&!t.pontic_type)out.push('falta tipo de póntico');
 return out;}

// Rediseño opción 2 (David, 2026-10-18): el clic marca directo en el trabajo activo. El papel se deduce solo si el
// concepto admite exactamente uno para el estado del diente; si no, se pide en «Papel al seleccionar». No inventa reglas.
export function papelInferidoEditor(meta,state='normal'){
 if(!meta)return null;
 const admitidos=(meta.roles??[]).filter(r=>r[`admits_${state}`]);
 return admitidos.length===1?admitidos[0].role:null;
}
export const COLORES_TRABAJO_CAPTURA=['#0b63ce','#0f8a7e','#7a4cc2','#c2620a','#be185d','#4d7c0f'];
// Maqueta aprobada (David, 2026-10-28): ambas arcadas en un lienzo de 460×520; cada diente sobre una semielipse y girado.
// Misma geometría que el odontograma de Captura (maqueta aprobada por David, 2026-11-12): lienzo 660×560, dientes de 42 px.
export function posicionBocaEditor(i,total,arch,desfase=0){const {x,y}=posicionArcada(i,total,arch);return {left:`${x}px`,top:`${y-desfase}px`};}

// Componente controlado: el padre resuelve autoridad/catálogo y guarda. Ninguna petición ni autoenvío.
export default function OdontogramaCaptura({value,catalog=[],technicalCatalog=[],onChange,disabled=false,clinicalReport=null,clinicalReportCurrent=false,contextId=null,customerId=null,maximoPorLinea=null,cantidadesSinCambio=new Set(),activeWorkId=null,onActiveWorkChange=null,conectoresMayores=[],avisoUnilateralPendiente=false,puedeAgregarImplante=false,onImplanteAgregado=null}){
 const [ownWork,setOwnWork]=useState(''),[selectedLine,setLine]=useState(''),[mode,setMode]=useState('marcar'),[role,setRole]=useState(''),[rangeA,setRangeA]=useState(''),[rangeB,setRangeB]=useState(''),[proposal,setProposal]=useState(null),[history,setHistory]=useState({past:[],future:[]}),[notice,setNotice]=useState('');
 const [selectedTeeth,setSelectedTeeth]=useState([]),[copySource,setCopySource]=useState(''),[pendingDestructive,setPendingDestructive]=useState(null);
 const selectionAnchor=useRef(null),dragging=useRef(false),uid=useId();
 const selectedWork=activeWorkId??ownWork,setWork=id=>{setOwnWork(id);onActiveWorkChange?.(id);};
 useEffect(()=>{const stop=()=>{dragging.current=false;};window.addEventListener('pointerup',stop);window.addEventListener('pointercancel',stop);return()=>{window.removeEventListener('pointerup',stop);window.removeEventListener('pointercancel',stop);};},[]);
 const metaMap=catalogoEditor(catalog),works=value?.works??[],work=works.find(w=>w.id===selectedWork)??works[0],line=work?.lines.find(l=>l.line_key===selectedLine)??work?.lines[0];
 const meta=line?metaMap.get(`${line.catalog_item_id}/${line.catalog_item_version}`):null;
 const arcadasVista=['superior','inferior'];
 const ns=dientesDenticion(value?.dentition).filter(n=>arcadasVista.includes(arcadaFDI(n))),states=value?.tooth_states??[],allTeeth=works.flatMap(w=>w.lines.flatMap(l=>l.teeth));
 const elegidos=[...states.map(s=>s.tooth),...allTeeth.map(t=>t.tooth)];
 const state=n=>states.find(s=>s.tooth===n)?.state??'normal';
 const peer=n=>[...allTeeth,...states].some(t=>t.tooth!==n&&samePosition(t.tooth,n));
 const emit=next=>{next=conArcadaDeducidaEditor(next,work?.id,line?.line_key,meta);setProposal(null);setNotice('');setHistory(h=>({past:[...h.past,{before:structuredClone(value),after:structuredClone(next)}],future:[]}));onChange?.(next);};
 const undo=()=>{const entry=history.past.at(-1);if(!entry)return;if(JSON.stringify(value)!==JSON.stringify(entry.after)){setNotice('El estado cambió fuera del editor. Revise esos cambios antes de deshacer.');return;}setHistory(h=>({past:h.past.slice(0,-1),future:[entry,...h.future]}));setProposal(null);onChange?.(structuredClone(entry.before));};
 const redo=()=>{const entry=history.future[0];if(!entry)return;if(JSON.stringify(value)!==JSON.stringify(entry.before)){setNotice('El estado cambió fuera del editor. Revise esos cambios antes de rehacer.');return;}setHistory(h=>({past:[...h.past,entry],future:h.future.slice(1)}));setProposal(null);onChange?.(structuredClone(entry.after));};
 const update=fn=>line&&emit(actualizarLineaEditor(value,work.id,line.line_key,fn));
 const toothChange=(n,fn)=>update(l=>{const t=l.teeth.find(t=>t.tooth===n);if(t)fn(t);});
 const select=n=>{if(peer(n))return;selectionAnchor.current=n;setSelectedTeeth(xs=>xs.includes(n)?xs.filter(x=>x!==n):ordenBoca([...xs,n]));};
 const selectRange=n=>{if(peer(n))return;const start=selectionAnchor.current;if(start==null){select(n);return;}setSelectedTeeth(xs=>ordenBoca([...new Set([...xs,...rangoEditor(value,start,n).filter(t=>!peer(t))]) ]));};
 // David (2026-10-18): en «Marcar», zonas y rango marcan directo en el trabajo activo; en «Seleccionar varios» quedan
 // pendientes hasta «Aplicar a la selección».
 const marcarVarios=teeth=>{if(!line)return;let next=value;const applied=[],rejected=[];
  for(const n of ordenBoca(teeth)){if(line.teeth.some(t=>t.tooth===n))continue;
   const r=aplicarSeleccionEditor(next,{workId:work.id,lineKey:line.line_key,teeth:[n],role:role||(bridge?'':papelInferidoEditor(meta,state(n))),meta});
   if(r.applied.length){next=r.value;applied.push(...r.applied);}rejected.push(...r.rejected);}
  if(applied.length)emit(next);setNotice(avisoAplicacionEditor(meta?.display_name,applied.length,applied.length+rejected.length,rejected));};
 const elegirZona=(teeth,replace=false)=>{const ok=teeth.filter(n=>ns.includes(n)&&!peer(n));if(mode==='marcar')marcarVarios(ok);else setSelectedTeeth(xs=>ordenBoca(replace?ok:[...new Set([...xs,...ok])]));};
 const pickZona=(zona,replace=false)=>elegirZona(zonaEditor(value.dentition,zona,elegidos),replace);
 const elegirRango=(a,b)=>{setRangeA(a);setRangeB(b);if(a&&b)elegirZona(rangoEditor(value,Number(a),Number(b)));};
 // David (2026-10-18): «Borrar selección» es inmediato (se puede deshacer); en «Marcar» quita los dientes del trabajo activo.
 const borrarSeleccion=()=>{setRangeA('');setRangeB('');if(mode!=='marcar'){setSelectedTeeth([]);return;}if(!line||!line.teeth.length&&!line.connectors.length)return;const k=line.teeth.length;update(l=>{l.teeth=[];l.connectors=[];});setNotice(`Se quitaron ${k} dientes. Puede deshacerlo con «Deshacer acción del editor».`);};
 const quitarTodos=()=>setPendingDestructive({message:`Se quitarán ${line.teeth.length} dientes y ${line.connectors.length} conectores de esta línea.`,action:()=>update(l=>{l.teeth=[];l.connectors=[];})});
 // «Quitar puente» (decisión 6 de David, 2026-10-21): un puente o férula son dientes unidos por conectores; se borra la
 // línea entera con confirmación y deshacer. Una línea extra sale del trabajo; la principal queda vacía con su concepto.
 const quitarPuente=()=>setPendingDestructive({message:`Se quitará el puente: ${line.teeth.length} dientes y ${line.connectors.length} conectores.`,action:()=>{emit(quitarPuenteEditor(value,work.id,line.line_key));if(line.line_no>1)setLine('');}});
 const apply=(copy=false)=>{if(!line)return;const result=copy?copiarDienteEditor(value,{workId:work.id,lineKey:line.line_key,source:Number(copySource),destinations:selectedTeeth,meta}):aplicarSeleccionEditor(value,{workId:work.id,lineKey:line.line_key,teeth:selectedTeeth,role,meta});
  if(result.applied.length)emit(result.value);
  setNotice(avisoAplicacionEditor(meta?.display_name,result.applied.length,selectedTeeth.length,result.rejected));
  setSelectedTeeth([]);};
 const marcar=n=>{if(!line||peer(n))return;
  const own=line.teeth.find(t=>t.tooth===n);
  if(own){const conDatos=Object.keys(own).some(k=>!['tooth','role','mouth_order'].includes(k)&&own[k]!=null)||line.connectors.some(c=>c.tooth_a===n||c.tooth_b===n);
   const quitar=()=>emit(alternarDienteEditor(value,work.id,line.line_key,n,role));
   if(conDatos)setPendingDestructive({message:`Se quitará el diente ${n} de esta línea, junto con sus datos y conectores.`,action:quitar});else quitar();return;}
  const papel=role||(bridge?'':papelInferidoEditor(meta,state(n)));
  const result=aplicarSeleccionEditor(value,{workId:work.id,lineKey:line.line_key,teeth:[n],role:papel,meta});
  if(result.applied.length)emit(result.value);else setNotice(avisoAplicacionEditor(meta?.display_name,0,1,result.rejected));};
 const click=(n,event)=>{if(mode==='marcar')marcar(n);
  else if(mode==='seleccion'){if(event?.shiftKey)selectRange(n);else select(n);}
  else emit(estadoDienteEditor(value,n,mode));};
 const report=value?.dentition?validarCapturaOdontograma(value,metaMap,{tope_por_linea:maximoPorLinea,cantidades_sin_cambio:cantidadesSinCambio}):{errors:[],warnings:[]};
 const notices=avisosEditorCaptura(report,clinicalReport,clinicalReportCurrent);
 const stateProps=(tooth,fn)=>{const next=structuredClone(value);const s=next.tooth_states.find(s=>s.tooth===tooth);if(s){fn(s);emit(next);}};
 const opts=key=>technicalCatalog.filter(i=>i.catalog_key===key&&i.active!==false);
 const clinicalCatalogs={color:'colores'};
 const clinicalLabel=ETIQUETAS_CAMPOS_CLINICOS;
 const clinicalSet=(key,v)=>update(l=>{l.clinical_data={...l.clinical_data};if(v===undefined)delete l.clinical_data[key];else l.clinical_data[key]=v;});
 const bridge=['unidad_puente','papel_puente'].includes(meta?.charge_unit);
 const arco=value?.dentition!=='mixta',colorTrabajo=COLORES_TRABAJO_CAPTURA[Math.max(works.findIndex(w=>w.id===work?.id),0)%COLORES_TRABAJO_CAPTURA.length];
 const scopeTeeth=l=>l.teeth.map(t=>t.tooth);
 const clasps=work?.lines.flatMap(l=>l.teeth.filter(t=>t.role==='pilar_removible').map(t=>t.tooth))??[];
 const removable=meta?.category==='removible'?deducirRemovible(line.teeth.filter(t=>t.role==='diente_repuesto').map(t=>t.tooth),clasps,line.bilateral_design===true):null;
  const botonDiente=(n,i,fila,arch,desfase=0)=>{
    const selected=line?.teeth.some(t=>t.tooth===n),papel=selected?line.teeth.find(t=>t.tooth===n).role:null,faltan=selected?faltantesDienteEditor(meta,line,n):[],inOther=allTeeth.some(t=>t.tooth===n)&&!selected,dueno=inOther?works.findIndex(w=>w.lines.some(l=>l!==line&&l.teeth.some(t=>t.tooth===n))):-1,ajeno=dueno>=0?works[dueno].lines.flatMap(l=>l.teeth).find(t=>t.tooth===n):null,colorAjeno=dueno>=0?COLORES_TRABAJO_CAPTURA[dueno%COLORES_TRABAJO_CAPTURA.length]:null;
    return <button type="button" key={n} aria-label={`Diente ${n}, ${state(n)}${selected?', en línea activa':''}${faltan.map(f=>`, ${f}`).join('')}${inOther?(dueno>=0?`, en el trabajo ${dueno+1}`:', en otro trabajo o línea'):''}`} aria-pressed={selectedTeeth.includes(n)} disabled={peer(n)} className={`captura-diente ${selected?'seleccionado':''} ${papel?`papel-${papel}`:''} ${selectedTeeth.includes(n)?'pendiente':''}${colorAjeno?` otro-trabajo${['pontico','diente_repuesto'].includes(ajeno?.role)?' otro-pontico':''}`:''} estado-${state(n)}`} style={{...(arco?posicionBocaEditor(i,fila.length,arch,desfase):{}),...(selected?{borderColor:colorTrabajo,'--color-trabajo':colorTrabajo}:colorAjeno?{'--color-otro':colorAjeno}:{})}} onClick={e=>click(n,e)} onPointerDown={e=>{dragging.current=true;if(!e.shiftKey)selectionAnchor.current=n;}} onPointerEnter={e=>{if(dragging.current&&e.buttons===1&&mode==='seleccion')selectRange(n);}}><span>{n}</span><small>{state(n)==='normal'?'Normal':state(n)==='ausente'?'Ausente':'Implante'}</small>{selected&&!arco&&<span aria-hidden="true">{meta?.odontogram_symbol??'●'}</span>}{arco&&['pontico','diente_repuesto'].includes(papel)&&<span aria-hidden="true" className="captura-diente-insignia insignia-p">P</span>}{faltan.map(f=><small key={f} className="captura-diente-falta">{f[0].toUpperCase()+f.slice(1)}</small>)}</button>;
  };
 return <section data-capture-id="captura.odontograma-captura.pantalla-01" data-help-id="captura.odontograma" className="captura-odontograma" aria-label="Odontograma de captura">
  <div className="captura-odontograma-cabecera"><h2>Odontograma y líneas clínicas</h2><div className="captura-odontograma-historial"><button type="button" aria-label="Deshacer acción del editor" title="Deshacer" onClick={undo} disabled={disabled||!history.past.length}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg></button><button type="button" aria-label="Rehacer acción del editor" title="Rehacer" onClick={redo} disabled={disabled||!history.future.length}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/></svg></button></div></div><p className="captura-odontograma-intro">El estado describe la boca. Los conceptos y sus líneas determinan el trabajo; marcar Ausente o Implante no cobra.</p>
  {avisoUnilateralPendiente&&value?.works?.some(w=>w.lines.some(l=>metaMap.get(`${l.catalog_item_id}/${l.catalog_item_version}`)?.category==='removible'))&&<p data-capture-id="captura.odontograma-captura.estado-05" className="captura-odontograma-aviso captura-odontograma-aviso-fuerte" role="alert" style={{fontWeight:700,border:'2px solid currentColor',padding:'.6rem .8rem'}}>El laboratorio no ha llenado el ajuste «Avisar de la prótesis removible unilateral» (Configuración › Captura). Mientras no lo llene, no se avisará del riesgo de que el paciente trague o aspire una prótesis unilateral. Puede guardar y enviar la orden con normalidad.</p>}
  <fieldset disabled={disabled}>{notice&&<p data-capture-id="captura.odontograma-captura.estado-01" className="captura-odontograma-aviso" role="status" style={{whiteSpace:'pre-line'}}>{notice}</p>}
   <div className="captura-odontograma-rejilla"><div className="captura-odontograma-fila"><span className="captura-odontograma-rotulo" id={`${uid}-denticion`}>Dentición</span><div className="captura-seg" role="group" aria-labelledby={`${uid}-denticion`}>{DENTICIONES.map(([k,etiqueta])=><button type="button" key={k} aria-pressed={value?.dentition===k} onClick={()=>emit({...structuredClone(value),dentition:k})}>{etiqueta}</button>)}</div></div>
   {works.length>0&&<label className="captura-odontograma-trabajo">Trabajo activo<select data-capture-id="captura.odontograma-captura.campo-trabajo-activo" value={work?.id??''} onChange={e=>{setWork(e.target.value);setLine('');setRole('');setProposal(null);setSelectedTeeth([]);}}>{works.map((w,i)=><option key={w.id} value={w.id}>Trabajo {i+1}{w.selected_type?` · ${nombreTipoCaptura(w.selected_type)}`:''}</option>)}</select></label>}</div>
    {work?.lines.length>0&&<div className="captura-lineas" role="group" aria-label="Línea activa"><span>Línea activa:</span>{work.lines.map(l=><button type="button" key={l.line_key} className="captura-chip-linea" aria-pressed={line?.line_key===l.line_key} style={{'--color-trabajo':colorTrabajo}} onClick={()=>{setLine(l.line_key);setRole('');setProposal(null);setSelectedTeeth([]);}}>Línea {l.line_no} · {metaMap.get(`${l.catalog_item_id}/${l.catalog_item_version}`)?.display_name??'Concepto sin configurar'}</button>)}</div>}
   <div className="captura-odontograma-fila"><span className="captura-odontograma-rotulo">Acción al pulsar un diente</span><div className="captura-acciones"><div className="captura-seg" role="group" aria-label="Acción en el trabajo">{ACCIONES_TRABAJO.map(([k,etiqueta])=><button type="button" key={k} aria-pressed={mode===k} onClick={()=>setMode(k)}>{etiqueta}</button>)}</div><div className="captura-seg" role="group" aria-label="Estado de la boca">{ACCIONES_BOCA.map(([k,etiqueta])=><button type="button" key={k} aria-pressed={mode===k} onClick={()=>setMode(k)}>{etiqueta}</button>)}</div></div>
    {['marcar','seleccion'].includes(mode)&&<label className="captura-odontograma-papel">Papel al seleccionar<select data-capture-id="captura.odontograma-captura.campo-05" value={role} onChange={e=>setRole(e.target.value)}><option value="">{bridge?'Papel inicial según el estado del diente':mode==='marcar'?'Según el estado del diente, si el concepto admite uno solo':'Seleccione el papel'}</option>{meta?.roles?.map(r=><option key={r.role} value={r.role}>{names[r.role]}</option>)}</select></label>}
    <p data-capture-id="captura.odontograma-captura.mensaje-25" data-capture-kind="mensaje" className="captura-odontograma-guia">{mode==='marcar'?`Toque un diente para agregarlo o quitarlo de «${meta?.display_name??'el trabajo activo'}». En un puente, el diente ausente queda como póntico.`:GUIAS_ACCION[mode]}</p></div>
   <div className="captura-odontograma-boca">
   {arco?<div className="captura-boca-lienzo" style={{height:arcadasVista.length===2?'560px':'300px'}}><div className="captura-boca-linea-media" aria-hidden="true"/>{arcadasVista.includes('superior')&&<h3 className="captura-boca-rotulo arriba">Arcada superior</h3>}<span className="captura-boca-lado" style={{left:0,top:arcadasVista.length===2?'262px':'130px'}} aria-hidden="true">Derecha</span><span className="captura-boca-lado" style={{right:0,top:arcadasVista.length===2?'262px':'130px'}} aria-hidden="true">Izquierda</span>{arcadasVista.map(arch=><div className="captura-dientes captura-dientes-boca" key={arch} role="group" aria-label={`Dientes de arcada ${arch}`}>{ordenBoca(ns.filter(n=>arcadaFDI(n)===arch)).map((n,i,fila)=>botonDiente(n,i,fila,arch,arcadasVista.length===1&&arch==='inferior'?250:0))}</div>)}{arcadasVista.includes('inferior')&&<h3 className="captura-boca-rotulo abajo">Arcada inferior</h3>}</div>
    :arcadasVista.map((arch,ia)=><div className="captura-arcada" key={arch}>{ia===1&&<div className="captura-lados" aria-hidden="true"><span>Derecha</span><span>Izquierda</span></div>}<h3 className="captura-boca-rotulo">Arcada {arch}</h3><div className="captura-dientes" role="group" aria-label={`Dientes de arcada ${arch}`}>{ordenBoca(ns.filter(n=>arcadaFDI(n)===arch)).map((n,i,fila)=>botonDiente(n,i,fila,arch))}</div></div>)}
   {!ns.length&&<p data-capture-id="captura.odontograma-captura.mensaje-sin-denticion" data-capture-kind="mensaje" className="captura-boca-vacia">Elija la dentición para ver los dientes.</p>}
    <ul className="captura-odontograma-leyenda" aria-label="Leyenda del odontograma"><li><span className="muestra muestra-linea" style={{'--color-trabajo':colorTrabajo}}/>En la línea activa</li><li><span className="muestra muestra-otro"/>Otro trabajo</li><li><span className="muestra muestra-pendiente"/>Por aplicar</li><li><span className="muestra muestra-pontico">P</span>Póntico</li><li><span className="muestra muestra-ausente"/>Ausente</li><li><span className="muestra muestra-implante">I</span>Implante</li><li><span className="muestra muestra-falta"/>Falta un dato</li></ul></div>
   {!works.length&&<p data-capture-id="captura.odontograma-captura.mensaje-03" data-capture-kind="mensaje">Agregue un trabajo y su concepto para capturar sus líneas.</p>}
   {value?.dentition==='mixta'&&<p data-capture-id="captura.odontograma-captura.mensaje-04" data-capture-kind="mensaje">En cada posición elija el número temporal o el permanente. Si una posición ya está usada, quite explícitamente sus referencias antes de elegir el otro número.</p>}
   {works.length>0&&ns.length>0&&['seleccion','marcar'].includes(mode)&&<div className="captura-odontograma-aplicar" role="group" aria-label="Seleccionar varios dientes a la vez"><h3>Seleccionar varios dientes a la vez</h3>
    <div className="captura-zona-fila" role="group" aria-label="Seleccionar dientes por zona"><span className="captura-zona-titulo">Zona:</span>{cuadrantesDenticion(value.dentition).filter(q=>ns.some(n=>Math.floor(n/10)===q)).map(q=><button type="button" className="captura-zona-boton" key={q} onClick={()=>pickZona({tipo:'cuadrante',cuadrante:q})}>Cuadrante {q}</button>)}{arcadasVista.map(arch=><button type="button" className="captura-zona-boton" key={arch} onClick={()=>pickZona({tipo:'arcada',arcada:arch})}>Arcada {arch}</button>)}<button type="button" className="captura-zona-boton" onClick={()=>pickZona({tipo:'todos'},true)}>Todos</button></div>
    <div className="captura-zona-fila"><label>Desde<select data-capture-id="captura.odontograma-captura.campo-07" value={rangeA} onChange={e=>elegirRango(e.target.value,rangeB)}><option value="">Diente</option>{ns.map(n=><option key={n} value={n}>{n}</option>)}</select></label><label>Hasta<select data-capture-id="captura.odontograma-captura.campo-08" value={rangeB} onChange={e=>elegirRango(rangeA,e.target.value)}><option value="">Diente</option>{ns.map(n=><option key={n} value={n}>{n}</option>)}</select></label><button type="button" className="captura-zona-boton" disabled={!rangeA||!rangeB} onClick={()=>elegirRango(rangeA,rangeB)}>Seleccionar rango</button></div>
    <div className="captura-zona-fila"><label>Copiar desde diente<select data-capture-id="captura.odontograma-captura.campo-06" value={copySource} onChange={e=>setCopySource(e.target.value)}><option value="">Seleccione origen</option>{line?.teeth.map(t=><option key={t.tooth} value={t.tooth}>{t.tooth}</option>)}</select></label><button type="button" disabled={!copySource||!selectedTeeth.length} onClick={()=>apply(true)}>Copiar a la selección</button></div>
    <p data-capture-id="captura.odontograma-captura.mensaje-02" data-capture-kind="mensaje">Seleccionados: {selectedTeeth.length?ordenBoca(selectedTeeth).join(', '):'ninguno'}</p><p data-capture-id="captura.odontograma-captura.mensaje-01" data-capture-kind="mensaje">Seleccione dientes con clic, Shift + clic o arrastre. Concepto activo: {meta?.display_name??'ninguno'}. Configure el material y la modalidad de la línea antes de aplicar.</p>
    <div className="captura-zona-fila captura-zona-acciones"><button type="button" disabled={!selectedTeeth.length||!line||!role&&!bridge} onClick={()=>apply()}>Aplicar a la selección</button><button type="button" className="captura-zona-boton captura-zona-borrar" disabled={!line||mode==='marcar'&&!line.teeth.length&&!line.connectors.length} onClick={borrarSeleccion}>Borrar selección</button>
     {line&&(line.teeth.length>0||line.connectors.length>0)&&<button type="button" className="captura-zona-boton captura-zona-borrar" onClick={quitarTodos}>Quitar todos los dientes</button>}
     {line&&(bridge||line.connectors.length>0)&&(line.teeth.length>0||line.connectors.length>0)&&<button type="button" data-capture-id="captura.odontograma-captura.boton-quitar-puente" className="captura-zona-boton captura-zona-borrar" onClick={quitarPuente}>Quitar puente</button>}</div>
   </div>}
   {line&&<div className="captura-linea-datos" role="group" aria-label="Datos de la línea activa">
    <h3 className="captura-linea-datos-titulo">Datos de la línea activa</h3>
    <div className="captura-odontograma-controles">
     {meta?.material_mode==='pide_material'?<label>Material de esta línea<select data-capture-id="captura.odontograma-captura.campo-10" value={line.material_item_id?`${line.material_item_id}/${line.material_item_version}`:''} onChange={e=>update(l=>{if(!e.target.value){delete l.material_item_id;delete l.material_item_version;}else{const [id,v]=e.target.value.split('/');l.material_item_id=id;l.material_item_version=v;}})}><option value="">Seleccione material</option>{[...metaMap].filter(([,m])=>m.category===meta.category&&m.concept_class==='material'&&m.enabled!==false).map(([key,m])=><option key={key} value={key}>{m.display_name}</option>)}</select></label>:<p data-capture-id="captura.odontograma-captura.mensaje-05" data-capture-kind="mensaje">{meta?.material_mode==='incluye_material'?'Material incluido por el concepto.':'Este concepto no pide material separado.'}</p>}
     {meta?.restoration_kind==='ambas'?<label>Modalidad<select data-capture-id="captura.odontograma-captura.campo-11" value={line.restoration_kind??''} onChange={e=>update(l=>{l.restoration_kind=e.target.value||null;})}><option value="">Seleccione modalidad</option><option value="definitiva">Definitiva</option><option value="provisional">Provisional</option></select></label>:<p data-capture-id="captura.odontograma-captura.mensaje-06" data-capture-kind="mensaje">Modalidad del concepto: {types[meta?.restoration_kind]??'Sin especificar'}</p>}
     {arcadaManualEditor(meta)&&<label>Arcada de la línea<select data-capture-id="captura.odontograma-captura.campo-12" value={line.arch??''} onChange={e=>update(l=>{l.arch=e.target.value||null;})}><option value="">Sin especificar</option><option value="superior">Superior</option><option value="inferior">Inferior</option>{meta?.charge_unit==='arcada'&&meta?.category!=='removible'&&<option value="ambas">Ambas, según el concepto</option>}</select></label>}
    </div>
    {['aparato','cantidad'].includes(meta?.charge_unit)&&<label>Cantidad de esta línea<input data-capture-id="captura.odontograma-captura.campo-13" inputMode="numeric" value={line.quantity??''} aria-invalid={maximoPorLinea!=null&&!cantidadesSinCambio.has(claveCantidadLineaCaptura(work,line))&&/^[1-9][0-9]*$/.test(line.quantity??'')&&BigInt(line.quantity)>BigInt(maximoPorLinea)} onChange={e=>update(l=>{l.quantity=e.target.value||null;})}/><small data-capture-id="captura.odontograma-captura.mensaje-07" data-capture-kind="mensaje">Entero mayor que cero. La cantidad de producción se registra por separado.{maximoPorLinea!=null?` La cantidad máxima es ${maximoPorLinea}.`:''}</small></label>}
    {meta?.category==='implante'&&(meta.retention?<p data-capture-id="captura.odontograma-captura.mensaje-12" data-capture-kind="mensaje">Retención del concepto: {meta.retention}</p>:<label>Retención de esta línea<select data-capture-id="captura.odontograma-captura.campo-18" value={line.retention??''} onChange={e=>update(l=>{l.retention=e.target.value||null;})}><option value="">Sin especificar</option><option value="atornillada_directa">Atornillada directa</option><option value="sobre_pilar_personalizado">Sobre pilar personalizado</option><option value="sobre_pilar_prefabricado">Sobre pilar prefabricado</option><option value="cementada">Cementada</option><option value="cemento_atornillada">Cemento-atornillada</option></select></label>)}
    {meta?.clinical_fields?.map(key=>{const v=line.clinical_data?.[key],label=clinicalLabel[key];
     if(esCampoFormatoImplante(key))return <CampoFormatoImplante key={key} campo={key} valor={v} onChange={val=>clinicalSet(key,val)}/>;
     if(key==='grosor')return <label key={key}>{label}<input data-capture-id="captura.odontograma-captura.campo-20" inputMode="decimal" value={v??''} onChange={e=>clinicalSet(key,e.target.value||undefined)}/><small data-capture-id="captura.odontograma-captura.mensaje-13" data-capture-kind="mensaje">Opcional; no se inventa un grosor.</small></label>;
     if(key==='espacio_interoclusal')return <label key={key}>{label}<textarea data-capture-id="captura.odontograma-captura.campo-21" value={v??''} onChange={e=>clinicalSet(key,e.target.value)}/><small data-capture-id="captura.odontograma-captura.mensaje-14" data-capture-kind="mensaje">{longitudTexto(v)} / 10,000</small></label>;
     const technical=clinicalCatalogs[key];return <div key={key}><label>{label}<select data-capture-id="captura.odontograma-captura.campo-22" value={v?.code??''} onChange={e=>clinicalSet(key,e.target.value?{catalog_key:technical,code:e.target.value,...(e.target.value==='otro'?{other:''}:{})}:undefined)}><option value="">Sin especificar</option>{opts(technical).map(v=><option key={v.code} value={v.code}>{v.label}</option>)}<option value="otro">Otro</option></select></label>{v?.code==='otro'&&<label>Otro {label.toLowerCase()}<input data-capture-id="captura.odontograma-captura.campo-23" value={v.other??''} onChange={e=>clinicalSet(key,{...v,other:e.target.value})}/><small data-capture-id="captura.odontograma-captura.mensaje-15" data-capture-kind="mensaje">{longitudTexto(v.other)} / 100</small></label>}</div>;
    })}
    {bridge&&<div><p data-capture-id="captura.odontograma-captura.mensaje-16" data-capture-kind="mensaje">Orden de boca: {ordenBoca(scopeTeeth(line)).join('–')||'Sin dientes'}. Los conectores se confirman antes de guardarlos.</p>{line.teeth.length>0&&<svg className="captura-puente" role="img" aria-label={`Puente con dientes ${ordenBoca(scopeTeeth(line)).join(', ')} y conectores ${line.connectors.map(c=>`${c.tooth_a} a ${c.tooth_b}`).join(', ')||'ninguno'}`} viewBox={`0 0 ${Math.max(ordenBoca(scopeTeeth(line)).length*72,72)} 70`}><g stroke={meta?.odontogram_color??'#1d4ed8'} strokeWidth="5">{line.connectors.map(c=>{const ordered=ordenBoca(scopeTeeth(line)),a=ordered.indexOf(c.tooth_a),b=ordered.indexOf(c.tooth_b);return a<0||b<0?null:<line key={`${c.tooth_a}-${c.tooth_b}`} x1={a*72+36} y1="30" x2={b*72+36} y2="30"/>;})}</g>{ordenBoca(scopeTeeth(line)).map((n,i)=><g key={n}><circle cx={i*72+36} cy="30" r="20" fill={meta?.odontogram_color??'#1d4ed8'}/><text x={i*72+36} y="35" fill="white" textAnchor="middle">{n}</text></g>)}</svg>}<button type="button" onClick={()=>setProposal(proponerConectoresEditor(line))}>Proponer conectores entre vecinos</button>{proposal&&<p data-capture-id="captura.odontograma-captura.mensaje-17" data-capture-kind="mensaje">Propuesta: {proposal.map(p=>`${p.tooth_a}–${p.tooth_b}`).join(', ')||'Sin pares'} <button type="button" onClick={()=>update(l=>{l.connectors=proposal;})}>Confirmar conectores propuestos</button></p>}
     {proponerConectoresEditor(line).map(p=>{const has=line.connectors.some(c=>c.tooth_a===p.tooth_a&&c.tooth_b===p.tooth_b);return <label data-capture-instance={`${p.tooth_a}-${p.tooth_b}`} key={`${p.tooth_a}-${p.tooth_b}`}><input data-capture-id="captura.odontograma-captura.campo-24" type="checkbox" checked={has} onChange={e=>update(l=>{l.connectors=l.connectors.filter(c=>c.tooth_a!==p.tooth_a||c.tooth_b!==p.tooth_b);if(e.target.checked)l.connectors.push(p);})}/>Conector {p.tooth_a}–{p.tooth_b}</label>;})}</div>}
    {meta?.category==='removible'&&(conectoresMayores.length>0||line.major_connector_id!=null)&&<label>Conector mayor<select data-capture-id="captura.odontograma-captura.campo-36" value={line.major_connector_id??''} onChange={e=>update(l=>{l.major_connector_id=e.target.value||null;})}><option value="">Sin especificar</option>{(()=>{const lista=conectoresMayores.filter(k=>k.active!==false);const elegido=conectoresMayores.find(k=>k.id===line.major_connector_id);return (elegido&&!lista.includes(elegido)?[...lista,elegido]:lista).map(k=><option key={k.id} value={k.id}>{k.name} ({k.arch})</option>);})()}</select></label>}
    {removable&&<div><label><input data-capture-id="captura.odontograma-captura.campo-25" type="checkbox" checked={line.bilateral_design===true} onChange={e=>update(l=>{l.bilateral_design=e.target.checked;})}/>Diseño bilateral</label><p data-capture-id="captura.odontograma-captura.mensaje-18" data-capture-kind="mensaje">Deducido de dientes repuestos, ganchos y diseño bilateral: {removable.arch??'Arcadas mezcladas'} · {removable.extension} · {removable.pieces} {removable.pieces===1?'pieza repuesta':'piezas repuestas'} · {new Set(clasps).size} {new Set(clasps).size===1?'gancho':'ganchos'}. Los ganchos no suman piezas.</p></div>}
    <h3 className="captura-linea-dientes-titulo">Dientes de la línea activa ({line.teeth.length})</h3>{!line.teeth.length&&<p className="captura-linea-sin-dientes">Sin dientes</p>}
    <ul className="captura-linea-dientes" style={{'--color-trabajo':colorTrabajo}}>{ordenBoca(scopeTeeth(line)).map(n=>{const t=line.teeth.find(t=>t.tooth===n);const faltan=faltantesDienteEditor(meta,line,n);return <li data-capture-instance={n} key={n}><details className="captura-diente-detalle"><summary><h4>Diente {n}</h4><span className="captura-diente-resumen">{names[t.role]??'Sin papel'}</span>{faltan.map(f=><span key={f} className="captura-diente-falta">{f}</span>)}</summary><div className="captura-diente-campos">
     <label>Papel del diente {n}<select data-capture-id="captura.odontograma-captura.campo-26" value={t.role??''} onChange={e=>toothChange(n,x=>{x.role=e.target.value||null;if(x.role!=='diente_repuesto'){delete x.replacement_material_item_id;delete x.replacement_material_item_version;}})}><option value="">{'Seleccione papel'}</option>{meta?.roles?.map(r=><option key={r.role} value={r.role}>{names[r.role]}</option>)}</select></label>
     {(t.role==='diente_repuesto'&&meta?.category==='removible'||t.replacement_material_item_id)&&<label>Material de reposición del diente {n}<select data-capture-id="captura.odontograma-captura.campo-27" value={t.replacement_material_item_id?`${t.replacement_material_item_id}/${t.replacement_material_item_version}`:''} onChange={e=>toothChange(n,x=>{if(!e.target.value){delete x.replacement_material_item_id;delete x.replacement_material_item_version;}else{const[id,version]=e.target.value.split('/');x.replacement_material_item_id=id;x.replacement_material_item_version=version;}})}><option value="">Sin especificar</option>{t.replacement_material_item_id&&(!metaMap.get(`${t.replacement_material_item_id}/${t.replacement_material_item_version}`)||metaMap.get(`${t.replacement_material_item_id}/${t.replacement_material_item_version}`).historical)&&<option value={`${t.replacement_material_item_id}/${t.replacement_material_item_version}`}>{metaMap.get(`${t.replacement_material_item_id}/${t.replacement_material_item_version}`)?.display_name??'Material guardado'} · versión {t.replacement_material_item_version}</option>}{[...metaMap].filter(([,m])=>m.category==='removible'&&m.concept_class==='material'&&['incluido','pieza'].includes(m.charge_unit)&&m.enabled!==false&&!m.historical).map(([key,m])=><option key={key} value={key}>{m.display_name}</option>)}</select></label>}
     {(t.role==='pontico'||t.pontic_type!=null)&&<label>Tipo de póntico del diente {n}<select data-capture-id="captura.odontograma-captura.campo-28" value={t.pontic_type??''} onChange={e=>toothChange(n,x=>{x.pontic_type=e.target.value||null;})}><option value="">Sin especificar</option>{['anatomico','reducido','prensado'].map(v=><option key={v} value={v}>{v}</option>)}</select></label>}
     {(t.role==='pilar_puente'||t.abutment_type!=null)&&<label>Tipo de pilar del diente {n}<select data-capture-id="captura.odontograma-captura.campo-29" value={t.abutment_type??''} onChange={e=>toothChange(n,x=>{x.abutment_type=e.target.value||null;})}><option value="">Sin especificar</option><option value="corona_completa">Corona completa</option><option value="cofia">Cofia</option></select></label>}
     <label>Marca del diente {n}<select data-capture-id="captura.odontograma-captura.campo-30" value={t.tooth_mark??''} onChange={e=>toothChange(n,x=>{x.tooth_mark=e.target.value||null;})}><option value="">Ninguna</option><option value="se_extraera">Se extraerá</option><option value="erupcion_o_brackets">Erupción o brackets</option><option value="reservorio">Reservorio</option><option value="otro">Otro</option></select></label>
     <label>Motivo o texto del diente {n}<textarea data-capture-id="captura.odontograma-captura.campo-31" value={t.mark_text??''} aria-describedby={`marca-${line.line_key}-${n}`} onChange={e=>toothChange(n,x=>{x.mark_text=e.target.value||null;})}/><small data-capture-id="captura.odontograma-captura.mensaje-19" data-capture-kind="mensaje" id={`marca-${line.line_key}-${n}`}>{longitudTexto(t.mark_text)} / 500</small></label>
     <label>Color del diente {n}<select data-capture-id="captura.odontograma-captura.campo-32" value={t.shade_other!=null?'otro':t.shade_code??''} onChange={e=>toothChange(n,x=>{delete x.shade_code;delete x.shade_catalog;delete x.shade_other;if(e.target.value==='otro')x.shade_other='';else if(e.target.value){x.shade_catalog='colores';x.shade_code=e.target.value;}})}><option value="">Sin especificar</option>{opts('colores').map(v=><option key={v.code} value={v.code}>{v.label}</option>)}<option value="otro">Otro</option></select></label>
     {t.shade_other!=null&&<label>Otro color del diente {n}<input data-capture-id="captura.odontograma-captura.campo-33" value={t.shade_other} onChange={e=>toothChange(n,x=>{x.shade_other=e.target.value;})}/><small data-capture-id="captura.odontograma-captura.mensaje-20" data-capture-kind="mensaje">{longitudTexto(t.shade_other)} / 100</small></label>}
     <button type="button" onClick={()=>setPendingDestructive({message:`Se quitará el diente ${n} de esta línea, junto con sus datos y conectores.`,action:()=>emit(alternarDienteEditor(value,work.id,line.line_key,n,role))})}>Quitar diente {n} de esta línea</button>
    </div></details></li>;})}</ul>
   </div>}
   {states.filter(s=>s.state==='implante').map(s=><div data-capture-instance={s.tooth} key={s.tooth} className="captura-implante"><h4>Datos compartidos del implante {s.tooth}</h4><label>Sistema del implante {s.tooth}<select data-capture-id="captura.odontograma-captura.campo-34" value={s.implant_system_code??''} onChange={e=>stateProps(s.tooth,x=>{x.implant_system_catalog=e.target.value?'implante_sistemas':null;x.implant_system_code=e.target.value||null;// Conservar la conexión hasta que el usuario elija otra o la quite.
})}><option value="">Sin especificar</option>{opts('implante_sistemas').map(i=><option key={i.code} value={i.code}>{i.label}</option>)}</select></label>{puedeAgregarImplante&&<AltaImplanteCaptura catalogo="implante_sistemas" disabled={disabled} onAdded={item=>{onImplanteAgregado?.(item);stateProps(s.tooth,x=>{x.implant_system_catalog='implante_sistemas';x.implant_system_code=item.code;x.implant_connection_catalog=null;x.implant_connection_code=null;});}}/>}<label>Conexión del implante {s.tooth}<select data-capture-id="captura.odontograma-captura.campo-35" value={s.implant_connection_code??''} onChange={e=>stateProps(s.tooth,x=>{x.implant_connection_catalog=e.target.value?'implante_conexiones':null;x.implant_connection_code=e.target.value||null;})}><option value="">Sin especificar</option>{opts('implante_conexiones').filter(i=>i.attributes?.sistema===s.implant_system_code).map(i=><option key={i.code} value={i.code}>{i.label}</option>)}</select></label>{puedeAgregarImplante&&<AltaImplanteCaptura catalogo="implante_conexiones" sistema={s.implant_system_code} disabled={disabled} onAdded={item=>{onImplanteAgregado?.(item);stateProps(s.tooth,x=>{x.implant_connection_catalog='implante_conexiones';x.implant_connection_code=item.code;});}}/>}</div>)}
   {pendingDestructive&&<div role="alertdialog" aria-label="Confirmar cambio del odontograma"><p data-capture-id="captura.odontograma-captura.mensaje-21" data-capture-kind="mensaje">{pendingDestructive.message} Puede deshacer la acción mientras no guarde la orden.</p><button type="button" onClick={()=>{pendingDestructive.action();setPendingDestructive(null);}}>Confirmar y continuar</button><button type="button" onClick={()=>setPendingDestructive(null)}>Conservar datos</button></div>}
  </fieldset>
  {report.errors.length>0&&<div data-capture-id="captura.odontograma-captura.error-02" role="alert"><p data-capture-id="captura.odontograma-captura.mensaje-22" data-capture-kind="mensaje">Revise el odontograma antes de guardar:</p><ul>{report.errors.map((e,i)=><li key={i}>{e.mensaje}</li>)}</ul></div>}
  {notices.warnings.length>0&&<div data-capture-id="captura.odontograma-captura.estado-02" role="status" aria-label="Avisos clínicos"><ul>{notices.warnings.map((w,i)=><li key={i}>{w.mensaje}</li>)}</ul></div>}
  {notices.suggestions.length>0&&<div data-capture-id="captura.odontograma-captura.estado-03" role="status" aria-label="Sugerencias clínicas"><p data-capture-id="captura.odontograma-captura.mensaje-23" data-capture-kind="mensaje">Estas sugerencias no cambian la captura. Puede ajustar el trabajo o ignorarlas.</p><ul>{notices.suggestions.map((w,i)=><li key={i}>{w.mensaje}</li>)}</ul></div>}
 </section>;
}
