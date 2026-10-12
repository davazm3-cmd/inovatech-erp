import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {cuotaEfectiva,validarInspeccion,argumentosActualizacion,ejecutarConCuota,ejecutarHijo,principal} from '../dev/erp/volumen/cuota-postgres-jornada.mjs';

const id='synthetic-container-id';
const contenedor=({cpus=2,formato='nano',memoria=3*1024**3,proyecto='inovatech-escala-20261009'}={})=>({
  Id:id,Name:`/${proyecto}-postgres-1`,State:{Running:true},
  Config:{Labels:{'com.docker.compose.project':proyecto,'com.docker.compose.service':'postgres'}},
  NetworkSettings:{Ports:{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'55465'}]}},
  HostConfig:{Memory:memoria,NanoCpus:formato==='nano'?cpus*1e9:0,
    CpuQuota:formato==='quota'?cpus*100_000:-1,CpuPeriod:formato==='quota'?100_000:0},
});

function escenario({formato='nano',fallarActualizacion=false,fallarInspeccion8=false,
  fallarRestauracion=false,fallarHijo=false,interrumpir=false}={}){
  let estado=contenedor({formato});const cambios=[],evidencias=[],senales=new EventEmitter();
  const args={senales,inspeccionar:target=>{assert.ok([id,'inovatech-escala-20261009-postgres-1'].includes(target));
      if(fallarInspeccion8&&cuotaEfectiva(estado)===8)throw Error('inspect durante 8 CPU falló');
      return structuredClone(estado);},
    actualizar:(target,cpus,original)=>{assert.equal(target,id);assert.equal(original.HostConfig.Memory,3*1024**3);
      cambios.push(cpus);if(fallarRestauracion&&cpus===2)throw Error('restore falló');
      estado=contenedor({cpus,formato});if(fallarActualizacion&&cpus===8)throw Error('update interrumpido');},
    ejecutar:async({signal,muestrear})=>{await muestrear();if(interrumpir){senales.emit('SIGTERM');assert.equal(signal.aborted,true);return 130;}
      return fallarHijo?1:0;},
    guardar:x=>evidencias.push(structuredClone(x))};
  return {args,cambios,evidencias,senales};
}

test('acepta límite NanoCpus o quota/period, pero no límites contradictorios ni contenedor ajeno',()=>{
  assert.equal(cuotaEfectiva(contenedor()),2);
  assert.equal(cuotaEfectiva(contenedor({formato:'quota'})),2);
  assert.equal(validarInspeccion(contenedor(),2).memoria_bytes,3*1024**3);
  const contradictorio=contenedor();contradictorio.HostConfig.CpuQuota=100_000;
  contradictorio.HostConfig.CpuPeriod=100_000;
  assert.throws(()=>validarInspeccion(contradictorio,2),/contradictorios/);
  assert.throws(()=>validarInspeccion(contenedor({proyecto:'otro-proyecto'}),2),/ajeno/);
  assert.throws(()=>validarInspeccion(contenedor({memoria:2*1024**3}),2),/Cuota esperada/);
  assert.deepEqual(argumentosActualizacion(id,8,contenedor()),['update','--cpus','8',id]);
  assert.deepEqual(argumentosActualizacion(id,8,contenedor({formato:'quota'})),
    ['update','--cpu-period','100000','--cpu-quota','800000',id]);
});

test('cuota 2→8→2; muestreo y evidencia verifican restauración en ambos formatos',async()=>{
  for(const formato of ['nano','quota']){
    const s=escenario({formato}),r=await ejecutarConCuota(s.args);
    assert.equal(r.codigo,0,JSON.stringify(r.evidencia));assert.deepEqual(s.cambios,[8,2]);
    assert.equal(r.evidencia.antes.cpus,2);assert.ok(r.evidencia.durante.length>=2);
    assert.ok(r.evidencia.durante.every(x=>x.cpus===8));
    assert.equal(r.evidencia.despues.cpus,2);assert.equal(r.evidencia.restaurada,true);
    assert.equal(s.evidencias.at(-1).restaurada,true);
    assert.equal(s.senales.listenerCount('SIGTERM'),0);
  }
});

