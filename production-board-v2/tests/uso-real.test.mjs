import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ESCRITURAS_POR_HORA,FACTOR_FUERA_DE_HORARIO,SESION_INACTIVA_MAX_MS,crearEscritorUsoReal,crearSesionesPorRol,ejecutarPlanAbierto,
  horaLocal,leerHorario,planEscrituras} from '../dev/erp/volumen/uso-real.mjs';

const ZONA='America/Mexico_City';
// 2026-10-15 09:00 en la Ciudad de México (UTC−6).
const NUEVE=Date.parse('2026-10-15T15:00:00Z');
const reloj=()=>{let t=0;return {ahora:()=>t,esperar:async ms=>{t+=ms;await null;},avanzar:ms=>{t+=ms;}};};

test('hora local en la zona del laboratorio',()=>{
  assert.equal(horaLocal(NUEVE,ZONA),9);
  assert.equal(horaLocal(NUEVE+7*3_600_000,ZONA),16);
});

test('una hora de día tiene la mezcla de los datos, ordenada y sin coincidir entre tipos',()=>{
  const plan=planEscrituras({epochInicio:NUEVE,duracionMs:3_600_000,zona:ZONA});
  const porClase=Object.groupBy(plan,t=>t.clase);
  for(const [clase,n] of Object.entries(ESCRITURAS_POR_HORA))assert.equal(porClase[clase].length,n,clase);
  assert.equal(plan.length,507);
  assert.ok(plan.every((t,i)=>i===0||plan[i-1].offset_ms<=t.offset_ms));
  assert.ok(plan.every(t=>t.offset_ms>=0&&t.offset_ms<3_600_000));
  const primeros=Object.values(porClase).map(ts=>ts[0].offset_ms);
  assert.equal(new Set(primeros).size,primeros.length);
});

test('fuera de 8:00–16:00 el ritmo baja al de la noche de los datos',()=>{
  // De 16:00 a 18:00: ≈ 2,5 escrituras por hora en total (≈ 5), frente a 1 014 de día.
  const plan=planEscrituras({epochInicio:NUEVE+7*3_600_000,duracionMs:2*3_600_000,zona:ZONA});
  assert.ok(plan.length>=3&&plan.length<=8,`plan nocturno de ${plan.length}`);
  assert.equal(FACTOR_FUERA_DE_HORARIO,2.5/507);
});

test('jornada 8:00–20:00: el mismo volumen diario repartido en 12 h',()=>{
  const horario=leerHorario('8-20');
  assert.deepEqual(horario,{inicio:8,fin:20});
  for(const malo of ['9-20','8-15','8-23','8-2O',undefined])assert.throws(()=>leerHorario(malo),/--horario/);
  // De 18:00 a 19:00 (dentro de la jornada): 507 × 8/12 ≈ 338 escrituras; el caso pesado ahí sería el ritmo nocturno.
  const tarde=NUEVE+9*3_600_000;
  const plan=planEscrituras({epochInicio:tarde,duracionMs:3_600_000,zona:ZONA,horario});
  assert.ok(Math.abs(plan.length-338)<=8,`plan de ${plan.length}`);
  assert.ok(planEscrituras({epochInicio:tarde,duracionMs:3_600_000,zona:ZONA}).length<=3);
  // El día completo conserva el volumen: 8 h × 507 = 12 h × 338.
  const dia=planEscrituras({epochInicio:NUEVE-3_600_000,duracionMs:12*3_600_000,zona:ZONA,horario}).length;
  assert.ok(Math.abs(dia-8*507)<=8*8,`día de ${dia}`);
});

test('el plan abierto lanza a su hora aunque las anteriores sigan, y omite con el tope en vuelo',async()=>{
  const r=reloj(),eventos=[],lanzados=[],pendientes=[];
  const turnos=[0,10,20,30].map(offset_ms=>({clase:'avance',offset_ms}));
  const fin=ejecutarPlanAbierto({inicio:0,turnos,maxEnVuelo:2,ahora:r.ahora,esperar:r.esperar,evento:e=>eventos.push(e),
    lanzar:t=>new Promise(resolve=>{lanzados.push(t.offset_ms);pendientes.push(resolve);})});
  // El reloj simulado no usa temporizadores: tras un turno de setImmediate el plan ya recorrió los cuatro turnos.
  await new Promise(resolve=>setImmediate(resolve));
  // Los dos primeros siguen en curso: el tercero y el cuarto se omiten por saturación.
  pendientes.forEach(resolve=>resolve());
  const resumen=await fin;
  assert.deepEqual(lanzados,[0,10]);
  assert.deepEqual(resumen,{previstos:4,lanzados:2,omitidos:2});
  assert.deepEqual(eventos.filter(e=>e.tipo==='omitido').map(e=>[e.offset_ms,e.motivo]),[[20,'saturacion'],[30,'saturacion']]);
});

test('una escritura que falla no detiene el plan',async()=>{
  const r=reloj();
  const resumen=await ejecutarPlanAbierto({inicio:0,turnos:[{clase:'pago',offset_ms:0},{clase:'pago',offset_ms:5}],ahora:r.ahora,esperar:r.esperar,
    lanzar:async()=>{throw Error('falla');}});
  assert.deepEqual(resumen,{previstos:2,lanzados:2,omitidos:0});
});

