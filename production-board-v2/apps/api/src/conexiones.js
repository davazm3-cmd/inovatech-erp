// Conexiones a PostgreSQL que se cortan (reinicio o conmutación de la base, corte de red, límite de inactividad del
// proveedor). En node-postgres, un evento 'error' sin oyente termina el proceso de Node: el pool lo emite cuando muere una
// conexión inactiva, y el cliente cuando muere mientras una petición lo tiene en uso. Aquí se escuchan los dos: el pool ya
// descarta la conexión muerta (también al liberarla, porque deja de ser consultable) y la petición en curso recibe el
// error, responde 503 y su clave de operación se puede reintentar, porque su transacción no se confirmó.
import {LIMITE_TRANSACCION} from './config.js';
export function vigilarConexiones(pool, registrar = registrarError) {
  const enUso = new WeakSet();
  pool.on('acquire', c => enUso.add(c));
  pool.on('release', (_e, c) => enUso.delete(c));
  // La conexión inactiva la registra el oyente del pool; aquí solo la que estaba en uso, para no duplicar la línea.
  pool.on('connect', c => {
    c.on('error', e => {if (enUso.has(c)) registrar('pg-cliente-en-uso', e);});
    // Tope total por transacción (config.js, LIMITE_TRANSACCION). Va antes que cualquier otra sentencia de la conexión
    // (el cliente las encola en orden) y solo en PostgreSQL 17 o más: en uno anterior el parámetro no existe y pedirlo al
    // conectar tumbaría todas las conexiones.
    c.query(`SELECT set_config('transaction_timeout',$1,false) WHERE current_setting('server_version_num')::int>=170000`,
      [LIMITE_TRANSACCION]).catch(e => registrar('pg-limite-transaccion', e));
  });
  pool.on('error', e => registrar('pg-pool', e));
  return pool;
}

// RLS (DV-1130-04 y DV-1201-05, etapa 1): cada conexión del rol runtime lleva fijado el laboratorio de la instalación en la
// variable de sesión `innovatech.laboratory_id`, que lee public.laboratorio_sesion() (migración 242) y usarán las políticas
// de la etapa 2. El valor es config.labId, resuelto y validado en el servidor por resolverLaboratorio (laboratorio.js) a
// partir de laboratory_context: nunca viene del navegador. Se fija en el evento `connect` con set_config(...,false) (vale
// para toda la sesión), así que ninguna consulta lo repite. Si el id no es un UUID se lanza el error al crear el pool
// (falla cerrado). Si la sentencia fallara, la conexión queda sin variable y la función devuelve NULL: no ve filas.
const UUID_LAB = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function fijarLaboratorio(pool, labId, registrar = registrarError) {
  if (typeof labId !== 'string' || !UUID_LAB.test(labId)) throw new TypeError('fijarLaboratorio: laboratorio no resuelto en el servidor');
  pool.on('connect', c => {
    // Va en la cola del cliente antes de cualquier consulta del pool: no hay una consulta de negocio sin la variable.
    c.query("SELECT set_config('innovatech.laboratory_id',$1,false)", [labId]).catch(e => registrar('pg-laboratorio-sesion', e));
  });
  return pool;
}

// Conexiones calientes (ajuste técnico de §13.17, sin cambiar pool.max ni connectionTimeoutMillis): una conexión nueva de
// PostgreSQL carga en frío sus cachés de catálogo y los planes de las funciones SQL (PostgreSQL 18 los guarda por conexión), y
// eso encarece las primeras lecturas pesadas que pasan por ella (unos 130 ms en las listas del tablero). Al arrancar, el
// proceso que lo pide (server.js y la prueba de volumen) abre las `max` conexiones del pool a la vez y ejecuta en cada una,
// dentro de una transacción de solo lectura, las lecturas que registraron los módulos (app.calentarConexion). El pool se
// crea con `min` = `max`, así que no las cierra por inactividad. Es de mejor esfuerzo: si algo falla se registra y la API
// arranca igual; nunca deja una conexión tomada.
export async function calentarConexiones(pool, tareas, registrar = registrarError) {
  const tomas = await Promise.allSettled(Array.from({length: pool.options.max}, () => pool.connect()));
  const clientes = tomas.filter(t => t.status === 'fulfilled').map(t => t.value);
  for (const t of tomas) if (t.status === 'rejected') registrar('pg-calentar', t.reason);
  // Devuelve cuántas conexiones quedaron calientes (las que fallaron no cuentan): el registro y la prueba lo comparan con `max`.
  const calientes = await Promise.all(clientes.map(async c => {
    let error = null;
    try {
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      // Las tareas son comprobaciones ligeras. Una base lenta no consume el plazo completo del hook de Fastify.
      await c.query("SET LOCAL statement_timeout='1s'");
      for (const tarea of tareas) await tarea(c);
      await c.query('COMMIT');
    } catch (e) {
      error = e;
      registrar('pg-calentar', e);
      await c.query('ROLLBACK').catch(() => {});
    } finally {
      // Una conexión que falló al calentarse se descarta (release con error) y el pool abre otra cuando haga falta.
      c.release(error ?? undefined);
    }
    return error === null;
  }));
  return calientes.filter(Boolean).length;
}

function registrarError(where, e) {
  console.error(JSON.stringify({level: 'error', where, code: e?.code ?? null, message: String(e?.message ?? e).slice(0, 300)}));
}
