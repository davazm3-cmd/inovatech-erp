import test from 'node:test';
import assert from 'node:assert/strict';
import {conceptoNuevo,conceptoDesdeItem,celdasPara,leerCortes,faltantes,estadoConcepto,cuerpoConcepto,mensajeError,rangoCelda,CAMPOS_CONCEPTO}
  from '../apps/web/src/components/configuracion/conceptosCapturaUI.mjs';
import {gruposContextos,etiquetaContexto,contextoUnico} from '../apps/web/src/components/captura/contextosCaptura.mjs';

const fija=p=>({...conceptoNuevo('fija'),display_name:'Corona',concept_class:'principal',charge_unit:'pieza',material_mode:'pide_material',
  restoration_kind:'definitiva',business_days:5,roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],...p});

test('un concepto nuevo no trae datos comerciales de fábrica y la pantalla dice qué falta', () => {
  const c=conceptoNuevo('fija');
  for(const k of ['concept_class','charge_unit','material_mode','restoration_kind','business_days'])assert.equal(c[k],null,k);
  const f=faltantes(c);
  assert.ok(f.some(x=>x.includes('nombre')));assert.ok(f.some(x=>x.includes('clase')));assert.ok(f.some(x=>x.includes('días hábiles')));
  assert.throws(()=>conceptoNuevo('otro'));
});

test('concepto completo de Fija: cuerpo del comando con todos los campos y revisión nula al darlo de alta', () => {
  const c=fija();
  assert.deepEqual(faltantes(c),[]);
  const p=cuerpoConcepto(c,null,'  Alta inicial ');
  assert.equal(p.path,'/captura/catalogo');
  assert.equal(p.body.item_id,null);assert.equal(p.body.expected_revision,null);assert.equal(p.body.reason,'Alta inicial');
  assert.deepEqual(Object.keys(p.body.concept).sort(),[...CAMPOS_CONCEPTO,'roles','cells'].sort());
  assert.deepEqual(p.body.concept.cells,[]);
  assert.match(cuerpoConcepto(c,null,'').error,/1 a 500/);
  assert.match(cuerpoConcepto(c,null,'x'.repeat(501)).error,/1 a 500/);
});

test('editar conserva la versión vigente completa y envía su revisión', () => {
  const item={id:'00000000-0000-4000-8000-000000000001',category:'guardas',revision:'3',
    definition:{display_name:'Guarda',unit:'conjunto',details_schema_version:'captura-colores-v1',synthetic:false,enabled:true,concept_class:'principal',
      charge_unit:'arcada',material_mode:'incluye_material',restoration_kind:'no_aplica',business_days:4,allowed_arches:['superior'],double_arch:false,
      odontogram_color:'#112233',clinical_fields:['grosor'],coverages:[],cut_points:[],suggested_proof_codes:['prueba_a'],laboratory_id:'no-viaja'},
    roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false,version:3}],cells:[]};
  const c=conceptoDesdeItem(item);
  assert.equal(c.details_schema_version,'captura-colores-v1');assert.equal(c.odontogram_color,'#112233');
  assert.deepEqual(c.roles,[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}]);
  assert.equal('laboratory_id' in c,false);
  assert.deepEqual(faltantes(c),[]);
  assert.equal(estadoConcepto(item).texto,'Listo para capturar');
  const p=cuerpoConcepto(c,item,'Cambio de días');
  assert.equal(p.body.item_id,item.id);assert.equal(p.body.expected_revision,'3');
  assert.deepEqual(p.body.concept.suggested_proof_codes,['prueba_a']);
  assert.match(cuerpoConcepto({...c,category:'fija'},item,'x').error,/tipo/);
});

