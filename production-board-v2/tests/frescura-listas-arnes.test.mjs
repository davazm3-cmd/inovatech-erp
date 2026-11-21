import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LECTURA_TRAS_ESCRIBIR,LISTAS_LIS30,edadFoto,listaDe,resumenFrescura} from '../dev/erp/volumen/frescura-listas.mjs';
import {ESCRITURAS_POR_HORA,ROL_ESCRITURA,crearEscritorUsoReal} from '../dev/erp/volumen/uso-real.mjs';

// LIS-30, paso 0 (David, 2026-11-20): el arnés mide la hora de la foto de las cuatro listas y la lectura del autor aparte.
const T=Date.parse('2026-11-20T15:00:00.000Z');

test('las cuatro listas de LIS-30 y la ruta que trae su hora',()=>{
  assert.deepEqual(Object.values(LISTAS_LIS30).sort(),['consumo_up','diferencias','ordenes','tablero']);
  assert.equal(listaDe('/api/v1/inventario/diferencias?limit=500'),'diferencias');
  assert.equal(listaDe('/api/v1/tablero/ordenes'),null,'la página no trae la hora; la trae su corte');
  assert.equal(listaDe('/api/v1/tablero/ordenes/resumen'),null,'el resumen del panel no es una lista de LIS-30');
});

test('cada escritor abre una de las cuatro listas, salvo el pago',()=>{
  for(const clase of Object.keys(ESCRITURAS_POR_HORA)){
    const r=LECTURA_TRAS_ESCRIBIR[clase];
    if(clase==='pago'){assert.equal(r,undefined);continue;}
    assert.ok(listaDe(r.path),clase);assert.ok(ROL_ESCRITURA[clase],clase);
  }
});

test('edad de la foto: cota inferior al inicio y superior al fin de la petición',()=>{
  assert.deepEqual(edadFoto({calculado_en:new Date(T).toISOString(),inicioEpoch:T+12_000,finEpoch:T+12_400}),
    {calculado_en:new Date(T).toISOString(),edad_inicio_ms:12_000,edad_fin_ms:12_400});
  assert.equal(edadFoto({calculado_en:undefined,inicioEpoch:T,finEpoch:T}),null);
  assert.equal(edadFoto({calculado_en:'no es fecha',inicioEpoch:T,finEpoch:T}),null);
});

test('resumen: lector y autor por separado, p95, edad máxima y lecturas sobre el tope',()=>{
  const m=(ruta,origen,ms,edad,status=201)=>({ruta,origen,status,ms,...(edad===null?{}:{foto:{edad_inicio_ms:edad,edad_fin_ms:edad+ms}})});
  const muestras=[
    ...Array.from({length:20},(_,i)=>m('/api/v1/tablero/ordenes/consultas','navegacion',100+i*10,i*1000)),
    m('/api/v1/tablero/ordenes/consultas','sondeo',50,31_000),
    m('/api/v1/tablero/ordenes/consultas','autor',400,0),
    m('/api/v1/tablero/ordenes/consultas','autor',0,null,503),
    m('/api/v1/inventario/diferencias','navegacion',900,null,200),
    m('/api/v1/tablero/ordenes','navegacion',10,null,200),
  ];
  const r=resumenFrescura(muestras);
  assert.deepEqual(Object.keys(r).sort(),['diferencias','ordenes']);
  const lector=r.ordenes.lector;
  assert.equal(lector.n,21);assert.equal(lector.ok,21);
  assert.equal(lector.ms.p95,280);assert.equal(lector.ms.max,290);
  assert.equal(lector.edad_ms.max_inicio,31_000);assert.equal(lector.edad_ms.max_fin,31_050);
  assert.equal(lector.sobre_tope,1,'una lectura pasaba de 30 s al empezar');
  assert.deepEqual(r.ordenes.autor.estados,{201:1,503:1});assert.equal(r.ordenes.autor.ok,1);assert.equal(r.ordenes.autor.edad_ms.max_inicio,0);
  assert.equal(r.diferencias.lector.sin_hora,1,'una lista sin hora se cuenta, no se inventa');
});