test('error de update, fallo del verificador y SIGTERM restauran cuota y fallan la ejecución',async()=>{
  for(const variante of [{fallarActualizacion:true},{fallarInspeccion8:true},{fallarHijo:true},{interrumpir:true}]){
    const s=escenario(variante),r=await ejecutarConCuota(s.args);
    assert.equal(r.codigo,1);assert.deepEqual(s.cambios,[8,2]);
    assert.equal(r.evidencia.restaurada,true);assert.ok(r.evidencia.error);
    assert.equal(s.senales.listenerCount('SIGTERM'),0);
  }
});

test('si restore falla se informa y el proceso no puede aprobar la jornada',async()=>{
  const s=escenario({fallarRestauracion:true}),r=await ejecutarConCuota(s.args);
  assert.equal(r.codigo,1);assert.deepEqual(s.cambios,[8,2]);
  assert.equal(r.evidencia.restaurada,false);
  assert.match(r.evidencia.error_restauracion,/restore falló/);
  assert.equal(s.evidencias.at(-1).error_restauracion,'restore falló');
});

test('una inspección perdida durante la jornada aborta, restaura y no certifica recursos',async()=>{
  const s=escenario();let inspecciones8=0;
  const inspeccionar=s.args.inspeccionar;
  s.args.inspeccionar=target=>{
    const c=inspeccionar(target);
    if(cuotaEfectiva(c)===8&&++inspecciones8===2)throw Error('sin medición Docker');
    return c;
  };
  s.args.ejecutar=async({signal,muestrear})=>{await muestrear();assert.equal(signal.aborted,true);return 130;};
  const r=await ejecutarConCuota(s.args);
  assert.equal(r.codigo,1);assert.deepEqual(s.cambios,[8,2]);
  assert.equal(r.evidencia.restaurada,true);assert.match(r.evidencia.error,/sin medición Docker/);
});

test('hijo que ignora SIGTERM recibe SIGKILL en su grupo y desbloquea la restauración',async()=>{
  const controlador=new AbortController(),hijo=new EventEmitter(),senales=[];
  hijo.pid=12345;hijo.kill=senal=>{senales.push(['fallback',senal]);};
  const salida=ejecutarHijo(['script.mjs'],{signal:controlador.signal,graciaMs:1,
    spawnHijo:(bin,args,options)=>{assert.equal(bin,process.execPath);
      assert.deepEqual(args,['script.mjs']);assert.equal(options.detached,true);return hijo;},
    matarGrupo:(pid,senal)=>{senales.push([pid,senal]);
      if(senal==='SIGKILL')queueMicrotask(()=>hijo.emit('close',null,'SIGKILL'));}});
  controlador.abort('SIGTERM');
  assert.equal(await salida,130);
  assert.deepEqual(senales,[[-12345,'SIGTERM'],[-12345,'SIGKILL']]);
});

test('fallo del checkpoint final falla el gate y libera handlers de señales',async()=>{
  const s=escenario();s.args.guardar=x=>{if(x.restaurada)throw Error('sin disco');};
  const r=await ejecutarConCuota(s.args);
  assert.equal(r.codigo,1);assert.equal(r.evidencia.restaurada,true);
  assert.match(r.evidencia.error,/sin disco/);
  assert.equal(s.senales.listenerCount('SIGTERM'),0);
});

test('preflight inválido falla antes de docker update o proceso hijo',async()=>{
  const s=escenario();s.args.inspeccionar=()=>contenedor({memoria:2*1024**3});
  s.args.ejecutar=()=>assert.fail('No debe lanzar el hijo');
  const r=await ejecutarConCuota(s.args);
  assert.equal(r.codigo,1);assert.deepEqual(s.cambios,[]);
  assert.equal(r.evidencia.restaurada,false);
});

test('CLI sólo permite el verificador de jornada, sin tocar Docker en opciones ajenas',async()=>{
  await assert.rejects(principal(['--','otro.mjs','--jornada-10h','--resultado','/private/tmp/prueba.json']),/Uso:/);
});
