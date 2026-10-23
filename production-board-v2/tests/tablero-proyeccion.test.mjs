import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proyectarPreparado,facetasDe,claveFacetasFila,claveFacetas,PERMISOS_PRODUCTOR_TABLERO,autorizacionProductorTablero} from '../apps/api/src/dominio/tablero-produccion.js';

const preparacion=()=>Object.freeze({
  parametros:{now:'2026-10-14T20:00:00Z',costs:{costoDemoraPorPUDia:'10'},forecastAccuracy:[{semana:'2026-10-05',accuracy:90}],forecastEstado:'ok',plazos:{jornadaH:8}},
  entrada:{apiUnits:[{unit_id:'u1',amount_share:'5.00'}],pending:[],ordersById:{o1:{id:'o1',customerName:'Clínica · SINTÉTICO'}},rutas:{},routing:{},ncsPorUnidad:{u1:[{code:'NC-1'}]},ncsAbiertas:[{code:'NC-1'}],periodo:{}},
  orders:[{id:'o1'}],ordersById:{o1:{id:'o1'}},hoy:'2026-10-14',
  estructura:{stations:[],settings:{'produccion.plazos':{jornada_horas:8},'produccion.costos':{costo_demora_up_dia:'10'}},costs_visible:true},
  economyVisible:true,costsVisible:true,hayOrdenes:true});
const todas={economia:true,costos:true,comercial:true,ncs:true,bi:true};

test('con todas las facetas la proyección es la misma referencia',()=>{
  const p=preparacion();
  assert.equal(proyectarPreparado(p,todas),p);
});

test('cada faceta retira exactamente su entrada del modelo sin mutar la preparación congelada',()=>{
  const p=preparacion();
  const sinCostos=proyectarPreparado(p,{...todas,costos:false});
  assert.equal(sinCostos.parametros.costs,null);assert.equal(sinCostos.costsVisible,false);
  assert.equal(sinCostos.estructura.costs_visible,false);assert.ok(!('produccion.costos' in sinCostos.estructura.settings));
  assert.deepEqual(sinCostos.estructura.settings['produccion.plazos'],{jornada_horas:8});
  const sinBi=proyectarPreparado(p,{...todas,bi:false});
  assert.equal(sinBi.parametros.forecastEstado,'sin_permiso');assert.deepEqual(sinBi.parametros.forecastAccuracy,[]);
  assert.equal(sinBi.parametros.costs,p.parametros.costs);
  const sinComercial=proyectarPreparado(p,{...todas,comercial:false});
  assert.deepEqual(sinComercial.entrada.ordersById,{});assert.deepEqual(sinComercial.orders,[]);assert.deepEqual(sinComercial.ordersById,{});
  assert.equal(sinComercial.entrada.apiUnits,p.entrada.apiUnits,'las filas no se clonan');
  assert.equal(sinComercial.hayOrdenes,null,'como el canónico: sin ordenes.leer hayOrdenes es null');
  assert.equal(sinComercial.economyVisible,false,'como el canónico: economyVisible viaja con el contexto comercial');
  const sinNcs=proyectarPreparado(p,{...todas,ncs:false});
  assert.deepEqual(sinNcs.entrada.ncsPorUnidad,{});assert.deepEqual(sinNcs.entrada.ncsAbiertas,[]);
  const sinEconomia=proyectarPreparado(p,{...todas,economia:false});
  assert.equal(sinEconomia.economyVisible,false);assert.equal(sinEconomia.entrada,p.entrada,'economía no altera la entrada del motor');
  assert.equal(sinEconomia.__base,p);assert.equal(proyectarPreparado(sinEconomia,{...todas,ncs:false}).__base,p,'la base se conserva al proyectar una proyección');
  assert.deepEqual(p,preparacion(),'la preparación congelada no cambia');
});

test('claves de facetas: la memo de filas solo se parte por comercial y ncs',()=>{
  assert.equal(claveFacetasFila({...todas,economia:false,costos:false,bi:false}),'cn');
  assert.equal(claveFacetasFila({...todas,comercial:false}),'-n');
  assert.equal(claveFacetas({...todas,costos:false}),'e-cnb');
  const auth={grants:[{permission:'produccion.leer',scope:'laboratorio'},{permission:'ordenes.economia',scope:'laboratorio'},{permission:'inteligencia.leer',scope:'orden'}]};
  // ordenes.economia también abre el ámbito «produccion.costos» (ambito().leer): costos true.
  assert.deepEqual(facetasDe(auth),{economia:true,costos:true,comercial:false,ncs:true,bi:false});
});

test('la autorización sintética del productor está congelada y reúne la unión declarada',()=>{
  const a=autorizacionProductorTablero();
  assert.ok(Object.isFrozen(a)&&Object.isFrozen(a.grants));
  assert.equal(a.user_id,null);
  assert.deepEqual(facetasDe(a),todas,'el productor ve todas las facetas');
  assert.ok(PERMISOS_PRODUCTOR_TABLERO.includes('produccion.leer')&&PERMISOS_PRODUCTOR_TABLERO.includes('ordenes.leer'));
});