test('escritor: tras una escritura confirmada abre su lista sin retrasar el resultado; tras un error, no',async()=>{
  const llamadas=[],lecturas=[];let soltar;const bloqueo=new Promise(r=>{soltar=r;});
  const escritor=crearEscritorUsoReal({labId:'lab',zona:'America/Mexico_City',almacenPrincipal:'alm',
    db:{query:async()=>({rows:[{id:'u1',r:'3'}]})},
    call:async(s,path,body)=>{llamadas.push({s,path,body});return {status:200,ms:5,body:{}};},
    capturar:async()=>{},crearSesion:async rol=>({rol}),
    trasEscribir:async(clase,conSesion)=>{await bloqueo;await conSesion(async s=>{lecturas.push([clase,s.rol]);});}});
  const r=await escritor.ejecutar('avance');
  assert.equal(r.estado,'ok');assert.deepEqual(lecturas,[],'el resultado no espera la lectura del autor');
  soltar();assert.deepEqual(await escritor.esperarLecturas(),{errores:0});
  assert.deepEqual(lecturas,[['avance','tecnico']],'la lectura usa el rol del escritor');
  const fallido=crearEscritorUsoReal({labId:'lab',zona:'America/Mexico_City',almacenPrincipal:'alm',
    db:{query:async()=>({rows:[{id:'u1',r:'3'}]})},call:async()=>({status:500,ms:5,body:{code:'X'}}),
    capturar:async()=>{},crearSesion:async rol=>({rol}),trasEscribir:async()=>{lecturas.push('no');}});
  assert.equal((await fallido.ejecutar('avance')).estado,'error');
  assert.deepEqual(await fallido.esperarLecturas(),{errores:0});assert.equal(lecturas.length,1);
});

test('edad en pantalla (fin de la página) y lectura del autor con su cambio incluido',()=>{
  const iso=new Date(T).toISOString();
  assert.deepEqual(edadFoto({calculado_en:iso,inicioEpoch:T+100,finEpoch:T+300,pantallaEpoch:T+900,cambioEpoch:T-5}),
    {calculado_en:iso,edad_inicio_ms:100,edad_fin_ms:300,edad_pantalla_ms:900,incluye_cambio:true});
  assert.equal(edadFoto({calculado_en:iso,inicioEpoch:T,finEpoch:T,cambioEpoch:T+1}).incluye_cambio,false,'foto anterior al fin de la escritura');
  const r=resumenFrescura([
    {ruta:'/api/v1/tablero/ordenes/consultas',origen:'navegacion',status:201,ms:50,foto:{edad_inicio_ms:27_000,edad_fin_ms:27_050}},
    {ruta:'/api/v1/tablero/ordenes',origen:'navegacion',status:200,ms:40,foto:{edad_inicio_ms:27_100,edad_fin_ms:30_400,edad_pantalla_ms:30_400}},
    {ruta:'/api/v1/tablero/ordenes/consultas',origen:'autor',status:201,ms:50,foto:{edad_inicio_ms:-3,edad_fin_ms:40,incluye_cambio:true}},
    {ruta:'/api/v1/tablero/ordenes',origen:'autor',status:200,ms:40,foto:{edad_inicio_ms:60,edad_fin_ms:90,edad_pantalla_ms:90,incluye_cambio:true}},
    {ruta:'/api/v1/inventario/diferencias',origen:'autor',status:200,ms:80,foto:{edad_inicio_ms:200,edad_fin_ms:280,edad_pantalla_ms:280,incluye_cambio:false}},
  ]);
  assert.equal(r.ordenes.lector.n,1,'la página no cuenta como lectura aparte');
  assert.equal(r.ordenes.lector.sobre_tope,0);assert.equal(r.ordenes.lector.sobre_tope_pantalla,1,'llegó a la pantalla con más de 30 s');
  assert.equal(r.ordenes.lector.edad_ms.max_pantalla,30_400);
  assert.deepEqual([r.ordenes.autor.con_cambio,r.ordenes.autor.sin_cambio],[1,0],'el cambio se cuenta una vez, en el corte');
  assert.deepEqual([r.diferencias.autor.con_cambio,r.diferencias.autor.sin_cambio],[0,1]);
});
