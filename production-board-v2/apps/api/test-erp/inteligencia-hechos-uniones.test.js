import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente} from './helpers.js';

// Los hechos de «OT con consumo pendiente» y «entregas a tiempo» leen orders.capture_schema y work_admin.committed_due_date:
// la consulta debe unir ambas tablas (antes fallaba con «missing FROM-clause entry» y respondía 500).
let app, http, admin;
before(async () => {app = await nuevaApp(); http = cliente(app); admin = await sesion('admin');});
after(async () => {await app.close(); await owner.end();});

for (const kpi of ['inventario.ot_consumo_pendiente', 'logistica.entregas_a_tiempo']) {
  test(`hechos de ${kpi} responden 200 con filas y columnas`, async () => {
    const r = await http.get(admin, `/api/v1/inteligencia/hechos?kpi=${kpi}&periodo=30d`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(Array.isArray(r.body.filas), 'filas');
    assert.ok(Array.isArray(r.body.columnas) && r.body.columnas.length > 0, 'columnas');
  });
}
