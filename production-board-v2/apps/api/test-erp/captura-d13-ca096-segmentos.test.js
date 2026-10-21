// Decisión 13 de David (2026-10-21, CA-096 / R-96 / R-97): Convenio −10 % y Maquila −20 % redondeados a la decena reproducen
// las listas de ejemplo de Vértice (93 y 26 precios) con sus excepciones explícitas. Datos SINTÉTICOS del oráculo de la SPEC.
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {cotizarCaptura} from '../src/dominio/captura-cotizacion.js';
import {construirConfiguracion,fmt} from '../../../tests/oraculo/calc-spec.mjs';
import {prepararContextoSondas,definicionSonda,conceptoSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda} from './captura-paridad-clinica-builder.mjs';

const LAB=JSON.parse(readFileSync(new URL('../../../tests/oraculo/vertice/1_laboratorio_y_catalogo.json',import.meta.url),'utf8'));
const cfg=construirConfiguracion();
// El oráculo nombra «implantes» al tipo que el sistema llama «implante».
const tipo=t=>t==='implantes'?'implante':t;
const politicas={precios:{precio_por_segmento:true,revision:'1'},descuento_dentista:{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100',revision:'1'}};

function segmentoMotor(nombre){
  const s=cfg.segmentos.get(nombre);assert.ok(s,nombre);
  return {id:`seg-${nombre}`,revision:'1',activo:true,pct:String(Number(s.pct)/1e4),paso:s.paso,
    alcance:[...s.alcance].map(a=>{const[t,c]=a.split('/');return `${tipo(t)}/${c}`;}),
    excepciones:[...s.excepciones].map(([k,cent])=>{const[key,pk]=k.split('#');return {concepto_id:key,clave_precio:pk,precio:fmt(cent)};})};
}
// Una línea por precio de la lista del segmento; los trabajos se agrupan por tipo. Las celdas de removible se cotizan con su
// precio de lista por prótesis (el motor no admite la unidad «celda» con cantidad).
function entradaDesde(precios){
  const trabajos=new Map(),esperado=new Map();
  precios.forEach((p,i)=>{
    const ref=cfg.desdeVertice.get(`${p.tipo_trabajo}/${p.codigo}`);assert.ok(ref,`${p.tipo_trabajo}/${p.codigo}`);
    const c=cfg.catalogo.get(ref.key);const t=tipo(c.tipo);
    if(!trabajos.has(t))trabajos.set(t,{id:`w-${t}`,revision:'1',tipo:t,urgente:false,urgencia_pct:null,lineas:[]});
    const id=`l${i}`;
    trabajos.get(t).lineas.push({id,concepto_id:ref.key,clave_precio:ref.priceKey,nombre:`${p.tipo_trabajo}/${p.codigo}`,concepto_revision:'1',
      clase:c.clase,unidad:c.unidad==='celda'?'protesis':c.unidad,cantidad:'1',precio_lista:fmt(c.precios.get(ref.priceKey)),
      precio_especial:null,sin_cargo:false,referencias:{lista_id:'lista',lista_revision:'1'}});
    esperado.set(id,{fuente:`${p.tipo_trabajo}/${p.codigo}`,precio:Number(p.precio).toFixed(2),lista:fmt(c.precios.get(ref.priceKey))});
  });
  return {trabajos:[...trabajos.values()],esperado};
}
async function cotizar(segmento,trabajos){
  return cotizarCaptura(owner,{politicas,dentista:{id:'d1',descuento_pct:null},segmento,trabajos});
}
const lineas=r=>r.trabajos.flatMap(w=>w.lineas);
const preciosDe=n=>LAB.laboratorio.segmentos.find(s=>s.nombre===n).precios;

// Excepciones configuradas en cada segmento (resultados de la SPEC): Convenio 3 (las dos híbridas de implantes y la reparación
// de aparato), Maquila 2 (las híbridas). Las listas de ejemplo no traen las híbridas de implantes (solo la cerámica híbrida de
// Fija, que va por regla): en la lista de Convenio la única excepción es la reparación y en la de Maquila ninguna.
for(const[nombre,total,configuradas,enLista]of[['Convenio clínicas',93,3,1],['Maquila laboratorios',26,2,0]]){
  test(`CA-096: ${nombre} cobra por regla y excepciones los ${total} precios de su lista de ejemplo`,async()=>{
    const precios=preciosDe(nombre);assert.equal(precios.length,total);
    const seg=segmentoMotor(nombre);assert.equal(seg.excepciones.length,configuradas);
    const {trabajos,esperado}=entradaDesde(precios),r=await cotizar(seg,trabajos);
    const distintos=lineas(r).filter(l=>l.precio_unitario!==esperado.get(l.id).precio).map(l=>`${esperado.get(l.id).fuente}: ${l.precio_unitario} ≠ ${esperado.get(l.id).precio}`);
    assert.deepEqual(distintos,[]);
    const origenes={};for(const l of lineas(r))origenes[l.origen]=(origenes[l.origen]??0)+1;
    assert.deepEqual(origenes,enLista?{'segmento (regla)':total-enLista,'segmento (excepción)':enLista}:{'segmento (regla)':total});
  });
}

test('CA-096: las híbridas de implantes se cobran por su excepción en ambos segmentos',async()=>{
  // Vértice las publica en su tipo «fija»; en el catálogo de la SPEC son conceptos de Implantes por arcada.
  const hibridas=['hibrida_pmma','hibrida_zirconia'].map(codigo=>({tipo_trabajo:'fija',codigo}));
  for(const nombre of['Convenio clínicas','Maquila laboratorios']){
    const seg=segmentoMotor(nombre);
    const {trabajos,esperado}=entradaDesde(hibridas.map(h=>({...h,precio:'0'})));
    const r=lineas(await cotizar(seg,trabajos)).map(l=>[esperado.get(l.id).fuente,l.origen,l.precio_unitario]);
    const espera=hibridas.map(h=>{const ref=cfg.desdeVertice.get(`fija/${h.codigo}`);assert.equal(cfg.catalogo.get(ref.key).tipo,'implantes');return [`fija/${h.codigo}`,'segmento (excepción)',seg.excepciones.find(e=>e.concepto_id===ref.key&&e.clave_precio===ref.priceKey).precio];});
    assert.deepEqual(r,espera,nombre);
    assert.deepEqual(espera.map(e=>e[2]),['19500.00','34000.00'],nombre);
  }
});

test('CA-096: fuera del alcance no se aplica la regla; la reparación de aparato solo cambia por su excepción',async()=>{
  // Las prótesis de removible, guardas y ortodoncia de la lista de Convenio quedan fuera del alcance de Maquila: precio de lista.
  const fuera=preciosDe('Convenio clínicas').filter(p=>{const ref=cfg.desdeVertice.get(`${p.tipo_trabajo}/${p.codigo}`);return !['fija','implantes'].includes(cfg.catalogo.get(ref.key).tipo);});
  assert.ok(fuera.length>0);
  const {trabajos,esperado}=entradaDesde(fuera),r=await cotizar(segmentoMotor('Maquila laboratorios'),trabajos);
  for(const l of lineas(r)){assert.equal(l.origen,'lista',esperado.get(l.id).fuente);assert.equal(l.precio_unitario,esperado.get(l.id).lista,esperado.get(l.id).fuente);}
  // En Convenio, la reparación (Servicios) no está en el alcance: 360 solo por la excepción. Sin ella, precio de lista.
  const reparacion=preciosDe('Convenio clínicas').filter(p=>p.codigo==='reparacion_aparato');assert.equal(reparacion.length,1);
  const conv=segmentoMotor('Convenio clínicas'),rep=entradaDesde(reparacion);
  const con=lineas(await cotizar(conv,rep.trabajos))[0];
  assert.deepEqual([con.origen,con.precio_unitario],['segmento (excepción)','360.00']);
  const sin=lineas(await cotizar({...conv,excepciones:conv.excepciones.filter(e=>!e.concepto_id.endsWith('reparacion_aparato'))},rep.trabajos))[0];
  assert.deepEqual([sin.origen,sin.precio_unitario],['lista','400.00']);
});

let app,http,admin;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');});
after(async()=>{if(app)await app.close();await owner.end();});

async function precioPorSegmento(valor){
  const lab=config.labId,c=await owner.connect();
  try{
    await c.query('BEGIN');const op=randomUUID(),scope='comercial.precios';
    await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','d13-ca096-SINTETICO')",[lab,USERS.admin,op]);
    const old=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[lab,scope])).rows[0]?.payload??{};
    const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[lab,scope])).rows[0].revision;
    await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[lab,scope,rev,JSON.stringify({...old,precio_por_segmento:valor}),USERS.admin,op,'Precio por segmento SINTÉTICO CA-096']);
    await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[lab,scope,rev]);
    await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,USERS.admin,op]);
    await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}

