import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError,authFor} from '../security.js';
import {customerContext} from '../customer-access.js';
import {uuid,parse,textoCaptura,motivoCaptura} from '../contracts.js';
import {commandRoute,receiptFrom,readOnly,labScope,requireAny,revision,audit,guarded,fail} from '../comun.js';
import {TIPOS_CAPTURA,UNIDADES_COBRO,PAPELES_CAPTURA,CAMPOS_CLINICOS,claveBusquedaConcepto} from '../../../../shared/captura-catalogo.mjs';
import {avisosNombreConcepto} from '../../../../shared/captura-busqueda-nombre.mjs';
import {RETENCIONES} from '../../../../shared/captura-odontograma.mjs';

const optText = z.string().trim().min(1).max(100).nullable();
const nonNegative = z.number().int().min(0).max(2147483647).nullable();
const role = z.strictObject({role:z.enum(PAPELES_CAPTURA),admits_normal:z.boolean(),admits_ausente:z.boolean(),admits_implante:z.boolean()});
const cell = z.strictObject({extension:z.enum(['unilateral','bilateral','sin_separar']),from_pieces:z.number().int().min(1),
  to_pieces:z.number().int().min(1).nullable(),active:z.boolean(),charge_unit:z.enum(['protesis','pieza']).nullable(),
  business_days:nonNegative,included_pieces:nonNegative,all_pieces_included:z.boolean(),included_clasps:nonNegative,
  all_clasps_included:z.boolean(),price_key:z.string().trim().min(1).max(100)});
const concept = z.strictObject({category:z.enum(TIPOS_CAPTURA),display_name:z.string().trim().min(1).max(200),
  unit:z.string().trim().min(1).max(100),details_schema_version:z.string().trim().min(1).max(100),synthetic:z.boolean(),enabled:z.boolean(),
  concept_class:z.enum(['principal','material','extra']).nullable(),charge_unit:z.enum(UNIDADES_COBRO).nullable(),
  material_mode:z.enum(['pide_material','incluye_material','no_aplica']).nullable(),
  restoration_kind:z.enum(['definitiva','provisional','ambas','no_aplica']).nullable(),business_days:nonNegative,
  implant_data_policy:z.enum(['obligatorio','aviso']).nullable(),retention:z.enum(RETENCIONES).nullable(),
  odontogram_symbol:optText,odontogram_color:z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable(),
  allowed_arches:z.array(z.enum(['superior','inferior'])),double_arch:z.boolean().nullable(),
  coverages:z.array(z.enum(['completa','parcial_anterior','parcial_posterior'])),clinical_fields:z.array(z.enum(CAMPOS_CLINICOS)),
  removable_clinical_mode:z.enum(['parcial','total','sobredentadura']).nullable().optional().default(null),
  service_group:z.enum(['digital','trabajo_existente']).nullable().optional().default(null),
  orthodontic_subgroup_code:z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/).nullable().optional().default(null),
  size_axis:z.enum(['piezas','sin_tamano']).nullable(),cut_points:z.array(z.number().int().min(1)),
  separates_extension:z.boolean().nullable(),clasp_includable:z.boolean().nullable(),suggested_proof_codes:z.array(z.string().trim().min(1).max(100)),
  no_proofs:z.boolean().optional().default(false),charged_proof_code:z.string().trim().min(1).max(100).nullable().optional().default(null),
  roles:z.array(role),cells:z.array(cell)});
const bodySchema=z.strictObject({item_id:uuid.nullable(),expected_revision:revision.nullable(),reason:motivoCaptura().min(1),concept});
const detailSql=`SELECT i.id,i.category,i.current_version::text AS revision,to_jsonb(v)-'laboratory_id'-'item_id' AS definition,
  (SELECT t.label FROM tech_catalog_items t WHERE t.laboratory_id=i.laboratory_id AND t.catalog_key='ortodoncia_subgrupos' AND t.code=v.orthodontic_subgroup_code) AS subgroup_label,
  (SELECT t.ordinal FROM tech_catalog_items t WHERE t.laboratory_id=i.laboratory_id AND t.catalog_key='ortodoncia_subgrupos' AND t.code=v.orthodontic_subgroup_code) AS subgroup_ordinal,
  coalesce((SELECT jsonb_agg(to_jsonb(r)-'laboratory_id'-'item_id'-'version' ORDER BY role) FROM catalog_item_version_roles r
    WHERE (r.laboratory_id,r.item_id,r.version)=(v.laboratory_id,v.item_id,v.version)),'[]'::jsonb) AS roles,
  coalesce((SELECT jsonb_agg(to_jsonb(s)-'laboratory_id'-'item_id'-'version' ORDER BY extension,from_pieces) FROM removable_size_cells s
    WHERE (s.laboratory_id,s.item_id,s.version)=(v.laboratory_id,v.item_id,v.version)),'[]'::jsonb) AS cells
  FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)`;
