import {z} from 'zod';
import {parse,uuid} from '../contracts.js';
import {ApiError} from '../security.js';
import {guarded,audit,readRoute,labScope} from '../comun.js';
const types=z.array(z.enum(['fija','removible','implante','ortodoncia','guardas','servicios'])).min(1).max(6).refine(a=>new Set(a).size===a.length);
const empty=z.strictObject({}),read=['configuracion.leer','catalogo.gestionar'],write=['catalogo.gestionar'];
const definition=(titulo,schema=empty,codeInterno=false)=>({titulo,leer:read,escribir:write,attributes:schema,codeInterno});
export const CAPTURA_CATALOGOS=Object.freeze({
 elementos_enviados:definition('Lo que envía la clínica',z.strictObject({tipos_trabajo:types,avisar_si_falta_en:z.array(z.enum(['fija','removible','implante','ortodoncia','guardas','servicios'])).max(6).refine(a=>new Set(a).size===a.length)}).refine(v=>v.avisar_si_falta_en.every(t=>v.tipos_trabajo.includes(t)))),
 pruebas:definition('Pruebas',z.strictObject({tipos_trabajo:types}),true),
 canales_contacto:definition('Canales de contacto'),motivos_repeticion:definition('Motivos de repetición',z.strictObject({causa:z.enum(['laboratorio','clinica','paciente'])})),
 motivos_cancelacion:definition('Motivos de cancelación',z.strictObject({exige_orden_relacionada:z.boolean()})),motivos_correccion_estado:definition('Motivos de corrección de estado'),
 implante_sistemas:definition('Sistemas de implante'),implante_conexiones:definition('Conexiones de implante',z.strictObject({sistema:z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/)})),
 guarda_esquemas:definition('Esquemas oclusales de guarda'),guarda_bordes:definition('Bordes de guarda'),guarda_ganchos:definition('Ganchos de guarda'),guarda_niveles:definition('Niveles de protección de guarda'),
 ortodoncia_subgrupos:definition('Subgrupos de aparatos de ortodoncia')
});
export function atributosCatalogoCaptura(key,value){const def=CAPTURA_CATALOGOS[key];if(!def)throw new ApiError(403,'NO_AUTORIZADO');return parse(def.attributes,value??{});}
export async function guardarCatalogoCaptura(c,config,{auth,key,clave,id=null,body}){
 const def=CAPTURA_CATALOGOS[clave],attributes=atributosCatalogoCaptura(clave,body.attributes);
 if(!id&&def.codeInterno&&body.code!==undefined)throw new ApiError(400,'DATOS_INVALIDOS','El código de la prueba lo genera el servidor.');
 if(!id&&!def.codeInterno&&!body.code)throw new ApiError(400,'CAMPO_OBLIGATORIO','Indique la clave del elemento.');
 const row=(await guarded({capture_tech_revision:[409,'REVISION_CAMBIO','El catálogo cambió. Vuelva a cargar la versión vigente.'],capture_tech_missing:[404,'NO_ENCONTRADO'],capture_tech_attributes:[422,'ATRIBUTOS_NO_VALIDOS','Revise los atributos del catálogo.']},()=>c.query('SELECT * FROM capture_save_tech_catalog($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[auth.user_id,key,clave,id,id?null:body.code??null,body.label,body.description??null,body.ordinal??null,id?body.active:true,JSON.stringify(attributes),id?body.expected_revision:'0']))).rows[0];
 await audit(c,config,{actor:auth.user_id,operation:key,module:'configuracion',entity:'catalogo',entityId:row.item_id,action:row.created?'catalogo_alta':'catalogo_actualizado',data:{catalogo:clave,revision:String(row.revision)}});
 return {status:row.created?201:200,result:{operation_id:key,item_id:row.item_id,revision:String(row.revision)}};
}

// Respuesta 9 del cuestionario (David 2026-10-22): marca y conexión de implante son una lista que crece; quien captura da de
// alta un elemento nuevo, sin editar ni desactivar. Reutiliza la validación de atributos de arriba y la función
// capture_add_implant_item (migración 204), que exige ordenes.crear y deja la versión 1 con actor y operación.
export const CATALOGOS_ALTA_CAPTURA=Object.freeze(['implante_sistemas','implante_conexiones']);
export const claveDeEtiquetaCaptura=label=>label.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40).replace(/-+$/,'');
export async function agregarImplanteCaptura(c,config,{auth,key,clave,body}){
 if(!CATALOGOS_ALTA_CAPTURA.includes(clave))throw new ApiError(403,'NO_AUTORIZADO');
 const attributes=atributosCatalogoCaptura(clave,body.attributes),code=claveDeEtiquetaCaptura(body.label);
 if(!code)throw new ApiError(400,'DATOS_INVALIDOS','El nombre debe tener letras o números.');
 const row=(await guarded({capture_tech_duplicate:[409,'DUPLICADO','Ese elemento ya está en la lista.'],capture_tech_attributes:[422,'ATRIBUTOS_NO_VALIDOS','Revise los atributos del catálogo.']},()=>c.query('SELECT * FROM capture_add_implant_item($1,$2,$3,$4,$5,$6)',[auth.user_id,key,clave,code,body.label,attributes]))).rows[0];
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'catalogo',entityId:row.item_id,action:'catalogo_alta_en_captura',data:{catalogo:clave,code}});
 return {status:201,result:{operation_id:key,item_id:row.item_id,item_code:code,revision:'1'}};
}

export async function registrarHistoriaCatalogosCaptura({app,pool,config}){
 readRoute(app,pool,config)('/api/v1/configuracion/catalogos/:clave/:id/versiones',null,async(c,req,auth)=>{
  const def=CAPTURA_CATALOGOS[req.params.clave];if(!def||!def.leer.some(p=>labScope(auth,p)))throw new ApiError(403,'NO_AUTORIZADO');
  const params=parse(z.strictObject({clave:z.string(),id:uuid}),req.params);
  const items=(await c.query('SELECT revision::text,label,description,ordinal,attributes,active,actor_id,operation_id,recorded_at FROM tech_catalog_versions WHERE laboratory_id=$1 AND catalog_key=$2 AND item_id=$3 ORDER BY revision DESC',[config.labId,params.clave,params.id])).rows;
  if(!items.length)throw new ApiError(404,'NO_ENCONTRADO');return {items};
 });
}
