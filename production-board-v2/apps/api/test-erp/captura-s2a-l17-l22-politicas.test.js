import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, nuevaApp, cliente, sesion} from './helpers.js';

let app, http, gestionarConfiguracion, gestionarDentistas, customerId;
const lab = config.labId;
const row = async (sql, args) => (await owner.query(sql, args)).rows[0];

before(async () => {
  customerId = (await row("SELECT id FROM customers WHERE laboratory_id=$1 AND kind='clinic' AND active ORDER BY id LIMIT 1", [lab])).id;
  for (const [name, permission] of [['Configuración SINTÉTICA', 'configuracion.gestionar'], ['Dentistas SINTÉTICO', 'dentistas.gestionar']]) {
    const user = randomUUID();
    await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab,user,name]);
    await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES($1,$2,$3,$4,'laboratorio')", [randomUUID(),lab,user,permission]);
    if (permission === 'configuracion.gestionar') gestionarConfiguracion = await sesion(user);
    else gestionarDentistas = await sesion(user);
  }
  app = await nuevaApp({dispatcher:false}); http = cliente(app);
});
after(async () => { await app?.close(); await owner.end(); });

test('L18: solo configuración gestiona la política con motivo, versión y rechazo sin escritura', async () => {
  const path = `/api/v1/captura/clientes/${customerId}/politicas`;
  const original = await row('SELECT revision::text,who_creates_orders,clinic_approves_orders,visibility,budget_visibility,budget_user_id FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2', [lab,customerId]);
  const body = {who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:original.revision,reason:'Política L18 SINTÉTICA'};
  const denied = await http.post(gestionarDentistas,path,body);
  assert.equal(denied.status,403,JSON.stringify(denied.body));
  assert.equal(denied.body.code,'NO_AUTORIZADO');
  assert.equal((await row('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[lab,customerId])).revision,original.revision);
  const saved = await http.post(gestionarConfiguracion,path,body);
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  assert.equal(saved.body.revision,String(Number(original.revision)+1));
  const audit = await row("SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='politicas_captura_guardadas' ORDER BY occurred_at DESC LIMIT 1",[lab,customerId]);
  assert.equal(audit.actor_id,gestionarConfiguracion.user);
  assert.equal(audit.data.reason,body.reason);
  assert.equal(audit.data.revision,saved.body.revision);
});
