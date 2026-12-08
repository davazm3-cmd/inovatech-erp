import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluarUsoReal} from '../dev/erp/volumen/aceptacion-uso-real.mjs';
import {planEscrituras} from '../dev/erp/volumen/uso-real.mjs';

const ZONA='America/Mexico_City';
// 2026-10-15 09:00 en la Ciudad de México (UTC−6); fase de 60 min.
const NUEVE=Date.parse('2026-10-15T15:00:00Z'),HORA=3_600_000;
const RUTAS={'/api/v1/tablero/ordenes/resumen':2000,'/api/v1/tablero/ordenes':2000,'/api/v1/tablero/ordenes/consultas':600};

function completo(){
  const plan=planEscrituras({epochInicio:NUEVE,duracionMs:HORA,zona:ZONA});
  const muestras=Object.keys(RUTAS).flatMap(ruta=>Array.from({length:60},(_,k)=>({ruta,origen:'sondeo',status:200,ms:100+k,inicio_ms:k*60_000+5})));
  return {duracionMs:HORA,epochInicio:NUEVE,zona:ZONA,muestras,presupuestos:RUTAS,plan,
    resultados:plan.map(t=>({...t,estado:'ok',http:200,ms:50,ms_comando:40,conflictos:0})),eventosEscritura:[],
    navegacion:Array.from({length:60},(_,turno)=>({tipo:'inicio',turno})),
    minutosApi:Array.from({length:61},(_,minuto)=>({minuto,offset_ms:minuto*60_000,cache:{tablero:{productores:minuto,miss:{expired:minuto*2}}},
      refrescador:{refrescos:minuto},refrescador_lecturas:null})),
    lagArnes:Array.from({length:60},(_,k)=>({minuto:k+1,p99_ms:12,max_ms:30})),
    guarda:{franja:900,mediana:1000,dia_semana_frontera:2},api:{linux:{vmhwm_bytes:1024**3}},linux:true,
    contenido:{forma:{},ejemplos:[],contrastes:Array.from({length:60},(_,k)=>({minuto:k+1,api:500,base:500,diferencia:0,tolerancia:0,ok:true,ms:15}))}};
}
const contiene=(xs,texto)=>assert.ok(xs.some(x=>x.includes(texto)),`${texto} :: ${xs.join(' | ')}`);

test('una hora de uso real completa y dentro de presupuesto es válida y cumple la meta',()=>{
  const r=evaluarUsoReal(completo());
  assert.deepEqual(r.validez,[]);assert.deepEqual(r.meta,[]);
  assert.equal(r.resumen.escrituras.avance.ok,337);
  assert.equal(r.resumen.escrituras_previstas,507);
  assert.equal(r.resumen.reconstrucciones.cache.tablero.miss.expired,120);
  assert.equal(r.resumen.reconstrucciones.refrescador.refrescos,60);
});

test('p95 sobre el presupuesto y errores 5xx son de la meta; los 4xx invalidan la corrida',()=>{
  const e=completo();
  for(const m of e.muestras.filter(m=>m.ruta==='/api/v1/tablero/ordenes/consultas'))m.ms=900;
  e.muestras.push({ruta:'/api/v1/tablero/ordenes',origen:'navegacion',status:503,ms:30_000,inicio_ms:10},
    {ruta:'/api/v1/tablero/ordenes',origen:'navegacion',status:403,ms:3,inicio_ms:20});
  const r=evaluarUsoReal(e);
  contiene(r.meta,'/api/v1/tablero/ordenes/consultas: p95 900 ms > 600');
  contiene(r.meta,'/api/v1/tablero/ordenes: 1 errores 5xx');
  contiene(r.validez,'/api/v1/tablero/ordenes: 1 respuestas 4xx');
  assert.equal(r.resumen.rutas['/api/v1/tablero/ordenes'].por_origen.navegacion.n,2);
});

test('la peor ventana de 5 min se informa sin cambiar la meta de la hora',()=>{
  const e=completo();
  for(const m of e.muestras.filter(m=>m.ruta==='/api/v1/tablero/ordenes/resumen'&&m.inicio_ms<180_000))m.ms=5000;
  const r=evaluarUsoReal(e),ruta=r.resumen.rutas['/api/v1/tablero/ordenes/resumen'];
  assert.equal(ruta.peor_ventana.inicio_ms,0);assert.equal(ruta.peor_ventana.p95_ms,5000);
  assert.ok(!r.meta.some(m=>m.includes('ordenes/resumen')),'3 de 60 muestras (5 %) no mueven el p95 de la hora');
});

