import test from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {ROLES,PAGOS_Y_COSTOS} from '../src/roles-propuestos.js';
import {crearLecturaTablero,PERMISOS_PRODUCTOR_TABLERO} from '../src/dominio/tablero-produccion.js';
import {crearHiloTablero,usarHiloTablero} from '../src/dominio/tablero-hilo-cliente.js';
import {esperarPersistencias,filasDePagina} from '../src/dominio/version-tablero.js';

// LIS-30 sprint 8: con el hilo del tablero, el corte, sus páginas y el resumen son EXACTAMENTE los que da la lectura en el
// hilo principal, en la misma instantánea, para cada vector de visibilidad y varios filtros.
owner.on('connect',c=>{c.query("SELECT set_config('innovatech.laboratory_id',$1,false)",[config.labId]).catch(()=>{});});
const wire=x=>JSON.parse(JSON.stringify(x));
const todos=[...new Set([...Object.values(ROLES).flatMap(r=>r.permisos??[]),...PAGOS_Y_COSTOS,...PERMISOS_PRODUCTOR_TABLERO])];
const authDe=permisos=>({grants:permisos.map(permission=>({permission,scope:'laboratorio'}))});
const vectores={admin:authDe(todos),coordinacion:authDe(ROLES.coordinacion.permisos),tecnico:authDe(ROLES.tecnico.permisos),
  calidad:authDe(ROLES.calidad.permisos),finanzas:authDe(ROLES.finanzas.permisos),recepcion:authDe(ROLES.recepcion.permisos),
  logistica:authDe(ROLES.logistica.permisos),solo_produccion:authDe(['produccion.leer']),solo_ordenes:authDe(['ordenes.leer'])};
const filtros=q=>({q:'',categoria:'all',prioridad:'all',sla:'all',solo_incorporadas:false,entregadas:false,solo_prioritarias:false,solo_hoy:false,vista:'tablero',inspeccion:'pendiente',...q});
const casos=[filtros({}),filtros({entregadas:true}),filtros({vista:'riesgo'}),filtros({vista:'inspeccion'}),filtros({vista:'riesgo',prioridad:'alta'}),filtros({q:'UP-'})];

async function enTransaccion(fn) {
  const c=await owner.connect();
  try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');c.transaccion={huellas:new Map()};
    return await fn(c);
  } finally {await c.query('ROLLBACK').catch(()=>{});delete c.transaccion;c.release();}
}
const sinId=({version,...r})=>({...wire(r),version:version?{total:version.total,clave:version.clave}:null});
// Páginas de 50 del corte: las del hilo por la ruta de la API (paginaVersion); las locales directo de la versión, que no
// se guarda en esta prueba.
async function paginas(lectura,c,r,economia) {
  const filas=[];
  for(let i=0;i<r.posiciones.length;i+=50){
    const pos=r.posiciones.slice(i,i+50);
    filas.push(...wire(r.version.remota?await lectura.paginaVersion(c,{id:r.version.id,reloj:r.reloj,economia},pos)
      :filasDePagina(r.version,pos,new Date(r.reloj).getTime(),economia)));
  }
  return filas;
}

test('paridad del hilo: corte, páginas y resumen iguales a los del hilo principal, por vector y filtro',async t=>{
  const local=crearLecturaTablero({...config,tablero:{hilo:false}}),hilo=crearLecturaTablero({...config,tablero:{hilo:true}});
  assert.ok(hilo.hilo&&!local.hilo);
  try {
    await enTransaccion(async c=>{
      let comparadas=0;
      for(const [nombre,auth] of Object.entries(vectores)){
        for(const [k,f] of casos.entries()){
          // La ruta pide el modelo compartido por segundo; se alternan los dos modos.
          const modo={version:true,compartirSegundo:k%2===0};
          const a=await local.corte(c,auth,f,modo),b=await hilo.corte(c,auth,f,modo);
          assert.ok(a.version&&b.version,`versión ${nombre}`);
          assert.ok(b.version.remota,'la versión vive en el hilo');
          assert.deepEqual(sinId(b),sinId(a),`corte ${nombre} ${JSON.stringify(f)}`);
          const economia=a.economia;
          assert.deepEqual(await paginas(hilo,c,b,economia),await paginas(local,c,a,economia),`páginas ${nombre} ${JSON.stringify(f)}`);
          comparadas+=a.posiciones.length;
          // Sin versión (formato de bloques): las mismas filas.
          const ia=await local.corte(c,auth,f,{version:false}),ib=await hilo.corte(c,auth,f,{version:false});
          assert.deepEqual(wire(ib),wire(ia),`filas sin versión ${nombre} ${JSON.stringify(f)}`);
        }
        assert.deepEqual(wire(await hilo.resumen(c,auth)),wire(await local.resumen(c,auth)),`resumen ${nombre}`);
      }
      assert.ok(comparadas>0,'el laboratorio de prueba tiene UP en el tablero');
      t.diagnostic(`filas comparadas: ${comparadas}`);
    });
  } finally {await hilo.hilo.cerrar();}
});

test('si el hilo cae, la preparación se le vuelve a mandar al hilo nuevo y el corte y el resumen salen iguales',async()=>{
  const local=crearLecturaTablero({...config,tablero:{hilo:false}}),hilo=crearLecturaTablero({...config,tablero:{hilo:true}});
  try {
    await enTransaccion(async c=>{
      const auth=vectores.coordinacion,f=filtros({});
      await hilo.corte(c,auth,f,{version:true});
      const epoca=hilo.hilo.epoca;
      // La caché del tablero conserva el asa de una preparación que el hilo nuevo no tiene.
      await hilo.hilo.cerrar();
      const a=await local.corte(c,auth,f,{version:true}),b=await hilo.corte(c,auth,f,{version:true});
      assert.ok(b.version.remota,'el corte se calculó en el hilo nuevo');
      assert.ok(hilo.hilo.epoca>epoca,'arrancó otro hilo');
      assert.deepEqual(sinId(b),sinId(a));
      assert.deepEqual(await paginas(hilo,c,b,a.economia),await paginas(local,c,a,a.economia));
      assert.deepEqual(wire(await hilo.resumen(c,vectores.tecnico)),wire(await local.resumen(c,vectores.tecnico)));
    });
  } finally {await hilo.hilo.cerrar();}
});

