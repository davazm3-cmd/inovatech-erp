// Conceptos de captura (David, 2026-10-18): el laboratorio declara en pantalla cada concepto de la Captura de orden
// (POST /captura/catalogo, comando guardarConceptoCaptura). Aquí vive la lógica pura: valores iniciales sin datos
// comerciales de fábrica, lectura de un concepto existente, lo que falta para dejarlo listo para capturar (las mismas
// reglas que aplica captura_guardar_concepto en la base) y el cuerpo del comando.
import {ETIQUETAS_FORMATO_IMPLANTE} from '../../../../../shared/captura-formato-implante.mjs';
import {TIPOS_CAPTURA,UNIDADES_COBRO,PAPELES_CAPTURA,CAMPOS_CLINICOS} from '../../../../../shared/captura-catalogo.mjs';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';

export const TIPOS = {fija:'Fija',removible:'Removible',implante:'Implantología',ortodoncia:'Ortodoncia',guardas:'Guardas',servicios:'Servicios'};
export const CLASES = {principal:'Principal (el trabajo)',material:'Material',extra:'Extra (se agrega a un trabajo)'};
export const UNIDADES = {pieza:'Por pieza',unidad_puente:'Por unidad de puente',papel_puente:'Por papel en el puente',aparato:'Por aparato',
  arcada:'Por arcada',protesis:'Por prótesis',gancho:'Por gancho',cantidad:'Por cantidad',celda:'Por tamaño (tabla de celdas)',incluido:'Incluido (sin precio propio)'};
export const MATERIAL = {pide_material:'Pide elegir el material',incluye_material:'Incluye el material',no_aplica:'No aplica'};
export const RESTAURACION = {definitiva:'Definitiva',provisional:'Provisional',ambas:'Definitiva o provisional',no_aplica:'No aplica'};
export const PAPELES = {unidad:'Pieza individual',pilar_puente:'Pilar de puente',pontico:'Póntico',diente_repuesto:'Diente de repuesto',
  pilar_removible:'Pilar de removible',anclaje_componente:'Anclaje de componente',sitio_planeado:'Sitio planeado (solo Servicios)'};
export const CAMPOS = {grosor:'Grosor',esquema_oclusal:'Esquema oclusal',borde:'Borde',ganchos:'Ganchos',color:'Color',
  nivel_proteccion:'Nivel de protección',espacio_interoclusal:'Espacio interoclusal',...ETIQUETAS_FORMATO_IMPLANTE};
export const COBERTURAS = {completa:'Completa',parcial_anterior:'Parcial anterior',parcial_posterior:'Parcial posterior'};
export const RETENCION = {atornillada_directa:'Atornillada directa',sobre_pilar_personalizado:'Sobre pilar personalizado',
  sobre_pilar_prefabricado:'Sobre pilar prefabricado',cementada:'Cementada',cemento_atornillada:'Cemento-atornillada'};
export const MODO_REMOVIBLE = {parcial:'Parcial',total:'Total',sobredentadura:'Sobredentadura'};
export const ESQUEMA_COLORES = 'captura-colores-v1', ESQUEMA_SIN_DETALLES = 'sin-detalles-v1';

// Campos del concepto que acepta el comando (apps/api/src/modulos/captura-catalogo.js), sin roles ni celdas.
export const CAMPOS_CONCEPTO = ['category','display_name','unit','details_schema_version','synthetic','enabled','concept_class','charge_unit',
  'material_mode','restoration_kind','business_days','implant_data_policy','retention','odontogram_symbol','odontogram_color','allowed_arches',
  'double_arch','coverages','clinical_fields','removable_clinical_mode','service_group','orthodontic_subgroup_code','size_axis','cut_points',
  'separates_extension','clasp_includable','suggested_proof_codes','no_proofs','charged_proof_code'];

// Concepto nuevo: sin clase, unidad de cobro ni días (los define el laboratorio); habilitado para que la base exija lo necesario.
export function conceptoNuevo(category='fija'){
  if(!TIPOS_CAPTURA.includes(category))throw new Error('Tipo de concepto desconocido');
  return {category,display_name:'',unit:category==='ortodoncia'?'aparato':'conjunto',details_schema_version:ESQUEMA_SIN_DETALLES,synthetic:false,
    enabled:true,concept_class:null,charge_unit:null,material_mode:null,restoration_kind:null,business_days:null,implant_data_policy:null,
    retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],
    removable_clinical_mode:null,service_group:null,orthodontic_subgroup_code:null,size_axis:null,cut_points:[],separates_extension:null,
    clasp_includable:null,suggested_proof_codes:[],no_proofs:false,charged_proof_code:null,roles:[],cells:[]};
}