test('CA-096: si la corona de lista sube de 400 a 450, la cotización nueva del segmento da 410 sin capturar nada en el segmento',async()=>{
  const env=await prepararContextoSondas(http,admin);
  const corona=await conceptoSonda(env,definicionSonda({display_name:`Corona SINTÉTICA CA-096 ${randomUUID().slice(0,8)}`}),{prices:{unico:'400.00'}});
  // Segmento −10 % a la decena sobre Fija principal, sin lista propia: ningún precio capturado en el segmento.
  const seg=randomUUID();
  await owner.query("INSERT INTO customer_segments(laboratory_id,id,code,name,discount_pct,rounding_step)VALUES($1,$2,$3,'Convenio SINTÉTICO CA-096',10,'decena')",[config.labId,seg,'d13-'+seg.slice(0,8)]);
  await owner.query("INSERT INTO customer_segment_scopes(laboratory_id,segment_id,work_type,concept_class)VALUES($1,$2,'fija','principal')",[config.labId,seg]);
  await owner.query(`INSERT INTO customer_profiles(laboratory_id,customer_id,status,segment_id)VALUES($1,$2,'activo',$3)
    ON CONFLICT(laboratory_id,customer_id)DO UPDATE SET segment_id=excluded.segment_id,revision=customer_profiles.revision+1`,[config.labId,env.customer_id,seg]);
  await precioPorSegmento(true);
  // Cotización guardada de una orden nueva con la corona en el 11; se lee el renglón que quedó en order_price_lines.
  const cotizarCorona=async()=>{
    const orden=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(corona,lineaSonda(corona,{teeth:[{tooth:11,role:'unidad'}]}))]));
    const q=await cotizarSonda(env,orden.order_id);
    return (await owner.query('SELECT unit_price::text AS precio,price_origin AS origen FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 AND catalog_item_id=$4',[config.labId,orden.order_id,q.quote_revision,corona.id])).rows;
  };
  assert.deepEqual(await cotizarCorona(),[{precio:'360.00',origen:'segmento'}]);
  const fila=(await owner.query('SELECT revision::text FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key=$4 AND retired_at IS NULL',[config.labId,env.list,corona.id,'unico'])).rows[0];
  assert.ok(fila,'precio de lista de la corona');
  const cambio=await http.post(admin,'/api/v1/captura/precios',{price_list_id:env.list,catalog_item_id:corona.id,price_key:'unico',expected_revision:fila.revision,price:'450.00',zero_declared:false,zero_reason:null,reason:'Lista sube a 450 SINTÉTICO CA-096'});
  assert.equal(cambio.status,200,JSON.stringify(cambio.body));
  // 450 −10 % = 405, a la decena = 410; el segmento no tiene ningún precio capturado.
  assert.deepEqual(await cotizarCorona(),[{precio:'410.00',origen:'segmento'}]);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM price_list_items i JOIN customer_segments s ON s.laboratory_id=i.laboratory_id AND s.price_list_id=i.price_list_id WHERE s.laboratory_id=$1 AND s.id=$2',[config.labId,seg])).rows[0].n,0);
});
