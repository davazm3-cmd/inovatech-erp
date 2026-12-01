import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {owner, config, nuevaApp, cliente, sesion} from './helpers.js';
import {dbConLaboratorio} from '../src/conexiones.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';

// RLS etapa 1 (DV-1130-04 y DV-1201-05, migración 242): toda conexión del rol runtime que abre la API lleva fijado el
// laboratorio de la instalación en `innovatech.laboratory_id` (conexiones.js, dbConLaboratorio, en el paquete de arranque), y public.laboratorio_sesion()
// lo devuelve o falla cerrado (NULL). Aquí no se enciende RLS en ninguna tabla.
// Se recogen los pools que crea createApp (principal, auxiliar de Salud, refrescadores) y se comprueba la variable en cada uno.
const VAR = "SELECT current_setting('innovatech.laboratory_id',true) AS valor, public.laboratorio_sesion()::text AS funcion";
const PoolOriginal = pg.Pool;
const pools = [];
let app, http;

before(async () => {
  await exigirBaseDePrueba(owner, config.db.database);
  pg.Pool = class extends PoolOriginal {constructor(...a) {super(...a); pools.push(this);}};
  try {app = await nuevaApp({refrescador: true, planificador: {iniciar: false}});} finally {pg.Pool = PoolOriginal;}
  await app.ready();
  http = cliente(app);
});
after(async () => {await app?.close(); await owner.end();});

test('cada pool de la API fija el laboratorio en sus conexiones, también el del planificador', async () => {
  const sistema = await sesion('admin');
  assert.equal((await http.get(sistema, '/api/v1/inteligencia/salud')).status, 200);
  // El planificador corre sobre el pool principal de la API (createPlanificador(pool, …)): su intento toma una de sus conexiones.
  assert.equal((await app.planificador.tick({ahora: '2026-10-08T15:05:00Z'})).estado, 'apagado');
  const vivos = pools.filter(p => !p.ending && !p.ended);
  // principal + auxiliar de Salud + refrescador del tablero + refrescador de lecturas (el temporal del calentamiento no existe aquí).
  assert.ok(vivos.length >= 4, `pools de la API: ${vivos.length}`);
  for (const p of vivos) {
    const r = (await p.query(VAR)).rows[0];
    assert.equal(r.valor, config.labId);
    assert.equal(r.funcion, config.labId);
  }
  // Todas las conexiones del pool principal, no solo la primera.
  const principal = vivos.find(p => p.options.max === config.db.max);
  const tomadas = await Promise.all(Array.from({length: 4}, () => principal.connect()));
  try {for (const c of tomadas) assert.equal((await c.query(VAR)).rows[0].valor, config.labId);} finally {tomadas.forEach(c => c.release());}
});

test('laboratorio_sesion falla cerrado: sin variable, vacía o inválida devuelve NULL, nunca «todos»', async () => {
  const sin = new PoolOriginal({...config.db, max: 1});   // conexión del rol runtime sin pasar por la API: no trae variable
  try {
    assert.deepEqual((await sin.query(VAR)).rows[0], {valor: null, funcion: null});
    for (const v of ['', '   ', 'todos', '*', 'no-es-uuid', `${config.labId}' OR 1=1`, `${config.labId}x`, `${config.labId}\n`, `${config.labId} `]) {
      await sin.query("SELECT set_config('innovatech.laboratory_id',$1,false)", [v]);
      assert.equal((await sin.query('SELECT public.laboratorio_sesion() AS f')).rows[0].f, null, `valor ${JSON.stringify(v)}`);
    }
    await sin.query("SELECT set_config('innovatech.laboratory_id',$1,false)", [config.labId.toUpperCase()]);
    assert.equal((await sin.query('SELECT public.laboratorio_sesion()::text AS f')).rows[0].f, config.labId);
    // NULL no iguala a ninguna fila: una política `laboratory_id = laboratorio_sesion()` no deja pasar nada.
    await sin.query("SELECT set_config('innovatech.laboratory_id','',false)");
    assert.equal((await sin.query('SELECT count(*)::int AS n FROM users WHERE laboratory_id=public.laboratorio_sesion()')).rows[0].n, 0);
  } finally {await sin.end();}
});

test('dbConLaboratorio solo acepta un UUID y lo pone en las opciones de arranque de la conexión', () => {
  for (const v of [undefined, null, '', 'no-es-uuid', 'todos', `${config.labId}\n`, `${config.labId}' OR 1=1`, 42, `${config.labId} -c role=postgres`]) {
    assert.throws(() => dbConLaboratorio(config.db, v), TypeError, `valor ${JSON.stringify(v)}`);
  }
  const db = dbConLaboratorio({...config.db, options: '-c jit=off'}, config.labId);
  assert.equal(db.options, `-c jit=off -c innovatech.laboratory_id=${config.labId}`);
  assert.equal(dbConLaboratorio({host: 'x'}, config.labId).options, `-c innovatech.laboratory_id=${config.labId}`);
});
