import test from 'node:test';
import assert from 'node:assert/strict';
import {RUTAS_RAILWAY,evaluarRailwayCincoMinutos,percentil95} from './railway-protocolo.mjs';

const valid=()=>({
  protocolo:{duracion_s:300,actores:20,pausa_ms:60_000,https:true,
    db:'innovatech_erp_railway_perf_p7',marca_db:'entorno-prueba',
    laboratorio_sintetico:true,identidad_produccion:true,railway_scope_validado:true,service_id:'service-1'},
  despliegue:{id:'deploy-1',instance_id:'instance-1',status:'SUCCESS',source_sha:'a'.repeat(40),
    artifact_sha256:'b'.repeat(64)},
  volumen:{ordenes:26_000,trabajos:30_000,ups:25_000,eventos_up:50_000,movimientos:30_000,
    primera_orden:'2025-01-01',ultima_orden:'2025-12-31',
    almacenamiento:{mount:'/var/lib/postgresql/data',available_bytes:1024*1024*1024}},
  sesiones:Array.from({length:20},(_,i)=>({user_id:`synthetic-${i}`,
    perfil:['admin','coordinador','direccion','calidad','tecnico'][i%5],segundo_factor:true})),
  muestras:RUTAS_RAILWAY.map(r=>({ruta:r.path,slot:0,status:r.create?201:200,ms:r.budget/2,error:null,
    ...(RUTAS_RAILWAY.some(x=>x.page===r.path)?{items:50}:{})})),
  sondeos_db:[0,1,2,3,4].map(i=>({offset_ms:i*60_000+1000,conexiones:2,activas:1,
    idle_en_transaccion:0,esperando_bloqueo:0})),
  rss_api:[0,1,2,3,4].map(i=>({offset_ms:i*60_000+1000,rss_bytes:400*1024*1024,
    service_id:'service-1',instance_id:'instance-1'})),
  escrituras:[{captura:201,correccion:200,cancelacion:200,visible:true}],errores_medicion:[],
});

test('p95 aplica nearest rank sin modificar muestras',()=>{
  const values=Array.from({length:20},(_,i)=>i+1);
  assert.equal(percentil95(values),19);
  assert.equal(percentil95([]),null);
  assert.equal(values[0],1);
});
test('acepta protocolo y todas las rutas con muestras completas',()=>{
  assert.deepEqual(evaluarRailwayCincoMinutos(valid()),[]);
});
test('falla cerrado sin host HTTPS, base marcada o veinte identidades',()=>{
  const r=valid();r.protocolo.https=false;r.protocolo.marca_db='';r.sesiones[1].user_id=r.sesiones[0].user_id;
  assert.match(evaluarRailwayCincoMinutos(r).join(' '),/Protocolo Railway inválido/);
  assert.match(evaluarRailwayCincoMinutos(r).join(' '),/20 identidades/);
});
test('rechaza el nombre anterior y la identidad sin producción',()=>{
  const r=valid();r.protocolo.db='innovatech_erp_local_test_p7_railway';
  r.protocolo.identidad_produccion=false;
  assert.match(evaluarRailwayCincoMinutos(r).join(' '),/Protocolo Railway inválido/);
});
test('requiere muestra y éxito HTTP en cada corte y página',()=>{
  const r=valid();
  r.muestras=r.muestras.filter(s=>s.ruta!=='/api/v1/produccion/tablero');
  r.muestras.find(s=>s.ruta==='/api/v1/tablero/ordenes/consultas').status=403;
  const failures=evaluarRailwayCincoMinutos(r).join(' ');
  assert.match(failures,/Sin muestras: \/api\/v1\/produccion\/tablero/);
  assert.match(failures,/Error HTTP: \/api\/v1\/tablero\/ordenes\/consultas/);
});
test('requiere primer acceso para cada ruta',()=>{
  const r=valid();r.muestras.find(s=>s.ruta==='/api/v1/inteligencia/salud').slot=1;
  assert.match(evaluarRailwayCincoMinutos(r).join(' '),/Sin primera lectura/);
});
test('rechaza páginas con más de 50 elementos o sin lista verificable',()=>{
  const r=valid();r.muestras.find(s=>s.ruta==='/api/v1/produccion/tablero').items=51;
  assert.match(evaluarRailwayCincoMinutos(r).join(' '),/Página inválida/);
});
test('p95, RSS y sondeos requieren SLA y cobertura de cada minuto',()=>{
  const r=valid();r.muestras[0].ms=2001;r.rss_api=r.rss_api.slice(0,4);
  r.sondeos_db[3].idle_en_transaccion=-1;
  const failures=evaluarRailwayCincoMinutos(r).join(' ');
  assert.match(failures,/p95 fuera de SLA/);
  assert.match(failures,/RSS API sin medición completa/);
  assert.match(failures,/Sondeos PostgreSQL incompletos/);
});
test('primera lectura excedida falla aunque el p95 global cumpla',()=>{
  const r=valid(),path=RUTAS_RAILWAY[0].path;
  r.muestras=r.muestras.filter(s=>s.ruta!==path);
  r.muestras.push({ruta:path,status:200,slot:0,ms:2001,error:null});
  for(let i=0;i<20;i++)r.muestras.push({ruta:path,status:200,slot:1,ms:100,error:null});
  assert.match(evaluarRailwayCincoMinutos(r).join(' '),/Primera lectura fuera de SLA/);
});
test('no aprueba una escritura incompleta; la memoria alta no reprueba (sin tope, David 2026-11-18)',()=>{
  const r=valid();r.escrituras[0].visible=false;r.rss_api[2].rss_bytes=8*1024**3;
  const failures=evaluarRailwayCincoMinutos(r).join(' ');
  assert.match(failures,/Sin ciclo captura/);
  assert.doesNotMatch(failures,/RSS API/);
});
test('requiere volumen anual y artefacto exacto del despliegue',()=>{
  const r=valid();r.volumen.ordenes=2000;r.despliegue.artifact_sha256='';
  const failures=evaluarRailwayCincoMinutos(r).join(' ');
  assert.match(failures,/Volumen anual sintético/);
  assert.match(failures,/Artefacto o despliegue/);
});
