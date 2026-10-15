import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluarSoloProduccion} from '../dev/erp/volumen/aceptacion-solo-produccion.mjs';

const rutas=['/api/v1/produccion/resumen','/api/v1/produccion/tablero/consultas','/api/v1/produccion/tablero'];
const sondeos=n=>Array.from({length:n},(_,i)=>({offset_ms:i*60_000+1}));
const completo=()=>({duracionSegundos:300,cadenciaMs:60_000,
  sostenida:{recursos:Object.fromEntries(rutas.map(r=>[r,{n:100,p95_ms:500}]))},
  oleadas:{oleadas:Array.from({length:5},(_,k)=>({oleada:k+1,loop:{ventanas:3}}))},
  valles:Array.from({length:4},(_,k)=>({oleada:k+1})),
  api:{cache:{tablero:{productores:1}},sql_fijas:[{etiqueta:'huella_catalogo',n:1}]},
  recursosDb:sondeos(5),recursosDocker:sondeos(5),erroresMedicion:[],cadencia:{turnos_omitidos:0}});

test('un informe completo de solo Producción no tiene fallos',()=>{
  assert.deepEqual(evaluarSoloProduccion(completo()),[]);
});

test('faltantes: muestras, oleadas sin loop, valles, contadores, sondeos y errores',()=>{
  const r=completo();
  r.sostenida.recursos[rutas[0]].n=80;r.sostenida.recursos[rutas[1]].n=3;
  r.oleadas.oleadas[2].loop.ventanas=0;r.valles=[{oleada:1},{oleada:2,omitido:'peticiones_en_vuelo'},{oleada:3},{oleada:4}];
  r.api.cache={};r.recursosDocker=sondeos(4);r.erroresMedicion=['x'];r.cadencia.turnos_omitidos=2;
  const fallos=evaluarSoloProduccion(r);
  for(const esperado of ['80/100','no medible','turnos omitidos','sin ventanas','valles omitidos','contadores de caché','Docker incompletos','1 errores'])
    assert.ok(fallos.some(f=>f.includes(esperado)),esperado+' :: '+fallos.join(' | '));
});
