// Refrescador del tablero de Producción (P7, opción A, D-A5b): reconstruye la preparación compartida al confirmarse una
// transacción con marca, en vez de dejar que el primer lector la pague dentro de su petición. Corre DENTRO del proceso
// de la API con una conexión propia fuera del cupo del pool de lecturas; sin despliegues ni servicios externos.
//  · Lo arranca quien crea la aplicación con `options.refrescador` (server.js y el arnés de volumen); las pruebas que
//    no lo piden no lo tienen y conservan el comportamiento de «el primer lector produce».
//  · `anunciar` (antes del COMMIT) reserva sincrónicamente la caché del tablero: desde ese instante un lector que no
//    encuentra su clave espera al refresco en curso en vez de producir. `confirmar` programa el refresco; `cancelar`
//    libera la reserva si no hay refresco en curso ni pendiente.
//  · Coalescencia: a lo sumo un refresco en curso y uno pendiente; varios commits seguidos producen un refresco más
//    después del último. Cada refresco abre REPEATABLE READ READ ONLY en su conexión y pasa por el mismo camino que un
//    lector (crearLecturaTablero → preparar), así la entrada nace con la instantánea posterior al COMMIT.
//  · Si un refresco falla, libera la reserva y los lectores producen como siempre; nada depende de él para ser correcto.
import pg from 'pg';
import {vigilarConexiones} from './conexiones.js';
import {crearLecturaTablero} from './dominio/tablero-produccion.js';

const registrarError=(where,e)=>console.error(JSON.stringify({level:'error',where,code:e?.code??null,message:String(e?.message??e).slice(0,300)}));

export function crearRefrescadorTablero(config,{cambios,registrar=registrarError,antesDeRefrescar=null}={}) {
  if(!cambios||typeof cambios.suscribir!=='function')throw new TypeError('El refrescador necesita el emisor de cambios');
  // Conexión propia, vigilada y persistente (sin cierre por inactividad): un corte de red no tumba el proceso y el
  // primer refresco no paga una conexión nueva.
  const pool=vigilarConexiones(new pg.Pool({...config.db,max:1,min:1,idleTimeoutMillis:0,keepAlive:true}));
  const lectura=crearLecturaTablero(config);
  const contadores={reservas:0,confirmadas:0,refrescos:0,agrupados:0,fallidos:0,cancelaciones:0,fronteras:0};
  let enCurso=null,pendiente=false,detenido=true,baja=null,confirmadasSinCubrir=0;
  async function refrescar() {
    const c=await pool.connect();
    // Las confirmaciones anteriores a esta instantánea quedan cubiertas por este refresco; las posteriores, por el siguiente.
    let cubre=0,liberadas=false;
    const liberar=()=>{if(!liberadas){liberadas=true;lectura.liberarReserva(cubre);}};
    try {
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      c.transaccion={huellas:new Map()};
      if(antesDeRefrescar)await antesDeRefrescar();
      cubre=confirmadasSinCubrir;confirmadasSinCubrir=0;
      const {vigente}=await lectura.preparar(c,{alRegistrar:liberar});
      await c.query('COMMIT');
      contadores.refrescos++;
      // Frontera cruzada durante el refresco (hora en punto, día, ventana de 30 días): la entrada nació vencida.
      if(!vigente){contadores.fronteras++;pendiente=true;}
    } catch(e) {
      contadores.fallidos++;registrar('refrescador-tablero',e);
      await c.query('ROLLBACK').catch(()=>{});
    } finally {liberar();delete c.transaccion;c.release();}
  }
  function programar() {
    if(detenido)return;
    if(enCurso){if(!pendiente){pendiente=true;contadores.agrupados++;}return;}
    enCurso=refrescar().finally(()=>{
      enCurso=null;
      if(pendiente&&!detenido){pendiente=false;programar();}
    });
  }
  const suscriptor=Object.freeze({
    anunciar(){if(detenido)return;contadores.reservas++;lectura.reservar();},
    confirmar(){if(detenido)return;contadores.confirmadas++;confirmadasSinCubrir++;programar();},
    cancelar(){if(detenido)return;contadores.cancelaciones++;lectura.liberarReserva(1);},
  });
  return Object.freeze({
    start(){if(!detenido)return;detenido=false;baja=cambios.suscribir(suscriptor);},
    async stop(){detenido=true;baja?.();baja=null;pendiente=false;lectura.liberarReserva(Infinity);if(enCurso)await enCurso;await pool.end();},
    // Solo pruebas y diagnóstico: espera a que no haya refresco en curso ni pendiente.
    async esperar(){while(enCurso){await enCurso;}},
    get activo(){return !detenido;},
    get enCurso(){return enCurso!==null;},
    get contadores(){return {...contadores};},
  });
}
