// Refrescador de lecturas (P7, opción A, sprint 4a; extensión de D-A5b al resto de módulos de la puerta). Tras un COMMIT
// con marca, produce con la instantánea posterior las claves que los lectores pidieron hace poco (las «recientes» de cada
// caché refrescable: auditoría de inventario de Salud, consumo por UP, diferencias), en vez de dejar que el primer lector
// de cada módulo pague su cálculo dentro de su petición mientras los demás módulos hacen lo mismo.
//  · Mismo contrato que el refrescador del tablero: `anunciar` (antes del COMMIT) reserva sincrónicamente todas las cachés
//    refrescables; `confirmar` programa el refresco; `cancelar` libera. Un lector que no encuentra su clave mientras hay
//    reserva espera (acotado a 10 s) y vuelve a resolver una vez. Coalescencia: uno en curso y uno pendiente.
//  · Una conexión propia, vigilada, fuera del cupo de lecturas. Recorre las cachés en serie para no sumar a la base más
//    de un cálculo pesado a la vez; cada caché libera su reserva al terminar su recorrido.
//  · Solo refresca claves usadas en los últimos diez minutos: un módulo que nadie mira no cuesta nada.
//  · Se apaga con el mismo interruptor que el refrescador del tablero (options.refrescador); si falla, los lectores
//    producen como siempre.
//  · Fronteras temporales (puerta diurna, 2026-10-15; extensión de D-A5c): cada caché avisa el vencimiento de sus claves
//    recientes; al llegar el menor, el refrescador reconstruye solo las cachés vencidas, como si hubiera una marca. Sin
//    esto, el primer lector después de la frontera calculaba dentro de su petición. Desde el 2026-12-15 la lista de
//    consumo solo vence a medianoche: su ventana de N días es de días completos.
import pg from 'pg';
import {vigilarConexiones,dbConLaboratorio} from './conexiones.js';

const registrarError=(where,e)=>console.error(JSON.stringify({level:'error',where,code:e?.code??null,message:String(e?.message??e).slice(0,300)}));