// Concepto existente (GET /captura/catalogo): su versión vigente completa, para editarla sin perder ningún campo.
export function conceptoDesdeItem(item){
  const d=item?.definition??{};
  const c=Object.fromEntries(CAMPOS_CONCEPTO.map(k=>[k,structuredClone(k==='category'?item.category:d[k]??null)]));
  for(const k of ['allowed_arches','coverages','clinical_fields','cut_points','suggested_proof_codes'])c[k]=Array.isArray(c[k])?c[k]:[];
  c.synthetic=Boolean(d.synthetic);c.enabled=d.enabled!==false;c.no_proofs=Boolean(d.no_proofs);
  c.roles=structuredClone(item.roles??[]).map(({role,admits_normal,admits_ausente,admits_implante})=>({role,admits_normal,admits_ausente,admits_implante}));
  c.cells=structuredClone(item.cells??[]).map(celdaLimpia);
  return c;
}
const CAMPOS_CELDA=['extension','from_pieces','to_pieces','active','charge_unit','business_days','included_pieces','all_pieces_included',
  'included_clasps','all_clasps_included','price_key'];
const celdaLimpia=c=>Object.fromEntries(CAMPOS_CELDA.map(k=>[k,c[k]??null]));

// Tabla de tamaños del removible: una celda por extensión y rango de piezas. Conserva lo ya declarado de cada celda.
export function celdasPara(cutPoints,separa,previas=[]){
  const cortes=[...cutPoints].sort((a,b)=>a-b),inicios=[0,...cortes];
  const exts=separa?['unilateral','bilateral']:['sin_separar'];
  return exts.flatMap(extension=>inicios.map((d,i)=>{
    const from_pieces=d+1,to_pieces=cortes[i]??null,price_key=`${extension}-${from_pieces}`;
    const antes=previas.find(c=>c.extension===extension&&c.from_pieces===from_pieces&&c.to_pieces===to_pieces);
    return antes?{...antes}:{extension,from_pieces,to_pieces,active:false,charge_unit:'protesis',business_days:null,included_pieces:null,
      all_pieces_included:true,included_clasps:null,all_clasps_included:true,price_key};
  }));
}
export const rangoCelda=c=>`${c.extension==='sin_separar'?'':`${c.extension==='unilateral'?'Unilateral':'Bilateral'} · `}${c.to_pieces===null?`${c.from_pieces} o más piezas`:c.from_pieces===c.to_pieces?`${c.from_pieces} pieza${c.from_pieces===1?'':'s'}`:`${c.from_pieces} a ${c.to_pieces} piezas`}`;

// Cortes escritos por la persona («3, 7»): enteros positivos crecientes.
export function leerCortes(texto){
  const partes=String(texto??'').split(/[\s,;]+/).filter(Boolean);
  const n=partes.map(Number);
  if(n.some(x=>!Number.isInteger(x)||x<1))return{error:'Los cortes son números enteros de pieza, mayores que cero.'};
  if(n.some((x,i)=>i>0&&x<=n[i-1]))return{error:'Escriba los cortes de menor a mayor, sin repetir.'};
  return{cortes:n};
}

