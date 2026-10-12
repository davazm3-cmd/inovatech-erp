// Fixture explícita de 400 días en una base recién creada/copiada por el arnés.
// No se cambia ninguna orden existente: la única modificación es la fecha de esta alta sintética nueva.
import {entornoRecuperacion} from './base-prueba.mjs';
import {nuevaApp,cliente,sesion,capturarOrden,owner as fixtureOwner} from '../../../apps/api/test-erp/helpers.js';

const {config,owner}=await entornoRecuperacion();let app;
try {
  app=await nuevaApp();
  const order=await capturarOrden(cliente(app),await sesion('recepcion'),{patient:'Recuperación · pendiente de 400 días · SINTÉTICO'});
  const lab=(await owner.query('SELECT id FROM laboratory_context')).rows[0].id;
  await owner.query('BEGIN');
  try {
    await owner.query('SET LOCAL session_replication_role=replica');
    await owner.query("UPDATE orders SET submitted_at=transaction_timestamp()-interval '400 days' WHERE laboratory_id=$1 AND id=$2",[lab,order.orderId]);
    await owner.query('COMMIT');
  } catch(e) {await owner.query('ROLLBACK');throw e;}
  console.log(JSON.stringify({fixture:'pending_400_days',database:config.db.database,order_id:order.orderId}));
} finally {await app?.close();await fixtureOwner.end();await owner.end();}
