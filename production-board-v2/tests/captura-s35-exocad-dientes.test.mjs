import test from'node:test';import assert from'node:assert/strict';import{construirDentalProjectCaptura as generate,avisoTemporalesOmitidos}from'../shared/captura-exocad-xml.mjs';
const id=n=>`f3500000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ids={order:id(1),work:id(2),crown:id(3),coping:id(4),pontic:id(5),matA:id(6),matB:id(7),db:id(8)};
const settings={patient_label:'folio',dental_db_build_date:'2026-01-01',dental_db_product_name:'DentalDB SINTÉTICO',database_guid:ids.db,work_params_required:false,antagonist_material_name:'Antagonista SINTÉTICO',implant_types:{atornillada_directa:'WithoutAbutment'},color_codes:{}};
const rol=(role,reconstruction_type,preparation_type,extra={})=>({role,pontic_type:null,abutment_type:null,restoration_kind:'definitiva',reconstruction_type,preparation_type,status:'verificado',evidence:'Declaración SINTÉTICA de prueba',...extra});
const mat={code:'MAT_SINT',name:'Material SINTÉTICO'};
const mappings=()=>new Map([
 [`${ids.crown}/1`,{roles:[rol('unidad','AnatomicCrown','Crown')],material:mat}],
 [`${ids.coping}/1`,{roles:[rol('unidad','Coping','PrepSINTETICA')],material:mat}],
 [`${ids.pontic}/1`,{roles:[rol('pontico','AnatomicPontic','Pontic',{pontic_type:'anatomico'}),rol('unidad','AnatomicCrown','Crown')],material:mat}],
 [`${ids.matA}/1`,{material:{code:'MAT_A',name:'Material A SINTÉTICO'}}],
 [`${ids.matB}/1`,{}]]);
const linea=(item,teeth,extra={})=>({line_key:item,catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',teeth,connectors:[],...extra});
const pieza=(tooth,role='unidad',extra={})=>({tooth,role,...extra});
const orden=(lines,states=[],category='fija')=>({order_id:ids.order,header_revision:'1',revision:'1',header:{patient_reference:'P',received_at:null,instructions:''},cycle:{folio:'F-SINT'},tooth_states:states,works:[{work_id:ids.work,work_revision:'1',category,lines}]});
const run=(order,opts={})=>generate({order,practiceName:'Clínica SINTÉTICA',settings,mappings:mappings(),selectedWorkIds:[ids.work],...opts});
const dientes=xml=>[...xml.matchAll(/<Tooth>([\s\S]*?)<\/Tooth>/g)].map(m=>({n:Number(/<Number>(\d+)</.exec(m[1])[1]),campos:[...m[1].matchAll(/<(\w+)[ >\/]/g)].map(x=>x[1]),cuerpo:m[1]}));
const causas=async(order,opts)=>{try{await run(order,opts);}catch(e){assert.equal(e.code,'CONFIGURACION_PENDIENTE');return e.missing;}assert.fail('debía rechazar');};
const CAMPOS=['Number','ReconstructionType','MesialConnector','Parameters','MaterialName','Material','ImplantType','ScanAbutmentScan','PreparationType','SeparateGingivaScan','SituScan','MaterialBar','Color'];
const ANT=['Number','ReconstructionType','MesialConnector','Parameters','MaterialName','Material','PreparationType'];

test('R-152 orden de campos de Tooth: restauración completa y antagonista reducido',async()=>{
 const t=dientes((await run(orden([linea(ids.crown,[pieza(11)])]))).content.toString());
 assert.deepEqual(t.map(x=>x.n),[11,41]);assert.deepEqual(t[0].campos,CAMPOS);assert.deepEqual(t[1].campos,ANT);
 assert.match(t[0].cuerpo,/<ScanAbutmentScan ParentParamRef="ImplantType" \/>/);assert.match(t[0].cuerpo,/<MaterialBar ParentParamRef="BarDesignMode" \/>/);
 assert.match(t[1].cuerpo,/<ReconstructionType>Antagonist</);assert.match(t[1].cuerpo,/<Material>Healthy</);assert.match(t[1].cuerpo,/<PreparationType>Antagonist</);
});

test('R-152 póntico sin ImplantType ni ScanAbutmentScan; sin números repetidos',async()=>{
 const t=dientes((await run(orden([linea(ids.pontic,[pieza(35,'pontico',{pontic_type:'anatomico'})])]))).content.toString());
 assert.equal(t[0].n,35);assert.ok(!t[0].campos.includes('ImplantType'));assert.ok(!t[0].campos.includes('ScanAbutmentScan'));
 assert.deepEqual(t[0].campos,CAMPOS.filter(c=>c!=='ImplantType'&&c!=='ScanAbutmentScan'));assert.match(t[0].cuerpo,/<ReconstructionType>AnatomicPontic</);
 assert.equal(new Set(t.map(x=>x.n)).size,t.length);
});

test('CA-152 cofia en 35 con antagonista 25 y póntico sin campos de implante',async()=>{
 const o=orden([linea(ids.coping,[pieza(35)]),linea(ids.pontic,[pieza(36,'pontico',{pontic_type:'anatomico'})])]);
 const t=dientes((await run(o)).content.toString());
 assert.deepEqual(t.map(x=>x.n),[35,25,36,26]);assert.match(t[0].cuerpo,/<ReconstructionType>Coping</);assert.match(t[0].cuerpo,/<PreparationType>PrepSINTETICA</);
 assert.match(t[1].cuerpo,/<ReconstructionType>Antagonist</);assert.ok(!t[2].campos.includes('ImplantType')&&!t[2].campos.includes('ScanAbutmentScan'));
 assert.equal(new Set(t.map(x=>x.n)).size,t.length);
});

test('CA-153 corona cementada sobre implante se rechaza; atornillada directa sí sale',async()=>{
 const st=[{tooth:35,state:'implante'}];
 const m=await causas(orden([linea(ids.crown,[pieza(35)],{retention:'cementada'})],st,'implante'));
 assert.deepEqual(m.map(x=>[x.tooth,x.cause]),[[35,'RETENCION_SIN_EQUIVALENCIA_VERIFICADA']]);
 const ok=await run(orden([linea(ids.crown,[pieza(35)],{retention:'atornillada_directa'})],st,'implante'));
 assert.match(ok.content.toString(),/<ImplantType>WithoutAbutment</);
});

test('CA-153 material sin par exocad no sale; el par solo viene de la configuración',async()=>{
 const m=await causas(orden([linea(ids.crown,[pieza(11)],{material_item_id:ids.matB,material_item_version:'1'})]));
 assert.deepEqual(m.map(x=>[x.tooth,x.cause]),[[11,'MATERIAL_SIN_EQUIVALENCIA']]);
 const xml=(await run(orden([linea(ids.crown,[pieza(11)],{material_item_id:ids.matA,material_item_version:'1'})]))).content.toString();
 assert.match(xml,/<MaterialName>Material A SINTÉTICO<\/MaterialName>/);assert.match(xml,/<Material>MAT_A<\/Material>/);assert.ok(!xml.includes('MAT_SINT'));
});

test('CA-153 mapeo por probar no se ofrece; sin mapeo dice qué falta y dónde',async()=>{
 for(const cambio of[{status:'por_probar'},{evidence:''},{preparation_type:''},{reconstruction_type:null}]){
  const mp=mappings();mp.set(`${ids.crown}/1`,{roles:[rol('unidad','AnatomicCrown','Crown',cambio)],material:mat});
  const m=await causas(orden([linea(ids.crown,[pieza(11)])]),{mappings:mp});assert.deepEqual(m.map(x=>[x.tooth,x.cause]),[[11,'EQUIVALENCIA_NO_VERIFICADA']]);}
 const sin=await causas(orden([linea(ids.crown,[pieza(11)])]),{mappings:new Map()});assert.equal(sin[0].tooth,11);assert.equal(sin[0].cause,'EQUIVALENCIA_NO_VERIFICADA');
 for(const tipo of['reducido','prensado']){const m=await causas(orden([linea(ids.pontic,[pieza(35,'pontico',{pontic_type:tipo})])]));assert.ok(['EQUIVALENCIA_NO_VERIFICADA','RECONSTRUCCION_SIN_MUESTRA'].includes(m[0].cause));assert.equal(m[0].tooth,35);}
 const mp=mappings();mp.set(`${ids.pontic}/1`,{roles:[rol('pontico','ReducedPontic','Pontic',{pontic_type:'reducido'})],material:mat});
 assert.equal((await causas(orden([linea(ids.pontic,[pieza(35,'pontico',{pontic_type:'reducido'})])]),{mappings:mp}))[0].cause,'RECONSTRUCCION_SIN_MUESTRA');
});

test('CA-155 35, 25 y 12 juntos: 12 lleva 42 justo después; 35 y 25 no son antagonistas entre sí',async()=>{
 const t=dientes((await run(orden([linea(ids.crown,[pieza(35),pieza(25),pieza(12)])]))).content.toString());
 assert.deepEqual(t.map(x=>x.n),[35,25,12,42]);
 assert.ok(t.slice(0,3).every(x=>!/<ReconstructionType>Antagonist</.test(x.cuerpo)));assert.match(t[3].cuerpo,/<ReconstructionType>Antagonist</);
 assert.equal(new Set(t.map(x=>x.n)).size,t.length);
 const solo=dientes((await run(orden([linea(ids.crown,[pieza(35)])]))).content.toString());assert.deepEqual(solo.map(x=>x.n),[35,25]);
});

test('CA-155 temporales (>=50) no se exportan ni salen en el archivo',async()=>{
 // Si TODOS son temporales el rechazo se queda (decisión 31 de David, 2026-10-21).
 for(const n of[51,85]){const m=await causas(orden([linea(ids.crown,[pieza(n)])]));assert.deepEqual(m.map(x=>[x.tooth,x.cause]),[[n,'DIENTE_TEMPORAL_SIN_MUESTRA']]);}
 const solos=await causas(orden([linea(ids.crown,[pieza(55),pieza(51)])]));assert.deepEqual(solos.map(x=>x.tooth).sort(),[51,55]);
});
test('CA-155 decisión 31: con temporales mezclados se exportan los permanentes y se avisa cuáles quedaron fuera',async()=>{
 const r=await run(orden([linea(ids.crown,[pieza(11),pieza(55),pieza(51)])]));
 const t=dientes(r.content.toString());assert.deepEqual(t.map(x=>x.n),[11,41]);
 assert.ok(!/<Number>(51|55)</.test(r.content.toString()));
 assert.deepEqual(r.omitted_temporary.map(x=>x.tooth),[55,51]);
 assert.equal(avisoTemporalesOmitidos(r.omitted_temporary),'Los dientes temporales 55 y 51 no se exportaron a exocad: los temporales no se exportan. El archivo incluye el resto de los dientes.');
 assert.match(avisoTemporalesOmitidos([{tooth:85}]),/^El diente temporal 85 no se exportó /);
 assert.equal(avisoTemporalesOmitidos([]),null);
 const sin=await run(orden([linea(ids.crown,[pieza(11)])]));assert.deepEqual(sin.omitted_temporary,[]);
});