// Lo que falta o no cuadra, en palabras de la pantalla. Replica las reglas de captura_guardar_concepto (165 y 195) para avisar
// antes de enviar; la base sigue siendo quien decide.
export function faltantes(c){
  const f=[];
  if(!c.display_name?.trim())f.push('Escriba el nombre del concepto.');
  else if(longitudTexto(c.display_name.trim())>200)f.push('El nombre admite hasta 200 caracteres.');
  if(!c.unit?.trim())f.push('Escriba la unidad de producción (por ejemplo «conjunto» o «aparato»).');
  const implante=c.roles.some(r=>r.admits_implante);
  if(c.roles.some(r=>r.role==='sitio_planeado')&&c.category!=='servicios')f.push('«Sitio planeado» solo se usa en Servicios.');
  if(implante&&!c.implant_data_policy)f.push('Indique si los datos del implante son obligatorios o solo un aviso.');
  if(!implante&&c.implant_data_policy)f.push('La política de datos del implante solo aplica si algún papel admite implante.');
  // Decisión de David (2026-10-21), igual que la migración 195.
  if(implante&&c.category==='removible'&&c.removable_clinical_mode!=='sobredentadura'&&!(c.concept_class==='extra'&&c.charge_unit==='cantidad'))f.push('En Removible solo la sobredentadura (o su aditamento, extra cobrado por cantidad) admite implante.');
  if(c.service_group&&(c.category!=='servicios'||!['principal','extra'].includes(c.concept_class)))f.push('El grupo de servicio solo aplica a servicios principales o extras.');
  if(c.orthodontic_subgroup_code&&c.category!=='ortodoncia')f.push('El subgrupo solo aplica a Ortodoncia.');
  if(c.cut_points.some((n,i)=>n<1||(i>0&&n<=c.cut_points[i-1])))f.push('Los cortes de tamaño deben ir de menor a mayor.');
  const modo=c.removable_clinical_mode;
  if(modo&&(c.concept_class!=='principal'||!['removible','implante'].includes(c.category)||(c.category==='implante'&&modo!=='sobredentadura')
    ||(modo==='parcial'&&(c.size_axis!=='piezas'||c.charge_unit!=='celda'))||(['total','sobredentadura'].includes(modo)&&(c.size_axis!=='sin_tamano'||c.charge_unit!=='arcada'))))
    f.push('El comportamiento clínico no cuadra: «Parcial» se cobra por tamaño (celdas, eje por piezas); «Total» y «Sobredentadura» por arcada y sin tamaño.');
  if(c.charge_unit==='celda'){
    if(c.category!=='removible')f.push('El cobro por tamaño (celdas) solo existe en Removible.');
    if(c.size_axis!=='piezas')f.push('Con cobro por tamaño, el eje de tamaño es «por piezas».');
    if(c.separates_extension===null)f.push('Indique si la tabla separa unilateral y bilateral.');
    for(const x of c.cells.filter(x=>x.active)){
      if(x.business_days===null||x.business_days===undefined)f.push(`Celda ${rangoCelda(x)}: escriba sus días hábiles.`);
      if(!x.all_pieces_included&&(x.included_pieces===null||x.included_pieces===undefined))f.push(`Celda ${rangoCelda(x)}: indique cuántas piezas incluye.`);
      if(!x.all_clasps_included&&(x.included_clasps===null||x.included_clasps===undefined))f.push(`Celda ${rangoCelda(x)}: indique cuántos ganchos incluye.`);
    }
  }
  if(!c.enabled)return f;
  // Habilitado: lo que la Captura necesita para ofrecerlo.
  if(!c.concept_class)f.push('Elija la clase del concepto.');
  if(!c.charge_unit)f.push('Elija la unidad de cobro.');
  if(!c.material_mode)f.push('Indique si el concepto pide, incluye o no usa material.');
  if(!c.restoration_kind)f.push('Elija el tipo de restauración (o «No aplica»).');
  if(c.charge_unit!=='celda'&&(c.business_days===null||c.business_days===undefined||c.business_days===''))f.push('Escriba los días hábiles de fabricación.');
  if(c.category==='guardas'&&(!c.allowed_arches.length||c.double_arch===null))f.push('Guardas: marque las arcadas permitidas e indique si un trabajo cubre ambas.');
  if(c.charge_unit==='gancho'&&c.clasp_includable===null)f.push('Indique si el gancho puede ir incluido.');
  if(c.category==='servicios'&&['principal','extra'].includes(c.concept_class)&&!c.service_group)f.push('Clasifique el servicio: digital o sobre un trabajo existente.');
  if(c.category==='ortodoncia'&&['principal','extra'].includes(c.concept_class)&&!c.orthodontic_subgroup_code)f.push('Elija el subgrupo de ortodoncia.');
  if(c.concept_class==='principal'&&['removible','implante'].includes(c.category)&&c.size_axis==='sin_tamano'&&!modo)f.push('Sin tamaño: elija el comportamiento clínico (total o sobredentadura).');
  return f;
}

// Estado de un concepto en el listado.
export function estadoConcepto(item){
  const c=conceptoDesdeItem(item);
  if(!c.enabled)return{tono:'gris',texto:'Deshabilitado'};
  const f=faltantes(c);
  return f.length?{tono:'ambar',texto:`Incompleto: ${f[0]}`}:{tono:'verde',texto:'Listo para capturar'};
}