test('con la API: el corte guarda su versión desde el hilo y el hilo suelta lo que retuvo',async()=>{
  const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin');
  try {
    const r=await http.post(admin,'/api/v1/produccion/tablero/consultas',{});
    assert.equal(r.status,201);
    await esperarPersistencias();
    const {version_id}=(await owner.query('SELECT version_id FROM read_queries WHERE laboratory_id=$1 AND id=$2',[config.labId,r.body.consulta_id])).rows[0];
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM production_board_versions WHERE laboratory_id=$1 AND id=$2',[config.labId,version_id])).rows[0].n,1);
    const lectura=app.tableroProduccion;
    assert.ok(lectura.hilo,'la API corre con el hilo del tablero');
    assert.equal((await lectura.hilo.estadisticas()).retenidas,0,'ninguna versión queda retenida tras guardarse');
    const pagina=await http.get(admin,`/api/v1/produccion/tablero?consulta_id=${r.body.consulta_id}&limit=5`);
    assert.equal(pagina.status,200);
  } finally {await app.close();}
});

// Un hilo de imitación con los fallos que el real no produce a voluntad: no puede preparar (no arranca, la fuente no se
// copia) o pierde la preparación en cada pedido. En los dos casos el corte y el resumen salen del hilo principal, iguales.
const PERDIDA=()=>Object.assign(new Error('perdida · SINTÉTICO'),{code:'PREPARACION_DESCONOCIDA'});
const hiloQueFalla=({preparar})=>Object.freeze({
  preparar:async()=>{if(preparar)throw PERDIDA();return Object.freeze({hilo:true});},
  corte:async()=>{throw PERDIDA();},resumen:async()=>{throw PERDIDA();},precalcular:async()=>{throw PERDIDA();},
  pagina:async()=>null,cargarYPaginar:async()=>{throw PERDIDA();},soltar(){},estadisticas:async()=>null,cerrar:async()=>{}});
for(const [caso,falla] of [['no puede preparar',{preparar:true}],['pierde la preparación',{preparar:false}]]){
  test(`si el hilo ${caso}, el corte, sus páginas y el resumen se calculan en el hilo principal, iguales`,async()=>{
    const local=crearLecturaTablero({...config,tablero:{hilo:false}}),cfg={...config,tablero:{hilo:true}};
    usarHiloTablero(cfg,hiloQueFalla(falla));
    const hilo=crearLecturaTablero(cfg);
    await enTransaccion(async c=>{
      for(const auth of [vectores.admin,vectores.tecnico]){
        const f=filtros({}),modo={version:true,compartirSegundo:true};
        const a=await local.corte(c,auth,f,modo),b=await hilo.corte(c,auth,f,modo);
        assert.ok(b.version&&!b.version.remota,'la versión se construyó en el hilo principal');
        assert.deepEqual(sinId(b),sinId(a));
        const pos=b.posiciones.slice(0,50);
        assert.deepEqual(wire(await hilo.paginaVersion(c,{id:b.version.id,reloj:b.reloj,economia:b.economia},pos)),
          wire(filasDePagina(a.version,pos,new Date(a.reloj).getTime(),a.economia)),'la página sale de la memoria de este hilo');
        assert.deepEqual(wire(await hilo.resumen(c,auth)),wire(await local.resumen(c,auth)));
      }
    });
  });
}

test('un hilo ocupado que sigue contestando no se da por muerto aunque la cola pase del plazo',async()=>{
  const avisos=[],lento=new URL(`data:text/javascript,${encodeURIComponent("import {parentPort} from 'node:worker_threads';let cola=Promise.resolve();parentPort.on('message',m=>{if(m.id)cola=cola.then(()=>new Promise(r=>setTimeout(r,200))).then(()=>parentPort.postMessage({id:m.id,ok:true,valor:m.id}));});")}`);
  const hilo=crearHiloTablero(config,{plazoMs:700,archivo:lento,registrar:e=>avisos.push(e.message)});
  const r=await Promise.allSettled(Array.from({length:6},()=>hilo.estadisticas()));
  assert.deepEqual(r.map(x=>x.status),Array(6).fill('fulfilled'),'1.2 s de cola con un plazo de 0.7 s');
  assert.deepEqual(avisos,[]);
  await hilo.cerrar();
});

test('un hilo que no responde en el plazo se detiene, libera a quien espera y queda en pausa',async()=>{
  const avisos=[],mudo=new URL('data:text/javascript,import {parentPort} from "node:worker_threads";parentPort.on("message",()=>{});');
  const hilo=crearHiloTablero(config,{plazoMs:300,archivo:mudo,registrar:e=>avisos.push(e.message)});
  const vistas=await Promise.allSettled([hilo.estadisticas(),hilo.pagina('v',[0],0,false)]);
  assert.equal(vistas[0].reason?.code,'PREPARACION_DESCONOCIDA');
  assert.equal(vistas[1].value,null,'la página se leerá de la tabla');
  assert.equal(avisos.length,1);assert.match(avisos[0],/no respondió en 300 ms/);
  await assert.rejects(hilo.preparar({}),e=>e.code==='PREPARACION_DESCONOCIDA'&&/pausa/.test(e.message));
  await hilo.cerrar();
});
