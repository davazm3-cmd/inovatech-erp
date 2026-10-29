import {longitudTexto} from './captura-textos.mjs';
import {CLAVES_FORMATO_IMPLANTE,esCampoFormatoImplante,valorFormatoImplanteValido} from './captura-formato-implante.mjs';
export const RETENCIONES=Object.freeze(['atornillada_directa','sobre_pilar_personalizado','sobre_pilar_prefabricado','cementada','cemento_atornillada']);
import{erroresMaterialReposicion}from './captura-material-reposicion.mjs';
import {validarPrincipalDeclarado}from './captura-declaraciones.mjs';
// Captura F2: modelo normalizado compartido, R-39 a R-47, R-57, R-67, R-73 y R-250.
// No precios, materiales ni dientes en JSON clínico; catálogo resuelto por el servidor.
export const PAPELES=Object.freeze(['unidad','pilar_puente','pontico','diente_repuesto','pilar_removible','anclaje_componente','sitio_planeado']);
const PAPEL_ETIQUETA=Object.freeze({unidad:'una unidad',pilar_puente:'un pilar de puente',pontico:'un póntico',diente_repuesto:'un diente repuesto',pilar_removible:'un pilar de removible',anclaje_componente:'un anclaje o componente',sitio_planeado:'un sitio planeado'});
// V-105/V-356: estados en minúsculas dentro de la frase (decisión 16 de David, 2026-10-21).
const ESTADO_ETIQUETA=Object.freeze({normal:'normal',ausente:'ausente',implante:'implante'});
const FABRICA=new Set(['unidad','pilar_puente','pontico','diente_repuesto']);
const ARCADAS={superior:[1,2,5,6],inferior:[3,4,7,8]};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const text=v=>typeof v==='string'&&v.trim().length>0;
const closed=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k));
export function fdiValido(n){if(!Number.isInteger(n))return false;const q=Math.floor(n/10),p=n%10;return q>=1&&q<=8&&p>=1&&p<=(q<5?8:5);}
// V-173 (bloqueo): diente de la otra arcada en una guarda; lo comparten servidor y pantalla (decisión de David, 2026-10-21).
export const mensajeDienteOtraArcadaGuarda=(n,arch)=>`El diente ${n} es ${arcadaFDI(n)} y esta guarda es ${arch}. Quítelo o páselo a una guarda de esa arcada.`;
export function arcadaFDI(n){return fdiValido(n)?(ARCADAS.superior.includes(Math.floor(n/10))?'superior':'inferior'):null;}
export function posicionFDI(n){return fdiValido(n)?`${((Math.floor(n/10)-1)%4)+1}/${n%10}`:null;}
export function dientesDenticion(d){return ['adulta','infantil','mixta'].includes(d)?Array.from({length:88},(_,n)=>n).filter(n=>fdiValido(n)&&(d==='mixta'||(d==='adulta'?n<50:n>50))):[];}
// Orden clínico de derecha a izquierda en superior, izquierda a derecha en inferior.
export function ordenBoca(ns){return [...ns].sort((a,b)=>{const qa=((Math.floor(a/10)-1)%4)+1,qb=((Math.floor(b/10)-1)%4)+1;
 const rank=(n,q)=>q===1?8-n%10:q===2?7+n%10:q===4?24-n%10:23+n%10;
 return rank(a,qa)-rank(b,qb);});}
export function seleccionarRango(a,b,dentition){if(arcadaFDI(a)!==arcadaFDI(b)||!arcadaFDI(a))return [];
 const ns=ordenBoca(dientesDenticion(dentition).filter(n=>arcadaFDI(n)===arcadaFDI(a))),i=ns.indexOf(a),j=ns.indexOf(b);
 return i<0||j<0?[]:ns.slice(Math.min(i,j),Math.max(i,j)+1);}
