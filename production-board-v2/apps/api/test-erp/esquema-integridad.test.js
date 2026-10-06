import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner} from './helpers.js';

// Integridad del esquema instalado desde cero (seguimiento de la auditoría de Inventarios, C12.03 y C12.10): toda llave
// foránea está validada y, entre tablas de un laboratorio, incluye laboratory_id en ambos lados, así ningún registro puede
// apuntar a otro laboratorio. Solo lee el catálogo de PostgreSQL.
after(() => owner.end());

// Tablas de autenticación con llave primaria global por diseño. Sus llaves foráneas sí incluyen laboratory_id.
const PK_GLOBAL = {
  role_permissions: 'cada permiso asignado tiene su id global (uuid)',
  sessions: 'el hash del token de sesión es único en todo el sistema',
  user_grants: 'cada concesión tiene su id global (uuid)',
  user_identities: 'una identidad externa (emisor, sujeto) pertenece a un solo usuario de todo el sistema',
};
const filas = async sql => (await owner.query(sql)).rows.map(r => r.x);

test('toda llave foránea está validada', async () => {
  assert.ok((await filas("SELECT 1 AS x FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace")).length > 0);
  assert.deepEqual(await filas(`SELECT conrelid::regclass::text||' · '||conname AS x FROM pg_constraint
    WHERE contype='f' AND connamespace='public'::regnamespace AND NOT convalidated ORDER BY 1`), []);
});

test('entre tablas de un laboratorio, cada llave foránea incluye laboratory_id en ambos lados', async () => {
  assert.deepEqual(await filas(`WITH lab AS (SELECT attrelid,attnum FROM pg_attribute WHERE attname='laboratory_id' AND NOT attisdropped)
    SELECT c.conrelid::regclass::text||' · '||c.conname AS x FROM pg_constraint c
    JOIN lab a ON a.attrelid=c.conrelid JOIN lab b ON b.attrelid=c.confrelid
    WHERE c.contype='f' AND c.connamespace='public'::regnamespace
      AND NOT EXISTS(SELECT 1 FROM unnest(c.conkey,c.confkey) AS k(origen,destino) WHERE k.origen=a.attnum AND k.destino=b.attnum)
    ORDER BY 1`), []);
});

test('toda tabla de un laboratorio pertenece a él por llave foránea y su llave primaria incluye laboratory_id (salvo autenticación)', async () => {
  const lab = `FROM pg_class t JOIN pg_attribute a ON a.attrelid=t.oid AND a.attname='laboratory_id' AND NOT a.attisdropped
    WHERE t.relnamespace='public'::regnamespace AND t.relkind IN ('r','p')`;
  assert.deepEqual(await filas(`SELECT t.relname AS x ${lab}
    AND NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=t.oid AND c.contype='f' AND a.attnum=ANY(c.conkey)) ORDER BY 1`), []);
  assert.deepEqual(await filas(`SELECT t.relname AS x ${lab}
    AND NOT EXISTS(SELECT 1 FROM pg_constraint p WHERE p.conrelid=t.oid AND p.contype='p' AND a.attnum=ANY(p.conkey)) ORDER BY 1`),
  Object.keys(PK_GLOBAL).sort());
});
