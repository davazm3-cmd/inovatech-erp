import {unirFaltasCaptura,faltaTonoDeGuiaCaptura} from '@/components/captura/faltas-captura.mjs';
import AcuseEnvioCaptura from '../components/captura/AcuseEnvioCaptura';
import SalidaCapturaDialog from '../components/captura/SalidaCapturaDialog';
import{bloquearEnterCampoCaptura,puedeNavegarCaptura}from '../components/captura/navegacionCaptura.mjs';
import {formularioDuplicacionCaptura,avisoDuplicacionActual} from '../../../../shared/captura-duplicacion.mjs';
import ExocadOrdenPanel from '../components/captura/ExocadOrdenPanel';
import CasoArchivoOrdenPanel from '../components/captura/CasoArchivoOrdenPanel';
import{motivosClinicosCaptura,tipoDeclaradoCaptura}from'../components/captura/declaracionesCapturaUI.mjs';
import EdicionPublicaOrdenPanel from '../components/captura/EdicionPublicaOrdenPanel';
import SolicitudesCambioOrdenPanel from '../components/captura/SolicitudesCambioOrdenPanel';
import VigenciaTrabajosOrdenPanel from '../components/captura/VigenciaTrabajosOrdenPanel';
import CambioProductivoOrdenPanel from '../components/captura/CambioProductivoOrdenPanel';
import {accionPermitidaCaptura,dineroCaptura,referenciaRepeticionEncabezadoCaptura}from '@/components/captura/cotizacion-ui.mjs';
import useCotizacionPortal from '@/components/captura/useCotizacionPortal';
import useMontosLaboratorio from '@/components/captura/useMontosLaboratorio';
import VistaCostoPortal from '@/components/captura/VistaCostoPortal';
import CuentaPortalCaptura from '@/components/captura/CuentaPortalCaptura';
import PreciosDentistasCaptura from '@/components/captura/PreciosDentistasCaptura';
import NotasInternas from '@/components/produccion/orden/NotasInternas';
import {contextoMonetarioPortal,solicitudVistaPortal}from '@/components/captura/portal-cotizacion-ui.mjs';
import ImpresionOrdenPanel from '../components/captura/ImpresionOrdenPanel';
import RepeticionOrdenPanel from '../components/captura/RepeticionOrdenPanel';
import EstadoOrdenPanel from '../components/captura/EstadoOrdenPanel';
import CancelacionTrabajoOrdenPanel from '../components/captura/CancelacionTrabajoOrdenPanel';
import PresupuestoOrdenPanel from '../components/captura/PresupuestoOrdenPanel';
import RevisionOrdenPanel from '../components/captura/RevisionOrdenPanel';
import AjustesAdministrativosPanel from '../components/captura/AjustesAdministrativosPanel';
import AyudaCaptura from '@/components/captura/AyudaCaptura';
import {guiaParaAnclaCaptura} from '../../../../shared/captura-ayuda.mjs';
import CotizacionOrdenPanel from '@/components/captura/CotizacionOrdenPanel';
import PruebasOrdenPanel from '@/components/captura/PruebasOrdenPanel';
import CapturaChatPanel from '@/components/captura/CapturaChatPanel';
import HistoriaOrdenCaptura from '@/components/captura/HistoriaOrdenCaptura';
import {textoSubidasPendientes} from '../../../../shared/captura-textos-archivos.mjs';
import CapturaArchivosPanel from '@/components/captura/CapturaArchivosPanel';
import PreparacionArchivosCaptura from '@/components/captura/PreparacionArchivosCaptura';
import AvisoCeldaInactiva from '@/components/captura/AvisoCeldaInactiva';
import AltaRapidaDentista from '@/components/captura/AltaRapidaDentista';
import {dtoElementosCaptura,dtoPlanCaptura,erroresElementosCaptura,erroresPlanCaptura} from '@/components/captura/captura-plan-editor.mjs';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Link,useBlocker,useNavigate,useParams,useSearchParams} from 'react-router-dom';
import {createPortal} from 'react-dom';
import {api,describeError,setCsrfToken} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import {catalogoEditor,COLORES_TRABAJO_CAPTURA} from '@/components/captura/OdontogramaCaptura';
import {NOMBRES_TIPO_CAPTURA,resumenDescarteTipo,mensajeConfirmarCambioTipo,mensajeTipoNoCambiaDespuesDeEnviar,mensajeTipoSinConceptos}from '../../../../shared/captura-declaraciones.mjs';
import {ETIQUETAS_FECHAS_CAPTURA,textoFechaCaptura,mensajeFechaDeseadaPasada} from '../../../../shared/captura-fechas.mjs';
import {erroresTextosCaptura,longitudTexto} from '../../../../shared/captura-textos.mjs';
import {validarCapturaOdontograma,claveCantidadLineaCaptura} from '../../../../shared/captura-odontograma.mjs';
import {errorCantidadTrabajo} from '@/lib/cantidadTrabajo';
import {gruposContextos,etiquetaContexto,contextoUnico,EVENTO_ORDEN_GUARDADA} from '@/components/captura/contextosCaptura.mjs';
import SelectorBusqueda from '@/components/shared/SelectorBusqueda';
import {compararDentistas} from '@/components/shared/selector-busqueda.mjs';
import AvisoConfiguracionCaptura from '@/components/captura/AvisoConfiguracionCaptura';
import TrabajoCapturaSimple from '@/components/captura/TrabajoCapturaSimple';
import {ENTRADAS_ORDEN_CAPTURA,entradaSugeridaCaptura,faltaEntradaCaptura} from '../../../../shared/captura-entrada.mjs';
import {faltantesBarraCaptura,esTrabajoBarraCaptura,LIMITE_DUDAS_BARRA,implantesQueSonBarraCaptura,avisoImplantesBarraCaptura} from '../../../../shared/captura-barras.mjs';
import {TIPOS_SIMPLES,estadosBocaCaptura,choquesBocaCaptura,claveEnviado,unionEnviadosCaptura,repartirEnviadosCaptura,erroresPruebasSimplesCaptura,dtoPasosTrabajoCaptura} from '@/components/captura/capturaSimple.mjs';
import './captura-orden.css';
import { useCambiosSinGuardar } from '@/lib/recargaSegura';
import { fechaHora, fecha as fechaLab } from '@/lib/fechas';