export function crearRefrescadorLecturas(config,{cambios,lecturas,calentadores=[],registrar=registrarError}={}) {
  if(!cambios||typeof cambios.suscribir!=='function')throw new TypeError('El refrescador necesita el emisor de cambios');
  if(!Array.isArray(lecturas))throw new TypeError('El refrescador necesita el registro de lecturas refrescables');
  const pool=vigilarConexiones(new pg.Pool({...dbConLaboratorio(config.db,config.labId),max:1,min:0,idleTimeoutMillis:60_000,keepAlive:true}));
  const contadores={reservas:0,confirmadas:0,refrescos:0,claves:0,agrupados:0,fallidos:0,cancelaciones:0,ms_ultimo:0,
    fronteras:0,fronteras_programadas:0};
  let enCurso=null,pendiente=false,detenido=true,baja=null,confirmadasSinCubrir=0,completo=false;
  let temporizadorFrontera=null,fronteraDisparada=null,repeticiones=0;
  const FRONTERA_MAX_MS=3_600_000;
  const vencida=lectura=>(lectura.proximoVencimiento?.()??Infinity)<=Date.now();
  function programarFrontera() {
    if(temporizadorFrontera){clearTimeout(temporizadorFrontera);temporizadorFrontera=null;}
    if(detenido)return;
    let vence=Infinity;
    for(const lectura of lecturas){const v=lectura.proximoVencimiento?.()??Infinity;if(v<vence)vence=v;}
    if(!Number.isFinite(vence))return;
    // La misma frontera ya disparó y la entrada siguió vigente (reloj de la base por detrás del de Node): reintento corto.
    const repetida=fronteraDisparada!==null&&vence<=fronteraDisparada;
    // Si la frontera no avanza tras varios reintentos (p. ej. el refresco falla), se deja a los lectores, como sin refrescador.
    repeticiones=repetida?repeticiones+1:0;if(repeticiones>10)return;
    const espera=Math.min(FRONTERA_MAX_MS,Math.max(repetida?500:1,vence-Date.now()+1));
    temporizadorFrontera=setTimeout(()=>{
      temporizadorFrontera=null;if(detenido)return;
      fronteraDisparada=vence;contadores.fronteras_programadas++;programar();
    },espera);
    temporizadorFrontera.unref?.();
  }
  async function refrescarUna(lectura,cubre) {
    let liberada=false;
    const liberar=()=>{if(!liberada){liberada=true;lectura.liberarReserva(cubre);}};
    if(!lectura.recientes){liberar();return;}
    const c=await pool.connect();
    try {
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      c.transaccion={huellas:new Map()};
      contadores.claves+=await lectura.refrescar(c);
      await c.query('COMMIT');
    } catch(e) {
      contadores.fallidos++;registrar(`refrescador-lecturas:${lectura.nombre}`,e);
      await c.query('ROLLBACK').catch(()=>{});
    } finally {liberar();delete c.transaccion;c.release();}
  }
  async function refrescar() {
    const t0=performance.now(),cubre=confirmadasSinCubrir;confirmadasSinCubrir=0;
    // Sin commits por cubrir ni arranque, el refresco es de frontera: solo las cachés con una clave reciente vencida.
    const arranque=completo,soloFrontera=cubre===0&&!completo;completo=false;
    // Primero se liberan las cachés sin claves recientes (sus lectores no esperan detrás de los cálculos de las demás).
    const conRecientes=[];
    for(const lectura of lecturas){
      // Una caché con frescura acotada no se rehace por un COMMIT: solo al arrancar y cuando vence su objetivo (P7 frescura).
      // Las de lista sí (LIS-30): su foto sigue al último COMMIT y el lector no espera el recálculo.
      if(detenido||!lectura.recientes||((soloFrontera||(lectura.frescuraMs&&!lectura.deLista&&!arranque))&&!vencida(lectura)))lectura.liberarReserva(cubre);else conRecientes.push(lectura);
    }
    if(soloFrontera&&conRecientes.length)contadores.fronteras++;
    for(const lectura of conRecientes){
      if(detenido){lectura.liberarReserva(cubre);continue;}
      await refrescarUna(lectura,cubre);
    }
    contadores.refrescos++;contadores.ms_ultimo=Math.round(performance.now()-t0);
  }
  function programar() {
    if(detenido)return;
    if(enCurso){if(!pendiente){pendiente=true;contadores.agrupados++;}return;}
    enCurso=refrescar().catch(e=>{contadores.fallidos++;registrar('refrescador-lecturas',e);}).finally(()=>{
      enCurso=null;
      if(pendiente&&!detenido){pendiente=false;programar();}
      else programarFrontera();
    });
  }
  const suscriptor=Object.freeze({
    anunciar(){if(detenido)return;contadores.reservas++;for(const l of lecturas)l.reservar();},
    confirmar(){if(detenido)return;contadores.confirmadas++;confirmadasSinCubrir++;programar();},
    cancelar(){if(detenido)return;contadores.cancelaciones++;for(const l of lecturas)l.liberarReserva(1);},
  });
  return Object.freeze({
    start(){if(!detenido)return;detenido=false;baja=cambios.suscribir(suscriptor);
      // Un lector que produce una entrada con vencimiento lo avisa aquí; con un refresco en curso, se reprograma al acabar.
      lecturas.avisarVigencia=()=>{if(!enCurso)programarFrontera();};},
    async stop(){detenido=true;baja?.();baja=null;pendiente=false;delete lecturas.avisarVigencia;
      if(temporizadorFrontera){clearTimeout(temporizadorFrontera);temporizadorFrontera=null;}
      for(const l of lecturas)l.liberarReserva(Infinity);if(enCurso)await enCurso;await pool.end();},
    // Arranque (sprint 3 de P7): produce las semillas registradas (p. ej. la auditoría de inventario) antes de aceptar
    // peticiones.
    async calentar(){
      if(detenido)return;
      // Semillas (refresco ordinario) y calentadores de los módulos (cortes con filtros por defecto) en paralelo, cada
      // calentador en su transacción de una conexión temporal que se cierra al terminar: el arranque no suma sus tiempos.
      const temporal=vigilarConexiones(new pg.Pool({...dbConLaboratorio(config.db,config.labId),max:Math.max(1,calentadores.length),min:0}));
      const uno=async calentador=>{
        const c=await temporal.connect();
        try {
          await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');c.transaccion={huellas:new Map()};
          await calentador(c);await c.query('COMMIT');contadores.calentados=(contadores.calentados??0)+1;
        } catch(e) {contadores.fallidos++;registrar('refrescador-lecturas:calentador',e);await c.query('ROLLBACK').catch(()=>{});}
        finally {delete c.transaccion;c.release();}
      };
      try {
        completo=true;programar();
        await Promise.all([(async()=>{while(enCurso){await enCurso;}})(),...calentadores.map(uno)]);
      } finally {await temporal.end();}
    },
    async esperar(){while(enCurso){await enCurso;}},
    get activo(){return !detenido;},
    get contadores(){return {...contadores};},
  });
}
