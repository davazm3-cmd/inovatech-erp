import {ETIQUETAS_CAMPOS_CLINICOS} from '../../../../../shared/captura-etiquetas-clinicas.mjs';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {avisosEditorCaptura} from '../../../../../shared/captura-reporte-clinico.mjs';
import {useEffect,useRef,useState} from 'react';
import {api,describeError} from '@/lib/api';
import {arcadaFDI,dientesDenticion,ordenBoca,posicionFDI,seleccionarRango,deducirRemovible,validarCapturaOdontograma,claveCantidadLineaCaptura} from '../../../../../shared/captura-odontograma.mjs';
import {arcadasVisiblesGuarda,sugerenciaArcadaGuarda} from './guardaArcadaCaptura.mjs';
import './odontograma-captura.css';

const names={unidad:'Unidad',pilar_puente:'Pilar de puente',pontico:'Póntico',diente_repuesto:'Diente repuesto',pilar_removible:'Pilar de removible',anclaje_componente:'Anclaje o componente',sitio_planeado:'Sitio planeado'};
const types={definitiva:'Definitiva',provisional:'Provisional',no_aplica:'No aplica'};
const catalogKey=i=>`${i.id??i.item_id??i.catalog_item_id}/${i.version??i.current_version??i.revision??i.catalog_item_version}`;
export function catalogoEditor(items){return new Map((items??[]).map(i=>{const d=i.definition??i;return [catalogKey({...i,...d}),{...d,id:i.id??d.item_id??d.catalog_item_id,category:i.category??d.category,roles:i.roles??d.roles??[],cells:i.cells??d.cells??[]}];}));}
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
  const rule=meta.roles?.find(r=>r.role===initialRole),excepcion=meta.category==='guardas'&&!initialRole;
  let reason=null;
  if(!dientesDenticion(value.dentition).includes(tooth))reason='No pertenece a la dentición de la orden.';
  else if(value.works.some(w=>w.lines.some(l=>l.teeth.some(t=>t.tooth!==tooth&&posicionFDI(t.tooth)===posicionFDI(tooth)))))reason='La posición ya usa otro número dental.';
  else if(line.teeth.some(t=>t.tooth===tooth))reason='Ya está en esta línea.';
  else if(!initialRole&&!excepcion)reason='Falta concepto o papel del diente.';
  else if(!rule&&!excepcion)reason='El concepto no admite ese papel.';
  else if(!excepcion&&!rule[`admits_${state}`])reason=state==='ausente'?'El diente está ausente.':state==='implante'?'El concepto no admite implante.':'El concepto no admite este estado.';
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
// David (2026-10-18): la arcada solo se elige en conceptos que la usan (removibles, guardas, ortodoncia o cobro por
// arcada). En los demás se deduce de los dientes marcados: una sola arcada la fija; dientes en las dos la dejan sin especificar.
export function arcadaManualEditor(meta){return Boolean(meta)&&(['removible','guardas','ortodoncia'].includes(meta.category)||meta.charge_unit==='arcada'||Boolean(meta.double_arch));}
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
export const COLORES_TRABAJO_CAPTURA=['#2563eb','#c2410c','#7c3aed','#0f766e','#be185d','#4d7c0f'];
// Posición del diente sobre la arcada (porcentajes del contenedor): reparto a igual distancia sobre media elipse.
export function posicionArcadaEditor(i,total,arch){
 const ancho=3.2,rx=0.44*ancho,ry=0.72,t0=Math.PI*0.06,t1=Math.PI*0.94,pasos=240,pts=[];let largo=0;
 for(let k=0;k<=pasos;k++){const t=t1-(t1-t0)*k/pasos,p={x:Math.cos(t),y:Math.sin(t)};if(pts.length){const q=pts.at(-1);largo+=Math.hypot((p.x-q.x)*rx,(p.y-q.y)*ry);}pts.push({...p,l:largo});}
 const objetivo=total>1?largo*i/(total-1):largo/2,p=pts.find(q=>q.l>=objetivo-1e-9)??pts.at(-1);
 const x=50+44*p.x,y=arch==='superior'?86-72*p.y:14+72*p.y;
 return {left:`${x.toFixed(2)}%`,top:`${y.toFixed(2)}%`};
}