test('reglas por tipo: guardas, servicios, ortodoncia, gancho e implante', () => {
  assert.ok(faltantes(fija({category:'guardas'})).some(x=>x.includes('arcadas')));
  assert.ok(faltantes(fija({category:'servicios',roles:[]})).some(x=>x.includes('digital')));
  assert.ok(faltantes(fija({category:'ortodoncia',roles:[]})).some(x=>x.includes('subgrupo')));
  assert.ok(faltantes(fija({charge_unit:'gancho'})).some(x=>x.includes('gancho')));
  const imp=fija({roles:[{role:'unidad',admits_normal:false,admits_ausente:false,admits_implante:true}]});
  assert.ok(faltantes(imp).some(x=>x.includes('implante')));
  assert.deepEqual(faltantes({...imp,implant_data_policy:'aviso'}),[]);
  assert.ok(faltantes(fija({roles:[{role:'sitio_planeado',admits_normal:true,admits_ausente:false,admits_implante:false}]})).some(x=>x.includes('Servicios')));
  // Deshabilitado: guarda la declaración parcial, sin exigir lo de la Captura.
  assert.deepEqual(faltantes({...conceptoNuevo('fija'),display_name:'Borrador',enabled:false}),[]);
});

test('tabla de tamaños del removible: celdas por extensión y rango, conservando lo declarado', () => {
  assert.deepEqual(leerCortes('3, 7'),{cortes:[3,7]});
  assert.deepEqual(leerCortes(''),{cortes:[]});
  assert.ok(leerCortes('7, 3').error);assert.ok(leerCortes('0').error);assert.ok(leerCortes('2.5').error);
  const una=celdasPara([3],false);
  assert.deepEqual(una.map(rangoCelda),['1 a 3 piezas','4 o más piezas']);
  assert.ok(una.every(x=>!x.active&&x.business_days===null));
  const previas=[{...una[0],active:true,business_days:6,price_key:'propia'}];
  const dos=celdasPara([3],true,previas);
  assert.equal(dos.length,4);
  assert.deepEqual(celdasPara([3],false,previas)[0],previas[0]);
  const rem={...conceptoNuevo('removible'),display_name:'Parcial',concept_class:'principal',charge_unit:'celda',material_mode:'incluye_material',
    restoration_kind:'no_aplica',size_axis:'piezas',removable_clinical_mode:'parcial',separates_extension:false,cut_points:[3],
    cells:celdasPara([3],false).map((x,i)=>i===0?{...x,active:true}:x)};
  assert.ok(faltantes(rem).some(x=>x.includes('1 a 3 piezas')&&x.includes('días')));
  rem.cells[0].business_days=6;
  assert.deepEqual(faltantes(rem),[]);
  const p=cuerpoConcepto({...rem,business_days:9},null,'Tabla');
  assert.equal(p.body.concept.business_days,null);assert.equal(p.body.concept.cells.length,2);
  assert.ok(faltantes({...rem,removable_clinical_mode:'total'}).some(x=>x.includes('comportamiento clínico')));
});

test('los errores de la base se explican en palabras de la pantalla', () => {
  assert.match(mensajeError('PRECIO_CELDA_PENDIENTE'),/Listas de precios/);
  assert.match(mensajeError('REVISION_CAMBIO'),/Otra persona/);
  assert.equal(mensajeError('otra cosa'),'otra cosa');
});

test('selector de contexto: recepción primero, consulta aparte y elección automática del único capturable', () => {
  const recepcion={context_id:'r',kind:'lab_staff',customer:null,can_capture:true,permissions:['orders.read','orders.create']};
  const viejo={context_id:'v',kind:'lab_staff',customer:{display_name:'Clínica Norte'},can_capture:false,permissions:['orders.read']};
  const dentista={context_id:'d',kind:'independent_dentist',customer:{display_name:'Dra. Ejemplo'},can_capture:true,permissions:['orders.create']};
  assert.equal(etiquetaContexto(recepcion),'Recepción del laboratorio · todos los clientes');
  assert.equal(etiquetaContexto(viejo),'Clínica Norte · personal del laboratorio');
  assert.equal(etiquetaContexto({kind:'lab_staff',customer:null,capture_all_customers:false}),'Órdenes asignadas · personal del laboratorio');
  const g=gruposContextos([dentista,viejo,recepcion]);
  assert.deepEqual(g.captura.map(x=>x.context_id),['r','d']);assert.deepEqual(g.consulta.map(x=>x.context_id),['v']);
  assert.equal(contextoUnico([recepcion,viejo]),'r');
  assert.equal(contextoUnico([recepcion,dentista]),null);
  assert.equal(contextoUnico([viejo]),null);
});

