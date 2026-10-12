import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ejecutarCadenciaFija,esperarHasta} from '../dev/erp/volumen/cadencia-fija.mjs';
import {guardarCheckpointAtomico,resumirHoras} from '../dev/erp/volumen/checkpoint-jornada.mjs';

test('diez horas programan 600 lecturas y 100 escrituras desde el mismo inicio',async()=>{
  for(const [intervaloMs,esperados] of [[60_000,600],[360_000,100]]){
    let t=0;const inicios=[];
    const estado=await ejecutarCadenciaFija({inicio:0,deadline:36_000_000,intervaloMs,
      ahora:()=>t,esperar:async ms=>{t+=ms;},ejecutar:async turno=>inicios.push([turno,t])});
    assert.deepEqual(estado,{previstos:esperados,iniciados:esperados,omitidos:0});
    assert.deepEqual(inicios[0],[0,0]);
    assert.deepEqual(inicios.at(-1),[esperados-1,(esperados-1)*intervaloMs]);
  }
});

test('trabajo que cruza un turno lo omite, sin solapar ni desplazar los siguientes',async()=>{
  let t=0;const eventos=[],inicios=[];
  const estado=await ejecutarCadenciaFija({inicio:0,deadline:181_000,intervaloMs:60_000,
    ahora:()=>t,esperar:async ms=>{t+=ms;},evento:e=>eventos.push(e),
    ejecutar:async turno=>{inicios.push([turno,t]);if(turno===0)t=70_000;}});
  assert.deepEqual(estado,{previstos:4,iniciados:3,omitidos:1});
  assert.deepEqual(inicios,[[0,0],[2,120_000],[3,180_000]]);
  assert.equal(eventos[1].motivo,'trabajo_anterior');
});

test('temporizador temprano se reintenta; uno tardío no inicia después de la frontera',async()=>{
  let t=0,early=true;const starts=[];
  const estado=await ejecutarCadenciaFija({inicio:0,deadline:120,intervaloMs:60,ahora:()=>t,
    esperar:async ms=>{t+=early?ms-0.25:ms;early=false;},ejecutar:async turno=>starts.push([turno,t])});
  assert.deepEqual(estado,{previstos:2,iniciados:2,omitidos:0});assert.deepEqual(starts,[[0,0],[1,60]]);
  t=0;const late=[];
  const segundo=await ejecutarCadenciaFija({inicio:0,deadline:120,intervaloMs:60,ahora:()=>t,
    esperar:async()=>{t=121;},ejecutar:async turno=>late.push(turno)});
  assert.deepEqual(segundo,{previstos:2,iniciados:1,omitidos:1});assert.deepEqual(late,[0]);
});

test('reloj tardío que pierde un periodo no comprime dos inicios consecutivos',async()=>{
  let t=0;const starts=[],eventos=[];
  const estado=await ejecutarCadenciaFija({inicio:0,deadline:181,intervaloMs:60,ahora:()=>t,
    esperar:async ms=>{t=t<121?121:t+ms;},evento:e=>eventos.push(e),ejecutar:async turno=>starts.push([turno,t])});
  assert.deepEqual(estado,{previstos:4,iniciados:3,omitidos:1});
  assert.deepEqual(starts,[[0,0],[2,121],[3,180]]);
  assert.equal(eventos[1].motivo,'atraso_del_reloj');
});

test('un despertar 59 segundos tarde no comprime dos inicios con tolerancia de 5 segundos',async()=>{
  let t=0;const starts=[],eventos=[];
  const estado=await ejecutarCadenciaFija({inicio:0,deadline:121_000,intervaloMs:60_000,
    atrasoMaxMs:5_000,ahora:()=>t,esperar:async ms=>{t=t===0?119_000:t+ms;},
    evento:e=>eventos.push(e),ejecutar:async turno=>starts.push([turno,t])});
  assert.deepEqual(estado,{previstos:3,iniciados:2,omitidos:1});
  assert.deepEqual(starts,[[0,0],[2,120_000]]);
  assert.equal(eventos[1].motivo,'atraso_del_reloj');
  assert.equal(eventos[1].atraso_ms,59_000);
});

test('el cierre espera hasta el deadline incluso si el último turno acabó antes y el timer despierta temprano',async()=>{
  let t=359_400,early=true;const waits=[];
  await esperarHasta(360_000,{ahora:()=>t,esperar:async ms=>{waits.push(ms);t+=early?ms-0.5:ms;early=false;}});
  assert.deepEqual(waits,[600,0.5]);assert.equal(t,360_000);
  await esperarHasta(360_000,{ahora:()=>t,esperar:async()=>assert.fail('no debe esperar después de la frontera')});
});

test('checkpoint se reemplaza completo y la hora separa latencia, misses y memoria',()=>{
  const dir=mkdtempSync(join(tmpdir(),'erp-jornada-checkpoint-')),path=join(dir,'checkpoint.json');
  guardarCheckpointAtomico(path,{turno:1});guardarCheckpointAtomico(path,{turno:2,muestras:[1]});
  assert.deepEqual(JSON.parse(readFileSync(path)),{turno:2,muestras:[1]});
  assert.throws(()=>guardarCheckpointAtomico(join(dir,'no-existe','checkpoint.json'),{turno:3}));
  assert.deepEqual(JSON.parse(readFileSync(path)),{turno:2,muestras:[1]});
  const horas=resumirHoras({duracionMs:7_200_000,recursos:[{path:'/resumen',budget:2000}],
    muestras:[{ruta:'/resumen',programado_ms:0,ms:100,status:200},{ruta:'/resumen',programado_ms:3_600_000,ms:2400,status:500}],
    lecturas:[{tipo:'inicio',programado_ms:0,atraso_ms:0},{tipo:'omitido',programado_ms:3_600_000}],
    escritores:[{tipo:'inicio',programado_ms:0}],escrituras:[{programado_ms:0}],
    resultadosEscritura:[{programado_ms:0,estado:'ok',ms:90},{programado_ms:3_600_000,estado:'error',ms:300}],
    recursosDb:[{offset_ms:0,conexiones:5,esperando_bloqueo:1}],
    recursosDocker:[{offset_ms:0,cpu_pct_una_cpu:120}],apiHorarias:[{hora:1,rss_ventana_max_bytes:10}]});
  assert.equal(horas.length,2);assert.equal(horas[0].rutas['/resumen'].p95_ms,100);
  assert.equal(horas[1].rutas['/resumen'].errores,1);assert.equal(horas[1].lecturas.omitidas,1);
  assert.equal(horas[0].escritor.p95_ms,90);assert.equal(horas[1].escritor.fallidos,1);
  assert.equal(horas[0].recursos.api_rss_max_bytes,10);assert.equal(horas[1].recursos.api_rss_max_bytes,null);
});
