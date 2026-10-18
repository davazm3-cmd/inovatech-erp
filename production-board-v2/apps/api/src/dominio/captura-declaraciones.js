import{TIPOS_CAPTURA}from'../../../../shared/captura-catalogo.mjs';import{ApiError}from'../security.js';import{validarPrincipalDeclarado,mensajeTipoSinConceptos}from'../../../../shared/captura-declaraciones.mjs';
export function exigirPrincipalDeclaradoCaptura(works,catalogo=null){const errors=validarPrincipalDeclarado(works,catalogo);if(errors.length){const e=errors[0];throw new ApiError(422,e.codigo,e.mensaje);}}
// V-078 (R-61): un trabajo sin concepto cuyo tipo no tiene conceptos activos y completos (mismo criterio que la lista de captura)
// no se guarda ni se envía. Ortodoncia exige aparatos principales activos y responde con el texto específico V-185 (R-87). Con concepto elegido responden V-073 o V-075.
export async function exigirTiposConConceptosActivos(c,config,raw){
 const works=Array.isArray(raw?.works)?raw.works.filter(w=>w&&!w.catalog_item_id&&TIPOS_CAPTURA.includes(w.selected_type)):[];if(!works.length)return;
 const tipos=[...new Set(works.map(w=>w.selected_type))];
 const con=new Set((await c.query(`SELECT DISTINCT i.category FROM catalog_items i JOIN catalog_item_versions v ON(v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
  WHERE i.laboratory_id=$1 AND i.category=ANY($2::text[]) AND v.enabled AND v.concept_class IS NOT NULL AND v.charge_unit IS NOT NULL AND (i.category<>'ortodoncia' OR v.concept_class='principal')`,[config.labId,tipos])).rows.map(r=>r.category));
 const falta=tipos.find(t=>!con.has(t));if(!falta)return;
 const kind=typeof raw.context_id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw.context_id)?(await c.query('SELECT kind FROM order_contexts WHERE laboratory_id=$1 AND id=$2',[config.labId,raw.context_id])).rows[0]?.kind:null;
 throw new ApiError(409,'CONFIGURACION_PENDIENTE',mensajeTipoSinConceptos(falta,!kind||['lab_staff','lab_admin','technician'].includes(kind)));
}
