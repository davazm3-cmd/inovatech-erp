import {normalizarDeduccionesCaptura,leerAvisoUnilateral} from './captura-deducciones.js';
import {ApiError} from '../security.js';
import {currentSettings} from '../comun.js';
import {validarCapturaOdontograma,claveCantidadLineaCaptura} from '../../../../shared/captura-odontograma.mjs';
import {esCampoFormatoImplante,valorFormatoImplanteValido} from '../../../../shared/captura-formato-implante.mjs';
export {validarCapturaOdontograma};
// Componentes internos: caller autorizado, misma transacción de la versión y sus hijos.
// No BEGIN/COMMIT, no rutas, no SQL interpolado desde petición, no UPDATE de historia.
export async function cargarCatalogoOdontograma(c,config,captura){
 const keys=new Set();for(const w of captura.works){keys.add(`${w.catalog_item_id}/${w.catalog_item_version}`);for(const l of w.lines){for(const t of l.teeth)if(t.replacement_material_item_id)keys.add(`${t.replacement_material_item_id}/${t.replacement_material_item_version}`);keys.add(`${l.catalog_item_id}/${l.catalog_item_version}`);if(l.material_item_id)keys.add(`${l.material_item_id}/${l.material_item_version}`);}}
 const rows=(await c.query(`SELECT v.*,i.category,coalesce((SELECT jsonb_agg(jsonb_build_object('role',r.role,'admits_normal',r.admits_normal,'admits_ausente',r.admits_ausente,'admits_implante',r.admits_implante)) FROM catalog_item_version_roles r WHERE(r.laboratory_id,r.item_id,r.version)=(v.laboratory_id,v.item_id,v.version)),'[]'::jsonb) AS roles
  FROM catalog_item_versions v JOIN catalog_items i ON(i.laboratory_id,i.id)=(v.laboratory_id,v.item_id) WHERE v.laboratory_id=$1 AND (v.item_id::text||'/'||v.version::text)=ANY($2::text[])`,[config.labId,[...keys]])).rows;
 return new Map(rows.map(r=>[`${r.item_id}/${r.version}`,r]));
}
export async function persistirOdontograma(c,config,{orderId,headerRevision,captura,skipWorkIds=new Set(),persistStates=true,allowPendingWorkIds=new Set(),allowRetainedClinicalCodes=false}){
 // Compartir candado administrativo de Órdenes para serializar anti doble cobro.
 const orden=(await c.query('SELECT o.header_revision FROM order_admin a JOIN orders o ON(o.laboratory_id,o.id)=(a.laboratory_id,a.order_id) WHERE a.laboratory_id=$1 AND a.order_id=$2 FOR UPDATE OF a',[config.labId,orderId])).rows[0];
 if(!orden||String(orden.header_revision)!==String(headerRevision))throw new ApiError(409,'REVISION_CAMBIO','La cabecera del odontograma cambió; vuelva a consultar la orden.');
 const catalogo=await cargarCatalogoOdontograma(c,config,captura);
 const deductions=await normalizarDeduccionesCaptura(c,config,captura,catalogo,{avisoUnilateral:await leerAvisoUnilateral(c,config)});
 if(deductions.errors.length){const e=deductions.errors[0];throw new ApiError(e.codigo==='CONFIGURACION_PENDIENTE'?409:422,e.codigo,e.mensaje);}
 captura=deductions.captura;
 const cantidades=(await currentSettings(c,config,'captura.cantidades'))?.payload??null;
 const previous=(await c.query(`SELECT w.id AS work_id,l.line_key,l.catalog_item_id,l.catalog_item_version::text AS catalog_item_version,l.quantity::text AS quantity
  FROM works w JOIN work_lines l ON(l.laboratory_id,l.work_id)=(w.laboratory_id,w.id)
   AND l.work_revision=(SELECT max(previous.work_revision) FROM work_lines previous WHERE previous.laboratory_id=w.laboratory_id AND previous.work_id=w.id AND previous.work_revision<=w.work_revision)
  WHERE w.laboratory_id=$1 AND w.order_id=$2`,[config.labId,orderId])).rows;
 const cantidades_sin_cambio=new Set(previous.map(l=>claveCantidadLineaCaptura({id:l.work_id},l)));
 const result=validarCapturaOdontograma(captura,catalogo,{tope_por_linea:cantidades?.tope_por_linea??null,cantidades_sin_cambio});
 if(result.errors.length){const e=result.errors[0];throw new ApiError(e.codigo==='CONFIGURACION_PENDIENTE'?409:422,e.codigo,e.mensaje);}
 for(const w of captura.works)if(!skipWorkIds.has(w.id))for(const l of w.lines)if(l.target_order_id!=null){
  const target=(await c.query(`SELECT 1 FROM works source_work JOIN orders source_order ON(source_order.laboratory_id,source_order.id)=(source_work.laboratory_id,source_work.order_id)
   JOIN orders current_order ON current_order.laboratory_id=source_order.laboratory_id AND current_order.customer_id=source_order.customer_id
   WHERE current_order.laboratory_id=$1 AND current_order.id=$2 AND source_work.order_id=$3 AND source_work.id=$4 AND source_work.id<>$5`,
   [config.labId,orderId,l.target_order_id,l.target_work_id,w.id])).rowCount;
  if(!target)throw new ApiError(422,'TRABAJO_OBJETIVO_INVALIDO','Seleccione un trabajo original de esta clínica que exista en el sistema.');
 }
 const h=(await c.query('SELECT dentition FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3',[config.labId,orderId,headerRevision])).rows[0];
 if(!h||h.dentition!==captura.dentition)throw new ApiError(422,'DENTICION_INCOMPATIBLE','La cabecera debe guardar la misma dentición que el odontograma.');
 for(const w of captura.works)if(!skipWorkIds.has(w.id))for(const l of w.lines)for(const [field,v] of Object.entries(l.clinical_data??{})){
  if(esCampoFormatoImplante(field)){if(!valorFormatoImplanteValido(field,v))throw new ApiError(422,'DETALLE_CLINICO_INVALIDO','Revise el valor del campo del formato sobre implante.');continue;}
  if(v&&typeof v==='object'&&v.code!=='otro'&&!(await c.query('SELECT 1 FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2 AND code=$3 AND active',[config.labId,v.catalog_key,v.code])).rowCount){
   const retained=allowRetainedClinicalCodes&&(await c.query(`SELECT old.clinical_data->$5=$6::jsonb AS retained FROM works w JOIN work_lines old
     ON(old.laboratory_id,old.work_id,old.work_revision)=(w.laboratory_id,w.id,w.work_revision)
     WHERE w.laboratory_id=$1 AND w.id=$2 AND old.line_key=$3 AND old.order_id=$4`,
     [config.labId,w.id,l.line_key,orderId,field,JSON.stringify(v)])).rows[0]?.retained;
   if(!retained)throw new ApiError(422,'DETALLE_CLINICO_INVALIDO','Seleccione una opción vigente del catálogo clínico.');
  }
 }
 // Comprobar todos los padres antes de insertar estados o líneas; la historia nunca recibe hijos nuevos.
 for(const w of captura.works){
  const parent=(await c.query('SELECT w.work_revision,v.catalog_item_id,v.catalog_item_version FROM works w JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.id=$3',[config.labId,orderId,w.id])).rows[0];
  if(!parent)throw new ApiError(422,'TRABAJO_INCOMPATIBLE','El trabajo debe pertenecer a la orden.');
  const pending=allowPendingWorkIds.has(w.id)&&BigInt(w.revision)===BigInt(parent.work_revision)+1n;
  if(String(parent.work_revision)!==String(w.revision)&&!pending)throw new ApiError(409,'REVISION_CAMBIO','El trabajo del odontograma cambió; vuelva a consultar la orden.');
  const selected=pending?(await c.query('SELECT catalog_item_id,catalog_item_version FROM work_versions WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3',[config.labId,w.id,w.revision])).rows[0]:parent;
  if(selected?.catalog_item_id!==w.catalog_item_id||String(selected.catalog_item_version)!==String(w.catalog_item_version))throw new ApiError(422,'TRABAJO_INCOMPATIBLE','La versión vigente debe corresponder al concepto principal.');
 }
 // V-113: el sistema y la conexión de implante deben existir en el catálogo del laboratorio (antes de insertar; evita caer en la clave foránea).
 if(persistStates)for(const s of captura.tooth_states)for(const [cat,code] of [[s.implant_system_catalog,s.implant_system_code],[s.implant_connection_catalog,s.implant_connection_code]])
  if(cat!=null&&code!=null&&!(await c.query('SELECT 1 FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2 AND code=$3',[config.labId,cat,code])).rowCount)
   throw new ApiError(422,'IMPLANTE_INVALIDO',`${code} no está en el catálogo de implantes del laboratorio. Elija uno de la lista.`);
 if(persistStates)for(const s of captura.tooth_states)await c.query(`INSERT INTO order_tooth_states(laboratory_id,order_id,header_revision,tooth,state,implant_system_catalog,implant_system_code,implant_connection_catalog,implant_connection_code) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[config.labId,orderId,headerRevision,s.tooth,s.state,s.implant_system_catalog??null,s.implant_system_code??null,s.implant_connection_catalog??null,s.implant_connection_code??null]);
 const linecols=['line_no','line_key','catalog_item_id','catalog_item_version','material_item_id','material_item_version','restoration_kind','arch','quantity','coverage','clinical_data','retention','cell_extension','cell_from_pieces','deduced_arch','deduced_extension','deduced_pieces','bilateral_design','declared_extension','major_connector_id','target_order_id','target_work_id','target_description'];
 const toothcols=['replacement_material_item_id','replacement_material_item_version','tooth','role','mouth_order','pontic_type','abutment_type','shade_catalog','shade_code','shade_other','tooth_mark','mark_text'];
 for(const w of captura.works){
  if(skipWorkIds.has(w.id))continue;
  for(const l of w.lines){const lv=linecols.map(k=>k==='clinical_data'?JSON.stringify(l[k]??{}):l[k]??null);
   await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,${linecols.join(',')}) VALUES(${Array.from({length:5+linecols.length},(_,i)=>'$'+(i+1)).join(',')})`,[config.labId,orderId,headerRevision,w.id,w.revision,...lv]);
   for(const t of l.teeth)await c.query(`INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,${toothcols.join(',')}) VALUES(${Array.from({length:4+toothcols.length},(_,i)=>'$'+(i+1)).join(',')})`,[config.labId,w.id,w.revision,l.line_no,...toothcols.map(k=>t[k]??null)]);
   for(const pair of l.connectors)await c.query('INSERT INTO work_line_connectors(laboratory_id,work_id,work_revision,line_no,tooth_a,tooth_b) VALUES($1,$2,$3,$4,$5,$6)',[config.labId,w.id,w.revision,l.line_no,pair.tooth_a,pair.tooth_b]);
  }
 }
 return result;
}
export async function copiarEstadosOdontograma(c,config,{orderId,fromRevision,toRevision}){
 await c.query(`INSERT INTO order_tooth_states(laboratory_id,order_id,header_revision,tooth,state,implant_system_catalog,implant_system_code,implant_connection_catalog,implant_connection_code)
  SELECT laboratory_id,order_id,$4,tooth,state,implant_system_catalog,implant_system_code,implant_connection_catalog,implant_connection_code FROM order_tooth_states WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3`,[config.labId,orderId,fromRevision,toRevision]);
}
export async function copiarLineasOdontograma(c,config,{workId,fromRevision,toRevision,headerRevision}){
 await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,material_item_id,material_item_version,restoration_kind,arch,quantity,coverage,clinical_data,retention,cell_extension,cell_from_pieces,deduced_arch,deduced_extension,deduced_pieces,bilateral_design,declared_extension,major_connector_id,target_order_id,target_work_id,target_description)
 SELECT laboratory_id,order_id,$5,work_id,$4,line_no,line_key,catalog_item_id,catalog_item_version,material_item_id,material_item_version,restoration_kind,arch,quantity,coverage,clinical_data,retention,cell_extension,cell_from_pieces,deduced_arch,deduced_extension,deduced_pieces,bilateral_design,declared_extension,major_connector_id,target_order_id,target_work_id,target_description FROM work_lines WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3`,[config.labId,workId,fromRevision,toRevision,headerRevision]);
 await c.query(`INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,replacement_material_item_id,replacement_material_item_version,tooth,role,mouth_order,pontic_type,abutment_type,shade_catalog,shade_code,shade_other,tooth_mark,mark_text)
 SELECT laboratory_id,work_id,$4,line_no,replacement_material_item_id,replacement_material_item_version,tooth,role,mouth_order,pontic_type,abutment_type,shade_catalog,shade_code,shade_other,tooth_mark,mark_text FROM work_line_teeth WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3`,[config.labId,workId,fromRevision,toRevision]);
 await c.query(`INSERT INTO work_line_connectors(laboratory_id,work_id,work_revision,line_no,tooth_a,tooth_b) SELECT laboratory_id,work_id,$4,line_no,tooth_a,tooth_b FROM work_line_connectors WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3`,[config.labId,workId,fromRevision,toRevision]);
}