export function seleccionarCuadrante(q,dentition){return ordenBoca(dientesDenticion(dentition).filter(n=>Math.floor(n/10)===q));}
export function deducirRemovible(repuestos,ganchos=[],bilateral=false){const ns=[...new Set([...repuestos,...ganchos])];
 const arches=[...new Set(ns.map(arcadaFDI))];const sides=new Set(ns.map(n=>[1,4,5,8].includes(Math.floor(n/10))?'derecho':'izquierdo'));
 return {arch:arches.length===1?arches[0]:null,extension:bilateral||sides.size>1?'bilateral':'unilateral',pieces:new Set(repuestos).size};}
const STATE_KEYS=['tooth','state','implant_system_catalog','implant_system_code','implant_connection_catalog','implant_connection_code'];
const WORK_KEYS=['id','revision','selected_type','catalog_item_id','catalog_item_version','lines'];
const LINE_KEYS=['line_no','line_key','catalog_item_id','catalog_item_version','material_item_id','material_item_version','restoration_kind','arch','quantity','coverage','clinical_data','retention','cell_extension','cell_from_pieces','deduced_arch','deduced_extension','deduced_pieces','bilateral_design','declared_extension','major_connector_id','target_order_id','target_work_id','target_description','teeth','connectors'];
const TOOTH_KEYS=['replacement_material_item_id','replacement_material_item_version','tooth','role','mouth_order','pontic_type','abutment_type','shade_catalog','shade_code','shade_other','tooth_mark','mark_text'];
const CLINICAL=['grosor','esquema_oclusal','borde','ganchos','color','nivel_proteccion','espacio_interoclusal',...CLAVES_FORMATO_IMPLANTE];
const TECH_FIELDS={esquema_oclusal:'guarda_esquemas',borde:'guarda_bordes',ganchos:'guarda_ganchos',color:'colores',nivel_proteccion:'guarda_niveles'};
export function datosClinicosValidos(data,meta){
 if(!closed(data,CLINICAL)||Object.keys(data).some(k=>!meta.clinical_fields?.includes(k)))return false;
 return Object.entries(data).every(([k,v])=>{
  if(k==='espacio_interoclusal')return typeof v==='string'&&longitudTexto(v)<=10000;
  if(esCampoFormatoImplante(k))return valorFormatoImplanteValido(k,v);
  if(k==='grosor')return typeof v==='string'&&(/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/).test(v);
  if(!closed(v,['catalog_key','code','other'])||v.catalog_key!==TECH_FIELDS[k]||!text(v.code))return false;
  if(v.code==='otro')return text(v.other)&&longitudTexto(v.other)<=100;
  return v.other==null;
 });
}
export const claveCantidadLineaCaptura=(work,line)=>`${work.id}/${line.line_key}/${line.catalog_item_id}/${line.catalog_item_version}/${line.quantity}`;
export function validarCapturaOdontograma(captura,catalogo,{tope_por_linea=null,cantidades_sin_cambio=new Set()}={}){
 const errors=[],warnings=[],states=new Map(),positions=new Map(),pieces=new Map(),concepts=new Set();
 const error=(codigo,mensaje,extra={})=>errors.push({codigo,mensaje,...extra});
 if(!closed(captura,['dentition','tooth_states','works'])||!['adulta','infantil','mixta'].includes(captura?.dentition)||!Array.isArray(captura?.tooth_states)||!Array.isArray(captura?.works))return {errors:[{codigo:'DATOS_INVALIDOS',mensaje:'Dentición y datos del odontograma inválidos.'}],warnings};
 const valid=new Set(dientesDenticion(captura.dentition));
 const position=(n)=>{if(!valid.has(n)){error('DIENTE_FUERA_DE_DENTICION',`El diente ${n} no existe en la dentición ${captura.dentition} de la orden.`,{diente:n});return false;}
  const p=posicionFDI(n),old=positions.get(p);if(old!==undefined&&old!==n){error('POSICION_DUPLICADA',`En la posición ${n%10} del cuadrante ${Math.floor(old/10)%4||4} use el diente temporal o el permanente, no los dos.`,{diente:n});return false;}positions.set(p,n);return true;};
 for(const s of captura.tooth_states){if(!closed(s,STATE_KEYS)||!['ausente','implante'].includes(s.state)){error('DATOS_INVALIDOS','Estado dental inválido.');continue;}position(s.tooth);
  if(states.has(s.tooth))error('ESTADO_DUPLICADO',`El diente ${s.tooth} tiene dos estados. Deje uno: Normal, Ausente o Implante.`);states.set(s.tooth,s);
  if(s.state!=='implante'&&[s.implant_system_catalog,s.implant_system_code,s.implant_connection_catalog,s.implant_connection_code].some(v=>v!=null))error('IMPLANTE_INVALIDO','Los datos de implante solo corresponden al estado Implante.');
  if((s.implant_system_catalog!=null)!==(s.implant_system_code!=null)||(s.implant_connection_catalog!=null)!==(s.implant_connection_code!=null)||s.implant_system_catalog!=null&&s.implant_system_catalog!=='implante_sistemas'||s.implant_connection_catalog!=null&&s.implant_connection_catalog!=='implante_conexiones'){const fuera=(cat,code,ok)=>(cat!=null)!==(code!=null)||cat!=null&&cat!==ok;const valor=fuera(s.implant_system_catalog,s.implant_system_code,'implante_sistemas')?(s.implant_system_code??s.implant_system_catalog):(s.implant_connection_code??s.implant_connection_catalog);error('IMPLANTE_INVALIDO',`${valor} no está en el catálogo de implantes del laboratorio. Elija uno de la lista.`,{diente:s.tooth});}
  if(s.state==='implante'&&s.tooth>50)warnings.push({codigo:'IMPLANTE_TEMPORAL',mensaje:`Marcó implante en el diente temporal ${s.tooth}. Revise si es correcto.`,diente:s.tooth});
 }
 const workids=new Set();for(const [wi,w] of captura.works.entries()){
  if(!closed(w,WORK_KEYS)||!UUID.test(w.id??'')||workids.has(w.id)||!Array.isArray(w.lines)){error('DATOS_INVALIDOS','Trabajo y líneas inválidos.',{trabajo:wi+1});continue;}workids.add(w.id);
  if(!w.lines.length){
   if(w.selected_type==='ortodoncia'||catalogo.get(`${w.catalog_item_id}/${w.catalog_item_version}`)?.category==='ortodoncia')error('TRABAJO_VACIO',`El trabajo ${wi+1} de ortodoncia necesita al menos un aparato.`,{trabajo:wi+1});
   else error('DATOS_INVALIDOS','Trabajo y líneas inválidos.',{trabajo:wi+1});
   continue;
  }
  const main=catalogo.get(`${w.catalog_item_id}/${w.catalog_item_version}`),lnos=new Set(),lkeys=new Set();
  for(const e of validarPrincipalDeclarado([w],catalogo))error(e.codigo,e.mensaje,{trabajo:wi+1});
  for(const l of w.lines){const meta=catalogo.get(`${l.catalog_item_id}/${l.catalog_item_version}`),extra={trabajo:wi+1,linea:l.line_no};
   if(!closed(l,LINE_KEYS)||!Number.isInteger(l.line_no)||l.line_no<1||lnos.has(l.line_no)||!UUID.test(l.line_key??'')||lkeys.has(l.line_key)||!Array.isArray(l.teeth)||!Array.isArray(l.connectors)){error('DATOS_INVALIDOS','Línea dental inválida.',extra);continue;}lnos.add(l.line_no);lkeys.add(l.line_key);
   if(!meta||!main||meta.concept_class==null||meta.material_mode==null||meta.restoration_kind==null){error('CONFIGURACION_PENDIENTE','El concepto requiere configuración de captura.',extra);continue;}
   if(meta.category==='servicios'&&meta.service_group==null)error('CONFIGURACION_PENDIENTE',`Clasifique «${meta.display_name??'el servicio'}» como digital o sobre un trabajo existente antes de capturarlo.`,extra);
   if(meta.category==='ortodoncia'&&meta.orthodontic_subgroup_code==null)error('CONFIGURACION_PENDIENTE',`Asigne un subgrupo a «${meta.display_name??'el aparato'}» antes de capturarlo.`,extra);
   if(meta.category!==main.category||meta.concept_class!==(l.line_no===1?'principal':'extra')||l.line_no===1&&(l.catalog_item_id!==w.catalog_item_id||String(l.catalog_item_version)!==String(w.catalog_item_version)))error('CONCEPTO_INCOMPATIBLE','La línea principal y los extras deben corresponder al tipo del trabajo.',extra);
   if(meta.material_mode==='pide_material'){const m=catalogo.get(`${l.material_item_id}/${l.material_item_version}`);if(!m||m.concept_class!=='material'||m.category!==meta.category){if(l.material_item_id==null&&l.material_item_version==null&&l.teeth.length&&!['unidad_puente','papel_puente'].includes(meta.charge_unit)){for(const t of l.teeth)error('MATERIAL_REQUERIDO',`Falta el material de «${meta.display_name??'el concepto'}» en el diente ${t.tooth}.`,{...extra,diente:t.tooth});}else error('MATERIAL_REQUERIDO','Seleccione un material del mismo tipo de trabajo.',extra);}}
   else if(l.material_item_id!=null||l.material_item_version!=null){
    if(meta.material_mode==='incluye_material')error('MATERIAL_INCLUIDO',`${meta.display_name??'El concepto'} ya incluye su material; no lleva material aparte.`,extra);
    else error('MATERIAL_NO_PERMITIDO','El concepto no admite un material separado.',extra);
   }
   const mode=meta.restoration_kind==='ambas'?l.restoration_kind:meta.restoration_kind;
   if(meta.restoration_kind==='ambas'&&!['definitiva','provisional'].includes(l.restoration_kind)||l.restoration_kind!=null&&l.restoration_kind!==mode)error('MODALIDAD_INCOMPATIBLE','La modalidad no corresponde al concepto.',extra);
   if(['total','sobredentadura'].includes(meta.removable_clinical_mode)&&!['superior','inferior'].includes(l.arch))error('ARCADA_REQUERIDA',`La prótesis ${meta.display_name??'seleccionada'} pide su arcada: superior o inferior.`,extra);
   // Decisión 10 (2026-10-21): el conector mayor es opcional y solo lo lleva una línea de Removible.
   if(l.major_connector_id!=null&&(typeof l.major_connector_id!=='string'||meta.category!=='removible'))error('CONECTOR_NO_APLICA','El conector mayor solo corresponde a una prótesis removible.',extra);
   if(l.declared_extension!=null&&(!['unilateral','bilateral'].includes(l.declared_extension)||meta.category!=='removible'))error('DECLARACION_NO_APLICA','La declaración de extensión sólo corresponde a una prótesis removible.',extra);
   if(l.arch!=null&&!['superior','inferior','ambas'].includes(l.arch)||l.arch==='ambas'&&!meta.double_arch&&meta.charge_unit!=='arcada'||meta.category==='removible'&&l.arch==='ambas')error('ARCADA_INVALIDA','Cada prótesis tiene una sola arcada.',extra);
   if(meta.category==='implante'&&['arcada','protesis'].includes(meta.charge_unit)&&!l.arch&&new Set(l.teeth.map(t=>arcadaFDI(t.tooth))).size!==1)error('ARCADA_REQUERIDA',`Elija la arcada de «${meta.display_name??'el concepto'}»: superior o inferior.`,extra);
   if(meta.category==='guardas'&&!l.arch)error('ARCADA_REQUERIDA','Elija la arcada de la guarda: superior o inferior.',extra);
   else if(meta.category==='guardas'&&!meta.allowed_arches?.includes(l.arch)&&!(l.arch==='ambas'&&meta.double_arch)){const lista=[...(meta.allowed_arches??[]),...(meta.double_arch?['ambas']:[])].join(' y ');error('ARCADA_NO_ADMITIDA',`${meta.display_name??'El concepto'} no se hace para la arcada ${l.arch}. Admite: ${lista||'ninguna'}.`,extra);}
   if(meta.category==='guardas'&&l.coverage==null&&meta.coverages?.length>1)error('CAMPO_OBLIGATORIO',`Elija la cobertura de la guarda: ${meta.coverages.map(c=>c.replace(/_/g,' ')).join(', ')}.`,extra);
   if(meta.category==='servicios'&&meta.charge_unit==='arcada'&&!l.arch)error('ARCADA_REQUERIDA',`Elija las arcadas de «${meta.display_name??'el servicio'}»: se cobra por arcada.`,extra);
   if(meta.category==='servicios'&&meta.charge_unit==='pieza'&&!l.teeth.length)error('TRABAJO_SIN_DIENTES',`Marque los dientes de «${meta.display_name??'el servicio'}»: se cobra por pieza.`,extra);
   if(l.coverage!=null&&!meta.coverages?.includes(l.coverage))error('COBERTURA_INVALIDA','La cobertura no corresponde al concepto.',extra);
   if(['aparato','cantidad'].includes(meta.charge_unit)){
    if(typeof l.quantity!=='string'||!(/^[1-9][0-9]*$/).test(l.quantity))error('CANTIDAD_INVALIDA',`Cantidad de «${meta.display_name??'la línea'}»: escriba un número entero mayor que cero (1, 2, 3…).`,extra);
    else if(tope_por_linea!=null&&!cantidades_sin_cambio.has(claveCantidadLineaCaptura(w,l))&&BigInt(l.quantity)>BigInt(tope_por_linea))error('CANTIDAD_INVALIDA',`La cantidad máxima es ${tope_por_linea}.`,extra);
   }
   else if(l.quantity!=null){
    const porDiente=['gancho','pieza'].includes(meta.charge_unit),n=new Set(l.teeth.filter(t=>meta.charge_unit==='gancho'?t.role==='pilar_removible':['unidad','pilar_puente','pontico','diente_repuesto','sitio_planeado'].includes(t.role)).map(t=>t.tooth)).size;
    error('CANTIDAD_DEDUCIDA',porDiente?`La cantidad de «${meta.display_name??'el concepto'}» sale de los ${meta.charge_unit==='gancho'?'ganchos':'dientes'} marcados (${n}); no se escribe a mano.`:'La cantidad se deduce de los dientes o las arcadas.',extra);
   }
   const hasTarget=l.target_order_id!=null||l.target_work_id!=null,hasDescription=l.target_description!=null;
   if((l.target_order_id!=null)!==(l.target_work_id!=null)||hasTarget&&hasDescription||hasDescription&&(!text(l.target_description)||longitudTexto(l.target_description)>10000)||(hasTarget||hasDescription)&&(meta.category!=='servicios'||meta.service_group!=='trabajo_existente'))error('TRABAJO_OBJETIVO_INVALIDO','El trabajo objetivo debe ser una orden y trabajo originales, o la descripción de un aparato externo.',extra);
   if(meta.service_group==='trabajo_existente'&&!hasTarget&&!hasDescription)error('CAMPO_OBLIGATORIO',`Describa el trabajo sobre el que se hace «${meta.display_name??'el servicio'}».`,extra);
   if(l.retention!=null&&!RETENCIONES.includes(l.retention)||l.retention!=null&&meta.retention!=null&&l.retention!==meta.retention)error('RETENCION_INCOMPATIBLE','La retención no corresponde al concepto.',extra);
   const cd=l.clinical_data??{};if(!datosClinicosValidos(cd,meta))error('DETALLE_CLINICO_INVALIDO','Los datos clínicos deben corresponder al esquema cerrado del concepto.',extra);
   const ns=new Set(),mouthorders=new Set();for(const t of l.teeth){if(!closed(t,TOOTH_KEYS)||ns.has(t.tooth)){error('DATOS_INVALIDOS','No repita dientes ni claves desconocidas en una línea.',extra);continue;}ns.add(t.tooth);position(t.tooth);
    if(meta.category!=='removible'&&l.arch&&l.arch!=='ambas'&&arcadaFDI(t.tooth)!==l.arch){
     if(meta.category==='guardas'&&meta.concept_class==='extra'&&['pieza','gancho'].includes(meta.charge_unit))error('EXTRA_FUERA_DE_LINEA',`El extra «${meta.display_name??'el extra'}» va en dientes de esta guarda; el ${t.tooth} no está en ella.`,{...extra,diente:t.tooth});
     else if(meta.category==='guardas')error('DIENTE_DE_OTRA_ARCADA',mensajeDienteOtraArcadaGuarda(t.tooth,l.arch),{...extra,diente:t.tooth});
     else error('DIENTE_FUERA_DE_ARCADA','El diente no pertenece a la arcada de la línea.',{...extra,diente:t.tooth});
    }
    for(const e of erroresMaterialReposicion(t,meta,catalogo))error(e.codigo,e.mensaje,{...extra,diente:t.tooth});
    const state=states.get(t.tooth)?.state??'normal',role=t.role;
    if(state==='implante'&&['fija','implante'].includes(meta.category)&&['unidad','pilar_puente'].includes(role)&&meta.retention==null&&l.retention==null)
     error('CAMPO_OBLIGATORIO',`Indique la retención de «${meta.display_name??'el concepto'}» en el diente ${t.tooth}: atornillada directa, sobre pilar personalizado, sobre pilar prefabricado, cementada o cemento-atornillada.`,{...extra,diente:t.tooth});
    const exceptionOnly=!role&&meta.category==='guardas';
    if(!exceptionOnly&&!PAPELES.includes(role)){error('PAPEL_NO_ADMITIDO','Seleccione un papel admitido por el concepto.',extra);continue;}
    if(!exceptionOnly&&(role==='sitio_planeado'&&state!=='ausente'||state==='ausente'&&!['pontico','diente_repuesto','sitio_planeado'].includes(role))){error('ESTADO_PAPEL_IMPOSIBLE',role==='sitio_planeado'?`El diente ${t.tooth} está ${ESTADO_ETIQUETA[state]??state}: un sitio planeado de «${meta.display_name??'el concepto'}» va en un diente ausente. Cambie el estado del diente.`:`El diente ${t.tooth} está ${ESTADO_ETIQUETA[state]??state}: no puede ser ${PAPEL_ETIQUETA[role]} en «${meta.display_name??'el concepto'}». Cambie el estado del diente o el concepto.`,{...extra,diente:t.tooth});continue;}
    const allowed=meta.roles?.find(r=>r.role===role&&(role!=='sitio_planeado'||meta.category==='servicios'));if(!exceptionOnly&&!allowed)error('PAPEL_NO_ADMITIDO',`${meta.display_name??'El concepto'} no se usa como ${PAPEL_ETIQUETA[role]}.`,extra);else if(!exceptionOnly&&!allowed[`admits_${state}`])error('ESTADO_NO_ADMITIDO',`${meta.display_name??'El concepto'} solo se usa en dientes ${['normal','ausente','implante'].filter(e=>allowed[`admits_${e}`]).map(e=>ESTADO_ETIQUETA[e]).join(' o ')||'sin estado admitido'}; el ${t.tooth} está ${ESTADO_ETIQUETA[state]??state}. Cambie el estado del diente o el concepto.`,{...extra,diente:t.tooth});
    if((state==='normal'&&['pontico','diente_repuesto'].includes(role))||(state==='implante'&&role==='pontico')){
     const msg=state==='normal'?role==='pontico'?`El diente ${t.tooth} está presente y lo marcó como póntico. ¿Se extraerá? Escriba el motivo.`:`El diente ${t.tooth} está presente y lo marcó para reponer. ¿Se extraerá o es una sobredentadura sobre raíz? Escriba el motivo.`:`El diente ${t.tooth} tiene implante y lo marcó como póntico. ¿Es un implante dormido o en cicatrización? Escriba el motivo.`;
     if(!text(t.mark_text))error('AVISO_SIN_MOTIVO',msg,{...extra,diente:t.tooth});else warnings.push({codigo:'COMBINACION_CON_MOTIVO',mensaje:msg,...extra,diente:t.tooth});
    }
    if(t.mark_text!=null&&(!text(t.mark_text)||longitudTexto(t.mark_text)>500)||t.tooth_mark==='otro'&&!text(t.mark_text)||t.tooth_mark!=null&&!['se_extraera','erupcion_o_brackets','reservorio','otro'].includes(t.tooth_mark))error('MARCA_INVALIDA','La marca necesita un texto válido de hasta 500 caracteres.',extra);
    if((allowed||exceptionOnly)&&(t.pontic_type!=null&&(role!=='pontico'||!['anatomico','reducido','prensado'].includes(t.pontic_type))||t.abutment_type!=null&&(role!=='pilar_puente'||!['corona_completa','cofia'].includes(t.abutment_type))))error('ATRIBUTO_NO_APLICA',t.pontic_type!=null&&role!=='pontico'?`El tipo de póntico solo se indica en un póntico; el ${t.tooth} es ${PAPEL_ETIQUETA[role]??role}.`:t.abutment_type!=null&&role!=='pilar_puente'?`El tipo de pilar (corona completa o cofia) solo se indica en un pilar de puente; el ${t.tooth} es ${PAPEL_ETIQUETA[role]??role}.`:'El tipo de póntico o de pilar de puente no corresponde al papel.',{...extra,diente:t.tooth});
    if(t.shade_other!=null&&t.shade_code!=null||t.shade_other!=null&&(!text(t.shade_other)||longitudTexto(t.shade_other)>100))error('COLOR_INVALIDO','Seleccione un color del catálogo o un texto Otro de hasta 100 caracteres.',extra);
    else if(t.shade_catalog!=null&&t.shade_catalog!=='colores'||(t.shade_catalog!=null)!==(t.shade_code!=null))error('COLOR_INVALIDO',`Elija un tono de la guía ${t.shade_catalog??'colores'}.`,{...extra,diente:t.tooth});
    if(state==='implante'&&meta.implant_data_policy==='obligatorio'&&(!states.get(t.tooth)?.implant_system_code||!states.get(t.tooth)?.implant_connection_code))warnings.push({codigo:'DATO_REQUERIDO',mensaje:`Falta ${!states.get(t.tooth)?.implant_system_code&&!states.get(t.tooth)?.implant_connection_code?'el sistema y la conexión':!states.get(t.tooth)?.implant_system_code?'el sistema':'la conexión'} del implante en el diente ${t.tooth}; «${meta.display_name??'el concepto'}» lo pide.`,...extra,diente:t.tooth,blocks_acceptance:true});
    if(t.mouth_order!=null&&(!Number.isInteger(t.mouth_order)||t.mouth_order<1||mouthorders.has(t.mouth_order)))error('ORDEN_BOCA_INVALIDO','El orden de boca debe ser único y positivo.',extra);mouthorders.add(t.mouth_order);
    const ck=`${t.tooth}/${l.catalog_item_id}`;if(!exceptionOnly&&concepts.has(ck))error('CONCEPTO_DUPLICADO','Un concepto no se repite en el mismo diente.',{...extra,diente:t.tooth});concepts.add(ck);
    if(FABRICA.has(role)&&['definitiva','provisional'].includes(mode)){const k=`${t.tooth}/${mode}`;if(pieces.has(k))error('PIEZA_DUPLICADA',`El diente ${t.tooth} ya tiene una pieza ${mode} en «${pieces.get(k)}». Un diente no lleva dos piezas definitivas ni dos provisionales.`,{...extra,diente:t.tooth});if(!pieces.has(k))pieces.set(k,meta.display_name??'el concepto');}
   }
   const bridge=['unidad_puente','papel_puente'].includes(meta.charge_unit),ordered=ordenBoca([...ns]);
   if(bridge){const dientes=ordered.join('-');
    if(ns.size<2)error('PUENTE_CORTO','Un puente necesita al menos 2 dientes.',extra);
    else if(!l.teeth.some(t=>t.role==='pilar_puente'))error('PUENTE_SIN_PILAR',`El puente ${dientes} no tiene pilar de puente. Marque al menos un diente o un implante como pilar de puente.`,extra);
    if(new Set([...ns].map(arcadaFDI)).size>1)error('PUENTE_DOS_ARCADAS',`El puente une dientes de las dos arcadas (${dientes}). Un puente va en una sola arcada.`,extra);
    if(l.teeth.some(t=>t.mouth_order!==ordered.indexOf(t.tooth)+1))error('ORDEN_BOCA_INVALIDO','El puente debe guardar el orden de boca, no el orden numérico.',extra);
    const full=ordenBoca(dientesDenticion('adulta'));if(ordered.some((n,i)=>i>0&&full.indexOf((((Math.floor(n/10)-1)%4)+1)*10+n%10)!==full.indexOf((((Math.floor(ordered[i-1]/10)-1)%4)+1)*10+ordered[i-1]%10)+1)){const i=ordered.findIndex((n,k)=>k>0&&full.indexOf((((Math.floor(n/10)-1)%4)+1)*10+n%10)!==full.indexOf((((Math.floor(ordered[k-1]/10)-1)%4)+1)*10+ordered[k-1]%10)+1),prev=ordered[i-1],ref=ordenBoca(dientesDenticion(prev>50?'infantil':'adulta').filter(n=>arcadaFDI(n)===arcadaFDI(prev))),salta=ref[ref.indexOf(prev)+1]??ordered[i];warnings.push({codigo:'DIENTES_NO_SEGUIDOS',mensaje:`El puente ${dientes} salta el diente ${salta}. Si es un espacio cerrado, puede continuar.`,...extra});}
    if(l.teeth.every(t=>t.role!=='pontico'))warnings.push({codigo:'PUENTE_SIN_PONTICO',mensaje:`El puente ${dientes} no tiene póntico. ¿Son coronas ferulizadas o falta marcar un diente ausente?`,...extra});
    const extremos=[...new Set([ordered[0],ordered.at(-1)])].filter(n=>l.teeth.find(t=>t.tooth===n)?.role==='pontico');
    if(extremos.length)warnings.push({codigo:'PONTICO_EN_EXTREMO',mensaje:`El puente ${dientes} tiene un póntico en el extremo (${extremos.join(' y ')}): es un puente en extensión. Revise que sea el diseño que quiere.`,...extra});
   }
   const pairs=new Set(),linked=new Set();for(const pair of l.connectors){if(!closed(pair,['tooth_a','tooth_b'])||!ns.has(pair.tooth_a)||!ns.has(pair.tooth_b)||arcadaFDI(pair.tooth_a)!==arcadaFDI(pair.tooth_b)||ordered.indexOf(pair.tooth_b)!==ordered.indexOf(pair.tooth_a)+1||pairs.has(`${pair.tooth_a}/${pair.tooth_b}`))error('CONECTOR_INVALIDO',closed(pair,['tooth_a','tooth_b'])&&ns.has(pair.tooth_a)&&ns.has(pair.tooth_b)&&arcadaFDI(pair.tooth_a)!==arcadaFDI(pair.tooth_b)?'Un conector une dos dientes de la misma arcada.':'Un conector une vecinos distintos en el orden de boca de la misma línea.',extra);else{pairs.add(`${pair.tooth_a}/${pair.tooth_b}`);linked.add(pair.tooth_a);linked.add(pair.tooth_b);}}
   if(bridge&&([...ns].some(n=>!linked.has(n))||pairs.size!==ns.size-1))error('ESTRUCTURA_SEPARADA','Todo diente de la estructura debe estar unido al menos a otro.',extra);
  }
  if(main&&['fija','implante'].includes(main.category)&&w.lines.every(l=>Array.isArray(l?.teeth)&&!l.teeth.length&&!['arcada','protesis'].includes(catalogo.get(`${l.catalog_item_id}/${l.catalog_item_version}`)?.charge_unit)))error('TRABAJO_SIN_DIENTES',`Marque al menos un diente en el trabajo ${wi+1}. Si el pedido es solo un servicio (guía, modelo, diseño o escaneo), use el apartado de Servicios.`,{trabajo:wi+1});
  if(!lnos.has(1))error('PRINCIPAL_REQUERIDO','Cada trabajo necesita exactamente una línea principal.',{trabajo:wi+1});
 }
 return {errors,warnings};
}
