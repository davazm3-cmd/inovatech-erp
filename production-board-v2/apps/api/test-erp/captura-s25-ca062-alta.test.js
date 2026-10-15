import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,admin;
const path='/api/v1/captura/catalogo';
const complete=(changes={})=>({category:'fija',display_name:'Corona',unit:'conjunto',details_schema_version:'sin-detalles-v1',
  synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'pide_material',restoration_kind:'definitiva',
  business_days:0,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,
  allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,
  suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[],...changes});
const body=(concept,id=null,rev=null)=>({item_id:id,expected_revision:rev,reason:'Ensayo CA-062',concept});
before(async()=>{
  await owner.query(`INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES($1,$2,$3,'catalogo.gestionar','laboratorio') ON CONFLICT DO NOTHING`,[randomUUID(),config.labId,USERS.admin]);
  app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');
});
after(async()=>{if(app)await app.close();await owner.end();});
const save=async(c,id,rev)=>{const r=await http.post(admin,path,body(c,id,rev));assert.equal(r.status,201,JSON.stringify(r.body));return r.body;};

test('CA-062 / V-357: alta con nombre repetido guarda y trae el aviso; parecido solo con umbral configurado',async()=>{
  const nombre='Corona CA062 SINTÉTICA';
  const primero=await save(complete({display_name:nombre}));
  assert.deepEqual(primero.warnings,[]);
  const repetido=await save(complete({display_name:`${nombre.toLowerCase()} `}));
  assert.equal(repetido.warnings.length,1);
  assert.equal(repetido.warnings[0].message,`Ya hay en Fija un concepto con el mismo nombre o uno parecido: «${nombre}». Revise que no sea el mismo; puede guardar.`);
  assert.equal(repetido.warnings[0].reason,'igual');assert.equal(repetido.warnings[0].item_id,primero.item_id);
  const filas=await owner.query('SELECT count(*)::int n FROM catalog_items WHERE laboratory_id=$1 AND id=ANY($2)',[config.labId,[primero.item_id,repetido.item_id]]);
  assert.equal(filas.rows[0].n,2);
  // otro tipo: sin aviso
  assert.deepEqual((await save(complete({category:'servicios',service_group:'digital',display_name:nombre,charge_unit:'cantidad',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[]}))).warnings,[]);
  // parecido sin umbral: sin aviso
  const parecido=complete({display_name:'Corona CA062 SINTÉTICO'});
  assert.deepEqual((await save(parecido)).warnings.filter(w=>w.reason==='parecido'),[]);
  // con umbral configurado: aviso de parecido y se guarda
  const scope='/api/v1/configuracion/ajustes/catalogo.nombres_parecidos';
  const cur=await http.get(admin,scope);assert.equal(cur.status,200,JSON.stringify(cur.body));
  const cfg=await http.post(admin,scope,{expected_revision:cur.body.revision,payload:{umbral:1},reason:'Umbral CA-062 SINTÉTICO'});
  assert.equal(cfg.status,200,JSON.stringify(cfg.body));
  const con=await save(complete({display_name:'Corona CA062 SINTÉTICE'}));
  assert.ok(con.warnings.some(w=>w.reason==='parecido'),JSON.stringify(con.warnings));
  // edición sin cambiar el nombre: sin aviso
  const ed=await save(complete({display_name:'Corona CA062 SINTÉTICE',business_days:2}),con.item_id,con.revision);
  assert.deepEqual(ed.warnings,[]);
});