test('escrituras: sin candidato invalida; saturación y 5xx son de la meta y cuentan como sostenidas',()=>{
  const e=completo();
  e.resultados.filter(x=>x.clase==='avance').slice(0,60).forEach(x=>{x.estado='sin_candidato';});
  let r=evaluarUsoReal(e);
  contiene(r.validez,'escrituras sostenidas');
  const s=completo(),avances=s.resultados.filter(x=>x.clase==='avance');
  avances.slice(0,30).forEach(x=>Object.assign(x,{estado:'error',http:500,codigo:'X',paso:'avance'}));
  for(const x of avances.slice(30,40)){s.resultados.splice(s.resultados.indexOf(x),1);s.eventosEscritura.push({tipo:'omitido',clase:'avance',offset_ms:x.offset_ms,motivo:'saturacion'});}
  r=evaluarUsoReal(s);
  assert.deepEqual(r.validez,[]);
  contiene(r.meta,'30 escrituras con 5xx');contiene(r.meta,'10 escrituras omitidas con 20 en vuelo');
  assert.deepEqual(r.resumen.escrituras.avance.codigos,{'avance:500:X':30});
});

test('una escritura rechazada por el protocolo o una excepción del escritor invalidan la corrida, no la meta',()=>{
  const e=completo();Object.assign(e.resultados[0],{estado:'error',http:422,codigo:'DATOS_INVALIDOS',paso:'avance'});
  Object.assign(e.resultados[1],{estado:'excepcion',http:null,codigo:'function make_interval(hours => double precision) does not exist',paso:'avance'});
  const r=evaluarUsoReal(e);
  contiene(r.validez,'2 escrituras rechazadas por el protocolo del arnés');
  assert.ok(!r.meta.some(m=>m.includes('5xx')),'la excepción del arnés no se cuenta como falla del sistema');
  assert.equal(r.resumen.escrituras.avance.codigos['avance:null:function make_interval(hours => double precision) does not exist'],1);
});

test('lecturas de navegación omitidas: por el trabajo anterior es meta; por el reloj del arnés invalida',()=>{
  const e=completo();
  e.navegacion.push({tipo:'omitido',motivo:'trabajo_anterior'},{tipo:'omitido',motivo:'atraso_del_reloj'});
  const r=evaluarUsoReal(e);
  contiene(r.meta,'1 lecturas de navegación omitidas porque la anterior');
  contiene(r.validez,'1 lecturas de navegación omitidas por atraso del reloj');
});

test('fuera del horario o del día hábil de la copia (reloj ficticio) o copia envejecida invalidan la corrida; se corrige reanclando',()=>{
  let e=completo();e.epochInicio=NUEVE-2*HORA;e.plan=planEscrituras({epochInicio:e.epochInicio,duracionMs:HORA,zona:ZONA});
  contiene(evaluarUsoReal(e).validez,'fuera de horario activo de la copia (7:00–7:59');
  e=completo();e.guarda={franja:300,mediana:1000,dia_semana_frontera:3};
  contiene(evaluarUsoReal(e).validez,'Copia envejecida');
  e=completo();e.guarda={franja:0,mediana:1000,dia_semana_frontera:6};
  contiene(evaluarUsoReal(e).validez,'fin de semana');
  e=completo();e.guarda=null;
  contiene(evaluarUsoReal(e).validez,'sin guarda');
});

test('con la copia estirada a 8:00–20:00 la tarde es horario activo con el ritmo de 12 h',()=>{
  const horario={inicio:8,fin:20},tarde=NUEVE+9*HORA;
  let e=completo();e.epochInicio=tarde;e.horario=horario;e.plan=planEscrituras({epochInicio:tarde,duracionMs:HORA,zona:ZONA,horario});
  e.resultados=e.plan.map(t=>({...t,estado:'ok',http:200,ms:50,ms_comando:40,conflictos:0}));
  let r=evaluarUsoReal(e);
  assert.deepEqual(r.validez.filter(x=>!x.includes('navegación')),[]);
  // El mismo plan contra el horario de la copia sin estirar: fuera de horario y lejos del ritmo nocturno.
  delete e.horario;r=evaluarUsoReal(e);
  contiene(r.validez,'fuera de horario activo de la copia (18:00–18:59');
  contiene(r.validez,'del ritmo nominal');
  e=completo();e.epochInicio=NUEVE+11*HORA;e.horario=horario;
  contiene(evaluarUsoReal(e).validez,'fuera de horario activo de la copia (20:00–20:59');
});