test('alta mínima en dos pasos (decisión 9): concepto deshabilitado con nombre, tipo y unidad, y un precio por lista', async () => {
  const {altaRapidaConcepto,UNIDADES_ALTA_RAPIDA}=await import('../apps/web/src/components/configuracion/conceptosCapturaUI.mjs');
  const p=altaRapidaConcepto({category:'fija',display_name:'  Corona  ',charge_unit:'pieza',precios:{L1:'1250.5',L2:'',L3:' 0 '}},' Alta corta ');
  assert.equal(p.error,undefined);
  assert.equal(p.path,'/captura/catalogo');assert.equal(p.body.item_id,null);assert.equal(p.body.reason,'Alta corta');
  assert.equal(p.body.concept.enabled,false);assert.equal(p.body.concept.display_name,'Corona');assert.equal(p.body.concept.charge_unit,'pieza');
  for(const k of ['concept_class','material_mode','restoration_kind','business_days'])assert.equal(p.body.concept[k],null,k);
  assert.deepEqual(p.cambios,[{price_list_id:'L1',expected_revision:'0',price:'1250.5'},{price_list_id:'L3',expected_revision:'0',price:'0'}]);
  assert.deepEqual(altaRapidaConcepto({category:'fija',display_name:'X',charge_unit:'incluido',precios:{L1:'10'}},'m').cambios,[]);
  assert.equal(UNIDADES_ALTA_RAPIDA.celda,undefined,'el cobro por tamaño se arma en el segundo paso');
  assert.match(altaRapidaConcepto({category:'fija',display_name:'X',charge_unit:'pieza',precios:{L1:'1,250'}},'m').error,/2 decimales/);
  assert.match(altaRapidaConcepto({category:'fija',display_name:'X',charge_unit:'pieza',precios:{L1:'1.255'}},'m').error,/2 decimales/);
  assert.match(altaRapidaConcepto({category:'fija',display_name:'',charge_unit:'pieza'},'m').error,/nombre/);
  assert.match(altaRapidaConcepto({category:'fija',display_name:'X',charge_unit:null},'m').error,/unidad de cobro/);
  assert.match(altaRapidaConcepto({category:'fija',display_name:'X',charge_unit:'pieza'},'').error,/1 a 500/);
});

test('Removible: solo la sobredentadura o su aditamento por cantidad admiten implante (decisión 12, 2026-10-21)', () => {
  const imp=[{role:'unidad',admits_normal:true,admits_ausente:true,admits_implante:true}];
  const remo=p=>({...conceptoNuevo('removible'),display_name:'Prótesis',unit:'pieza',concept_class:'principal',charge_unit:'arcada',material_mode:'pide_material',
    restoration_kind:'definitiva',business_days:5,size_axis:'sin_tamano',implant_data_policy:'aviso',roles:imp,...p});
  const aviso=x=>x.includes('solo la sobredentadura');
  assert.ok(faltantes(remo({removable_clinical_mode:'total'})).some(aviso));
  assert.ok(!faltantes(remo({removable_clinical_mode:'sobredentadura'})).some(aviso));
  assert.ok(!faltantes(remo({concept_class:'extra',charge_unit:'cantidad',removable_clinical_mode:null})).some(aviso));
  assert.ok(faltantes(remo({concept_class:'extra',charge_unit:'pieza',removable_clinical_mode:null})).some(aviso));
  assert.ok(!faltantes(remo({category:'implante',removable_clinical_mode:null,charge_unit:'pieza'})).some(aviso));
});
