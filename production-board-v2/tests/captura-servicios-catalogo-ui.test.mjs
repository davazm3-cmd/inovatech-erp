import test from 'node:test';
import assert from 'node:assert/strict';
import {prepararGrupoServicio} from '../apps/web/src/components/configuracion/serviciosCatalogoUI.mjs';

const item={id:'00000000-0000-4000-8000-000000000001',revision:'2',category:'servicios',definition:{display_name:'Ajuste de guarda SINTÉTICA',unit:'servicio',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'cantidad',material_mode:'no_aplica',restoration_kind:'no_aplica',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],service_group:null},roles:[],cells:[]};

test('CA-089: clasificar servicio crea versión explícita sin modificar la original',()=>{
 const input=structuredClone(item),result=prepararGrupoServicio(input,'trabajo_existente','Clasificación de ensayo');
 assert.equal(result.body.concept.service_group,'trabajo_existente');
 assert.equal(result.body.expected_revision,'2');
 assert.equal(result.body.concept.category,'servicios');
 assert.equal(input.definition.service_group,null);
 assert.equal(prepararGrupoServicio(input,'','Motivo').error,'Seleccione el grupo del servicio.');
});