const dbErrors={};
for(const code of ['NO_AUTORIZADO','REVISION_CAMBIO','CONCEPTO_INCOMPLETO','DATOS_INVALIDOS','PRUEBA_NO_VALIDA','SUBGRUPO_NO_VALIDO','PRECIO_INCLUIDO','PRECIO_CELDA_PENDIENTE']) {
  dbErrors[code]=[code==='NO_AUTORIZADO'?403:code==='REVISION_CAMBIO'?409:422,code,code];
}
dbErrors['23514']=[422,'DATOS_INVALIDOS','La declaración clínica viola una restricción del catálogo.'];
dbErrors['23505']=[422,'DATOS_INVALIDOS','Una declaración clínica está duplicada.'];
export async function registrar({app,pool,config}) {
  app.get('/api/v1/captura/catalogo',async req=>readOnly(pool,async c=>{
    const auth=await authFor(c,config,req.cookies.innovatech_session);
    const selected=req.headers['x-order-context'];
    const resolved=selected?await customerContext(c,auth,selected):null;
    const privileged=labScope(auth,'catalogo.gestionar')||labScope(auth,'configuracion.leer');
    const admin=privileged&&(!resolved||['lab_staff','lab_admin','technician'].includes(resolved.context.kind));
    if(!admin){
      const {context}=resolved??await customerContext(c,auth,selected);
      if(!context.permissions.some(p=>p==='orders.read'||p==='orders.create')||context.kind==='lab_staff'&&!labScope(auth,'ordenes.crear'))throw new ApiError(403,'NO_AUTORIZADO');
    }
    const q=parse(z.strictObject({category:z.enum(TIPOS_CAPTURA).optional(),q:z.string().trim().max(200).optional()}),req.query??{});
    const rows=(await c.query(`${detailSql} WHERE i.laboratory_id=$1 AND ($2::text IS NULL OR i.category=$2)
      AND ($3::boolean OR (v.enabled AND v.concept_class IS NOT NULL AND v.charge_unit IS NOT NULL))
      AND ($4::text IS NULL OR strpos(v.search_key,$4)>0) ORDER BY subgroup_ordinal NULLS LAST,v.display_name,i.id`,
      [config.labId,q.category??null,admin,q.q?claveBusquedaConcepto(q.q):null])).rows;
    return {items:rows}; // La proyección no contiene precios ni condiciones comerciales.
  }));
  app.get('/api/v1/captura/catalogo/:id',async req=>readOnly(pool,async c=>{
    const auth=await authFor(c,config,req.cookies.innovatech_session);requireAny(auth,'catalogo.gestionar','configuracion.leer');
    const {id}=parse(z.strictObject({id:uuid}),req.params);
    const row=(await c.query(`${detailSql} WHERE i.laboratory_id=$1 AND i.id=$2`,[config.labId,id])).rows[0];
    if(!row) fail(404,'NO_ENCONTRADO'); return row;
  }));
  commandRoute(app,pool,config)('/api/v1/captura/catalogo',{
    name:'guardarConceptoCaptura',permissions:['catalogo.gestionar'],schema:bodySchema,
    receipt:receiptFrom({operation_id:uuid,item_id:uuid,revision,precios_por_revisar:z.array(z.strictObject({price_list_id:uuid,list_name:z.string(),price_key:z.string(),price:z.string()})),warnings:z.array(z.strictObject({code:z.literal('NOMBRE_REPETIDO_O_PARECIDO'),message:z.string(),item_id:uuid,concept_name:z.string(),reason:z.enum(['igual','parecido'])}))}),
    execute:async({client:c,auth,body,key})=>{
      if((body.item_id===null)!==(body.expected_revision===null)) fail(422,'DATOS_INVALIDOS');
      const id=body.item_id??randomUUID();
      if(body.concept.enabled&&body.concept.charge_unit===null)
        throw new ApiError(409,'CONFIGURACION_PENDIENTE',`${body.concept.display_name} no tiene unidad de cobro en el catálogo. Pida a quien administra el catálogo que lo complete.`); // V-077
      if(body.concept.category==='guardas'&&body.concept.enabled&&body.concept.allowed_arches.length===0)
        throw new ApiError(409,'CONFIGURACION_PENDIENTE',`${body.concept.display_name} no tiene arcadas admitidas en el catálogo; no se puede capturar.`); // V-172
      // V-357 (R-62): aviso, no bloqueo. En edición solo si el nombre normalizado cambió.
      const claveNueva=claveBusquedaConcepto(body.concept.display_name);
      const anterior=body.item_id?(await c.query('SELECT v.search_key FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND i.id=$2',[config.labId,id])).rows[0]:null;
      let warnings=[];
      if(!anterior||anterior.search_key!==claveNueva){
        const otros=(await c.query('SELECT i.id,i.category,v.display_name FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND i.category=$2 AND i.id<>$3',[config.labId,body.concept.category,id])).rows;
        warnings=avisosNombreConcepto(body.concept.display_name,body.concept.category,otros,{excluirId:id})
          .map(a=>({code:'NOMBRE_REPETIDO_O_PARECIDO',message:a.texto,item_id:a.id,concept_name:a.concepto,reason:a.motivo}));
      }
      const unidadAnterior=body.item_id?(await c.query('SELECT v.charge_unit FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND i.id=$2',[config.labId,id])).rows[0]?.charge_unit??null:null;
      const payload={...body.concept,search_key:claveBusquedaConcepto(body.concept.display_name)};
      const result=await guarded(dbErrors,()=>c.query('SELECT public.captura_guardar_concepto($1,$2,$3,$4,$5,$6)::text AS version',
        [config.labId,auth.user_id,key,id,body.expected_revision,JSON.stringify(payload)]));
      await audit(c,config,{actor:auth.user_id,operation:key,module:'captura',action:'concepto_guardado',entity:'catalogo',entityId:id,
        operation:key,data:{reason:body.reason,version:result.rows[0].version}});
      // R-91/R-100: cambiar la unidad de cobro crea la versión y deja los precios del concepto «por revisar»; la clave nueva no trae precio.
      let precios_por_revisar=[];
      if(unidadAnterior!==null&&unidadAnterior!==body.concept.charge_unit){
        await c.query('UPDATE catalog_price_reviews SET resolved_at=clock_timestamp() WHERE laboratory_id=$1 AND item_id=$2 AND resolved_at IS NULL',[config.labId,id]);
        await c.query('INSERT INTO catalog_price_reviews(laboratory_id,item_id,version,from_unit,to_unit) VALUES($1,$2,$3,$4,$5)',[config.labId,id,result.rows[0].version,unidadAnterior,body.concept.charge_unit]);
        precios_por_revisar=(await c.query(`SELECT p.price_list_id,l.name AS list_name,p.price_key,p.price::text AS price FROM price_list_items p
          JOIN price_lists l ON (l.laboratory_id,l.id)=(p.laboratory_id,p.price_list_id) WHERE p.laboratory_id=$1 AND p.catalog_item_id=$2 AND p.retired_at IS NULL
          ORDER BY l.name,p.price_key`,[config.labId,id])).rows;
        await audit(c,config,{actor:auth.user_id,operation:key,module:'captura',action:'concepto_unidad_cambiada',entity:'catalogo',entityId:id,data:{de:unidadAnterior,a:body.concept.charge_unit,precios_por_revisar:precios_por_revisar.length}});
      }
      return {status:201,result:{operation_id:key,item_id:id,revision:String(result.rows[0].version),precios_por_revisar,warnings}};
    }
  });
}