// Cuerpo del comando. Concepto nuevo: item_id y revisión nulos; existente: su revisión vigente.
export function cuerpoConcepto(c,item,motivo){
  const text=String(motivo??'').trim();
  if(!text||longitudTexto(text)>500)return{error:'Explique el cambio en 1 a 500 caracteres.'};
  const f=faltantes(c);if(f.length)return{error:f[0]};
  if(item&&item.category!==c.category)return{error:'El tipo de un concepto no cambia.'};
  const concept=Object.fromEntries(CAMPOS_CONCEPTO.map(k=>[k,structuredClone(c[k])]));
  concept.display_name=concept.display_name.trim();concept.unit=concept.unit.trim();
  concept.odontogram_symbol=concept.odontogram_symbol?.trim()||null;
  if(concept.charge_unit==='celda')concept.business_days=null;
  concept.roles=c.roles.map(r=>({...r}));
  concept.cells=c.charge_unit==='celda'?c.cells.map(celdaLimpia):[];
  return{path:'/captura/catalogo',body:{item_id:item?.id??null,expected_revision:item?String(item.revision):null,reason:text,concept}};
}

// Alta mínima en dos pasos (decisión de David, 2026-10-21, R-62): primero nombre, tipo, unidad de cobro y precio; el
// concepto nace deshabilitado y el resto se completa después en el editor completo. El cobro por tamaño (celdas) se arma
// en el segundo paso porque cada celda lleva su propio precio; un concepto «Incluido» no lleva precio propio.
export const PRECIO_VALIDO=/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/;
export const UNIDADES_ALTA_RAPIDA=Object.fromEntries(Object.entries(UNIDADES).filter(([k])=>k!=='celda'));
export function altaRapidaConcepto({category,display_name,charge_unit,precios={}},motivo){
  const text=String(motivo??'').trim();
  if(!text||longitudTexto(text)>500)return{error:'Explique el alta en 1 a 500 caracteres.'};
  const nombre=String(display_name??'').trim();
  if(!nombre)return{error:'Escriba el nombre del concepto.'};
  if(longitudTexto(nombre)>200)return{error:'El nombre admite hasta 200 caracteres.'};
  if(!UNIDADES_ALTA_RAPIDA[charge_unit])return{error:'Elija la unidad de cobro.'};
  const c={...conceptoNuevo(category),enabled:false,display_name:nombre,charge_unit};
  const cambios=[];
  if(charge_unit!=='incluido')for(const [price_list_id,valor] of Object.entries(precios)){
    const price=String(valor??'').trim();if(!price)continue;
    if(!PRECIO_VALIDO.test(price))return{error:'Escriba cada precio con hasta 2 decimales, sin signos ni separadores (por ejemplo 1250.50).'};
    cambios.push({price_list_id,expected_revision:'0',price});
  }
  const p=cuerpoConcepto(c,null,text);if(p.error)return p;
  return{...p,cambios};
}

// Códigos de la base, en palabras de la pantalla.
const ERRORES={CONCEPTO_INCOMPLETO:'Faltan datos para dejar el concepto listo para capturar: revise la lista de pendientes.',
  PRECIO_CELDA_PENDIENTE:'Una celda activa no tiene precio: dele precio en Configuración › Listas de precios antes de activarla.',
  PRECIO_INCLUIDO:'Un concepto «Incluido» no lleva precio propio: retire sus precios en Listas de precios.',
  REVISION_CAMBIO:'Otra persona guardó este concepto mientras lo editaba. Vuelva a abrirlo para ver la versión vigente.',
  SUBGRUPO_NO_VALIDO:'El subgrupo de ortodoncia no existe o está inactivo.',PRUEBA_NO_VALIDA:'Una prueba sugerida no existe o está inactiva.',
  DATOS_INVALIDOS:'Algún dato no es válido para este tipo de concepto.',NO_AUTORIZADO:'Su usuario no tiene el permiso «Administrar los conceptos de captura».'};
export function mensajeError(texto){
  const code=Object.keys(ERRORES).find(k=>String(texto??'').includes(k));
  return code?ERRORES[code]:texto;
}
export {TIPOS_CAPTURA,UNIDADES_COBRO,PAPELES_CAPTURA,CAMPOS_CLINICOS};
