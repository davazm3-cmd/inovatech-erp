import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden,aprobarOrden} from './helpers.js';

let app,http,admin,orderId;
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
before(async()=>{
  app=await nuevaApp();http=cliente(app);admin=await sesion('admin');
  const recepcion=await sesion('recepcion'),coordinador=await sesion('coordinador');
  for(let i=0;i<2;i++){
    const order=await capturarOrden(http,recepcion,{works:Array.from({length:30},()=>({variant:'Corona de zirconio · EJEMPLO',quantity:'1'})),
      patient:'Consumo paginado · SINTÉTICO'});
    orderId=order.orderId;
    await aprobarOrden(http,coordinador,orderId,{incorporar:true});
  }
});
after(async()=>{await app.close();await owner.end();});

test('recupera más de cincuenta UP con importes, orden y totales completos, incluso tras una corrección',async()=>{
  const reference=ok(await http.get(admin,'/api/v1/inventario/consumo-up?estado=todas'));
  assert.ok(reference.items.length>50);
  const cut=ok(await http.post(admin,'/api/v1/inventario/consumo-up/lista/consultas',{estado:'todas'}),201);
  const detail=ok(await http.get(admin,`/api/v1/tablero/ordenes/${orderId}`));
  ok(await http.post(admin,`/api/v1/tablero/ordenes/${orderId}/datos`,{expected_revision:detail.revision,priority:'alta',reason:'Corrección · SINTÉTICO'}));
  const items=[];let cursor=null;
  do{
    const page=ok(await http.get(admin,`/api/v1/inventario/consumo-up/lista?consulta_id=${cut.consulta_id}&limit=50${cursor?'&cursor='+cursor:''}`));
    assert.equal(page.total,reference.items.length);assert.ok(page.items.length<=50);
    assert.deepEqual(page.kpis,reference.kpis);assert.deepEqual(page.by_station,reference.by_station);assert.deepEqual(page.costs,reference.costs);
    items.push(...page.items);cursor=page.next_cursor;
  }while(cursor);
  assert.deepEqual(items,reference.items);assert.equal(new Set(items.map(x=>x.id)).size,items.length);
});

test('el corte pertenece al actor y rechaza cambios de autorización y vencimiento',async()=>{
  const cut=ok(await http.post(admin,'/api/v1/inventario/consumo-up/lista/consultas',{}),201);
  const path=`/api/v1/inventario/consumo-up/lista?consulta_id=${cut.consulta_id}`;
  assert.equal((await http.get(await sesion('tecnico'),path)).status,404);
  const tecnico=await sesion('tecnico');
  const safe=ok(await http.post(tecnico,'/api/v1/inventario/consumo-up/lista/consultas',{}),201);
  const masked=ok(await http.get(tecnico,`/api/v1/inventario/consumo-up/lista?consulta_id=${safe.consulta_id}`));
  assert.equal(masked.costs.visible,false);assert.equal(masked.costs.method,null);
  assert.ok(masked.items.every(u=>u.cost===null&&u.materials.every(m=>m.costo===null)));
  // Quien no ve costos recibe la lectura producida con costos, anulados al leer (sprint de Consumo, LIS-30): ningún campo
  // de costo llega con valor, ni en la respuesta completa ni en el corte paginado.
  const sinCostos=valor=>{
    const malos=[];
    const recorrer=(v,ruta)=>{
      if(v===null||typeof v!=='object')return;
      for(const [k,x] of Object.entries(v)){
        if(/cost|costo/i.test(k)&&k!=='costs'&&x!==null)malos.push(`${ruta}.${k}`);
        recorrer(x,`${ruta}.${k}`);
      }
    };
    recorrer(valor,'$');return malos;
  };
  const completa=ok(await http.get(tecnico,'/api/v1/inventario/consumo-up'));
  for(const lectura of [completa,masked]){
    assert.deepEqual(lectura.costs,{visible:false,method:null,pending:false});
    assert.deepEqual(lectura.by_station,[]);assert.equal(lectura.kpis.ups_con_material,null);
    assert.deepEqual(sinCostos({...lectura,costs:null}),[]);
  }
  // La revisión real se obtiene del actor asociado al corte, sin asumir el formato de la sesión del helper.
  const actor=(await owner.query('SELECT actor_id FROM read_queries WHERE laboratory_id=$1 AND id=$2',[config.labId,cut.consulta_id])).rows[0].actor_id;
  const previous=(await owner.query('SELECT auth_revision FROM users WHERE laboratory_id=$1 AND id=$2',[config.labId,actor])).rows[0].auth_revision;
  try{
    await owner.query('UPDATE users SET auth_revision=auth_revision+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,actor]);
    assert.equal((await http.get(admin,path)).body.code,'AUTORIZACION_CAMBIO');
  }finally{await owner.query('UPDATE users SET auth_revision=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,actor,previous]);}
  await owner.query("UPDATE read_queries SET created_at=clock_timestamp()-interval '10 minutes',expires_at=clock_timestamp()-interval '1 minute' WHERE laboratory_id=$1 AND id=$2",[config.labId,cut.consulta_id]);
  assert.equal((await http.get(admin,path)).body.code,'CONSULTA_VENCIDA');
  assert.equal((await http.post(admin,'/api/v1/inventario/consumo-up/lista/consultas',{laboratory_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'})).status,400);
});
