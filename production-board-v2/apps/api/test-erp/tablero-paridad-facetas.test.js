import test from 'node:test';
import assert from 'node:assert/strict';
import {owner,config} from './helpers.js';
import {ROLES,PAGOS_Y_COSTOS} from '../src/roles-propuestos.js';
import {calcularTablero,crearLecturaTablero,resumenTablero,coincideUnidad,ordenarUnidades,facetasDe,claveFacetas,PERMISOS_PRODUCTOR_TABLERO} from '../src/dominio/tablero-produccion.js';
import {compactarCorteProduccion} from '../src/dominio/corte-produccion.js';

// Con RLS en health_changes, la caché solo reutiliza si la sesión de la conexión trae el laboratorio (`registro_valido` exige
// laboratorio_sesion()): la API lo fija por conexión; las conexiones de esta prueba también.
owner.on('connect',c=>{c.query("SELECT set_config('innovatech.laboratory_id',$1,false)",[config.labId]).catch(()=>{});});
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
  direccion:authDe(todos), // Dirección = todos los permisos (respuesta 42)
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

// Estas dos pruebas leen el modelo completo del actor (lectura(c,auth)), que solo existe en el hilo principal: corren con el
// hilo del tablero apagado. tablero-hilo.test.js compara, vector por vector, el corte y las páginas del hilo con estos.
test('paridad por vector: resumen, filas y cortes del productor único proyectado frente al canónico en la misma instantánea',async()=>{
  const lectura=crearLecturaTablero({...config,tablero:{hilo:false}});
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

// P7 sprint 2: página a página, las filas servidas desde la versión compacta (posiciones del corte, reloj del corte y
// facetas del actor) son las del canónico en la misma instantánea, para los diez vectores y filtros por defecto y no
// por defecto; y la versión es una por preparación y clave de facetas de fila.
test('paridad página a página: versión compacta derivada con el reloj del corte frente al canónico',async t=>{
  const {filasDePagina}=await import('../src/dominio/version-tablero.js');
  const {expandirCorteProduccion}=await import('../src/dominio/corte-produccion.js');
  const lectura=crearLecturaTablero({...config,tablero:{hilo:false}});
  const cfg={...config};
  const c=await owner.connect();
  try{
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    c.transaccion={huellas:new Map()};
    const versionPorClave=new Map();let paginas=0;
    for(const [nombre,auth] of Object.entries(vectores)){
      const facetas=facetasDe(auth);
      const canonico=await calcularTablero(c,cfg,auth,{detalleEntregadas:true});
      const nuevo=await lectura(c,auth,{version:true});
      const v=nuevo.version;assert.ok(v,`versión ${nombre}`);
      assert.equal(v.total,nuevo.model.units.length,`la versión tiene una fila por fila del modelo (${nombre})`);
      const clave=`${facetas.comercial}/${facetas.ncs}`;
      if(versionPorClave.has(clave))assert.equal(versionPorClave.get(clave),v,`una versión por clave de facetas de fila (${nombre})`);
      else versionPorClave.set(clave,v);
      const indice=new Map(nuevo.model.units.map((u,i)=>[u,i])),reloj=new Date(nuevo.parametros.now).getTime();
      const casos=[filtros({}),filtros({entregadas:true}),filtros({vista:'inspeccion'}),filtros({vista:'riesgo',prioridad:'alta'}),filtros({q:'UP-'})];
      for(const f of casos){
        const items=ordenarUnidades(nuevo.model.units.filter(u=>coincideUnidad(u,f,nuevo.hoy,nuevo.motor,config.laboratoryTimezone)),nuevo.motor,nuevo.model.stations,f.vista);
        const posiciones=items.map(u=>indice.get(u));
        assert.ok(posiciones.every(Number.isInteger),`posiciones ${nombre}`);
        const k=corte(canonico,f),esperado=expandirCorteProduccion({...k.summary,items:k.items}).items;
        assert.equal(posiciones.length,esperado.length,`total ${nombre} ${JSON.stringify(f)}`);
        for(let i=0;i<posiciones.length;i+=50,paginas++)
          assert.deepEqual(wire(filasDePagina(v,posiciones.slice(i,i+50),reloj,facetas.economia)),esperado.slice(i,i+50),
            `página ${i/50+1} ${nombre} ${JSON.stringify(f)}`);
      }
    }
    assert.ok(paginas>=Object.keys(vectores).length,'al menos una página por vector (algunos filtros pueden quedar vacíos)');
    t.diagnostic(`páginas comparadas: ${paginas}`);
    await c.query('ROLLBACK');
  }finally{delete c.transaccion;c.release();}
});