// R-60/CA-060: nombres y orden de los cuatro tipos según la SPEC.
export const TIPOS_EDITOR=NOMBRES_TIPO_CAPTURA;
export const ENLACE_CATALOGO_CAPTURA='/?modulo=configuracion&pestana=catalogos';
const blankHeader=()=>({patient_reference:'',requesting_dentist_id:'',dentition:'adulta',origin_channel:'',received_at:'',requested_due_date:'',requested_due_time:'',instructions:'',entry_mode:''});
export const nuevoTrabajoCaptura=()=>({id:crypto.randomUUID(),revision:'1',category:'',catalog_item_id:'',catalog_item_version:'',quantity:'1',description:'',instructions:'',requested_due_date:'',requested_due_time:'',planned_proofs:[],plan_edited:false,lines:[]});
export const nuevoFormularioCaptura=()=>({priority:'normal',header:blankHeader(),sent_items:[],tooth_states:[],works:[nuevoTrabajoCaptura()]});
export function fechaRecepcionLocal(iso){if(!iso)return '';const d=new Date(iso);if(Number.isNaN(d.getTime()))return '';const pad=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3,'0')}`;}
export function textoRecepcionCaptura(iso){const t=fechaHora(iso);return t==='—'?String(iso):t;}
export function instanteRecepcion(value){if(!value)return null;const d=new Date(value);return Number.isNaN(d.getTime())?null:d.toISOString();}
const clean=v=>typeof v==='string'?v.trim():v;
const nullable=v=>clean(v)||null;
const lineFor=(item,no=1)=>({line_key:crypto.randomUUID(),line_no:no,catalog_item_id:item.id,catalog_item_version:String(item.revision??item.current_version??item.version??item.definition?.version),...(['aparato','cantidad'].includes((item.definition??item).charge_unit)?{quantity:'1'}:{}),teeth:[],connectors:[]});
export function seleccionarPrincipalCaptura(form,workId,item){
 const next=structuredClone(form),work=next.works.find(w=>w.id===workId);if(!work)return next;
 if(item&&item.category!==work.category)return next;work.catalog_item_id=item?.id??'';work.catalog_item_version=item?String(item.revision??item.current_version??item.version??item.definition?.version):'';
 work.lines=item?[lineFor(item)]:[];return next;
}
export function agregarExtraCaptura(form,workId,item){const next=structuredClone(form),work=next.works.find(w=>w.id===workId);if(work)work.lines.push(lineFor(item,Math.max(1,...work.lines.map(l=>l.line_no))+1));return next;}
export function odontogramaFormularioCaptura(form){return {dentition:form.header.dentition,tooth_states:form.tooth_states,works:form.works.map(w=>({id:w.id,revision:w.revision,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,selected_type:tipoDeclaradoCaptura(w),lines:w.lines}))};}
export function aplicarOdontogramaCaptura(form,value){return {...form,header:{...form.header,dentition:value.dentition},tooth_states:value.tooth_states,works:form.works.map(w=>({...w,lines:value.works.find(x=>x.id===w.id)?.lines??w.lines}))};}
// R-237 / V-329: con un solo trabajo la fecha deseada es la de la orden; con varios, un trabajo sin fecha propia vale la de la orden.
// Hora opcional (Decisión de David, 2026-10-19): va con su fecha; sin fecha se descarta.
export function normalizarFechasDeseadasCaptura(form){
 const works=form.works??[],header=form.header?.requested_due_date||'',hora=header?form.header?.requested_due_time||'':'';
 if(works.length!==1)return{header,hora,works:works.map(w=>{const propia=Boolean(w.requested_due_date)&&!(w.requested_due_date===header&&(w.requested_due_time||'')===hora);return{...w,requested_due_date:propia?w.requested_due_date:'',requested_due_time:propia?w.requested_due_time||'':''};})};
 const w=works[0];
 return{header:header||w.requested_due_date||'',hora:header?hora:w.requested_due_date?w.requested_due_time||'':'',works:[{...w,requested_due_date:'',requested_due_time:''}]};
}
// Lo marcado por trabajo en «Lo que envía el dentista/clínica» va en works[].sent_items (217); la orden guarda cada objeto una vez.
// En qué trabajo va cada objeto también es un cambio: cuenta para «sin guardar», sin importar el orden en que se marcó.
export function huellaCaptura(valor){const f=typeof valor==='string'?JSON.parse(valor):valor;return JSON.stringify({...f,works:(f.works??[]).map(({sent_items,...w})=>({...w,enviados:(sent_items??[]).map(claveEnviado).sort()}))});}
// Una orden guardada trae lo enviado por orden: se reparte en sus trabajos (igual en lo leído y en el formulario, para no marcarlo como cambio).
export const repartirGuardadoCaptura=(form,disponibles)=>form.works.some(w=>w.sent_items!==undefined)||!(form.sent_items??[]).length?form:repartirEnviadosCaptura(form,disponibles);
const horaDeseada=v=>v?{requested_due_time:v}:{};
// En una orden guardada los escaneos se agregan en «Archivos y escaneos» sin recargarla: el servidor ve lo vigente y decide.
function EntradaOrdenCaptura({valor,sugerida,disabled,onChange,avisarPendiente=true}){
 const efectiva=valor||sugerida;
 return <fieldset data-help-id="captura.entrada" data-capture-id="captura.captura-orden-page.campo-entrada" className="captura-simple-campo captura-entrada" disabled={disabled}>
  <legend>Entrada de la orden</legend>
  <div className="captura-entrada-opciones">{Object.entries(ENTRADAS_ORDEN_CAPTURA).map(([clave,[titulo,detalle]])=><label key={clave} className="captura-checkbox" data-capture-instance={clave}><input data-capture-id="captura.captura-orden-page.campo-entrada-opcion" type="radio" name="captura-entrada" value={clave} checked={efectiva===clave} onChange={()=>onChange(clave)}/><span>{titulo} <small>({detalle})</small></span></label>)}</div>
  {!valor&&sugerida&&<small data-capture-id="captura.captura-orden-page.mensaje-entrada" data-capture-kind="mensaje">Propuesta por lo que envía el dentista; puedes cambiarla.</small>}
  {!efectiva&&avisarPendiente&&<small data-capture-id="captura.captura-orden-page.mensaje-entrada-pendiente" data-capture-kind="mensaje">Elige una antes de enviar o registrar.</small>}
 </fieldset>;
}
export function payloadCaptura(form,contextId,customerId){
 const fechas=normalizarFechasDeseadasCaptura(form);form={...form,header:{...form.header,requested_due_date:fechas.header,requested_due_time:fechas.hora},works:fechas.works};
 const h=form.header,porTrabajo=form.works.some(w=>w.sent_items!==undefined);
 return {contract_version:'2',context_id:contextId,customer_id:customerId,motivos:motivosClinicosCaptura(form),
  header:{patient_reference:clean(h.patient_reference),requesting_dentist_id:h.requesting_dentist_id,dentition:h.dentition,received_at:instanteRecepcion(h.received_at),requested_due_date:nullable(h.requested_due_date),...horaDeseada(h.requested_due_time),instructions:clean(h.instructions??''),entry_mode:h.entry_mode||null},
  ...(porTrabajo?{}:{sent_items:dtoElementosCaptura(form.sent_items??[])}),tooth_states:structuredClone(form.tooth_states),works:form.works.map(w=>({client_work_key:w.id,...(porTrabajo?{sent_items:dtoElementosCaptura(w.sent_items??[])}:{}),...(w.details!==undefined?{details:structuredClone(w.details)}:{}),selected_type:tipoDeclaradoCaptura(w),planned_proofs:dtoPlanCaptura(w.planned_proofs??[]).add,cancelled_proofs:dtoPlanCaptura(w.planned_proofs??[]).cancel,...(w.work_id?{work_id:w.work_id}:{}),catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:clean(w.quantity),description:clean(w.description??''),instructions:clean(w.instructions??''),requested_due_date:nullable(w.requested_due_date),...horaDeseada(w.requested_due_time),...dtoPasosTrabajoCaptura(w),lines:structuredClone(w.lines)}))};
}
export function cantidadesSinCambioCaptura(form,saved){
 const previous=new Map((saved?.works??[]).map(w=>[w.work_id,w]));
 return new Set(form.works.flatMap(w=>(previous.get(w.work_id)?.lines??[]).map(l=>claveCantidadLineaCaptura({id:w.id},l))));
}
// V-078: con el catálogo ya cargado, un tipo elegido sin ningún concepto activo no se puede capturar.
export const tipoSinConceptosCaptura=(catalog,category)=>Boolean(category&&Array.isArray(catalog)&&catalog.length&&!catalog.some(i=>i.category===category));
export function erroresFormularioCaptura(form,catalog,{contextId,customerId,today,maximoPorLinea=null,cantidadesSinCambio=new Set(),esLaboratorio=true,guias=[],soloPrecio=false}={}){
 // `soloPrecio` deja solo las faltas que cambian el cálculo de los montos (cliente, dentista, dentición, concepto, cantidad y piezas, los
 // mismos datos que entran a `firmaPrecioMontos`); tono, color, textos, fechas, dudas y paciente no ocultan los montos (David, 2026-12-08).
 const errors=soloPrecio?[]:erroresTextosCaptura({patient:form.header.patient_reference,instructions:form.header.instructions,works:form.works});
 if(!contextId)errors.push('Selecciona el contexto de captura.');if(!customerId)errors.push('Selecciona el cliente responsable.');
 if(!soloPrecio&&!form.header.patient_reference.trim())errors.push('Escribe el nombre o referencia del paciente.');
 if(!form.header.requesting_dentist_id)errors.push('Selecciona el dentista solicitante.');if(!form.header.dentition)errors.push('Selecciona la dentición.');
 if(!soloPrecio&&form.header.received_at&&!instanteRecepcion(form.header.received_at))errors.push('Revisa la fecha y hora de recepción.');
 if(!form.works.length)errors.push('Agrega al menos un trabajo.');
 for(const [i,w]of form.works.entries()){
  if(!w.catalog_item_id&&tipoSinConceptosCaptura(catalog,w.category))errors.push(mensajeTipoSinConceptos(w.category,esLaboratorio)); // V-078: no deja guardar
  else if(!w.catalog_item_id)errors.push(`Selecciona el concepto principal del trabajo ${i+1}.`);
  const qty=errorCantidadTrabajo(w.quantity);if(qty)errors.push(`Trabajo ${i+1}: ${qty}`);
  const sinTono=soloPrecio||esTrabajoBarraCaptura(w)?null:faltaTonoDeGuiaCaptura(w,guias);if(sinTono)errors.push(form.works.length>1?`Trabajo ${i+1}: ${sinTono[0].toLowerCase()}${sinTono.slice(1)}`:sinTono); // en Barras lo dice BAR-11 («elige el color»)
  if(!soloPrecio&&longitudTexto(w.dentist_questions??'')>LIMITE_DUDAS_BARRA)errors.push(`Trabajo ${i+1}: las dudas admiten hasta ${LIMITE_DUDAS_BARRA} caracteres; acórtalas para guardar.`);
  if(!soloPrecio&&w.requested_due_date&&today&&w.requested_due_date<today)errors.push(`La fecha deseada del trabajo ${i+1} (${fechaLab(w.requested_due_date)}) ya pasó. Elige hoy o una fecha posterior.`);
 }
 if(!soloPrecio&&form.header.requested_due_date&&today&&form.header.requested_due_date<today)errors.push(mensajeFechaDeseadaPasada(form.header.requested_due_date));
 if(form.header.dentition&&form.works.every(w=>w.catalog_item_id))errors.push(...validarCapturaOdontograma(odontogramaFormularioCaptura(form),catalogoEditor(catalog),{tope_por_linea:maximoPorLinea,cantidades_sin_cambio:cantidadesSinCambio}).errors.map(e=>e.mensaje));
 return errors;
}
// Faltas que ocultan los montos: las de todo campo que entra a `firmaPrecioMontos` (CAMPOS_PRECIO_TRABAJO: concepto, cantidad, piezas, pruebas y detalles).
// `montos-previos` guarda la orden en un savepoint con las mismas reglas, así que datos inválidos serían un 4xx y no una cotización.
export function erroresPrecioCaptura(form,catalog,opciones,{catalogoBoca=catalog,politicaPruebas=null}={}){
 return [...erroresFormularioCaptura(form,catalog,{...opciones,soloPrecio:true}),
  ...form.works.flatMap(w=>erroresPlanCaptura(w.planned_proofs??[],politicaPruebas,{textoLibre:true})),...erroresPruebasSimplesCaptura(form.works),...choquesBocaCaptura(form.works,catalogoBoca)];
}
// Barra fija de la captura (rediseño opción 2, David 2026-10-18): trabajos, piezas marcadas y fecha deseada.
const PAPEL_TARJETA={pilar_puente:'pilar',pontico:'póntico',unidad:'pieza',diente_repuesto:'repuesto',pilar_removible:'gancho'};
const TIPO_PONTICO={anatomico:'anatómico',reducido:'reducido',prensado:'prensado'},TIPO_PILAR={corona_completa:'corona completa',cofia:'cofia'};
// Piezas de un trabajo para su tarjeta: el tipo de póntico que falta se avisa (CA-055), no se inventa.
// Texto de cobro de la maqueta aprobada (David, 2026-10-28), por unidad de cobro del concepto.
const COBRO_CAPTURA={pieza:'Se cobra por pieza marcada',unidad_puente:'Se cobra por unidad del puente',papel_puente:'Se cobra por papel en el puente',aparato:'Se cobra por aparato',arcada:'Se cobra por arcada',protesis:'Se cobra por prótesis',gancho:'Se cobra por gancho',cantidad:'Se cobra por cantidad',celda:'Se cobra por celda de la tabla de precios',incluido:'Incluido, sin cobro propio'};
export function piezasTrabajoCaptura(work){
 return (work?.lines??[]).flatMap(l=>(l.teeth??[]).map(t=>{
  const papel=PAPEL_TARJETA[t.role]??(t.role?t.role.replaceAll('_',' '):null),tipo=t.role==='pontico'?TIPO_PONTICO[t.pontic_type]??'sin tipo':t.role==='pilar_puente'&&t.abutment_type?TIPO_PILAR[t.abutment_type]:null;
  return {tooth:t.tooth,texto:`${t.tooth}${papel?` · ${papel}`:''}${tipo?` (${tipo})`:''}`,falta:t.role==='pontico'&&!t.pontic_type};
 })).sort((a,b)=>a.tooth-b.tooth);
}
export function pendientesBarraCaptura(form){
 return (form.works??[]).flatMap((w,i)=>piezasTrabajoCaptura(w).filter(p=>p.falta).map(p=>`tipo de póntico del ${p.tooth} (trabajo ${i+1})`));
}
// «Revise antes de guardar» de la maqueta: piezas sin marcar, dentista sin elegir y pónticos sin tipo.
// `conEscaneo`: la orden nueva ya tiene un archivo o enlace preparado; el servidor exige algo enviado o un escaneo.
export function avisosRevisionCaptura(form,{nueva=false,conEscaneo=false}={}){
 const conceptos=(form.works??[]).flatMap((w,i)=>w.catalog_item_id?[]:[`Trabajo ${i+1}: elige ${w.category?'':'el tipo y '}el concepto principal.`]);
 const piezas=(form.works??[]).flatMap((w,i)=>w.category&&!piezasTrabajoCaptura(w).length?[`Trabajo ${i+1}: marca sus piezas en el odontograma.`]:[]);
 return [...conceptos,...piezas,...(form.header?.requesting_dentist_id?[]:['Elige el dentista solicitante.']),...pendientesBarraCaptura(form).map(x=>`Falta el ${x}.`)];
}
// R-133 (DEC-CAP-82): registrar o enviar exige algo enviado o un escaneo; guardar el borrador o publicar el presupuesto, no.
// En una orden nueva falta lo que se ve aquí; en un borrador guardado el escaneo puede estar ya en sus archivos: se recuerda, no bloquea.
export const faltaEnviadoCaptura=(form,{conEscaneo=false}={})=>!conEscaneo&&!(form.sent_items??[]).length?['Marca «Lo que envía el dentista/clínica» o agrega un escaneo en «Subir archivo».']:[];
export function recomendacionesRevisionCaptura(form,{borrador=false}={}){
 return borrador&&faltaEnviadoCaptura(form).length?['Para registrarla hace falta marcar «Lo que envía el dentista/clínica» o tener un escaneo en «Archivos y escaneos».']:[];
}
export function resumenBarraCaptura(form){
 const works=form.works??[],teeth=new Set(works.flatMap(w=>(w.lines??[]).flatMap(l=>(l.teeth??[]).map(t=>t.tooth))));
 const partes=[`${works.length} ${works.length===1?'trabajo':'trabajos'}`,`${teeth.size} ${teeth.size===1?'pieza':'piezas'}`];
 if(form.header?.requested_due_date)partes.push(`Fecha deseada ${fechaLab(form.header.requested_due_date)}`);
 const pendientes=pendientesBarraCaptura(form);
 if(pendientes.length)partes.push(`${pendientes.length} ${pendientes.length===1?'pendiente':'pendientes'}: ${pendientes.join(', ')}`);
 return partes.join(' · ');
}
export function estadoCapturaConfirmada(receipt,previous=null){return {...previous,...receipt,cycle:{...(previous?.cycle??{}),review_status:receipt.review_status??'borrador'}};}
export function formularioDesdeOrdenCaptura(order){
 return {priority:order.cycle?.priority??'normal',sent_items:order.sent_items??[],header:{...blankHeader(),...order.header,received_at:fechaRecepcionLocal(order.header?.received_at)},tooth_states:order.tooth_states??[],works:(order.works??[]).map(w=>({...w,id:w.client_work_key??w.work_id??w.id,work_id:w.work_id??w.id,revision:String(w.work_revision??w.revision??'1'),category:w.category??'',catalog_item_version:String(w.catalog_item_version),quantity:String(w.quantity),description:w.description??'',instructions:w.instructions??'',requested_due_date:w.requested_due_date??'',lines:w.lines??[]}))};
}
function TextoCaptura({helpId,label,value,onChange,max,rows=3,disabled=false,placeholder,ariaLabel}){
 const length=longitudTexto(value),over=length>max;
 return <label data-help-id={helpId} data-capture-instance={helpId}>{label}<textarea data-capture-id="captura.captura-orden-page.campo-01" rows={rows} value={value??''} onChange={e=>onChange(e.target.value)} disabled={disabled} aria-invalid={over} placeholder={placeholder} aria-label={ariaLabel}/><small data-capture-id="captura.captura-orden-page.error-contador-texto" data-capture-kind="error" className={over?'captura-error':''}>{length.toLocaleString('es-MX')} / {max.toLocaleString('es-MX')} caracteres{over?' · Acorte el texto para guardar.':''}</small></label>;
}

export default function CapturaOrdenPage(){
 const navigate=useNavigate();
 // La barra fija de abajo cambia de alto (con «Motivo del cambio» casi se duplica); el odontograma, también fijo, descuenta su
 // alto real para que la barra no tape la arcada inferior.
 const barraObservador=useRef(null);
 const barraRef=useCallback(el=>{barraObservador.current?.disconnect();barraObservador.current=null;
  if(!el||typeof ResizeObserver==='undefined')return;const pagina=el.closest('.captura-orden-page');
  barraObservador.current=new ResizeObserver(()=>pagina?.style.setProperty('--captura-barra-alto',`${Math.ceil(el.getBoundingClientRect().height)}px`));
  barraObservador.current.observe(el);},[]);
 // Only confirmed mechanical route updates bypass the blocker; ordinary SPA/POP navigation does not.
 const internalNavigation=useRef(false);
 const navigateInternally=useCallback(fn=>{internalNavigation.current=true;try{return fn();}finally{internalNavigation.current=false;}},[]);
 const {id:routeId}=useParams(),[params,setParams]=useSearchParams();const id=routeId??params.get('orden')??null,contextId=params.get('context')??'',duplicateSource=params.get('duplicar')??null;
 // Guardar una orden nueva pone su id en la URL y ese mismo comando ya la vuelve a leer. El router aplica la URL como
 // transición, así que el efecto de carga por id puede llegar después: vaciaría `saved`, desmontaría el panel de archivos
 // y perdería lo que se escribió en él (CI 2026-11-24, captura-portal-cotizacion). Esta marca le dice que esa orden ya llegó.
 // Se compara con el id vigente (no con el del render en que empezó el comando): si la URL ya trae esa orden, el efecto no
 // correrá y la marca no se pone, para que no quede vieja.
 const ordenLeidaAlGuardar=useRef(null),idVigente=useRef(id);idVigente.current=id;
 const ponerOrdenGuardadaEnUrl=useCallback(orderId=>{if(orderId!==idVigente.current)ordenLeidaAlGuardar.current=orderId;navigateInternally(()=>setParams({context:contextId,orden:orderId},{replace:true}));},[contextId,navigateInternally,setParams]);
 const avisoErrorRef=useRef(null),avisoErroresRef=useRef(null),avisarAlGuardar=useRef(false);const [contexts,setContexts]=useState([]),[session,setSession]=useState(null),[customerId,setCustomerId]=useState(''),[refs,setRefs]=useState(null),[catalog,setCatalog]=useState([]),[form,setForm]=useState(nuevoFormularioCaptura),[saved,setSaved]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[errors,setErrors]=useState([]),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
 // Las ediciones de tipo, material y dientes recalculan los estados en boca a partir de los toques; cargar una orden la deja como viene.
 const catalogoRef=useRef(catalog);catalogoRef.current=catalog;
 const editarForm=useCallback(v=>setForm(f=>{const n=v(f);return n===f?f:{...n,tooth_states:estadosBocaCaptura(n.works,catalogoRef.current,n.tooth_states)};}),[]);
 // Al abrir una orden guardada, lo que envía el dentista/clínica (por orden) se reparte en los trabajos que lo admiten.

 const [quickDentistPending,setQuickDentistPending]=useState(false);
 const [helpTopic,setHelpTopic]=useState('captura.editor');
 const [duplicate,setDuplicate]=useState(null);
 const [duplicationView,setDuplicationView]=useState(null);const duplicationWarning=!saved?avisoDuplicacionActual(form,duplicationView):null;
 const [recoveryRequired,setRecoveryRequired]=useState(false);
 const [budgetPending,setBudgetPending]=useState({busy:false,uncertain:false,recovery:false});
 const onPendingBudget=useCallback(next=>setBudgetPending(next),[]);
 const budgetIncomplete=Object.values(budgetPending).some(Boolean);
 const [statePending,setStatePending]=useState({busy:false,uncertain:false,recovery:false});
 const onPendingState=useCallback(next=>setStatePending(next),[]);
 const [workCancellationPending,setWorkCancellationPending]=useState({busy:false,uncertain:false,confirmedUnread:false});
 const onPendingWorkCancellation=useCallback(next=>setWorkCancellationPending(next),[]);
 const stateActionIncomplete=Object.values(statePending).some(Boolean);
 const workCancellationIncomplete=Object.values(workCancellationPending).some(Boolean);
 const stateIncomplete=stateActionIncomplete||workCancellationIncomplete;
 const [reviewPending,setReviewPending]=useState({busy:false,uncertain:false});
 const onPendingReview=useCallback(next=>setReviewPending(next),[]);
 const reviewIncomplete=Object.values(reviewPending).some(Boolean);
 const onReviewCompleted=useCallback(async()=>{if(!id||!contextId)return;const loaded=await api(`/captura/ordenes/${id}`,{headers:{'X-Order-Context':contextId}});setSaved(loaded);const fresh=formularioDesdeOrdenCaptura(loaded);baseline.current=JSON.stringify(fresh);setForm(fresh);},[id,contextId]);
 const [repetitionPending,setRepetitionPending]=useState({busy:false,uncertain:false,confirmedUnread:false});
 const onPendingRepetition=useCallback(next=>setRepetitionPending(next),[]);
 const repetitionIncomplete=Object.values(repetitionPending).some(Boolean);
 const onRepetitionCreated=useCallback(({order_id,context_id,order})=>{setRepetitionPending({busy:false,uncertain:false,confirmedUnread:false});setSaved(order);const next=formularioDesdeOrdenCaptura(order);baseline.current=JSON.stringify(next);setForm(next);navigateInternally(()=>navigate(`/ordenes/${order_id}?context=${context_id}`));},[navigate,navigateInternally]);
 const [exocadPending,setExocadPending]=useState({busy:false,uncertain:false,confirmedUnread:false});
 const onPendingExocad=useCallback(next=>setExocadPending(next),[]);
 const exocadIncomplete=Object.values(exocadPending).some(Boolean);
 const [printPending,setPrintPending]=useState({busy:false,uncertain:false});
 const onPendingPrint=useCallback(next=>setPrintPending(next),[]);
 const printIncomplete=Object.values(printPending).some(Boolean);
 const [changeRequestsPending,setChangeRequestsPending]=useState({busy:false,uncertain:false,confirmedUnread:false});
 const onPendingChangeRequests=useCallback(next=>setChangeRequestsPending(next),[]);
 const [changeProposalEditing,setChangeProposalEditing]=useState(false);
 const changeRequestsBusy=Object.values(changeRequestsPending).some(Boolean),changeRequestsIncomplete=changeRequestsBusy||changeProposalEditing;
 const [workValidityPending,setWorkValidityPending]=useState({busy:false,uncertain:false,confirmedUnread:false});
 const onPendingWorkValidity=useCallback(next=>setWorkValidityPending(next),[]);
 const workValidityIncomplete=Object.values(workValidityPending).some(Boolean);
 const [productionChangePending,setProductionChangePending]=useState({busy:false,uncertain:false,confirmedUnread:false});
 const onPendingProductionChange=useCallback(next=>setProductionChangePending(next),[]);
 const productionChangeIncomplete=Object.values(productionChangePending).some(Boolean);
 const [proofPending,setProofPending]=useState(false);
 const onPendingProofs=useCallback(pending=>setProofPending(pending),[]);
 const [filePending,setFilePending]=useState({pending:0,uploading:0,failed:0,uncertain:0});
 const onPendingFiles=useCallback(next=>setFilePending(next),[]);
 const filesIncomplete=['pending','uploading','failed','uncertain'].some(k=>filePending[k]>0);
 const mensajeArchivosPendientes=()=>filePending.nombres?.length?textoSubidasPendientes({n:filePending.nombres.length,lista:filePending.nombres}):'Completa o retira de la cola los archivos pendientes antes de enviar.';
 const preparationRef=useRef(null),[hasStaged,setHasStaged]=useState(false),[mediaFieldErrors,setMediaFieldErrors]=useState([]),[directConfirmation,setDirectConfirmation]=useState(null),[preparingDirect,setPreparingDirect]=useState(false);
 const [reason,setReason]=useState('');
 const [nativeEditing,setNativeEditing]=useState(false),[nativePending,setNativePending]=useState(false);
 const onNativePending=useCallback(v=>setNativePending(Boolean(v.busy||v.uncertain||v.recovery)),[]);
 const onNativeEditing=useCallback((value,meta={})=>{setNativeEditing(value);if(!value&&meta.discard!==false&&saved){const next=formularioDesdeOrdenCaptura(saved);baseline.current=JSON.stringify(next);setForm(next);setReason('');}},[saved]);
 const onNativeReceipt=useCallback(receipt=>{setSaved(old=>estadoCapturaConfirmada(receipt,old));setRecoveryRequired(true);setNotice('Edición registrada. Falta recuperar el pedido.');},[]);
 const onNativeCompleted=useCallback((receipt,fresh)=>{setSaved(fresh);setRecoveryRequired(false);setNativeEditing(false);const next=formularioDesdeOrdenCaptura(fresh);baseline.current=JSON.stringify(next);setForm(next);setReason('');setNotice('Cambios del pedido registrados.');},[]);
 const onChangeProposalEditing=useCallback((value,meta={})=>{setChangeProposalEditing(value);if(!value&&meta.discard!==false&&saved){const next=formularioDesdeOrdenCaptura(saved);baseline.current=JSON.stringify(next);setForm(next);}},[saved]);
 const [casePending,setCasePending]=useState(false);const onCasePending=useCallback(v=>setCasePending(Boolean(v.busy||v.uncertain||v.confirmedUnread)),[]);
 const [conversionEditing,setConversionEditing]=useState(false);
 const [quoteChanges,setQuoteChanges]=useState(null);
 const onConversionEditing=useCallback((value,meta={})=>{setConversionEditing(value);if(!value&&meta.discard!==false&&saved){const fresh=formularioDesdeOrdenCaptura(saved);baseline.current=JSON.stringify(fresh);setForm(fresh);}},[saved]);
 const onConversionReceipt=useCallback(receipt=>{setSaved(old=>estadoCapturaConfirmada(receipt,old));setRecoveryRequired(true);setNotice('Conversión registrada. Falta recuperar los datos actuales.');},[]);
 const onConversionCompleted=useCallback((receipt,fresh)=>{setSaved(fresh);setRecoveryRequired(false);setConversionEditing(false);const next=formularioDesdeOrdenCaptura(fresh);baseline.current=JSON.stringify(next);setForm(next);setReason('');setNotice('Presupuesto convertido en pedido para revisión del laboratorio.');},[]);
 const baseline=useRef(null);if(baseline.current===null)baseline.current=JSON.stringify(form);
 // Un contexto que solo consulta no pide las listas: lo enviado se reparte con los trabajos que la orden ya trae.
 const soloConsulta=Boolean(saved&&contexts.length&&contexts.find(c=>c.context_id===contextId)?.can_capture!==true);
 useEffect(()=>{const tecnico=refs?.technical_catalog??(soloConsulta?[]:null);if(!tecnico)return;const lista=tecnico.filter(t=>t.catalog_key==='elementos_enviados');
  baseline.current=JSON.stringify(repartirGuardadoCaptura(JSON.parse(baseline.current),lista));setForm(f=>repartirGuardadoCaptura(f,lista));},[refs,soloConsulta,form.sent_items]);
const dirty=huellaCaptura(form)!==huellaCaptura(baseline.current);
 const [clinicalReport,setClinicalReport]=useState(null);
 // Paso 4 · Colorímetro: las guías de color vigentes de Configuración (144), las mismas que valida el servidor al guardar.
 const [guias,setGuias]=useState([]);
 useEffect(()=>{let live=true;setGuias([]);if(!contextId)return;api('/captura/colores',{headers:{'X-Order-Context':contextId}}).then(d=>{if(live)setGuias(d.items??[]);}).catch(()=>{});return()=>{live=false;};},[contextId]);
 // El reporte se pide una vez por versión de la orden: recargar la orden con las mismas revisiones trae un arreglo `works`
 // nuevo, pero no cambia la firma y no repite la petición.
 const clinicalReportKey=saved?.order_id?[saved.order_id,saved.revision,saved.header_revision,...(saved.works??[]).map(w=>`${w.work_id}:${w.work_revision}`)].join('|'):'';
 useEffect(()=>{setClinicalReport(null);if(!saved?.order_id||!contextId||dirty)return;let active=true;api(`/captura/ordenes/${saved.order_id}/reporte-clinico`,{headers:{'X-Order-Context':contextId}}).then(report=>{if(active)setClinicalReport(report);}).catch(()=>{});return()=>{active=false;};},[clinicalReportKey,contextId,dirty]);// eslint-disable-line react-hooks/exhaustive-deps
 const clinicalReportCurrent=Boolean(!dirty&&clinicalReport&&String(clinicalReport.order_revision)===String(saved?.revision)&&String(clinicalReport.header_revision)===String(saved?.header_revision)&&clinicalReport.work_revisions?.length===(saved?.works??[]).length&&(saved?.works??[]).every(w=>clinicalReport.work_revisions?.some?.(v=>v.work_id===w.work_id&&String(v.revision)===String(w.work_revision))));
 const attempt=useRef(null),inFlight=useRef(false),submitPreparing=useRef(false),seq=useRef(0);const {enviarComando}=useCommand();
 const contextGroups=useMemo(()=>gruposContextos(contexts),[contexts]);
 const selected=contexts.find(c=>c.context_id===contextId),labContext=['lab_staff','lab_admin','technician'].includes(selected?.kind),labEconomy=Boolean(session?.lab_capabilities?.includes('ordenes.economia')||session?.lab_capabilities?.includes('finanzas.leer')),options={headers:{'X-Order-Context':contextId}};
 const fixedCustomer=selected?.customer?.id??'',chosenCustomer=fixedCustomer||customerId;
 // Recepción global (David, 2026-10-30): el doctor se elige de todos los clientes y el cliente sale de él; la lista se conserva mientras recargan las referencias.
 // ARR-06: los dentistas se buscan en el servidor (GET /captura/dentistas, con límite); aquí solo se recuerda el elegido.
 const contextoPrevio=useRef(contextId);
 const [dentistaElegido,setDentistaElegido]=useState(null),[altaDentistaAbierta,setAltaDentistaAbierta]=useState(false);
 const doctorGlobal=labContext&&!fixedCustomer;
 const elegirDoctor=value=>{const [cust,dent]=value?value.split('|'):['',''];if(cust&&cust!==customerId)setCustomerId(cust);header('requesting_dentist_id',dent??'');};
 const dentistaId=form.header.requesting_dentist_id??'',dentistaGuardadoId=saved?.header?.requesting_dentist_id;
 const clienteDeBusqueda=doctorGlobal?(saved?chosenCustomer:''):chosenCustomer;
 const idDentista=d=>doctorGlobal?`${d.customer_id}|${d.id}`:d.id;
 const consultaDentistas=(q,extra={})=>{const p=new URLSearchParams({context_id:contextId,limit:'20',...extra});if(clienteDeBusqueda&&!extra.customer_id)p.set('customer_id',clienteDeBusqueda);if(q)p.set('q',q);return api(`/captura/dentistas?${p}`,{headers:{'X-Order-Context':contextId}}).then(r=>r.items);};
 const buscarDentistas=q=>contextId?consultaDentistas(q):Promise.resolve([]);
 const resolverDentista=async valor=>{const [cust,dent]=doctorGlobal&&valor.includes('|')?valor.split('|'):[null,valor];return (await consultaDentistas('',{id:dent,...(cust?{customer_id:cust}:{})}))[0]??null;};
 const dentistaActual=dentistaId&&dentistaElegido?.id===dentistaId?dentistaElegido:null;
 const dentistaGuardado=dentistaGuardadoId&&dentistaGuardadoId===dentistaId?{id:dentistaGuardadoId,display_name:saved.header.requesting_dentist_name??dentistaGuardadoId,customer_id:chosenCustomer,customer_kind:null,branch_name:saved.header.customer_branch_name}:null;
 const permission=selected?.can_capture===true&&selected?.permissions?.includes('orders.create'),cycle=saved?.cycle??saved,readOnly=Boolean(saved&&(cycle.review_status&&cycle.review_status!=='borrador'&&!nativeEditing&&!changeProposalEditing||cycle.published_at&&!labContext&&!conversionEditing&&!nativeEditing&&!changeProposalEditing||cycle.discarded_at))||Boolean(id&&!saved),editorLocked=casePending||nativePending||quickDentistPending||busy||preparingDirect||uncertain||readOnly||recoveryRequired||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||changeRequestsBusy||workValidityIncomplete||productionChangeIncomplete;
 const catalogClinical=[...(saved?.replacement_material_catalog??[]),...catalog];
 // El concepto con el que se guardó el trabajo, cuando el catálogo de hoy ya no lo tiene o trae otra versión.
 const conceptoGuardado=w=>{const vigente=catalog.find(x=>x.id===w.catalog_item_id);if(!w.catalog_item_id||vigente&&String(vigente.revision??vigente.current_version??vigente.version)===String(w.catalog_item_version))return null;
  return saved?.saved_concepts?.find(x=>x.id===w.catalog_item_id&&String(x.revision)===String(w.catalog_item_version))??null;};
 const cantidadesSinCambio=cantidadesSinCambioCaptura(form,saved);
 const portalMoney=contextoMonetarioPortal(selected),portalDraft=Boolean(saved?.order_id&&!cycle.published_at&&cycle.review_status==='borrador');
 const portalRequest=solicitudVistaPortal({mode:saved?.order_id?'envio':'nuevo',body:payloadCaptura(form,contextId,chosenCustomer),order:saved,contextId});
 const validatePortal=()=>erroresFormularioCaptura(form,catalogClinical,{contextId,customerId:chosenCustomer,today:refs?.laboratory_today,maximoPorLinea:refs?.tope_por_linea,cantidadesSinCambio,esLaboratorio:['lab_staff','lab_admin','technician'].includes(selected?.kind),guias}).concat(erroresElementosCaptura(form.sent_items??[]),...form.works.map(w=>erroresPlanCaptura(w.planned_proofs??[],refs?.proof_policy,{textoLibre:true})),erroresPruebasSimplesCaptura(form.works),choquesBocaCaptura(form.works,catalog));
 const portalQuote=useCotizacionPortal({request:portalRequest,enviarComando,money:true,enabled:portalMoney&&(!saved||portalDraft)&&!readOnly&&!busy&&!uncertain&&!recoveryRequired&&!reviewIncomplete&&!budgetIncomplete&&!stateIncomplete&&!repetitionIncomplete&&!(printIncomplete||exocadIncomplete)&&!changeRequestsIncomplete&&!workValidityIncomplete&&(!saved||!dirty)&&!filesIncomplete&&!proofPending,validate:validatePortal});
 // David, 2026-12-07: el laboratorio con acceso económico ve el monto de cada rubro mientras captura (orden nueva o guardada).
 const montosPermitidos=Boolean(labContext&&labEconomy&&permission&&!readOnly&&(!saved||!dirty));
 const montosLab=useMontosLaboratorio({enabled:montosPermitidos,contextId,saved,body:saved?null:payloadCaptura(form,contextId,chosenCustomer),valid:Boolean(saved)||(Boolean(chosenCustomer)&&erroresPrecioCaptura(form,catalogClinical,{contextId,customerId:chosenCustomer,today:refs?.laboratory_today,maximoPorLinea:refs?.tope_por_linea,cantidadesSinCambio,esLaboratorio:['lab_staff','lab_admin','technician'].includes(selected?.kind),guias},{catalogoBoca:catalog,politicaPruebas:refs?.proof_policy}).length===0),refreshToken:`${saved?.revision??''}:${saved?.admin_revision??''}:${saved?.commercialAccess?.commercialRevision??''}`,enviarComando});
 const quotePending=portalQuote.busy||portalQuote.uncertain,locked=editorLocked||quotePending;
 const navigationPending=casePending||nativePending||busy||preparingDirect||uncertain||quickDentistPending||recoveryRequired||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||printIncomplete||exocadIncomplete||changeRequestsIncomplete||workValidityIncomplete||filesIncomplete||proofPending||quotePending||hasStaged;
 // Única excepción a la regla única de cambios sin guardar (David, 2026-11-22; FUERA_DE_LA_REGLA en lib/recargaSegura.js):
 // Captura conserva su propio flujo de salida y sus avisos al cerrar la pestaña; esta marca solo impide la recarga automática.
 useCambiosSinGuardar('captura',dirty||navigationPending);
 const blocker=useBlocker(useCallback(({currentLocation,nextLocation})=>!internalNavigation.current&&(dirty||navigationPending)&&(currentLocation.pathname!==nextLocation.pathname||currentLocation.search!==nextLocation.search),[dirty,navigationPending]));
 const [savingExit,setSavingExit]=useState(false);
 const conversionEdit={...payloadCaptura(form,contextId,chosenCustomer),expected_revision:String(saved?.revision??'1'),reason:reason.trim()};
 const validateConversion=()=>validatePortal().concat(!reason.trim()||longitudTexto(reason)>500?['Escribe un motivo de 1 a 500 caracteres para la propuesta.']:[]);
 const changeProposal=Object.fromEntries(Object.entries(payloadCaptura(form,contextId,chosenCustomer)).filter(([key])=>!['context_id','customer_id'].includes(key)));
 const onChangeRequestCompleted=useCallback(async receipt=>{await onReviewCompleted(receipt);if(receipt?.status==='abierta')setChangeProposalEditing(false);},[onReviewCompleted]);
 useEffect(()=>{let active=true;Promise.all([api('/session'),api('/captura/contextos')]).then(([s,c])=>{if(active){setSession(s);setCsrfToken(s.csrf_token);setContexts(c.items);}}).catch(e=>{if(active)setError(describeError(e));}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[]);
 // Un único contexto que permite capturar (por ejemplo, la recepción del laboratorio) se elige solo al abrir una captura nueva.
 useEffect(()=>{if(contextId||id||duplicateSource)return;const unico=contextoUnico(contexts);if(unico)setParams(p=>{const n=new URLSearchParams(p);n.set('context',unico);return n;},{replace:true});},[contexts,contextId,id,duplicateSource,setParams]);
 useEffect(()=>{
  // Solo al cambiar de contexto se vacían las referencias; al elegir otro doctor (otro cliente) se conservan hasta que lleguen las nuevas, para que los avisos de arriba no parpadeen y empujen la pantalla.
  const request=++seq.current;if(contextoPrevio.current!==contextId){setRefs(null);setCatalog([]);}contextoPrevio.current=contextId;setError('');
  if(!selected||selected.can_capture!==true){setLoading(false);return;}
  setLoading(true);const query=new URLSearchParams({context_id:contextId,...(chosenCustomer?{customer_id:chosenCustomer}:{})});
  Promise.all([api(`/captura/referencias?${query}`,{headers:{'X-Order-Context':contextId}}),api('/captura/catalogo',{headers:{'X-Order-Context':contextId}})]).then(([r,c])=>{if(request===seq.current){setRefs(r);setCatalog(c.items.filter(i=>i.definition?.enabled!==false&&['principal','material','extra'].includes((i.definition??i).concept_class)));}}).catch(e=>{if(request===seq.current){setRefs(null);setCatalog([]);setError(describeError(e));if(e.status===403){setSaved(null);setForm(nuevoFormularioCaptura());}}}).finally(()=>{if(request===seq.current)setLoading(false);});
 },[selected,contextId,chosenCustomer]);
 useEffect(()=>{
  const yaLeida=ordenLeidaAlGuardar.current===id;ordenLeidaAlGuardar.current=null;
  let active=true;if(!id||!contextId||yaLeida)return;setChangeProposalEditing(false);setLoading(true);setSaved(null);
  api(`/captura/ordenes/${encodeURIComponent(id)}`,{headers:{'X-Order-Context':contextId}}).then(o=>{if(active){setSaved(o);setRecoveryRequired(false);setCustomerId(o.customer_id);const loaded=formularioDesdeOrdenCaptura(o);baseline.current=JSON.stringify(loaded);setForm(loaded);}}).catch(e=>{if(active){setSaved(null);setForm(nuevoFormularioCaptura());setError(describeError(e));}}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};
 },[id,contextId]);
 useEffect(()=>{
  if(id||!duplicateSource||!contextId)return;let active=true;setLoading(true);setSaved(null);
  api(`/captura/ordenes/${encodeURIComponent(duplicateSource)}/duplicacion`,{headers:{'X-Order-Context':contextId}}).then(result=>{if(!active)return;setDuplicationView({...result,source_order_id:duplicateSource});setCustomerId(result.proposal.customer_id);const next=formularioDuplicacionCaptura(result.proposal);setForm(next);setRecoveryRequired(false);setNotice('Captura nueva precargada. Revisa conceptos vigentes, datos clínicos, fechas, elementos y pruebas antes de guardar.');setErrors(result.notices.map(n=>n.message));setLoading(false);navigateInternally(()=>setParams({context:contextId},{replace:true}));}).catch(e=>{if(active){setDuplicationView(null);setForm(nuevoFormularioCaptura());setError(describeError(e));}}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};
 },[id,duplicateSource,contextId,setParams,navigateInternally]);
 useEffect(()=>{if(!dirty&&!navigationPending)return;const prevent=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',prevent);return()=>window.removeEventListener('beforeunload',prevent);},[dirty,navigationPending]);
 const [celdasCerradas,setCeldasCerradas]=useState(()=>new Set());
 // Nota interna al crear (David, 2026-12-06): viaja con el primer guardado o el registro de la orden del laboratorio.
 const [notaInicial,setNotaInicial]=useState('');
 // R-237: la ventana se abre al escribir o cambiar la fecha deseada de una orden con varios trabajos.
 const header=(key,value)=>{setForm(f=>({...f,header:{...f.header,[key]:value}}));};
 // PRO-19 c: la propuesta toma en cuenta los escaneos preparados y, en una orden guardada, la entrada que ya tiene.
 const conEscaneoEntrada=hasStaged||saved?.entry_mode_effective==='digital',entradaSugerida=entradaSugeridaCaptura(form,{conEscaneo:conEscaneoEntrada});
 const avisosImplantesBarra=implantesQueSonBarraCaptura(form).map(f=>avisoImplantesBarraCaptura(f,{laboratorio:labContext}));
 const avisosRevision=avisosRevisionCaptura(form,{nueva:!(saved?.order_id??saved?.id),conEscaneo:hasStaged});
 const formularioBloqueado=locked||loading||!permission||!chosenCustomer&&!doctorGlobal;
 // Hay un solo panel de archivos; vive en un nodo propio que se mueve al paso 9 del trabajo donde se pide (el primero al
 // abrir), para no perder lo preparado si se quita o reordena un trabajo. Llega con ese trabajo elegido (217).
 // Con el formulario bloqueado (orden en revisión, etc.) el panel sigue activo: se muestra fuera del fieldset deshabilitado.
 const zonaArchivos=useMemo(()=>document.createElement('div'),[]);
 const ranuraArchivos=useCallback(el=>{if(el&&zonaArchivos.parentNode!==el)el.appendChild(zonaArchivos);},[zonaArchivos]);
 const [trabajoArchivos,setTrabajoArchivos]=useState(null);
 const indiceArchivos=Math.max(0,form.works.findIndex(w=>w.id===trabajoArchivos));
 const agregarTrabajo=()=>{const nuevo=nuevoTrabajoCaptura();setForm(f=>({...f,works:[...f.works,nuevo]}));};
 const quitarTrabajo=w=>{if(window.confirm('¿Quitar este trabajo de la orden aún no guardada?'))editarForm(f=>{const works=f.works.filter(x=>x.id!==w.id);return{...f,works,sent_items:unionEnviadosCaptura(works)};});};
 const changeWorkType=(work,nextType)=>{
  if(work.category===nextType)return;
  if(nativeEditing&&work.work_id){setNotice(mensajeTipoNoCambiaDespuesDeEnviar);return;}
  const details=resumenDescarteTipo(work);
  if(details.length&&!window.confirm(mensajeConfirmarCambioTipo(details,nextType)))return;
  const after={...form,works:form.works.map(item=>item.id===work.id?{...item,category:nextType,catalog_item_id:'',catalog_item_version:'',lines:[],planned_proofs:[],plan_edited:false,sent_items:[]}:item)};after.sent_items=unionEnviadosCaptura(after.works);
  editarForm(()=>after);
 };
 const restart=()=>{setDuplicationView(null);setSaved(null);setHasStaged(false);setMediaFieldErrors([]);setDirectConfirmation(null);const blank=nuevoFormularioCaptura();baseline.current=JSON.stringify(blank);setForm(blank);setErrors([]);setNotice('');setCustomerId('');};
 const selectContext=value=>{if(quickDentistPending)return;if(hasStaged||form.header.patient_reference||form.works.some(w=>w.catalog_item_id)){if(!window.confirm('Cambiar el contexto descarta los datos y archivos preparados de esta pantalla. ¿Continuar?'))return;}restart();navigateInternally(()=>setParams({context:value}));};
 const sendAttempt=async()=>{
  if(inFlight.current||!attempt.current)return;inFlight.current=true;setBusy(true);setError('');setErrors([]);setQuoteChanges(null);setDuplicate(null);let confirmed=false;
  try{const a=attempt.current,result=await enviarComando(a.path,a.body,{headers:a.headers});confirmed=true;setUncertain(false);attempt.current=null;
   if(a.action==='save'){setSaved(old=>estadoCapturaConfirmada(result,old));setRecoveryRequired(true);if(!id&&result.order_id&&blocker.state!=='blocked')ponerOrdenGuardadaEnUrl(result.order_id);const loaded=await api(`/captura/ordenes/${result.order_id}`,{headers:a.headers});setSaved(loaded);setRecoveryRequired(false);setForm(()=>{const updated=formularioDesdeOrdenCaptura(loaded);baseline.current=JSON.stringify(updated);return updated;});setNotice((loaded.cycle??loaded).published_at?'Cambios del presupuesto guardados. La clínica ya ve esta versión.':'Borrador privado guardado. Aún no está enviado.');window.dispatchEvent(new Event(EVENTO_ORDEN_GUARDADA));if(!id&&result.order_id&&blocker.state!=='blocked')ponerOrdenGuardadaEnUrl(result.order_id);}
   else if(a.action==='direct'){setHasStaged(false);setMediaFieldErrors([]);setDirectConfirmation({action:a.body.action,folio:result.folio,quote_valid_until:result.quote_valid_until,works:(result.works??[]).map((work,index)=>{const source=form.works.find(item=>item.id===work.client_work_key),concept=catalog.find(item=>item.id===source?.catalog_item_id);return {number:index+1,client_work_key:work.client_work_key,work_id:work.work_id,label:concept?.definition?.display_name??concept?.display_name??source?.description??source?.category??'Trabajo'};})});setSaved(s=>estadoCapturaConfirmada(result,s));setRecoveryRequired(true);if(result.order_id&&blocker.state!=='blocked')ponerOrdenGuardadaEnUrl(result.order_id);const loaded=await api(`/captura/ordenes/${result.order_id}`,{headers:a.headers});setSaved(loaded);setRecoveryRequired(false);setForm(()=>{const updated=formularioDesdeOrdenCaptura(loaded);baseline.current=JSON.stringify(updated);return updated;});setNotice(a.body.action==='publicar'?'Presupuesto publicado.':a.body.action==='registrar_aceptar'?'Orden registrada y aceptada.':a.body.action==='enviar'?'Pedido enviado al laboratorio.':'Orden registrada.');window.dispatchEvent(new Event(EVENTO_ORDEN_GUARDADA));}
   else{setSaved(s=>({...s,...result,cycle:{...(s?.cycle??{}),review_status:result.review_status,folio:result.folio}}));setRecoveryRequired(true);const loaded=await api(`/captura/ordenes/${result.order_id}`,{headers:a.headers});setSaved(loaded);setRecoveryRequired(false);setForm(()=>{const updated=formularioDesdeOrdenCaptura(loaded);baseline.current=JSON.stringify(updated);return updated;});setNotice(selected?.kind!=='lab_staff'?'Pedido registrado: esperando la aceptación del laboratorio.':'Orden enviada para revisión del laboratorio.');}
   return true;
  }catch(e){if(confirmed){setRecoveryRequired(true);setError('La acción quedó registrada. Recupera los datos actuales antes de continuar; no crees otra intención.');}else{setUncertain(Boolean(e.incierto));setError(describeError(e));setDuplicate(e.body?.duplicate??null);if(e.code==='ARCHIVOS_DESACTUALIZADOS')setMediaFieldErrors(e.body?.field_errors??[]);if(e.code==='COTIZACION_CAMBIO'){setQuoteChanges(e.body?.quote_changes??null);portalQuote.clear();}if(!e.incierto)attempt.current=null;}return false;}
  finally{setBusy(false);inFlight.current=false;}
 };
 const save=async e=>{e.preventDefault();avisarAlGuardar.current=true;if(locked||conversionEditing||changeProposalEditing||quickDentistPending)return;if(!saved&&hasStaged){setError('Descarta los archivos y enlaces preparados antes de guardar un borrador.');return;}const found=erroresFormularioCaptura(form,catalogClinical,{contextId,customerId:chosenCustomer,today:refs?.laboratory_today,maximoPorLinea:refs?.tope_por_linea,cantidadesSinCambio,esLaboratorio:['lab_staff','lab_admin','technician'].includes(selected?.kind),guias});found.push(...erroresElementosCaptura(form.sent_items??[]),...form.works.flatMap(w=>erroresPlanCaptura(w.planned_proofs??[],refs?.proof_policy,{textoLibre:true})),...erroresPruebasSimplesCaptura(form.works),...choquesBocaCaptura(form.works,catalog));setErrors(found);if(found.length)return;
  const existing=saved?.order_id??saved?.id;
  if(existing&&(!reason.trim()||longitudTexto(reason)>500)){setErrors(['Escribe el motivo del cambio (1 a 500 caracteres).']);return;}
  if(!existing&&portalMoney&&!portalQuote.valid){setError('Consulta y acepta el costo actual antes de guardar.');return;}
  attempt.current={action:'save',path:existing?`/captura/ordenes/${encodeURIComponent(existing)}`:'/captura/ordenes',body:{...payloadCaptura(form,contextId,chosenCustomer),...(!existing&&portalMoney?{quote_reference:portalQuote.view.result.quote_reference}:{}),...(!existing&&duplicationView?.source_order_id?{duplicate_source_id:duplicationView.source_order_id}:{}),...(!existing&&labContext&&notaInicial.trim()?{internal_note:notaInicial.trim()}:{}),...(labContext&&(!existing||state==='borrador')?{priority:form.priority??'normal'}:{}),...(existing?{expected_revision:String(saved.revision),reason:reason.trim()}:{})},headers:options.headers};return await sendAttempt();
 };
 const saveAndLeave=async()=>{if(savingExit||navigationPending||readOnly||nativeEditing||conversionEditing||changeProposalEditing||blocker.state!=='blocked')return;setSavingExit(true);try{const savedSuccessfully=await save({preventDefault(){}});if(savedSuccessfully)blocker.proceed();else blocker.reset();}finally{setSavingExit(false);}};
 const submit=async()=>{const orderId=saved?.order_id??saved?.id;if(!orderId||busy||submitPreparing.current||uncertain||recoveryRequired||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||changeRequestsIncomplete||workValidityIncomplete)return;if(filesIncomplete||proofPending){setError(filesIncomplete?mensajeArchivosPendientes():'Completa o retira de la cola los archivos pendientes antes de enviar.');return;}if(dirty){setError(labContext?'Guarda los cambios del borrador antes de registrarlo.':'Guarda los cambios del borrador antes de enviarlo.');return;}
  const barra=faltantesBarraCaptura(form).map(f=>f.mensaje);if(barra.length){setErrors(barra);return;} // BAR-11
  if(portalMoney&&!portalQuote.valid){setError('Consulta y acepta el costo actual antes de enviar.');return;}
  submitPreparing.current=true;
  setBusy(true);setError('');let attachment_ids,scan_link_ids;
  try{const [files,links]=await Promise.all([api(`/archivos?entidad=orden&id=${encodeURIComponent(orderId)}&incluir_retirados=1`,options),api(`/captura/ordenes/${encodeURIComponent(orderId)}/escaneos`,options)]);
   attachment_ids=(files.items??[]).filter(file=>!file.withdrawn).map(file=>file.id);
   scan_link_ids=(links.items??[]).filter(link=>link.current).map(link=>link.id);
  }catch(e){setError(`No se pudo comprobar la lista de archivos y enlaces: ${describeError(e)}`);setBusy(false);submitPreparing.current=false;return;}
  setBusy(false);
  attempt.current={action:'submit',path:`/captura/ordenes/${encodeURIComponent(orderId)}/enviar`,body:{context_id:contextId,expected_revision:String(saved.revision),attachment_ids,scan_link_ids,...(portalMoney?{quote_reference:portalQuote.view.result.quote_reference}:{})},headers:options.headers};submitPreparing.current=false;await sendAttempt();
 };
 // Lo que falta para registrar, publicar o enviar: la misma lista que usa «Registrar orden» al pulsarlo y que decide si el botón se habilita (una sola fuente).
 const faltantesAlta=action=>{const found=erroresFormularioCaptura(form,catalogClinical,{contextId,customerId:chosenCustomer,today:refs?.laboratory_today,maximoPorLinea:refs?.tope_por_linea,cantidadesSinCambio,esLaboratorio:['lab_staff','lab_admin','technician'].includes(selected?.kind),guias});found.push(...erroresElementosCaptura(form.sent_items??[]),...form.works.flatMap(w=>erroresPlanCaptura(w.planned_proofs??[],refs?.proof_policy,{textoLibre:true})),...erroresPruebasSimplesCaptura(form.works),...choquesBocaCaptura(form.works,catalog),...(action!=='publicar'?faltantesBarraCaptura(form).map(f=>f.mensaje):[]),...(action!=='publicar'&&!saved?faltaEnviadoCaptura(form,{conEscaneo:hasStaged}):[]),...(action!=='publicar'&&!saved?faltaEntradaCaptura(form,{conEscaneo:hasStaged}):[])); return found;};
 const direct=async action=>{
  if(saved||locked||quickDentistPending||submitPreparing.current||!permission||!chosenCustomer)return;
  avisarAlGuardar.current=true;
  const found=faltantesAlta(action);setErrors(found);if(found.length)return;
  if(filesIncomplete||proofPending){setError(filesIncomplete?mensajeArchivosPendientes():'Completa o retira de la cola los archivos pendientes antes de registrar.');return;}
  if(portalMoney&&!portalQuote.valid){setError('Consulta y acepta el costo actual antes de enviar.');return;}
  const quoteReference=portalMoney?portalQuote.view.result.quote_reference:null;
  submitPreparing.current=true;setPreparingDirect(true);setError('');setMediaFieldErrors([]);
  let media;try{media=await preparationRef.current.prepareForSubmit();}catch(e){setError(describeError(e));setPreparingDirect(false);submitPreparing.current=false;return;}
  setPreparingDirect(false);submitPreparing.current=false;
  attempt.current={action:'direct',path:'/captura/ordenes/alta-directa',body:{...payloadCaptura(form,contextId,chosenCustomer),...media,action,...(action!=='enviar'&&labContext&&notaInicial.trim()?{internal_note:notaInicial.trim()}:{}),...(action!=='enviar'&&labContext?{priority:form.priority??'normal'}:{}),...(portalMoney?{quote_reference:quoteReference}:{})},headers:options.headers};
  await sendAttempt();
 };
 // David (2026-10-18): un aviso de error que queda fuera de la vista hacía parecer que Guardar y Registrar no hacían nada.
 // Solo tras pulsar Guardar o Registrar: un error de una carga en segundo plano no mueve la pantalla.
 useEffect(()=>{if(!avisarAlGuardar.current||busy||preparingDirect)return;avisarAlGuardar.current=false;const el=errors.length?avisoErroresRef.current:error?avisoErrorRef.current:null;if(!el)return;el.scrollIntoView?.({block:'center'});el.focus?.({preventScroll:true});},[errors,error,busy,preparingDirect]);
 const setPrincipal=(w,item)=>{if(w.lines.some(l=>l.teeth.length||l.connectors.length||l.material_item_id||l.clinical_data)&&!window.confirm('Cambiar el concepto sustituye las líneas clínicas de este trabajo. ¿Continuar?'))return;editarForm(f=>seleccionarPrincipalCaptura(f,w.id,item));};
 const state=cycle?.review_status??(saved?'borrador':null),savedId=saved?.order_id??saved?.id;
 const recomendaciones=recomendacionesRevisionCaptura(form,{borrador:Boolean(savedId)&&state==='borrador'&&!cycle?.published_at});
 // David, 2026-11-19: en borrador no salen Crear repetición, Solicitudes de cambio, Retirar o restaurar trabajos ni Pruebas de
 // los trabajos; ya registrada, cada uno solo cuando aplica (el panel se oculta si no hay nada que hacer).
 const registrada=Boolean(savedId&&state&&state!=='borrador');
 useEffect(()=>{if(savedId)setNotaInicial('');},[savedId]);
  const camposBloqueados=locked||loading||!permission||!chosenCustomer,guardarBloqueado=camposBloqueados||!refs||form.works.some(w=>faltaTonoDeGuiaCaptura(w,guias)&&!esTrabajoBarraCaptura(w))||nativeEditing||conversionEditing||changeProposalEditing||!saved&&(hasStaged||portalMoney&&!portalQuote.valid),altaBloqueada=camposBloqueados||!refs||filesIncomplete||proofPending,faltantesRegistro=!saved&&permission&&selected&&chosenCustomer&&refs?unirFaltasCaptura(avisosRevision,faltantesAlta(labContext?'registrar':'enviar')):[],faltantesPublicar=!saved&&permission&&labContext&&labEconomy&&chosenCustomer&&refs?faltantesAlta('publicar'):[],queFalta=lista=>lista.length?`Falta: ${lista[0].replace(/\.$/,'')}${lista.length>1?` (y ${lista.length-1} más)`:''}.`:undefined;
 // Borrador guardado: en el laboratorio se registra desde el encabezado y el resumen, como antes de guardarlo (T05, R-225).
 const enviarBorrador=!!saved&&state==='borrador'&&permission&&accionPermitidaCaptura(saved,'editar_borrador'),faltantesBorrador=enviarBorrador&&labContext?unirFaltasCaptura(avisosRevision,faltantesAlta('registrar')):[],envioBloqueado=quotePending||faltantesBorrador.length>0||portalMoney&&!portalQuote.valid||busy||uncertain||dirty||readOnly||filesIncomplete||proofPending||recoveryRequired||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||changeRequestsIncomplete||workValidityIncomplete;
 // «Terminar orden para aprobar» (David, 2026-12-07): para el laboratorio el panel de edición va hasta arriba, bajo el encabezado; la clínica lo conserva abajo.
 const panelEdicion=savedId&&selected?<EdicionPublicaOrdenPanel key={`editPublic:${savedId}:${contextId}`} order={saved} context={selected} capabilities={saved.editing_access} edit={conversionEdit} editing={nativeEditing} onEditingChange={onNativeEditing} enviarComando={enviarComando} onReceipt={onNativeReceipt} onCompleted={onNativeCompleted} onPendingChange={onNativePending} validate={selected?.kind==='lab_staff'?validatePortal:validateConversion} disabled={conversionEditing||quotePending||busy||uncertain||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||changeRequestsIncomplete||workValidityIncomplete||filesIncomplete||proofPending}/>:null;
 // «+ Nuevo dentista» vive en la lista de «Nombre del doctor» (David, 2026-12-08): en recepción global para una clínica o un independiente; con un cliente fijo, solo si es clínica.
 const puedeAltaDentista=Boolean(permission&&selected?.kind==='lab_staff'&&session?.lab_capabilities?.includes('dentistas.gestionar')&&(doctorGlobal||selected?.customer?.kind==='clinic'));
 const clinicasAlta=doctorGlobal?(refs?.customers??[]).filter(c=>c.kind==='clinic'):(selected?.customer?[{id:selected.customer.id,display_name:selected.customer.display_name}]:[]);
 return <main data-capture-id="captura.captura-orden-page.pantalla-01" id="captura-maqueta" data-help-id="captura.editor" className="captura-orden-page captura-maqueta" onFocusCapture={event=>{const anchor=event.target.closest('[data-help-id]');if(anchor&&!anchor.closest('aside[data-help-id="captura.ayuda"]')){const guide=guiaParaAnclaCaptura(anchor.dataset.helpId);if(guide)setHelpTopic(guide.id);}}}><AyudaCaptura topic={helpTopic}/>{blocker.state==='blocked'&&<SalidaCapturaDialog pending={navigationPending} saving={savingExit} canSave={!readOnly&&!nativeEditing&&!conversionEditing&&!changeProposalEditing&&!locked} onStay={()=>{if(!savingExit)blocker.reset();}} onDiscard={()=>{if(!navigationPending&&!savingExit)blocker.proceed();}} onSave={saveAndLeave}/>}<header className="captura-encabezado"><div className="captura-encabezado-fila"><div className="captura-encabezado-texto"><p className="captura-encabezado-ruta">Órdenes</p><h1>Captura de orden</h1></div><div className="captura-encabezado-acciones">{selected?.can_capture===true&&selected?.permissions?.includes('orders.read')&&selected?.permissions?.includes('orders.create')&&<button type="button" className="captura-boton-duplicar" title={savedId?undefined:'Guarda la orden para poder duplicarla.'} disabled={!savedId||busy||uncertain||dirty||recoveryRequired||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||printIncomplete||exocadIncomplete||changeRequestsIncomplete||workValidityIncomplete} onClick={()=>{restart();navigate(`/ordenes?context=${contextId}&duplicar=${savedId}`);}}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>Duplicar orden</button>}</div></div>{session&&<small className="captura-solo-lector" data-capture-id="captura.captura-orden-page.mensaje-01" data-capture-kind="mensaje">Sesión: {session.display_name}</small>}<nav className="captura-pestanas" aria-label="Navegación de Captura"><span aria-current="page">Nueva orden</span>{labContext&&session?.lab_capabilities?.includes('ordenes.revisar')&&<Link to="/captura/por-aceptar">Por aceptar</Link>}</nav></header>{selected?.kind==='lab_staff'&&panelEdicion}<AvisoConfiguracionCaptura habilitado={labContext} pendiente={refs?.configuracion_pendiente} capacidades={session?.lab_capabilities??[]}/>{duplicationWarning&&<p data-capture-id="captura.captura-orden-page.estado-01" role="status" data-help-id="captura.editor" data-validation-code="V-224">{duplicationWarning}</p>}
  {selected&&selected.can_capture!==true&&<p data-capture-id="captura.captura-orden-page.estado-02" role="status">Este contexto conserva lectura de órdenes anteriores, pero no permite capturar otra orden. {contextGroups.captura.length?'Elige una recepción explícita.':'Para capturar, la administración debe darte un rol que cree órdenes en Configuración → Usuarios («Gestionar roles…»).'}</p>}{loading&&<p className="captura-estado-carga" data-capture-id="captura.captura-orden-page.estado-03" role="status">Cargando referencias autorizadas…</p>}{error&&<p ref={avisoErrorRef} tabIndex={-1} data-capture-id="captura.captura-orden-page.error-01" data-help-id="captura.errores" role="alert" className="captura-error">{error}</p>}{notice&&<p data-capture-id="captura.captura-orden-page.estado-04" role="status">{notice}</p>}
  {dirty&&duplicate?.visible?.length>0&&<p data-capture-id="captura.captura-orden-page.estado-05" role="status">Conserva los cambios antes de abrir otra orden. Puedes usar «Guardar borrador» y después volver a elegir la coincidencia.</p>}
  {duplicate?.visible?.length>0&&<section data-capture-id="captura.captura-orden-page.pantalla-02" aria-label="Órdenes coincidentes autorizadas">{duplicate.visible.filter(v=>v.order_id).map(v=><div key={v.order_id}><button type="button" disabled={!puedeNavegarCaptura({dirty,pending:casePending||busy||uncertain})} onClick={()=>navigate(`/ordenes/${v.order_id}?context=${contextId}`)}>Ver la orden {v.folio}</button>{v.can_repeat&&<button type="button" disabled={!puedeNavegarCaptura({dirty,pending:casePending||busy||uncertain})} onClick={()=>navigate(`/ordenes/${v.order_id}?context=${contextId}#repeticion`)}>Crear como repetición de {v.folio}</button>}</div>)}</section>}
  {recoveryRequired&&saved?.order_id&&<button type='button' disabled={busy} onClick={async()=>{try{const loaded=await api(`/captura/ordenes/${saved.order_id}`,options);setSaved(loaded);const fresh=formularioDesdeOrdenCaptura(loaded);baseline.current=JSON.stringify(fresh);setForm(fresh);setRecoveryRequired(false);setError('');}catch(e){setError(describeError(e));}}}>Recuperar la orden registrada</button>}
  {uncertain&&<section data-capture-id="captura.captura-orden-page.pantalla-03" data-help-id="captura.resultado-incierto" className="captura-reintento" aria-label="Resultado pendiente"><p data-capture-id="captura.captura-orden-page.estado-envio-incierto" role="status">El envío pudo quedar registrado. Conserva esta pantalla y reintenta exactamente la misma intención; no inicies otra orden.</p><button type="button" disabled={busy} onClick={sendAttempt}>Comprobar el mismo envío</button></section>}
  {/* Captura simplificada (David, 2026-10-30): con un solo contexto no se pregunta; el cliente sale del doctor. */}
  {(!selected||contexts.length!==1)&&<section className="captura-contexto captura-tarjeta"><label data-help-id="captura.contexto">Contexto de captura<select data-capture-id="captura.captura-orden-page.campo-02" value={contextId} disabled={casePending||busy||uncertain||quickDentistPending||quotePending||Boolean(id)||Boolean(saved)} onChange={e=>selectContext(e.target.value)}><option value="">Selecciona el contexto</option>{contextGroups.captura.length>0&&<optgroup label="Para capturar órdenes">{contextGroups.captura.map(c=><option key={c.context_id} value={c.context_id}>{etiquetaContexto(c)}</option>)}</optgroup>}{contextGroups.consulta.length>0&&<optgroup label="Solo consulta de órdenes anteriores">{contextGroups.consulta.map(c=><option key={c.context_id} value={c.context_id}>{etiquetaContexto(c)} · solo consulta</option>)}</optgroup>}</select></label>
   {!loading&&!error&&contexts.length===0&&<p data-capture-id="captura.captura-orden-page.estado-sin-contexto" data-testid="captura-sin-contexto" role="status">Tu usuario no tiene un contexto de captura. Para capturar órdenes del laboratorio, la administración debe darte un rol que cree órdenes en Configuración → Usuarios («Gestionar roles…»).</p>}
  </section>}
  {selected&&['clinic_admin','independent_dentist','clinic_staff','clinic_dentist'].includes(selected.kind)&&selected.permissions?.includes('orders.read')&&selected.permissions?.includes('orders.economy.read')&&<CuentaPortalCaptura key={`cuenta-${contextId}`} contextId={contextId}/>}
  {selected?.kind==='clinic_admin'&&<PreciosDentistasCaptura key={`precios-${contextId}`} contextId={contextId}/>}
  {errors.length>0&&<section ref={avisoErroresRef} tabIndex={-1} data-capture-id="captura.captura-orden-page.error-02" data-help-id="captura.errores" role="alert" className="captura-error"><h2>Revisa los datos antes de guardar</h2><ul>{errors.map((e,i)=><li data-capture-id="captura.captura-orden-page.error-detalle" data-capture-kind="error" data-capture-instance={e} key={i}>{e}</li>)}</ul></section>}
  {selected&&!permission&&!saved&&<p data-capture-id="captura.captura-orden-page.estado-sin-captura" data-help-id="captura.contexto" role="status" className="captura-bloqueo">Este contexto no permite crear órdenes: los campos quedan bloqueados.{contextGroups.captura.length?' Elige un contexto del grupo «Para capturar órdenes».':''}</p>}
  {directConfirmation&&<section data-capture-id="captura.captura-orden-page.pantalla-04" aria-label="Confirmación de alta" className="captura-acuse"><h2>{directConfirmation.action==='publicar'?'Presupuesto publicado':directConfirmation.action==='registrar_aceptar'?'Orden registrada y aceptada':'Orden registrada'}</h2><p data-capture-id="captura.captura-orden-page.mensaje-02" data-capture-kind="mensaje">Folio: {directConfirmation.folio??'Pendiente de asignar'}</p>{directConfirmation.action==='publicar'&&<p data-capture-id="captura.captura-orden-page.mensaje-03" data-capture-kind="mensaje">Válido hasta: {directConfirmation.quote_valid_until?fechaLab(directConfirmation.quote_valid_until):'Consulta su vigencia'}</p>}<ul aria-label="Trabajos registrados">{directConfirmation.works.map(work=><li key={work.client_work_key??work.work_id}>Trabajo {work.number}: {work.label}</li>)}</ul></section>}
  {saved&&<section data-capture-id="captura.captura-orden-page.pantalla-estado-orden" data-help-id="captura.estado" className="captura-acuse"><h2>{state==='borrador'?'Borrador guardado':'Estado de la orden'}</h2><p data-capture-id="captura.captura-orden-page.estado-ciclo" role="status">{cycle?.folio??'Sin folio asignado'} · {cycle?.status_label??state}</p>{(ref=>ref&&<p data-capture-id="captura.captura-orden-page.estado-repeticion-origen" data-capture-kind="estado">{ref.orderId?<Link to={`/ordenes/${ref.orderId}?context=${contextId}`}>{ref.texto}</Link>:ref.texto}</p>)(referenciaRepeticionEncabezadoCaptura(saved.repetition_origin))}{cycle?.indicators?.length>0&&<ul aria-label="Indicadores de la orden">{cycle.indicators.map(indicator=><li data-capture-id="captura.captura-orden-page.estado-indicador" data-capture-kind="estado" data-capture-instance={indicator.code} key={indicator.code}>{indicator.label}</li>)}</ul>}{state!=='borrador'&&saved.works?.some(w=>w.status)&&<ul aria-label="Estado de cada trabajo">{saved.works.filter(w=>w.status).map((w,i)=><li data-capture-id="captura.captura-orden-page.estado-trabajo" data-capture-kind="estado" data-capture-instance={w.work_id} key={w.work_id}>{`Trabajo ${i+1}: ${w.display_name??w.description??'Sin nombre'} · ${w.status_label??w.status} · ${w.committed_due_date?`Fecha compromiso: ${textoFechaCaptura(w.committed_due_date)}`:'Compromiso por confirmar'}`}</li>)}</ul>}<span hidden data-order-id={savedId}/>{enviarBorrador&&!labContext&&<button type="button" data-help-id="captura.enviar" onClick={submit} disabled={envioBloqueado}>Enviar esta orden para revisión del laboratorio</button>}</section>}
  <AcuseEnvioCaptura order={saved} context={selected} dirty={dirty} pending={loading||navigationPending} report={clinicalReport} reportCurrent={clinicalReportCurrent}/>
  {clinicalReportCurrent&&(clinicalReport?.warnings??[]).filter(x=>x.code==='V-155'&&x.deduccion&&!celdasCerradas.has(`${x.trabajo}:${x.linea}`)).map(x=><AvisoCeldaInactiva key={`${x.trabajo}:${x.linea}`} tipo={x.deduccion.concepto} extension={x.deduccion.extension} desde={x.deduccion.desde} hasta={x.deduccion.hasta} dientes={x.deduccion.dientes} ganchos={x.deduccion.ganchos} puedeActivar={Boolean(session?.lab_capabilities?.includes('catalogo.gestionar'))} onActivar={()=>window.open('/?modulo=configuracion&pestana=catalogos','_blank','noopener')} onCerrar={()=>setCeldasCerradas(c=>new Set([...c,`${x.trabajo}:${x.linea}`]))}/>)}
  {portalMoney&&quoteChanges&&<section data-capture-id="captura.captura-orden-page.pantalla-05" aria-label="Cambios en la cotización vista"><p data-capture-id="captura.captura-orden-page.mensaje-05" data-capture-kind="mensaje">Total anterior: {dineroCaptura(quoteChanges.previous_total)} · Actual: {dineroCaptura(quoteChanges.current_total)}</p><ul>{(quoteChanges.lines??[]).map((line,i)=><li key={line.line_key??i}>Renglón {i+1}: {dineroCaptura(line.previous_amount)} → {dineroCaptura(line.current_amount)}</li>)}</ul></section>}
  {selected&&<div className="captura-pagina"><div className="captura-pagina-principal"><form id="captura-orden-form" data-help-id="captura.guardar" onSubmit={save} onKeyDown={e=>{if(bloquearEnterCampoCaptura(e))e.preventDefault();}} noValidate><fieldset className="captura-formulario" disabled={formularioBloqueado}><legend className="captura-solo-lector">Datos de la orden</legend><div className="captura-principal">
   <div className="captura-datos captura-tarjeta captura-simple-datos">
    <div className="captura-dentista">
   <label data-help-id="captura.dentista"><span className="captura-paso-titulo"><span className="captura-paso-num" aria-hidden="true">1</span>Nombre del doctor</span><SelectorBusqueda ariaLabel="Dentista solicitante" comparar={(a,b)=>compararDentistas({nombre:a.display_name,cliente:a.customer_name},{nombre:b.display_name,cliente:b.customer_name})} inputProps={{'data-capture-id':'captura.captura-orden-page.campo-05'}} clave={`${contextId}|${clienteDeBusqueda}`} buscar={buscarDentistas} resolver={resolverDentista} idDe={idDentista} elegido={dentistaActual??dentistaGuardado} etiqueta={d=>doctorGlobal&&d.customer_kind==='clinic'?`${d.display_name} · ${d.customer_name}`:d.display_name} vacio={altaDentistaAbierta?'Nuevo dentista':'Selecciona el doctor'} accionInicial={puedeAltaDentista?{etiqueta:'+ Nuevo dentista',onElegir:()=>setAltaDentistaAbierta(true)}:null} value={doctorGlobal?(dentistaId?`${chosenCustomer}|${dentistaId}`:''):dentistaId} onChange={(v,item)=>{setDentistaElegido(item);doctorGlobal?elegirDoctor(v):header('requesting_dentist_id',v);}} disabled={!saved&&hasStaged||altaDentistaAbierta}/>{!saved&&hasStaged&&<small data-capture-id="captura.captura-orden-page.mensaje-06" data-capture-kind="mensaje">Descarta los archivos preparados antes de cambiar de dentista.</small>}</label>
   <div className="captura-dentista-reserva">
   {chosenCustomer&&<p className="captura-simple-ayuda" data-capture-id="captura.captura-orden-page.mensaje-cliente" data-capture-kind="mensaje" data-help-id="captura.cliente">Cliente: {selected.customer?.display_name??(dentistaElegido?.customer_id===chosenCustomer?dentistaElegido.customer_name:undefined)??refs?.customers?.find(c=>c.id===chosenCustomer)?.display_name}</p>}
   {altaDentistaAbierta&&puedeAltaDentista&&<AltaRapidaDentista contextId={contextId} abierto clinicas={clinicasAlta} clinicaInicial={refs?.customers?.find(c=>c.id===chosenCustomer)?.kind==='clinic'?chosenCustomer:''} permitirIndependiente={doctorGlobal} independienteDisponible={refs?.independientes_permitidos!==false} disabled={locked||loading||!saved&&hasStaged} onPendingChange={setQuickDentistPending} onCerrar={()=>setAltaDentistaAbierta(false)} onCreated={creado=>{setDentistaElegido(creado);if(doctorGlobal)elegirDoctor(`${creado.customer_id}|${creado.id}`);else header('requesting_dentist_id',creado.id);setNotice('Dentista vinculado y seleccionado. Los datos de la orden permanecen en pantalla.');}}/>}
   {(dentistaActual?.branch_name??(form.header.requesting_dentist_id===saved?.header?.requesting_dentist_id?saved?.header?.customer_branch_name:null))&&<p data-capture-id="captura.captura-orden-page.mensaje-07" data-capture-kind="mensaje">Sucursal del dentista: {dentistaActual?.branch_name??saved?.header?.customer_branch_name}</p>}</div></div>
   <div className="captura-datos-paciente">
   <TextoCaptura helpId="captura.paciente" label={<span className="captura-paso-titulo"><span className="captura-paso-num" aria-hidden="true">2</span>Nombre del paciente</span>} ariaLabel="Nombre o referencia del paciente" placeholder="Nombre o referencia del paciente" value={form.header.patient_reference} max={300} rows={1} onChange={v=>header('patient_reference',v)}/>
   {/* Prioridad de la orden (David, 2026-12-06): Normal o Alta, la fija el laboratorio al crearla; registrada, se cambia en la revisión. */}
   {labContext&&(!saved||state==='borrador')&&<label data-help-id="captura.prioridad" className="captura-simple-campo captura-prioridad"><span>Prioridad de la orden</span><select data-capture-id="captura.captura-orden-page.campo-prioridad" aria-label="Prioridad de la orden" value={form.priority??'normal'} onChange={e=>{const v=e.target.value;setForm(f=>({...f,priority:v}));}}><option value="normal">Normal</option><option value="alta">Alta</option></select></label>}
   </div>
   <EntradaOrdenCaptura valor={form.header.entry_mode||''} sugerida={entradaSugerida} disabled={locked||soloConsulta} avisarPendiente={!saved} onChange={v=>header('entry_mode',v)}/>
   {/* Fechas (David, 2026-12-06): el alta ya no pide fecha de recepción, fecha deseada ni hora deseada. Una orden guardada
       muestra su recepción y, al editar un pedido enviado, permite registrar la llegada del trabajo. */}
   {labContext&&saved&&<div className="captura-campos captura-simple-fechas"><div data-help-id="captura.fechas.recepcion" className="captura-recepcion"><span className="captura-recepcion-titulo">Fecha de recepción</span><div className="captura-recepcion-caja">{saved.header?.received_at?<strong data-capture-id="captura.captura-orden-page.estado-recepcion">{textoRecepcionCaptura(saved.header.received_at)}</strong>
    :nativeEditing&&state&&state!=='borrador'?<label className="captura-checkbox"><input data-capture-id="captura.captura-orden-page.campo-06" type="checkbox" checked={Boolean(form.header.received_at)} onChange={e=>header('received_at',e.target.checked?fechaRecepcionLocal(new Date().toISOString()):'')}/>Registrar la llegada del trabajo al guardar</label>
    :<span data-capture-id="captura.captura-orden-page.mensaje-recepcion" data-capture-kind="mensaje">La pone el sistema al registrar</span>}</div><small className="captura-recepcion-nota">Si el trabajo llegó en otro momento, corrígela en Ajustes administrativos con su motivo.</small></div></div>}
   </div>
   {/* Captura simplificada (maqueta aprobada por David, 2026-10-30): cada trabajo lleva sus instrucciones, pruebas, material y piezas, lo que envía el dentista/clínica y archivos. */}
   <section data-capture-id="captura.captura-orden-page.pantalla-06" data-help-id="captura.trabajos" className="captura-tarjeta captura-seccion-num captura-seccion-trabajos captura-simple-trabajos"><div className="captura-seccion-cabecera"><h2>Trabajos de la orden <span className="captura-simple-cuenta">({form.works.length})</span></h2></div>
    {choquesBocaCaptura(form.works,catalog).map(x=><p role="alert" key={x} data-capture-id="captura.captura-orden-page.choque-boca" data-capture-instance={x}>{x}</p>)}
    {/* BAR-18 a BAR-20 (David, 2026-12-18): aviso, no bloquea el envío; la aceptación sí espera el cambio a Barras. */}
    {avisosImplantesBarra.map(t=><p key={t} role="status" className="captura-aviso-barra" data-capture-instance={t} data-capture-id="captura.captura-orden-page.aviso-implantes-barra" data-capture-kind="mensaje">{t}</p>)}
    {form.works.map((w,i)=><TrabajoCapturaSimple key={w.id} work={w} index={i} guias={guias} terminacionActiva={refs?.terminacion_cervical===true} puedeAgregarImplante={selected?.kind==='lab_staff'&&selected.can_capture===true&&session?.lab_capabilities?.includes('ordenes.crear')===true} onImplanteAgregado={item=>setRefs(r=>r?{...r,technical_catalog:[...(r.technical_catalog??[]).filter(x=>!(x.catalog_key===item.catalog_key&&x.code===item.code)),item]}:r)} ranuraArchivos={i===indiceArchivos&&!formularioBloqueado?ranuraArchivos:null} onArchivosAqui={formularioBloqueado?null:()=>setTrabajoArchivos(w.id)} color={COLORES_TRABAJO_CAPTURA[i%COLORES_TRABAJO_CAPTURA.length]} catalog={catalog} conceptoGuardado={conceptoGuardado(w)} technical={refs?.technical_catalog??[]} policy={refs?.proof_policy} form={form} setForm={editarForm} estado={saved&&w.status_label&&<p data-capture-id="captura.captura-orden-page.mensaje-08" data-capture-instance={w.id} data-capture-kind="mensaje">Estado: {w.status_label} · {ETIQUETAS_FECHAS_CAPTURA.compromiso}: {textoFechaCaptura(w.committed_due_date)}</p>} instrucciones={<TextoCaptura helpId="captura.trabajo.instrucciones" label={null} ariaLabel={`Instrucciones del trabajo ${i+1}`} placeholder={w.category?`Indicaciones del doctor para este trabajo de ${TIPOS_SIMPLES[w.category]}`:'Indicaciones del doctor para este trabajo'} value={w.instructions??''} max={10000} disabled={locked||!w.category} onChange={v=>setForm(f=>({...f,works:f.works.map(x=>x.id===w.id?{...x,instructions:v}:x)}))}/>} onType={changeWorkType} onPrincipal={(work,item)=>setPrincipal(work,item)} onRemove={quitarTrabajo} puedeQuitar={form.works.length>1} disabled={locked}/>)}
    {selected&&permission&&!locked&&<button type="button" className="captura-agregar-trabajo captura-agregar-abajo" onClick={agregarTrabajo}><span aria-hidden="true">+ </span>Agregar trabajo</button>}
   </section>
    </div>
   </fieldset></form>
   {selected&&formularioBloqueado&&<div className="captura-tarjeta captura-archivos-fuera" ref={ranuraArchivos}/>}
 {saved?.return_review&&<section data-capture-id="captura.captura-orden-page.pantalla-08" aria-label="Observaciones de la devolución" data-testid="captura-observaciones-devolucion"><h2>Devuelta para corrección</h2><p data-capture-id="captura.captura-orden-page.mensaje-13" data-capture-kind="mensaje">{saved.return_review.observations}</p>{saved.return_review.flagged_works?.length>0&&<ul>{saved.return_review.flagged_works.map(row=>{const index=saved.works.findIndex(w=>w.work_id===row.work_id);return<li data-capture-instance={row.work_id} key={row.work_id}>Trabajo {index+1}: señalado para corrección{row.return_note&&<p data-capture-id="captura.captura-orden-page.mensaje-14" data-capture-kind="mensaje">{row.return_note}</p>}</li>;})}</ul>}</section>}
 {savedId&&selected&&<fieldset disabled={casePending||nativeEditing||nativePending||conversionEditing||quotePending||busy||uncertain||recoveryRequired||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||changeRequestsIncomplete||workValidityIncomplete}><CapturaChatPanel orderId={savedId} contextId={contextId} cycle={cycle??{}} permissions={{lab:session?.lab_capabilities??[],context:selected.permissions??[]}} works={form.works.map(w=>({id:w.work_id,label:(catalog.find(c=>c.id===w.catalog_item_id)?.definition??{}).display_name??'Trabajo'}))}/></fieldset>}
 {selected?.kind!=='lab_staff'&&panelEdicion}
 {savedId&&selected&&<CasoArchivoOrdenPanel key={`case:${savedId}:${contextId}`} orderId={savedId} contextId={contextId} onCompleted={onReviewCompleted} onPendingChange={onCasePending} disabled={nativeEditing||nativePending||conversionEditing||quotePending||busy||uncertain||dirty||recoveryRequired||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||changeRequestsIncomplete||workValidityIncomplete||filesIncomplete||proofPending}/> }
 {savedId&&selected&&<CotizacionOrdenPanel key={`quote:${savedId}:${contextId}`} order={saved} contextId={contextId} onOrderChange={setSaved} disabled={casePending||nativeEditing||nativePending||conversionEditing||quotePending||busy||uncertain||dirty||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||changeRequestsIncomplete||workValidityIncomplete}/>}
 {savedId&&selected&&<PresupuestoOrdenPanel key={`budget:${savedId}:${contextId}`} order={saved} contextId={contextId} context={selected} conversionEdit={conversionEdit} conversionEditing={conversionEditing} onConversionEditing={onConversionEditing} onConversionCompleted={onConversionCompleted} onReceipt={onConversionReceipt} validateConversion={validateConversion} onCompleted={onReviewCompleted} onPendingChange={onPendingBudget} disabled={casePending||nativeEditing||nativePending||busy||uncertain||quotePending||dirty&&!conversionEditing||reviewIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||changeRequestsIncomplete||workValidityIncomplete||filesIncomplete||proofPending}/> }
 {savedId&&selected&&<RevisionOrdenPanel key={`review:${savedId}:${contextId}`} allowedActions={saved?.allowed_actions??null} order={saved} contextId={contextId} permissions={{lab:session?.lab_capabilities??[]}} onCompleted={onReviewCompleted} onPendingChange={onPendingReview} disabled={recoveryRequired||casePending||nativeEditing||nativePending||conversionEditing||quotePending||busy||uncertain||dirty||budgetIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||changeRequestsIncomplete||workValidityIncomplete||filesIncomplete||proofPending}/> }
 {savedId&&selected?.kind==='lab_staff'&&<AjustesAdministrativosPanel key={`administrative:${savedId}:${contextId}`} order={saved} contextId={contextId} permissions={session?.lab_capabilities??[]} onCompleted={onReviewCompleted} disabled={casePending||nativeEditing||nativePending||conversionEditing||quotePending||busy||uncertain||dirty||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||changeRequestsIncomplete||workValidityIncomplete||filesIncomplete||proofPending}/>}
 {savedId&&selected&&<EstadoOrdenPanel key={`state:${savedId}:${contextId}`} allowedActions={saved?.allowed_actions??null} orderId={savedId} contextId={contextId} orderRevision={saved?.revision} adminRevision={saved?.admin_revision} onCompleted={onReviewCompleted} onPendingChange={onPendingState} disabled={recoveryRequired||casePending||nativeEditing||nativePending||conversionEditing||quotePending||busy||uncertain||dirty||reviewIncomplete||budgetIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||changeRequestsIncomplete||workValidityIncomplete||workCancellationIncomplete||filesIncomplete||proofPending}/> }
 {savedId&&saved?.cycle?.frozen_at&&selected?.kind==='lab_staff'&&session?.lab_capabilities?.includes('ordenes.cancelar')&&<CancelacionTrabajoOrdenPanel key={`cancelWork:${savedId}:${contextId}`} order={saved} contextId={contextId} onCompleted={onReviewCompleted} onPendingChange={onPendingWorkCancellation} disabled={casePending||nativeEditing||nativePending||conversionEditing||quotePending||busy||uncertain||dirty||recoveryRequired||reviewIncomplete||budgetIncomplete||stateActionIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||changeRequestsIncomplete||workValidityIncomplete||productionChangeIncomplete||filesIncomplete||proofPending}/>}
 {savedId&&registrada&&permission&&selected&&<RepeticionOrdenPanel key={`repetition:${savedId}:${contextId}`} orderId={savedId} contextId={contextId} permissions={{lab:session?.lab_capabilities??[]}} canCapture={permission} onCreated={onRepetitionCreated} onPendingChange={onPendingRepetition} disabled={casePending||nativeEditing||nativePending||conversionEditing||quotePending||busy||uncertain||dirty||recoveryRequired||reviewIncomplete||budgetIncomplete||stateIncomplete||filesIncomplete||proofPending}/> }
 {savedId&&selected&&<ExocadOrdenPanel key={`exocad:${savedId}:${contextId}`} order={saved} context={selected} permissions={session?.lab_capabilities??[]} onPendingChange={onPendingExocad} disabled={casePending||nativeEditing||nativePending||conversionEditing||quotePending||busy||uncertain||dirty||recoveryRequired||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||printIncomplete||changeRequestsIncomplete||workValidityIncomplete||filesIncomplete||proofPending}/> }
 {savedId&&selected&&<ImpresionOrdenPanel key={`print:${savedId}:${contextId}`} orderId={savedId} contextId={contextId} onPendingChange={onPendingPrint} disabled={casePending||nativeEditing||nativePending||conversionEditing||quotePending||busy||uncertain||dirty||recoveryRequired||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||filesIncomplete||proofPending}/> }
 {savedId&&registrada&&cycle?.approved_at&&selected&&<SolicitudesCambioOrdenPanel key={`requests:${savedId}:${contextId}`} orderId={savedId} contextId={contextId} onCompleted={onChangeRequestCompleted} onPendingChange={onPendingChangeRequests} proposal={changeProposal} proposalEditing={changeProposalEditing} proposalChanged={dirty} onProposalEditing={onChangeProposalEditing} validateProposal={validatePortal} catalog={catalogClinical} disabled={casePending||nativeEditing||nativePending||busy||uncertain||dirty&&!changeProposalEditing||recoveryRequired||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||filesIncomplete||proofPending||workValidityIncomplete}/> }
 {savedId&&registrada&&selected?.kind==='lab_staff'&&session?.lab_capabilities?.includes('ordenes.gestionar')&&<VigenciaTrabajosOrdenPanel key={`workValidity:${savedId}:${contextId}`} orderId={savedId} contextId={contextId} onCompleted={onReviewCompleted} onPendingChange={onPendingWorkValidity} disabled={casePending||nativeEditing||nativePending||busy||uncertain||dirty||recoveryRequired||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||filesIncomplete||proofPending||changeRequestsIncomplete}/> }
 {savedId&&saved?.cycle?.frozen_at&&selected?.kind==='lab_staff'&&session?.lab_capabilities?.includes('ordenes.gestionar')&&session?.lab_capabilities?.includes('ordenes.revisar')&&<CambioProductivoOrdenPanel key={`productionChange:${savedId}:${contextId}`} order={saved} contextId={contextId} catalog={catalogClinical} technicalCatalog={refs?.technical_catalog??[]} onCompleted={onReviewCompleted} onPendingChange={onPendingProductionChange} disabled={casePending||nativeEditing||nativePending||busy||uncertain||dirty||recoveryRequired||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||filesIncomplete||proofPending||changeRequestsIncomplete||workValidityIncomplete}/>}
 {savedId&&registrada&&selected&&<PruebasOrdenPanel key={`proof:${savedId}:${contextId}`} order={saved} contextId={contextId} onPendingChange={onPendingProofs} disabled={casePending||nativeEditing||nativePending||conversionEditing||quotePending||busy||uncertain||dirty||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||changeRequestsIncomplete||workValidityIncomplete}/>}
 {selected&&createPortal(<fieldset disabled={casePending||nativeEditing||nativePending||conversionEditing||quotePending||busy||preparingDirect||uncertain||recoveryRequired||reviewIncomplete||budgetIncomplete||stateIncomplete||repetitionIncomplete||(printIncomplete||exocadIncomplete)||changeRequestsIncomplete||workValidityIncomplete} className="captura-seccion-archivos captura-archivos-paso">{savedId?<CapturaArchivosPanel key={`${savedId}:${contextId}`} orderId={savedId} contextId={contextId} cycle={cycle??{}} commercialAccess={saved?.commercial_access===true} permissions={{lab:session?.lab_capabilities??[],context:selected.permissions??[]}} actorSide={['lab_staff','lab_admin','technician'].includes(selected.kind)?'laboratorio':'clinica'} actorUserId={session?.user_id} onPendingChange={onPendingFiles} trabajos={(saved?.works??[]).map((w,i)=>({id:w.work_id,n:i+1}))} trabajoElegido={trabajoArchivos&&form.works.length>1?form.works[indiceArchivos]?.work_id??'':''}/>:<PreparacionArchivosCaptura key={`${contextId}:${chosenCustomer}:${form.header.requesting_dentist_id}`} ref={preparationRef} contextId={contextId} customerId={chosenCustomer} dentistId={form.header.requesting_dentist_id} actorSide={labContext?'laboratorio':'clinica'} commercialAccess={portalMoney||labEconomy} fieldErrors={mediaFieldErrors} onPendingChange={onPendingFiles} onHasStaged={setHasStaged}/>}</fieldset>,zonaArchivos)}
 {(savedId||!saved&&labContext)&&['lab_staff','lab_admin','technician'].includes(selected?.kind)&&selected.permissions?.includes('orders.read')&&session?.lab_capabilities?.some(permission=>['ordenes.leer','produccion.leer'].includes(permission))&&<section data-capture-id="captura.captura-orden-page.pantalla-09" aria-label="Notas internas" data-help-id="captura.notas-internas" className="captura-tarjeta captura-seccion-num captura-seccion-notas captura-bajo-formulario"><div className="captura-seccion-cabecera"><h2>Notas internas</h2><p>Solo las ve el laboratorio; la clínica no.</p></div>{savedId?<NotasInternas key={`notes:${savedId}:${contextId}`} ordenId={savedId} cerrada={Boolean(cycle?.cancelled_at||cycle?.delivered_at)}/>:<div className="captura-notas-nueva"><textarea data-capture-id="captura.captura-orden-page.campo-nota-nueva" aria-label="Notas internas" rows={3} maxLength={4000} placeholder="Aviso para tus compañeros del laboratorio" value={notaInicial} disabled={locked} onChange={e=>setNotaInicial(e.target.value)}/><small data-capture-id="captura.captura-orden-page.mensaje-notas-nueva" data-capture-kind="mensaje">Se guarda con la orden, como aviso. {longitudTexto(notaInicial)} / 4,000 caracteres.</small></div>}</section>}
 {savedId&&selected&&<HistoriaOrdenCaptura key={`history:${savedId}:${contextId}`} orderId={savedId} contextId={contextId} refreshToken={saved?.revision}/>}
  </div><aside data-capture-id="captura.captura-orden-page.pantalla-resumen" className="captura-barra" ref={barraRef} aria-label="Resumen y acciones de la orden"><fieldset className="captura-barra-campos" disabled={camposBloqueados}><section className="captura-barra-cotizacion captura-tarjeta"><div className="captura-barra-titulo"><h2>Cotización</h2><span className="captura-barra-insignia" role="status" data-capture-id="captura.captura-orden-page.estado-montos" data-capture-kind="estado" data-help-id="captura.cotizacion">{montosPermitidos&&montosLab.loading?'Calculando…':'Vista previa'}</span></div>
    <p className="captura-solo-lector" data-testid="captura-resumen">{resumenBarraCaptura(form)}</p>
    {portalMoney&&(!saved||portalDraft)&&<VistaCostoPortal view={portalQuote.view} disabled={editorLocked||Boolean(saved&&dirty)||filesIncomplete||proofPending} busy={portalQuote.busy} uncertain={portalQuote.uncertain} error={portalQuote.error} onConsult={portalQuote.consult} onConfirm={portalQuote.confirm} onRetry={portalQuote.retry}/>}
    {/* Maqueta aprobada (David, 2026-10-28): un bloque por trabajo con sus renglones; los importes salen solo de una cotización real, nunca se inventan. */}
    <ul className="captura-barra-trabajos" aria-label="Trabajos en el resumen">{form.works.map((w,i)=>{const c=conceptoGuardado(w)??catalog.find(x=>x.id===w.catalog_item_id),def=c?.definition??c,piezas=[...new Set(w.lines.flatMap(l=>l.teeth.map(t=>t.tooth)))].sort((a,b)=>a-b);return <li key={w.id} style={{'--color-trabajo':COLORES_TRABAJO_CAPTURA[i%COLORES_TRABAJO_CAPTURA.length]}}><strong><span className="captura-barra-punto" aria-hidden="true"/>Trabajo {i+1}</strong>
     {def?<div className="captura-barra-renglon"><span>{def.display_name}<small>{[(COBRO_CAPTURA[def.charge_unit]??'').replace('Se cobra por','Por'),def.charge_unit==='cantidad'?`cantidad ${(w.lines.find(l=>l.line_no===1)??w.lines[0])?.quantity??1}`:null,piezas.length?`piezas ${piezas.join(', ')}`:null].filter(Boolean).join(' · ')||'Según el catálogo'}</small></span></div>:<div className="captura-barra-renglon"><span>{typeof TIPOS_EDITOR[w.category]==='string'?TIPOS_EDITOR[w.category]:TIPOS_EDITOR[w.category]?.label??'Sin tipo'}<small>Sin concepto principal</small></span></div>}
     {montosLab.montos?.trabajos?.[i]&&<div className={`captura-barra-montos${montosLab.desactualizado?' captura-monto-atenuado':''}`} data-testid="captura-montos-trabajo" aria-busy={montosLab.desactualizado||undefined} aria-label={`Importes del trabajo ${i+1}`}>{montosLab.montos.trabajos[i].lineas.map((l,li)=><div className="captura-barra-renglon" key={li} data-testid="captura-monto-renglon"><span>{l.nombre??'Concepto'}<small>{l.estado==='sin_precio'?'Sin precio en la lista':`Cantidad ${l.cantidad}`}</small></span>{l.estado==='sin_precio'?<b>Sin precio</b>:l.importe!=null&&<b>{dineroCaptura(l.importe)}</b>}</div>)}<div className="captura-barra-renglon"><span><strong>Subtotal del trabajo {i+1}</strong></span><b data-testid="captura-monto-subtotal">{montosLab.montos.trabajos[i].subtotal==null?'Sin cotizar':dineroCaptura(montosLab.montos.trabajos[i].subtotal)}</b></div></div>}
     {w.lines.filter(l=>l.line_no>1).map(l=>{const e=catalog.find(x=>x.id===l.catalog_item_id);return <div className="captura-barra-renglon" key={l.line_key}><span>{(e?.definition??e)?.display_name??'Extra'}<small>Cantidad {l.quantity??1}</small></span><b>—</b></div>;})}
     {(w.planned_proofs??[]).filter(p=>!p.cancel_reason&&!['cancelada','cerrada_por_cancelacion'].includes(p.state)).map(p=><div className="captura-barra-renglon" key={p.id??p.client_key}><span>{p.name??'Prueba'}<small>{(()=>{const cobro=w.lines.map(l=>catalog.find(x=>x.id===l.catalog_item_id)).find(x=>x&&p.kind==='catalogo'&&(x.definition??x).charged_proof_code===p.proof_code);return cobro?`Prueba · se cobra en «${(cobro.definition??cobro).display_name}»`:'Prueba · sin cargo propio';})()}</small></span></div>)}</li>;})}</ul>
    {!portalMoney&&<><div className={`captura-barra-total${montosLab.desactualizado?' captura-monto-atenuado':''}`} aria-busy={montosLab.desactualizado||undefined}><span>Total</span><strong data-testid="captura-monto-total" title="El importe sale de la cotización de la orden guardada">{montosLab.montos?(montosLab.montos.total==null?'Sin cotizar':dineroCaptura(montosLab.montos.total)):'—'}</strong></div>{montosLab.montos?.cargos?.length>0&&<p className="captura-barra-nota" data-testid="captura-monto-cargos">Incluye cargos manuales: {montosLab.montos.cargos.map(g=>`${dineroCaptura(g.amount)} (${g.reason})`).join('; ')}.</p>}{montosPermitidos&&!montosLab.montos&&!montosLab.loading&&!saved&&<p className="captura-barra-nota">Completa la orden para ver los montos de cada rubro.</p>}
    <p className="captura-barra-nota">Precio según la lista del cliente.</p></>}
    {saved&&<TextoCaptura helpId="captura.errores" label={selected?.kind==='lab_staff'&&nativeEditing?"Motivo del cambio (opcional)":"Motivo del cambio"} value={reason} max={500} onChange={setReason}/>}
    <div className="captura-barra-acciones">
    {enviarBorrador&&labContext&&<button type="button" data-testid="captura-registrar-borrador" data-help-id="captura.enviar" onClick={submit} disabled={envioBloqueado} title={queFalta(faltantesBorrador)}>Registrar orden</button>}
    {enviarBorrador&&labContext&&dirty&&<p className="captura-barra-nota" role="status" data-capture-id="captura.captura-orden-page.estado-registrar-pendiente" data-capture-kind="estado" data-help-id="captura.enviar">Guarda los cambios del borrador para registrarla.</p>}
    {!saved&&permission&&labContext&&<button type="button" data-testid="captura-alta-directa-registrar" onClick={()=>direct('registrar')} disabled={altaBloqueada||faltantesRegistro.length>0} title={queFalta(faltantesRegistro)}>Registrar orden</button>}
    {!saved&&permission&&labContext&&<small className="captura-barra-ayuda">Registrar orden: la orden entra al laboratorio.</small>}
    {!saved&&permission&&labContext&&labEconomy&&<button type="button" data-testid="captura-alta-directa-publicar" data-variante="secundario" onClick={()=>direct('publicar')} disabled={altaBloqueada||faltantesPublicar.length>0} title={queFalta(faltantesPublicar)}>Publicar presupuesto</button>}
    {!saved&&permission&&labContext&&labEconomy&&<small className="captura-barra-ayuda">Publicar presupuesto: la clínica lo ve y decide si lo convierte en orden.</small>}
    {!saved&&permission&&!labContext&&<button type="button" data-testid="captura-alta-directa-enviar" onClick={()=>direct('enviar')} disabled={altaBloqueada||faltantesRegistro.length>0||portalMoney&&!portalQuote.valid} title={queFalta(faltantesRegistro)}>Enviar pedido</button>}
    <button type="submit" form="captura-orden-form" disabled={guardarBloqueado}>{saved?(cycle.published_at?'Guardar cambios del presupuesto':'Guardar cambios del borrador'):'Guardar borrador privado'}</button>
    </div></section>
    <section className="captura-barra-pendientes captura-tarjeta" aria-label="Revisa antes de guardar" data-capture-id="captura.captura-orden-page.pantalla-revisa"><h2>Revisa antes de guardar</h2>{(pend=>pend.length?<ul>{pend.map(x=><li key={x}>{x}</li>)}</ul>:<p>Nada pendiente.</p>)(unirFaltasCaptura(avisosRevision,faltantesRegistro))}{recomendaciones.length>0&&<><h3 className="captura-barra-recomendaciones">Recomendaciones</h3><ul className="captura-lista-recomendaciones">{recomendaciones.map(x=><li key={x}>{x}</li>)}</ul></>}</section>
    </fieldset></aside></div>}
 </main>;
}
