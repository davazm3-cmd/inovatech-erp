// Conexiones a PostgreSQL que se cortan (reinicio o conmutación de la base, corte de red, límite de inactividad del
// proveedor). En node-postgres, un evento 'error' sin oyente termina el proceso de Node: el pool lo emite cuando muere una
// conexión inactiva, y el cliente cuando muere mientras una petición lo tiene en uso. Aquí se escuchan los dos: el pool ya
// descarta la conexión muerta (también al liberarla, porque deja de ser consultable) y la petición en curso recibe el
// error, responde 503 y su clave de operación se puede reintentar, porque su transacción no se confirmó.
export function vigilarConexiones(pool, registrar = registrarError) {
  const enUso = new WeakSet();
  pool.on('acquire', c => enUso.add(c));
  pool.on('release', (_e, c) => enUso.delete(c));
  // La conexión inactiva la registra el oyente del pool; aquí solo la que estaba en uso, para no duplicar la línea.
  pool.on('connect', c => c.on('error', e => {if (enUso.has(c)) registrar('pg-cliente-en-uso', e);}));
  pool.on('error', e => registrar('pg-pool', e));
  return pool;
}

function registrarError(where, e) {
  console.error(JSON.stringify({level: 'error', where, code: e?.code ?? null, message: String(e?.message ?? e).slice(0, 300)}));
}