test('sesiones por rol: una por escritura en curso, reutilizadas, y nueva tras 20 min sin uso',async()=>{
  let t=0,n=0;const sesiones=crearSesionesPorRol(async rol=>({rol,id:++n}),{ahora:()=>t});
  let liberar;const ocupada=sesiones.con('tecnico',s=>new Promise(resolve=>{liberar=()=>resolve(s.id);}));
  await new Promise(resolve=>setImmediate(resolve));
  const otra=await sesiones.con('tecnico',async s=>s.id);
  assert.equal(otra,2,'la sesión ocupada no se comparte');
  liberar();assert.equal(await ocupada,1);
  assert.ok([1,2].includes(await sesiones.con('tecnico',async s=>s.id)));
  t+=SESION_INACTIVA_MAX_MS+1;
  assert.equal(await sesiones.con('tecnico',async s=>s.id),3);
  assert.equal(sesiones.creadas,3);
});

// Base y API simuladas para el escritor: la consulta de candidatos devuelve filas en orden y registra las exclusiones.
function simulado({filas,respuestas}){
  const consultas=[],llamadas=[];
  return {consultas,llamadas,escritor:crearEscritorUsoReal({labId:'lab',zona:ZONA,almacenPrincipal:'alm',
    db:{query:async(sql,params)=>{consultas.push({sql,params});return {rows:filas.length?[filas.shift()]:[]};}},
    call:async(s,path,body)=>{llamadas.push({s,path,body});return {ms:5,...respuestas.shift()};},
    capturar:async()=>{},crearSesion:async rol=>({rol})})};
}

test('avance: un 409 de revisión se reintenta con otro candidato y se cuenta',async()=>{
  const sim=simulado({filas:[{id:'u1',r:'3'},{id:'u2',r:'7'}],
    respuestas:[{status:409,body:{code:'REVISION_CAMBIO'}},{status:200,body:{}}]});
  const r=await sim.escritor.ejecutar('avance');
  assert.equal(r.estado,'ok');assert.equal(r.conflictos,1);assert.equal(r.ms_comando,5);
  assert.deepEqual(sim.llamadas.map(l=>[l.s.rol,l.path,l.body.expected_revision]),
    [['tecnico','/api/v1/produccion/unidades/u1/avance','3'],['tecnico','/api/v1/produccion/unidades/u2/avance','7']]);
});

test('avance: tres conflictos seguidos quedan como conflicto; sin candidatos, «sin candidato»',async()=>{
  const conflicto={status:409,body:{code:'REVISION_CAMBIO'}};
  const sim=simulado({filas:[{id:'a',r:'1'},{id:'b',r:'1'},{id:'c',r:'1'}],respuestas:[conflicto,conflicto,conflicto]});
  assert.deepEqual(await sim.escritor.ejecutar('avance'),{estado:'conflicto',conflictos:3});
  assert.deepEqual(await sim.escritor.ejecutar('avance'),{estado:'sin_candidato',conflictos:0});
});

test('un rechazo que no es carrera descarta el candidato para el resto de la corrida',async()=>{
  const sim=simulado({filas:[{id:'u1',r:'1'},{id:'u2',r:'1'}],respuestas:[{status:422,body:{code:'DATOS_INVALIDOS',message:'el campo «x» no es válido'}},{status:200,body:{}}]});
  // 3938cd9: el error guarda el texto del rechazo (sin él no se sabe qué campo falló).
  assert.deepEqual(await sim.escritor.ejecutar('avance'),{estado:'error',http:422,codigo:'DATOS_INVALIDOS',mensaje:'el campo «x» no es válido',paso:'avance',conflictos:0});
  await sim.escritor.ejecutar('avance');
  assert.ok(sim.consultas.at(-1).params[1].includes('u1'),'u1 queda excluida');
});

test('un 5xx queda como error del sistema con su código',async()=>{
  const sim=simulado({filas:[{id:'u1',r:'1'}],respuestas:[{status:503,body:{code:'SATURADO'}}]});
  const r=await sim.escritor.ejecutar('avance');
  assert.equal(r.estado,'error');assert.equal(r.http,503);
});

test('un tipo desconocido no se ejecuta',async()=>{
  await assert.rejects(simulado({filas:[],respuestas:[]}).escritor.ejecutar('cancelacion'),/desconocido/);
});

test('reloj ficticio de la copia: la hora real no importa, manda el desfase de reanclar --al-reloj',()=>{
  // 2:00 reales; la copia se reancló para que ahora sean las 9:00 de sus datos (desfase de −7 h).
  const dos=NUEVE-7*3_600_000,desfaseMs=-7*3_600_000,horario=leerHorario('8-20');
  assert.equal(horaLocal(dos,ZONA),2);
  assert.equal(horaLocal(dos,ZONA,desfaseMs),9);
  const deNoche=planEscrituras({epochInicio:dos,duracionMs:3_600_000,zona:ZONA,horario}).length;
  const conReloj=planEscrituras({epochInicio:dos,duracionMs:3_600_000,zona:ZONA,horario,desfaseMs}).length;
  assert.ok(deNoche<=3,`sin desfase, ritmo nocturno: ${deNoche}`);
  assert.ok(Math.abs(conReloj-338)<=8,`con desfase, ritmo de jornada: ${conReloj}`);
});