test('arnés lento, contadores faltantes o plan fuera del ritmo nominal invalidan la corrida',()=>{
  const e=completo();
  e.lagArnes[10].p99_ms=150;e.minutosApi=e.minutosApi.slice(0,50);e.plan=e.plan.slice(0,400);
  const r=evaluarUsoReal(e);
  contiene(r.validez,'retraso del arnés p99 150 ms');
  contiene(r.validez,'contadores de la API en 50/60 minutos');
  contiene(r.validez,'plan de 400 escrituras frente a 507');
});

// Sin tope de memoria ni CPU (David, 2026-11-18): la memoria se mide e informa, no reprueba.
test('memoria alta de la API no reprueba la prueba de uso real',()=>{
  const e=completo();e.api={linux:{vmhwm_bytes:8*1024**3}};
  assert.deepEqual(evaluarUsoReal(e).meta,[]);
});

test('datos de entrada inválidos no se evalúan',()=>{
  assert.deepEqual(evaluarUsoReal({duracionMs:0,epochInicio:NUEVE,zona:ZONA}).validez,['Uso real: duración, inicio o zona inválidos']);
});

test('puerta 3: una reconstrucción de unidades o historial por coverage durante la hora invalida la corrida',()=>{
  const e=completo();
  e.minutosApi=e.minutosApi.map(m=>({...m,cache:{...m.cache,unidades:{hit:m.minuto,fallback:{}},historial:{hit:m.minuto,fallback:{coverage:m.minuto>=30?1:0}}}}));
  const r=evaluarUsoReal(e);
  contiene(r.validez,'historial reconstruyó 1 veces por coverage');
  assert.ok(!r.validez.some(x=>x.includes('unidades reconstruyó')));
  assert.deepEqual(evaluarUsoReal(completo()).validez,[]);
});

test('contenido: forma mal o contraste fuera de tolerancia es de la meta; sin contrastes suficientes invalida',()=>{
  const e=completo();e.contenido.forma={'/api/v1/tablero/ordenes':2};e.contenido.contrastes[5]={...e.contenido.contrastes[5],base:503,diferencia:3,tolerancia:1,ok:false};
  const r=evaluarUsoReal(e);
  contiene(r.meta,'/api/v1/tablero/ordenes: 2 respuestas 2xx con contenido mal formado');contiene(r.meta,'1 contrastes con la base fuera de tolerancia');
  assert.deepEqual(r.validez,[]);assert.equal(r.resumen.contenido.contraste_ms_total,900);
  const pocos=completo();pocos.contenido.contrastes=pocos.contenido.contrastes.slice(0,40);
  contiene(evaluarUsoReal(pocos).validez,'40/60 contrastes con la base');
  const sin=completo();delete sin.contenido;contiene(evaluarUsoReal(sin).validez,'sin validación de contenido');
});

test('todo p95 con menos de 20 muestras va marcado como muestra insuficiente',()=>{
  const r=evaluarUsoReal(completo());
  for(const v of Object.values(r.resumen.rutas))assert.equal(v.muestra_insuficiente,v.n<20);
  for(const v of Object.values(r.resumen.escrituras))assert.equal(v.muestra_insuficiente,v.ok<20);
  assert.ok(Object.values(r.resumen.escrituras).some(v=>'muestra_insuficiente' in v));
});

test('el reloj ficticio de la copia hace válida una hora real de madrugada o de domingo',()=>{
  // Domingo 2026-10-18 a las 3:00 reales; reanclar --al-reloj dejó la copia en jueves 9:00 (desfase de 2 días y 18 h).
  const domingo=Date.parse('2026-10-18T09:00:00Z'),desfaseMs=2*86_400_000+18*HORA;
  let e=completo();e.epochInicio=domingo;
  contiene(evaluarUsoReal(e).validez,'fuera de horario activo de la copia');
  e.desfaseMs=desfaseMs;e.plan=planEscrituras({epochInicio:domingo,duracionMs:HORA,zona:ZONA,desfaseMs});
  e.resultados=e.plan.map(t=>({...t,estado:'ok',http:200,ms:50,ms_comando:40,conflictos:0}));
  assert.deepEqual(evaluarUsoReal(e).validez,[]);
});
