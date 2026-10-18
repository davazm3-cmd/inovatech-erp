import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluarAceptacionCincoMinutos} from '../dev/erp/volumen/aceptacion-cinco-minutos.mjs';

const ruta='/api/v1/produccion/resumen';
const pagina='/api/v1/produccion/tablero';
const valido=()=>({
  sostenida:{segundos:300,ciclos_escritura:1,escrituras:[{captura:201,correccion:200,cancelacion:200,visible:true}],
    recursos:{[ruta]:{n:20,p95_ms:1200,presupuesto_ms:2000},[pagina]:{n:20,p95_ms:800,presupuesto_ms:2000}}},
  recursosEsperados:[ruta,pagina],
  protocolo:{primeraFria:true,escrituras:true,pausaMs:60_000,intervaloEscrituraMs:360_000,
    proyecto:'inovatech-escala-20261009',puerto:55465},
  api:{rss_max_bytes:400*1024*1024,linux:{vmhwm_bytes:900*1024*1024}},
  recursosDb:[0,1,2,3,4].map(minuto=>({offset_ms:minuto*60_000+1000,conexiones:2,activas:1,idle_en_transaccion:0,esperando_bloqueo:0})),
  recursosDocker:[0,1,2,3,4].map(minuto=>({offset_ms:minuto*60_000+1000,cpu_pct_una_cpu:10,memoria:'1GiB / 3GiB',pids:'20'})),
  erroresMedicion:[],
});

test('acepta evidencia completa dentro de presupuestos',()=>{
  assert.deepEqual(evaluarAceptacionCincoMinutos(valido()),[]);
});

test('rechaza ruta sin muestras, aunque su p95 sea nulo',()=>{
  const evidencia=valido();evidencia.sostenida.recursos[ruta]={n:0,p95_ms:null,presupuesto_ms:2000};
  assert.match(evaluarAceptacionCincoMinutos(evidencia).join(' '),/sin muestras.*resumen/);
});

test('rechaza página de corte sin muestras',()=>{
  const evidencia=valido();delete evidencia.sostenida.recursos[pagina];
  assert.match(evaluarAceptacionCincoMinutos(evidencia).join(' '),/sin muestras.*produccion\/tablero/);
});

// D-A3 (a), David 2026-10-15: la memoria se acredita con VmHWM de Linux ≤ 1,25 GiB; la sonda RSS del Mac no la acredita.
test('rechaza VmHWM de Linux alto o ausente; el RSS del Mac no acredita memoria',()=>{
  const evidencia=valido();evidencia.api.linux.vmhwm_bytes=1281*1024*1024;
  assert.match(evaluarAceptacionCincoMinutos(evidencia).join(' '),/VmHWM API >1,25 GiB/);
  delete evidencia.api.linux;
  assert.match(evaluarAceptacionCincoMinutos(evidencia).join(' '),/sin VmHWM de Linux/);
});

test('rechaza sondeos ausentes, parciales o con errores',()=>{
  const evidencia=valido();evidencia.recursosDb=[];evidencia.recursosDocker=[];
  assert.match(evaluarAceptacionCincoMinutos(evidencia).join(' '),/Sondeos PostgreSQL incompletos/);
  assert.match(evaluarAceptacionCincoMinutos(evidencia).join(' '),/Sondeos Docker incompletos/);
  evidencia.recursosDb=[{conexiones:2}];
  evidencia.recursosDocker=[{cpu_pct_una_cpu:NaN,memoria:'',pids:null}];
  evidencia.erroresMedicion=['docker stats: timeout'];
  const fallos=evaluarAceptacionCincoMinutos(evidencia).join(' ');
  assert.match(fallos,/Sondeos PostgreSQL incompletos/);
  assert.match(fallos,/Sondeos Docker incompletos/);
  assert.match(fallos,/Errores de medición/);
});

test('una sola sonda válida no acredita los cinco minutos',()=>{
  const evidencia=valido();
  evidencia.recursosDb=evidencia.recursosDb.slice(0,1);
  evidencia.recursosDocker=evidencia.recursosDocker.slice(0,1);
  const fallos=evaluarAceptacionCincoMinutos(evidencia).join(' ');
  assert.match(fallos,/Sondeos PostgreSQL incompletos/);
  assert.match(fallos,/Sondeos Docker incompletos/);
});

test('rechaza protocolo distinto y ausencia de escritura visible',()=>{
  const evidencia=valido();
  evidencia.protocolo.primeraFria=false;
  evidencia.protocolo.escrituras=false;
  evidencia.protocolo.pausaMs=1000;
  evidencia.protocolo.intervaloEscrituraMs=10_000;
  evidencia.protocolo.proyecto='otro';
  evidencia.protocolo.puerto=1234;
  evidencia.sostenida.ciclos_escritura=0;
  evidencia.sostenida.escrituras=[];
  const fallos=evaluarAceptacionCincoMinutos(evidencia).join(' ');
  assert.match(fallos,/Protocolo de aceptación de cinco minutos inválido/);
  assert.match(fallos,/Sostenida sin escritura exitosa y visible/);
});