// Componente controlado: el padre resuelve autoridad/catálogo y guarda. Ninguna petición ni autoenvío.
export default function OdontogramaCaptura({value,catalog=[],technicalCatalog=[],onChange,disabled=false,clinicalReport=null,clinicalReportCurrent=false,contextId=null,customerId=null,maximoPorLinea=null,cantidadesSinCambio=new Set(),activeWorkId=null,onActiveWorkChange=null}){
 const [ownWork,setOwnWork]=useState(''),[selectedLine,setLine]=useState(''),[mode,setMode]=useState('marcar'),[role,setRole]=useState(''),[rangeA,setRangeA]=useState(''),[rangeB,setRangeB]=useState(''),[proposal,setProposal]=useState(null),[history,setHistory]=useState({past:[],future:[]}),[notice,setNotice]=useState('');
 const [selectedTeeth,setSelectedTeeth]=useState([]),[copySource,setCopySource]=useState(''),[pendingDestructive,setPendingDestructive]=useState(null);
 const selectionAnchor=useRef(null),dragging=useRef(false);
 const selectedWork=activeWorkId??ownWork,setWork=id=>{setOwnWork(id);onActiveWorkChange?.(id);};
 const [targetKind,setTargetKind]=useState(''),[lookupId,setLookupId]=useState(''),[targetSource,setTargetSource]=useState(null),[targetError,setTargetError]=useState(''),[targetBusy,setTargetBusy]=useState(false);
 const targetLookupSeq=useRef(0),targetSelectionRef=useRef(null);
 useEffect(()=>{const stop=()=>{dragging.current=false;};window.addEventListener('pointerup',stop);window.addEventListener('pointercancel',stop);return()=>{window.removeEventListener('pointerup',stop);window.removeEventListener('pointercancel',stop);};},[]);
 const metaMap=catalogoEditor(catalog),works=value?.works??[],work=works.find(w=>w.id===selectedWork)??works[0],line=work?.lines.find(l=>l.line_key===selectedLine)??work?.lines[0];
 const meta=line?metaMap.get(`${line.catalog_item_id}/${line.catalog_item_version}`):null;
 const targetSelectionKey=`${contextId??''}/${customerId??''}/${work?.id??''}/${line?.line_key??''}`;
 useEffect(()=>{if(targetSelectionRef.current===targetSelectionKey)return;targetSelectionRef.current=targetSelectionKey;targetLookupSeq.current++;setTargetKind(line?.target_description!=null?'external':line?.target_order_id?'internal':'');setLookupId(line?.target_order_id??'');setTargetSource(null);setTargetError('');setTargetBusy(false);},[targetSelectionKey,line?.target_description,line?.target_order_id]);
 const esGuarda=meta?.category==='guardas',arcadasVista=esGuarda?arcadasVisiblesGuarda(line?.arch,line?.teeth):['superior','inferior'];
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
   const r=aplicarSeleccionEditor(next,{workId:work.id,lineKey:line.line_key,teeth:[n],role:role||(bridge||meta?.category==='guardas'?'':papelInferidoEditor(meta,state(n))),meta});
   if(r.applied.length){next=r.value;applied.push(...r.applied);}rejected.push(...r.rejected);}
  if(applied.length)emit(next);setNotice(avisoAplicacionEditor(meta?.display_name,applied.length,applied.length+rejected.length,rejected));};
 const elegirZona=(teeth,replace=false)=>{const ok=teeth.filter(n=>ns.includes(n)&&!peer(n));if(mode==='marcar')marcarVarios(ok);else setSelectedTeeth(xs=>ordenBoca(replace?ok:[...new Set([...xs,...ok])]));};
 const pickZona=(zona,replace=false)=>elegirZona(zonaEditor(value.dentition,zona,elegidos),replace);
 const elegirRango=(a,b)=>{setRangeA(a);setRangeB(b);if(a&&b)elegirZona(rangoEditor(value,Number(a),Number(b)));};
 // David (2026-10-18): «Borrar selección» es inmediato (se puede deshacer); en «Marcar» quita los dientes del trabajo activo.
 const borrarSeleccion=()=>{setRangeA('');setRangeB('');if(mode!=='marcar'){setSelectedTeeth([]);return;}if(!line||!line.teeth.length&&!line.connectors.length)return;const k=line.teeth.length;update(l=>{l.teeth=[];l.connectors=[];});setNotice(`Se quitaron ${k} dientes. Puede deshacerlo con «Deshacer acción del editor».`);};
 const quitarTodos=()=>setPendingDestructive({message:`Se quitarán ${line.teeth.length} dientes y ${line.connectors.length} conectores de esta línea.`,action:()=>update(l=>{l.teeth=[];l.connectors=[];})});
 const apply=(copy=false)=>{if(!line)return;const result=copy?copiarDienteEditor(value,{workId:work.id,lineKey:line.line_key,source:Number(copySource),destinations:selectedTeeth,meta}):aplicarSeleccionEditor(value,{workId:work.id,lineKey:line.line_key,teeth:selectedTeeth,role,meta});
  if(result.applied.length)emit(result.value);
  setNotice(avisoAplicacionEditor(meta?.display_name,result.applied.length,selectedTeeth.length,result.rejected));
  setSelectedTeeth([]);};
 const marcar=n=>{if(!line||peer(n))return;
  const own=line.teeth.find(t=>t.tooth===n);
  if(own){const conDatos=Object.keys(own).some(k=>!['tooth','role','mouth_order'].includes(k)&&own[k]!=null)||line.connectors.some(c=>c.tooth_a===n||c.tooth_b===n);
   const quitar=()=>emit(alternarDienteEditor(value,work.id,line.line_key,n,role));
   if(conDatos)setPendingDestructive({message:`Se quitará el diente ${n} de esta línea, junto con sus datos y conectores.`,action:quitar});else quitar();return;}
  const papel=role||(bridge||meta?.category==='guardas'?'':papelInferidoEditor(meta,state(n)));
  const result=aplicarSeleccionEditor(value,{workId:work.id,lineKey:line.line_key,teeth:[n],role:papel,meta});
  if(result.applied.length)emit(result.value);else setNotice(avisoAplicacionEditor(meta?.display_name,0,1,result.rejected));};
 const click=(n,event)=>{if(mode==='marcar')marcar(n);
  else if(mode==='seleccion'){if(event?.shiftKey)selectRange(n);else select(n);}
  else emit(estadoDienteEditor(value,n,mode));};
 const report=value?.dentition?validarCapturaOdontograma(value,metaMap,{tope_por_linea:maximoPorLinea,cantidades_sin_cambio:cantidadesSinCambio}):{errors:[],warnings:[]};
 const notices=avisosEditorCaptura(report,clinicalReport,clinicalReportCurrent);
 const sugerenciaArcada=esGuarda&&line?sugerenciaArcadaGuarda({arch:line.arch,teeth:line.teeth}):null;
 const stateProps=(tooth,fn)=>{const next=structuredClone(value);const s=next.tooth_states.find(s=>s.tooth===tooth);if(s){fn(s);emit(next);}};
 const opts=key=>technicalCatalog.filter(i=>i.catalog_key===key&&i.active!==false);
 const clinicalCatalogs={esquema_oclusal:'guarda_esquemas',borde:'guarda_bordes',ganchos:'guarda_ganchos',color:'colores',nivel_proteccion:'guarda_niveles'};
 const clinicalLabel=ETIQUETAS_CAMPOS_CLINICOS;
 const clinicalSet=(key,v)=>update(l=>{l.clinical_data={...l.clinical_data};if(v===undefined)delete l.clinical_data[key];else l.clinical_data[key]=v;});
 const bridge=['unidad_puente','papel_puente'].includes(meta?.charge_unit);
 const arco=value?.dentition!=='mixta',colorTrabajo=COLORES_TRABAJO_CAPTURA[Math.max(works.findIndex(w=>w.id===work?.id),0)%COLORES_TRABAJO_CAPTURA.length];
 const scopeTeeth=l=>l.teeth.map(t=>t.tooth);
 const clasps=work?.lines.flatMap(l=>l.teeth.filter(t=>t.role==='pilar_removible').map(t=>t.tooth))??[];
 const removable=meta?.category==='removible'?deducirRemovible(line.teeth.filter(t=>t.role==='diente_repuesto').map(t=>t.tooth),clasps,line.bilateral_design===true):null;
 const findTarget=async()=>{if(!contextId||!customerId||!lookupId.trim())return;const seq=++targetLookupSeq.current;setTargetBusy(true);setTargetError('');setTargetSource(null);try{const found=await api(`/captura/ordenes/${encodeURIComponent(lookupId.trim())}`,{headers:{'X-Order-Context':contextId}});if(found.customer_id!==customerId)throw Error('La orden original debe pertenecer a la misma clínica.');if(seq===targetLookupSeq.current)setTargetSource(found);}catch(e){if(seq===targetLookupSeq.current)setTargetError(describeError(e));}finally{if(seq===targetLookupSeq.current)setTargetBusy(false);}};
 return <section data-capture-id="captura.odontograma-captura.pantalla-01" data-help-id="captura.odontograma" className="captura-odontograma" aria-label="Odontograma de captura">
  <h2>Odontograma y líneas clínicas</h2><p className="captura-odontograma-intro">El estado describe la boca. Los conceptos y sus líneas determinan el trabajo; marcar Ausente o Implante no cobra.</p>
  <fieldset disabled={disabled}><div className="captura-odontograma-historial"><button type="button" onClick={undo} disabled={!history.past.length}>Deshacer acción del editor</button><button type="button" onClick={redo} disabled={!history.future.length}>Rehacer acción del editor</button>{notice&&<p data-capture-id="captura.odontograma-captura.estado-01" role="status" style={{whiteSpace:'pre-line'}}>{notice}</p>}</div>
   <label>Dentición<select data-capture-id="captura.odontograma-captura.campo-01" value={value?.dentition??''} onChange={e=>emit({...structuredClone(value),dentition:e.target.value})}><option value="">Seleccione la dentición</option><option value="adulta">Adulta</option><option value="infantil">Infantil</option><option value="mixta">Mixta</option></select></label>
   <div className="captura-odontograma-controles captura-odontograma-compactos"><label>Trabajo activo<select data-capture-id="captura.odontograma-captura.campo-02" value={work?.id??''} onChange={e=>{setWork(e.target.value);setLine('');setRole('');setProposal(null);setSelectedTeeth([]);}}><option value="">Seleccione trabajo</option>{works.map((w,i)=><option value={w.id} key={w.id}>Trabajo {i+1}</option>)}</select></label>
    <label>Línea activa<select data-capture-id="captura.odontograma-captura.campo-03" value={line?.line_key??''} onChange={e=>{setLine(e.target.value);setRole('');setProposal(null);setSelectedTeeth([]);}}><option value="">Seleccione línea</option>{work?.lines.map(l=><option value={l.line_key} key={l.line_key}>Línea {l.line_no} · {metaMap.get(`${l.catalog_item_id}/${l.catalog_item_version}`)?.display_name??'Concepto sin configurar'}</option>)}</select></label>
    <label>Acción<select data-capture-id="captura.odontograma-captura.campo-04" value={mode} onChange={e=>setMode(e.target.value)}><option value="marcar">Marcar en el trabajo activo</option><option value="seleccion">Seleccionar varios y aplicar</option><option value="normal">Boca: Normal</option><option value="ausente">Boca: Ausente</option><option value="implante">Boca: Implante</option></select></label>
    {['marcar','seleccion'].includes(mode)&&<label>Papel al seleccionar<select data-capture-id="captura.odontograma-captura.campo-05" value={role} onChange={e=>setRole(e.target.value)}><option value="">{meta?.category==='guardas'?'Excepción de guarda, sin papel cobrable':bridge?'Papel inicial según el estado del diente':mode==='marcar'?'Según el estado del diente, si el concepto admite uno solo':'Seleccione el papel'}</option>{meta?.roles?.map(r=><option key={r.role} value={r.role}>{names[r.role]}</option>)}</select></label>}
   </div>
   {mode==='marcar'&&<p data-capture-id="captura.odontograma-captura.mensaje-25" data-capture-kind="mensaje" className="captura-odontograma-guia">Toque un diente para agregarlo o quitarlo de «{meta?.display_name??'el trabajo activo'}». En un puente, el diente ausente queda como póntico.</p>}
   {!works.length&&<p data-capture-id="captura.odontograma-captura.mensaje-03" data-capture-kind="mensaje">Agregue un trabajo y su concepto para capturar sus líneas.</p>}
   {value?.dentition==='mixta'&&<p data-capture-id="captura.odontograma-captura.mensaje-04" data-capture-kind="mensaje">En cada posición elija el número temporal o el permanente. Si una posición ya está usada, quite explícitamente sus referencias antes de elegir el otro número.</p>}
   <div className="captura-odontograma-boca">{arcadasVista.map(arch=><div className="captura-arcada" key={arch}><h3>Arcada {arch}</h3><div className={`captura-dientes${arco?` captura-dientes-arco arco-${arch}`:''}`} role="group" aria-label={`Dientes de arcada ${arch}`}>{ordenBoca(ns.filter(n=>arcadaFDI(n)===arch)).map((n,i,fila)=>{
    const selected=line?.teeth.some(t=>t.tooth===n),papel=selected?line.teeth.find(t=>t.tooth===n).role:null,faltan=selected?faltantesDienteEditor(meta,line,n):[],inOther=allTeeth.some(t=>t.tooth===n)&&!selected;
    return <button type="button" key={n} aria-label={`Diente ${n}, ${state(n)}${selected?', en línea activa':''}${faltan.map(f=>`, ${f}`).join('')}${inOther?', en otro trabajo o línea':''}`} aria-pressed={selectedTeeth.includes(n)} disabled={peer(n)} className={`captura-diente ${selected?'seleccionado':''} ${papel?`papel-${papel}`:''} ${selectedTeeth.includes(n)?'pendiente':''} estado-${state(n)}`} style={{...(arco?posicionArcadaEditor(i,fila.length,arch):{}),...(selected?{borderColor:colorTrabajo,'--color-trabajo':colorTrabajo}:{})}} onClick={e=>click(n,e)} onPointerDown={e=>{dragging.current=true;if(!e.shiftKey)selectionAnchor.current=n;}} onPointerEnter={e=>{if(dragging.current&&e.buttons===1&&mode==='seleccion')selectRange(n);}}><span>{n}</span><small>{state(n)==='normal'?'Normal':state(n)==='ausente'?'Ausente':'Implante'}</small>{selected&&<span aria-hidden="true">{meta?.odontogram_symbol??'●'}</span>}{faltan.map(f=><small key={f} className="captura-diente-falta">{f[0].toUpperCase()+f.slice(1)}</small>)}</button>;
   })}</div></div>)}
    <ul className="captura-odontograma-leyenda" aria-label="Leyenda del odontograma"><li><span className="muestra muestra-linea" style={{'--color-trabajo':colorTrabajo}}/>En la línea activa</li><li><span className="muestra muestra-pontico" style={{'--color-trabajo':colorTrabajo}}/>Póntico o diente repuesto</li><li><span className="muestra muestra-pendiente"/>Por aplicar</li><li><span className="muestra muestra-ausente"/>Ausente</li><li><span className="muestra muestra-implante"/>Implante</li><li><span className="muestra muestra-falta"/>Falta un dato</li></ul></div>
    {['seleccion','marcar'].includes(mode)&&<details className="captura-odontograma-aplicar" open={mode==='seleccion'}><summary>Seleccionar varios dientes a la vez</summary><p data-capture-id="captura.odontograma-captura.mensaje-01" data-capture-kind="mensaje">Seleccione dientes con clic, Shift + clic o arrastre. Concepto activo: {meta?.display_name??'ninguno'}. Configure el material y la modalidad de la línea antes de aplicar.</p><p data-capture-id="captura.odontograma-captura.mensaje-02" data-capture-kind="mensaje">Seleccionados: {selectedTeeth.length?ordenBoca(selectedTeeth).join(', '):'ninguno'}</p><button type="button" disabled={!selectedTeeth.length||!line||!role&&!bridge&&meta?.category!=='guardas'} onClick={()=>apply()}>Aplicar a la selección</button><label>Copiar desde diente<select data-capture-id="captura.odontograma-captura.campo-06" value={copySource} onChange={e=>setCopySource(e.target.value)}><option value="">Seleccione origen</option>{line?.teeth.map(t=><option key={t.tooth} value={t.tooth}>{t.tooth}</option>)}</select></label><button type="button" disabled={!copySource||!selectedTeeth.length} onClick={()=>apply(true)}>Copiar a la selección</button></details>}
   {line&&<>
    {['marcar','seleccion'].includes(mode)&&<div className="captura-odontograma-zonas" role="group" aria-label="Seleccionar dientes por zona">
     <div className="captura-zona-fila"><span className="captura-zona-titulo">Seleccionar rango</span><label>Desde<select data-capture-id="captura.odontograma-captura.campo-07" value={rangeA} onChange={e=>elegirRango(e.target.value,rangeB)}><option value="">Diente</option>{ns.map(n=><option key={n} value={n}>{n}</option>)}</select></label><label>Hasta<select data-capture-id="captura.odontograma-captura.campo-08" value={rangeB} onChange={e=>elegirRango(rangeA,e.target.value)}><option value="">Diente</option>{ns.map(n=><option key={n} value={n}>{n}</option>)}</select></label><button type="button" className="captura-zona-boton captura-zona-borrar" disabled={mode==='marcar'&&!line.teeth.length&&!line.connectors.length} onClick={borrarSeleccion}>Borrar selección</button></div>
     <div className="captura-zona-fila"><span className="captura-zona-titulo">Seleccionar:</span>{cuadrantesDenticion(value.dentition).filter(q=>ns.some(n=>Math.floor(n/10)===q)).map(q=><button type="button" className="captura-zona-boton" key={q} onClick={()=>pickZona({tipo:'cuadrante',cuadrante:q})}>Cuadrante {q}</button>)}</div>
     <div className="captura-zona-fila">{arcadasVista.map(arch=><button type="button" className="captura-zona-boton" key={arch} onClick={()=>pickZona({tipo:'arcada',arcada:arch})}>Arcada {arch}</button>)}<button type="button" className="captura-zona-boton" onClick={()=>pickZona({tipo:'todos'},true)}>Todos</button>
      <button type="button" className="captura-zona-boton captura-zona-borrar" disabled={mode==='marcar'&&!line.teeth.length&&!line.connectors.length} onClick={borrarSeleccion}>Borrar selección</button>
      {mode==='seleccion'&&(line.teeth.length>0||line.connectors.length>0)&&<button type="button" className="captura-zona-boton captura-zona-borrar" onClick={quitarTodos}>Quitar todos los dientes</button>}</div>
    </div>}
    <div className="captura-odontograma-controles">
     {meta?.material_mode==='pide_material'?<label>Material de esta línea<select data-capture-id="captura.odontograma-captura.campo-10" value={line.material_item_id?`${line.material_item_id}/${line.material_item_version}`:''} onChange={e=>update(l=>{if(!e.target.value){delete l.material_item_id;delete l.material_item_version;}else{const [id,v]=e.target.value.split('/');l.material_item_id=id;l.material_item_version=v;}})}><option value="">Seleccione material</option>{[...metaMap].filter(([,m])=>m.category===meta.category&&m.concept_class==='material'&&m.enabled!==false).map(([key,m])=><option key={key} value={key}>{m.display_name}</option>)}</select></label>:<p data-capture-id="captura.odontograma-captura.mensaje-05" data-capture-kind="mensaje">{meta?.material_mode==='incluye_material'?'Material incluido por el concepto.':'Este concepto no pide material separado.'}</p>}
     {meta?.restoration_kind==='ambas'?<label>Modalidad<select data-capture-id="captura.odontograma-captura.campo-11" value={line.restoration_kind??''} onChange={e=>update(l=>{l.restoration_kind=e.target.value||null;})}><option value="">Seleccione modalidad</option><option value="definitiva">Definitiva</option><option value="provisional">Provisional</option></select></label>:<p data-capture-id="captura.odontograma-captura.mensaje-06" data-capture-kind="mensaje">Modalidad del concepto: {types[meta?.restoration_kind]??'Sin especificar'}</p>}
     {arcadaManualEditor(meta)&&<label>Arcada de la línea<select data-capture-id="captura.odontograma-captura.campo-12" value={line.arch??''} onChange={e=>update(l=>{l.arch=e.target.value||null;})}><option value="">Sin especificar</option><option value="superior">Superior</option><option value="inferior">Inferior</option>{(meta?.double_arch||meta?.charge_unit==='arcada')&&meta?.category!=='removible'&&<option value="ambas">Ambas, según el concepto</option>}</select></label>}
    </div>
    {['aparato','cantidad'].includes(meta?.charge_unit)&&<label>Cantidad de esta línea<input data-capture-id="captura.odontograma-captura.campo-13" inputMode="numeric" value={line.quantity??''} aria-invalid={maximoPorLinea!=null&&!cantidadesSinCambio.has(claveCantidadLineaCaptura(work,line))&&/^[1-9][0-9]*$/.test(line.quantity??'')&&BigInt(line.quantity)>BigInt(maximoPorLinea)} onChange={e=>update(l=>{l.quantity=e.target.value||null;})}/><small data-capture-id="captura.odontograma-captura.mensaje-07" data-capture-kind="mensaje">Entero mayor que cero. La cantidad de producción se registra por separado.{maximoPorLinea!=null?` La cantidad máxima es ${maximoPorLinea}.`:''}</small></label>}
    {meta?.category==='servicios'&&meta.service_group==='trabajo_existente'&&<div role="group" aria-label="Trabajo sobre el que actúa el servicio"><p data-capture-id="captura.odontograma-captura.mensaje-08" data-capture-kind="mensaje">Este servicio actúa sobre un trabajo existente. Elija la orden y el trabajo originales si los hizo el laboratorio; si son de otro laboratorio, describa el aparato.</p><label>Origen del trabajo<select data-capture-id="captura.odontograma-captura.campo-14" value={targetKind} onChange={e=>{const kind=e.target.value;setTargetKind(kind);setTargetSource(null);setTargetError('');update(l=>{l.target_order_id=null;l.target_work_id=null;l.target_description=null;});}}><option value="">Seleccione</option><option value="internal">Trabajo hecho por este laboratorio</option><option value="external">Aparato de otro laboratorio</option></select></label>
     {targetKind==='external'&&<label>Descripción del aparato externo<textarea data-capture-id="captura.odontograma-captura.campo-15" value={line.target_description??''} aria-invalid={longitudTexto(line.target_description)>10000} onChange={e=>update(l=>{l.target_description=e.target.value||null;l.target_order_id=null;l.target_work_id=null;})}/><small data-capture-id="captura.odontograma-captura.mensaje-09" data-capture-kind="mensaje">{longitudTexto(line.target_description)} / 10,000 caracteres</small></label>}
     {targetKind==='internal'&&<><label>ID de la orden original<input data-capture-id="captura.odontograma-captura.campo-16" value={lookupId} onChange={e=>{targetLookupSeq.current++;setTargetBusy(false);setLookupId(e.target.value);setTargetSource(null);setTargetError('');}}/><small data-capture-id="captura.odontograma-captura.mensaje-10" data-capture-kind="mensaje">Copie el ID de la URL de la orden original.</small></label><button type="button" disabled={!contextId||!customerId||!lookupId.trim()||targetBusy} onClick={findTarget}>{targetBusy?'Buscando…':'Buscar trabajos originales'}</button>{targetError&&<p data-capture-id="captura.odontograma-captura.error-01" role="alert">{targetError}</p>}{line.target_order_id&&<p data-capture-id="captura.odontograma-captura.mensaje-11" data-capture-kind="mensaje">Referencia guardada: orden {line.target_order_id}, trabajo {line.target_work_id}.</p>}{targetSource&&<label>Trabajo original<select data-capture-id="captura.odontograma-captura.campo-17" value={line.target_order_id===targetSource.order_id?line.target_work_id??'':''} onChange={e=>update(l=>{l.target_order_id=e.target.value?targetSource.order_id:null;l.target_work_id=e.target.value||null;l.target_description=null;})}><option value="">Seleccione un trabajo</option>{targetSource.works.map(w=><option key={w.work_id} value={w.work_id}>{w.description||w.display_name||w.category} · {w.work_id}</option>)}</select></label>}</>}
    </div>}
    {meta?.category==='implante'&&(meta.retention?<p data-capture-id="captura.odontograma-captura.mensaje-12" data-capture-kind="mensaje">Retención del concepto: {meta.retention}</p>:<label>Retención de esta línea<select data-capture-id="captura.odontograma-captura.campo-18" value={line.retention??''} onChange={e=>update(l=>{l.retention=e.target.value||null;})}><option value="">Sin especificar</option><option value="atornillada_directa">Atornillada directa</option><option value="sobre_pilar_personalizado">Sobre pilar personalizado</option><option value="sobre_pilar_prefabricado">Sobre pilar prefabricado</option><option value="cementada">Cementada</option></select></label>)}
    {meta?.coverages?.length>0&&<label>Cobertura<select data-capture-id="captura.odontograma-captura.campo-19" value={line.coverage??''} onChange={e=>update(l=>{l.coverage=e.target.value||null;})}><option value="">Sin especificar</option>{meta.coverages.map(v=><option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}</select></label>}
    {meta?.clinical_fields?.map(key=>{const v=line.clinical_data?.[key],label=clinicalLabel[key];
     if(key==='grosor')return <label key={key}>{label}<input data-capture-id="captura.odontograma-captura.campo-20" inputMode="decimal" value={v??''} onChange={e=>clinicalSet(key,e.target.value||undefined)}/><small data-capture-id="captura.odontograma-captura.mensaje-13" data-capture-kind="mensaje">Opcional; no se inventa un grosor.</small></label>;
     if(key==='espacio_interoclusal')return <label key={key}>{label}<textarea data-capture-id="captura.odontograma-captura.campo-21" value={v??''} onChange={e=>clinicalSet(key,e.target.value)}/><small data-capture-id="captura.odontograma-captura.mensaje-14" data-capture-kind="mensaje">{longitudTexto(v)} / 10,000</small></label>;
     const technical=clinicalCatalogs[key];return <div key={key}><label>{label}<select data-capture-id="captura.odontograma-captura.campo-22" value={v?.code??''} onChange={e=>clinicalSet(key,e.target.value?{catalog_key:technical,code:e.target.value,...(e.target.value==='otro'?{other:''}:{})}:undefined)}><option value="">Sin especificar</option>{opts(technical).map(v=><option key={v.code} value={v.code}>{v.label}</option>)}<option value="otro">Otro</option></select></label>{v?.code==='otro'&&<label>Otro {label.toLowerCase()}<input data-capture-id="captura.odontograma-captura.campo-23" value={v.other??''} onChange={e=>clinicalSet(key,{...v,other:e.target.value})}/><small data-capture-id="captura.odontograma-captura.mensaje-15" data-capture-kind="mensaje">{longitudTexto(v.other)} / 100</small></label>}</div>;
    })}
    {bridge&&<div><p data-capture-id="captura.odontograma-captura.mensaje-16" data-capture-kind="mensaje">Orden de boca: {ordenBoca(scopeTeeth(line)).join('–')||'Sin dientes'}. Los conectores se confirman antes de guardarlos.</p>{line.teeth.length>0&&<svg className="captura-puente" role="img" aria-label={`Puente con dientes ${ordenBoca(scopeTeeth(line)).join(', ')} y conectores ${line.connectors.map(c=>`${c.tooth_a} a ${c.tooth_b}`).join(', ')||'ninguno'}`} viewBox={`0 0 ${Math.max(ordenBoca(scopeTeeth(line)).length*72,72)} 70`}><g stroke={meta?.odontogram_color??'#1d4ed8'} strokeWidth="5">{line.connectors.map(c=>{const ordered=ordenBoca(scopeTeeth(line)),a=ordered.indexOf(c.tooth_a),b=ordered.indexOf(c.tooth_b);return a<0||b<0?null:<line key={`${c.tooth_a}-${c.tooth_b}`} x1={a*72+36} y1="30" x2={b*72+36} y2="30"/>;})}</g>{ordenBoca(scopeTeeth(line)).map((n,i)=><g key={n}><circle cx={i*72+36} cy="30" r="20" fill={meta?.odontogram_color??'#1d4ed8'}/><text x={i*72+36} y="35" fill="white" textAnchor="middle">{n}</text></g>)}</svg>}<button type="button" onClick={()=>setProposal(proponerConectoresEditor(line))}>Proponer conectores entre vecinos</button>{proposal&&<p data-capture-id="captura.odontograma-captura.mensaje-17" data-capture-kind="mensaje">Propuesta: {proposal.map(p=>`${p.tooth_a}–${p.tooth_b}`).join(', ')||'Sin pares'} <button type="button" onClick={()=>update(l=>{l.connectors=proposal;})}>Confirmar conectores propuestos</button></p>}
     {proponerConectoresEditor(line).map(p=>{const has=line.connectors.some(c=>c.tooth_a===p.tooth_a&&c.tooth_b===p.tooth_b);return <label data-capture-instance={`${p.tooth_a}-${p.tooth_b}`} key={`${p.tooth_a}-${p.tooth_b}`}><input data-capture-id="captura.odontograma-captura.campo-24" type="checkbox" checked={has} onChange={e=>update(l=>{l.connectors=l.connectors.filter(c=>c.tooth_a!==p.tooth_a||c.tooth_b!==p.tooth_b);if(e.target.checked)l.connectors.push(p);})}/>Conector {p.tooth_a}–{p.tooth_b}</label>;})}</div>}
    {removable&&<div><label><input data-capture-id="captura.odontograma-captura.campo-25" type="checkbox" checked={line.bilateral_design===true} onChange={e=>update(l=>{l.bilateral_design=e.target.checked;})}/>Diseño bilateral</label><p data-capture-id="captura.odontograma-captura.mensaje-18" data-capture-kind="mensaje">Deducido de dientes repuestos, ganchos y diseño bilateral: {removable.arch??'Arcadas mezcladas'} · {removable.extension} · {removable.pieces} {removable.pieces===1?'pieza repuesta':'piezas repuestas'} · {new Set(clasps).size} {new Set(clasps).size===1?'gancho':'ganchos'}. Los ganchos no suman piezas.</p></div>}
    {line.teeth.length>0&&<h3 className="captura-linea-dientes-titulo">Dientes de la línea activa <span>{line.teeth.length} {line.teeth.length===1?'diente':'dientes'}</span></h3>}
    <ul className="captura-linea-dientes" style={{'--color-trabajo':colorTrabajo}}>{ordenBoca(scopeTeeth(line)).map(n=>{const t=line.teeth.find(t=>t.tooth===n);const faltan=faltantesDienteEditor(meta,line,n);return <li data-capture-instance={n} key={n}><details className="captura-diente-detalle"><summary><h4>Diente {n}</h4><span className="captura-diente-resumen">{names[t.role]??'Sin papel'}</span>{faltan.map(f=><span key={f} className="captura-diente-falta">{f}</span>)}</summary><div className="captura-diente-campos">
     <label>Papel del diente {n}<select data-capture-id="captura.odontograma-captura.campo-26" value={t.role??''} onChange={e=>toothChange(n,x=>{x.role=e.target.value||null;if(x.role!=='diente_repuesto'){delete x.replacement_material_item_id;delete x.replacement_material_item_version;}})}><option value="">{meta?.category==='guardas'?'Excepción sin papel cobrable':'Seleccione papel'}</option>{meta?.roles?.map(r=><option key={r.role} value={r.role}>{names[r.role]}</option>)}</select></label>
     {(t.role==='diente_repuesto'&&meta?.category==='removible'||t.replacement_material_item_id)&&<label>Material de reposición del diente {n}<select data-capture-id="captura.odontograma-captura.campo-27" value={t.replacement_material_item_id?`${t.replacement_material_item_id}/${t.replacement_material_item_version}`:''} onChange={e=>toothChange(n,x=>{if(!e.target.value){delete x.replacement_material_item_id;delete x.replacement_material_item_version;}else{const[id,version]=e.target.value.split('/');x.replacement_material_item_id=id;x.replacement_material_item_version=version;}})}><option value="">Sin especificar</option>{t.replacement_material_item_id&&(!metaMap.get(`${t.replacement_material_item_id}/${t.replacement_material_item_version}`)||metaMap.get(`${t.replacement_material_item_id}/${t.replacement_material_item_version}`).historical)&&<option value={`${t.replacement_material_item_id}/${t.replacement_material_item_version}`}>{metaMap.get(`${t.replacement_material_item_id}/${t.replacement_material_item_version}`)?.display_name??'Material guardado'} · versión {t.replacement_material_item_version}</option>}{[...metaMap].filter(([,m])=>m.category==='removible'&&m.concept_class==='material'&&['incluido','pieza'].includes(m.charge_unit)&&m.enabled!==false&&!m.historical).map(([key,m])=><option key={key} value={key}>{m.display_name}</option>)}</select></label>}
     {(t.role==='pontico'||t.pontic_type!=null)&&<label>Tipo de póntico del diente {n}<select data-capture-id="captura.odontograma-captura.campo-28" value={t.pontic_type??''} onChange={e=>toothChange(n,x=>{x.pontic_type=e.target.value||null;})}><option value="">Sin especificar</option>{['anatomico','reducido','prensado'].map(v=><option key={v} value={v}>{v}</option>)}</select></label>}
     {(t.role==='pilar_puente'||t.abutment_type!=null)&&<label>Tipo de pilar del diente {n}<select data-capture-id="captura.odontograma-captura.campo-29" value={t.abutment_type??''} onChange={e=>toothChange(n,x=>{x.abutment_type=e.target.value||null;})}><option value="">Sin especificar</option><option value="corona_completa">Corona completa</option><option value="cofia">Cofia</option></select></label>}
     <label>Marca del diente {n}<select data-capture-id="captura.odontograma-captura.campo-30" value={t.tooth_mark??''} onChange={e=>toothChange(n,x=>{x.tooth_mark=e.target.value||null;})}><option value="">Ninguna</option><option value="se_extraera">Se extraerá</option><option value="erupcion_o_brackets">Erupción o brackets</option><option value="reservorio">Reservorio</option><option value="otro">Otro</option></select></label>
     <label>Motivo o texto del diente {n}<textarea data-capture-id="captura.odontograma-captura.campo-31" value={t.mark_text??''} aria-describedby={`marca-${line.line_key}-${n}`} onChange={e=>toothChange(n,x=>{x.mark_text=e.target.value||null;})}/><small data-capture-id="captura.odontograma-captura.mensaje-19" data-capture-kind="mensaje" id={`marca-${line.line_key}-${n}`}>{longitudTexto(t.mark_text)} / 500</small></label>
     <label>Color del diente {n}<select data-capture-id="captura.odontograma-captura.campo-32" value={t.shade_other!=null?'otro':t.shade_code??''} onChange={e=>toothChange(n,x=>{delete x.shade_code;delete x.shade_catalog;delete x.shade_other;if(e.target.value==='otro')x.shade_other='';else if(e.target.value){x.shade_catalog='colores';x.shade_code=e.target.value;}})}><option value="">Sin especificar</option>{opts('colores').map(v=><option key={v.code} value={v.code}>{v.label}</option>)}<option value="otro">Otro</option></select></label>
     {t.shade_other!=null&&<label>Otro color del diente {n}<input data-capture-id="captura.odontograma-captura.campo-33" value={t.shade_other} onChange={e=>toothChange(n,x=>{x.shade_other=e.target.value;})}/><small data-capture-id="captura.odontograma-captura.mensaje-20" data-capture-kind="mensaje">{longitudTexto(t.shade_other)} / 100</small></label>}
     <button type="button" onClick={()=>setPendingDestructive({message:`Se quitará el diente ${n} de esta línea, junto con sus datos y conectores.`,action:()=>emit(alternarDienteEditor(value,work.id,line.line_key,n,role))})}>Quitar diente {n} de esta línea</button>
    </div></details></li>;})}</ul>
   </>}
   {states.filter(s=>s.state==='implante').map(s=><div data-capture-instance={s.tooth} key={s.tooth} className="captura-implante"><h4>Datos compartidos del implante {s.tooth}</h4><label>Sistema del implante {s.tooth}<select data-capture-id="captura.odontograma-captura.campo-34" value={s.implant_system_code??''} onChange={e=>stateProps(s.tooth,x=>{x.implant_system_catalog=e.target.value?'implante_sistemas':null;x.implant_system_code=e.target.value||null;// Conservar la conexión hasta que el usuario elija otra o la quite.
})}><option value="">Sin especificar</option>{opts('implante_sistemas').map(i=><option key={i.code} value={i.code}>{i.label}</option>)}</select></label><label>Conexión del implante {s.tooth}<select data-capture-id="captura.odontograma-captura.campo-35" value={s.implant_connection_code??''} onChange={e=>stateProps(s.tooth,x=>{x.implant_connection_catalog=e.target.value?'implante_conexiones':null;x.implant_connection_code=e.target.value||null;})}><option value="">Sin especificar</option>{opts('implante_conexiones').filter(i=>i.attributes?.sistema===s.implant_system_code).map(i=><option key={i.code} value={i.code}>{i.label}</option>)}</select></label></div>)}
   {pendingDestructive&&<div role="alertdialog" aria-label="Confirmar cambio del odontograma"><p data-capture-id="captura.odontograma-captura.mensaje-21" data-capture-kind="mensaje">{pendingDestructive.message} Puede deshacer la acción mientras no guarde la orden.</p><button type="button" onClick={()=>{pendingDestructive.action();setPendingDestructive(null);}}>Confirmar y continuar</button><button type="button" onClick={()=>setPendingDestructive(null)}>Conservar datos</button></div>}
  </fieldset>
  {report.errors.length>0&&<div data-capture-id="captura.odontograma-captura.error-02" role="alert"><p data-capture-id="captura.odontograma-captura.mensaje-22" data-capture-kind="mensaje">Revise el odontograma antes de guardar:</p><ul>{report.errors.map((e,i)=><li key={i}>{e.mensaje}</li>)}</ul></div>}
  {sugerenciaArcada&&<div data-capture-id="captura.odontograma-captura.estado-04" role="status" aria-label="Sugerencia de arcada"><p data-capture-id="captura.odontograma-captura.mensaje-24" data-capture-kind="mensaje">{sugerenciaArcada.mensaje}</p></div>}
  {notices.warnings.length>0&&<div data-capture-id="captura.odontograma-captura.estado-02" role="status" aria-label="Avisos clínicos"><ul>{notices.warnings.map((w,i)=><li key={i}>{w.mensaje}</li>)}</ul></div>}
  {notices.suggestions.length>0&&<div data-capture-id="captura.odontograma-captura.estado-03" role="status" aria-label="Sugerencias clínicas"><p data-capture-id="captura.odontograma-captura.mensaje-23" data-capture-kind="mensaje">Estas sugerencias no cambian la captura. Puede ajustar el trabajo o ignorarlas.</p><ul>{notices.suggestions.map((w,i)=><li key={i}>{w.mensaje}</li>)}</ul></div>}
 </section>;
}
