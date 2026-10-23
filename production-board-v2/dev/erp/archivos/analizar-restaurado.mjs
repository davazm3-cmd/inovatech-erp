// Estadísticas de planner sólo del destino nuevo del ensayo; no certifica proyecciones.
import assert from 'node:assert/strict';

export async function analizarRestaurado(client,config,{informar=event=>console.log(JSON.stringify(event))}={}) {
  assert.equal(config.environment,'desarrollo');
  assert.match(config.db.database,/^innovatech_erp_local_test_rec_[a-f0-9]{12}$/);
  const identity=(await client.query(`SELECT current_user AS owner,current_database() AS database,
    shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()`)).rows[0];
  assert.deepEqual(identity,{owner:'innovatech_owner',database:config.db.database,marker:'entorno-prueba'});
  const previousTimeout=(await client.query('SHOW statement_timeout')).rows[0].statement_timeout;
  const started=performance.now();
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL statement_timeout='120s'");
    await client.query('ANALYZE');
    await client.query('COMMIT');
  } catch(error) {
    // El error original explica la recuperación fallida; no lo sustituye un cierre fallido.
    try {await client.query('ROLLBACK');}catch(rollbackError){error.rollback_error=rollbackError.code??rollbackError.message;}
    throw error;
  }
  const runtimeTimeout=(await client.query('SHOW statement_timeout')).rows[0].statement_timeout;
  assert.equal(runtimeTimeout,previousTimeout,'ANALYZE no puede alterar el plazo de las lecturas');
  const result={stage:'restored_statistics',elapsed_ms:Math.round(performance.now()-started),administrative_limit_ms:120000,runtime_timeout:runtimeTimeout};
  informar(result);
  return result;
}
