import test from 'node:test';
import assert from 'node:assert/strict';
import {owner,config} from './helpers.js';
import {ROLES,PAGOS_Y_COSTOS} from '../src/roles-propuestos.js';
import {calcularTablero,crearLecturaTablero,resumenTablero,coincideUnidad,ordenarUnidades,facetasDe,claveFacetas,PERMISOS_PRODUCTOR_TABLERO} from '../src/dominio/tablero-produccion.js';
import {compactarCorteProduccion} from '../src/dominio/corte-produccion.js';

// P7 opción A, sprint 1: la preparación única + proyección por actor debe dar, para cada vector de visibilidad, EXACTAMENTE
// lo que el canónico (lectura con la autorización real y fuentes acotadas por ella, sin caché) daba en la misma instantánea.
const wire=x=>JSON.parse(JSON.stringify(x));
const todos=[...new Set([...Object.values(ROLES).flatMap(r=>r.permisos??[]),...PAGOS_Y_COSTOS,...PERMISOS_PRODUCTOR_TABLERO])];
const authDe=permisos=>({grants:permisos.map(permission=>({permission,scope:'laboratorio'}))});
const vectores={
  admin:authDe(todos),
  coordinacion:authDe(ROLES.coordinacion.permisos),
  tecnico:authDe(ROLES.tecnico.permisos),
  calidad:authDe(ROLES.calidad.permisos),
  finanzas:authDe(ROLES.finanzas.permisos),
  direccion:authDe(ROLES.direccion.permisos),
  recepcion:authDe(ROLES.recepcion.permisos),
  logistica:authDe(ROLES.logistica.permisos),
  economia_sin_comercial:authDe(['produccion.leer','ordenes.economia']),
  costos_sin_economia:authDe(['produccion.leer','configuracion.leer']),
};
const filtros=q=>({q:'',categoria:'all',prioridad:'all',sla:'all',solo_incorporadas:false,entregadas:false,solo_prioritarias:false,solo_hoy:false,vista:'tablero',inspeccion:'pendiente',...q});
const corte=(data,f)=>{
  const items=ordenarUnidades(data.model.units.filter(u=>coincideUnidad(u,f,data.hoy,data.motor,config.laboratoryTimezone)),data.motor,data.model.stations,f.vista);
  return wire(compactarCorteProduccion(items,resumenTablero(data),{proyectarOrden:true}));
};

test('paridad por vector: resumen, filas y cortes del productor único proyectado frente al canónico en la misma instantánea',async()=>{
  const lectura=crearLecturaTablero({...config});
  const cfg={...config};
  const c=await owner.connect();
  try{
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    c.transaccion={huellas:new Map()};
    const combinaciones=new Set();
    let nombreCliente=null,paciente=null;
    for(const [nombre,auth] of Object.entries(vectores)){
      const facetas=facetasDe(auth);combinaciones.add(claveFacetas(facetas));
      // Canónico con detalle de entregadas (el productor único lee siempre con detalle; el corte filtra por `entregadas`).
      const canonico=await calcularTablero(c,cfg,auth,{detalleEntregadas:true});
      const nuevo=await lectura(c,auth);
      assert.deepEqual(wire(resumenTablero(nuevo)),wire(resumenTablero(canonico)),`resumen ${nombre}`);
      assert.deepEqual(wire(nuevo.model.units),wire(canonico.model.units),`filas ${nombre}`);
      assert.equal(nuevo.economyVisible,canonico.economyVisible,`economyVisible ${nombre}`);
      assert.equal(nuevo.costsVisible,canonico.costsVisible,`costsVisible ${nombre}`);
      assert.equal(nuevo.hayOrdenes,canonico.hayOrdenes,`hayOrdenes ${nombre}`);
      assert.deepEqual(wire(nuevo.estructura.settings),wire(canonico.estructura.settings),`estructura.settings ${nombre}`);
      if(!facetas.economia)assert.ok(nuevo.model.units.every(u=>u.monto==null),`sin economía ninguna fila lleva monto (${nombre})`);
      if(!facetas.comercial)assert.ok(nuevo.model.units.every(u=>!u.order||u.order.customerName==null),`sin comercial no hay datos de la orden (${nombre})`);
      if(nombre==='admin'){
        const conOrden=nuevo.model.units.find(u=>u.order?.customerName);nombreCliente=conOrden?.order.customerName??null;
        paciente=nuevo.model.units.find(u=>u.paciente)?.paciente??null;
      }
      const casos=[filtros({}),filtros({entregadas:true}),filtros({vista:'riesgo'}),filtros({vista:'inspeccion'}),
        ...(nombreCliente?[filtros({q:nombreCliente})]:[]),...(paciente?[filtros({q:paciente})]:[])];
      for(const f of casos)assert.deepEqual(corte(nuevo,f),corte(canonico,f),`corte ${nombre} ${JSON.stringify(f)}`);
      if(nombreCliente&&!facetas.comercial)assert.equal(corte(nuevo,filtros({q:nombreCliente})).summary?.total??corte(nuevo,filtros({q:nombreCliente})).items.length,0,`la búsqueda por cliente no alcanza sin comercial (${nombre})`);
    }
    assert.ok(combinaciones.size>=5,'los vectores cubren al menos cinco combinaciones de facetas');
    // La preparación compartida no se mutó al proyectar: el administrador sigue coincidiendo con su canónico al final.
    const canonico=await calcularTablero(c,cfg,vectores.admin,{detalleEntregadas:true}),nuevo=await lectura(c,vectores.admin);
    assert.deepEqual(wire(nuevo.model.units),wire(canonico.model.units));
    await c.query('ROLLBACK');
  }finally{delete c.transaccion;c.release();}
});

test('el resumen memorizado se comparte por vector y segundo y distingue vectores en la misma generación',async()=>{
  const lectura=crearLecturaTablero({...config});
  const c=await owner.connect();
  try{
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');c.transaccion={huellas:new Map()};
    const a1=await lectura.resumen(c,vectores.admin),a2=await lectura.resumen(c,vectores.admin);
    assert.equal(a1,a2,'mismo vector y misma instantánea (mismo segundo): misma referencia congelada');
    assert.ok(Object.isFrozen(a1));
    const t=await lectura.resumen(c,vectores.tecnico);
    assert.notEqual(a1,t);
    assert.equal(t.costsVisible,false);assert.equal(a1.costsVisible,true);
    assert.equal(t.parametros.forecastEstado,'sin_permiso');
    assert.deepEqual(wire(t),wire(resumenTablero(await calcularTablero(c,{...config},vectores.tecnico,{detalleEntregadas:true}))));
    await c.query('ROLLBACK');
  }finally{delete c.transaccion;c.release();}
});
