// Migración 189: los roles que administran la configuración reciben `catalogo.gestionar`; los demás no cambian.
// Se reproduce un laboratorio instalado antes de la 105 (rol sin el permiso) dentro de una transacción que se revierte.
import test,{after} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {readFile} from 'node:fs/promises';
import {owner} from './helpers.js';
after(async()=>{await owner.end();});
// También corre sobre la instalación real (--instalar), cuyo laboratorio no es el de ejemplo: se toma de la base.
const laboratorio=async c=>{const r=(await c.query('SELECT id FROM laboratory_context')).rows;assert.equal(r.length,1);return r[0].id;};
const sql=await readFile(new URL('../migrations/189_catalogo_captura_administracion.sql',import.meta.url),'utf8');

test('189: «Administración» sin catalogo.gestionar lo recibe; un rol sin configuracion.gestionar no; repetirla no duplica', async () => {
  const c=await owner.connect();
  try{
    await c.query('BEGIN');
    const admin=randomUUID(),otro=randomUUID(),lab=await laboratorio(c);
    await c.query("INSERT INTO roles(laboratory_id,id,label)VALUES($1,$2,'Administración antigua · SINTÉTICO'),($1,$3,'Consulta · SINTÉTICO')",[lab,admin,otro]);
    await c.query(`INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id)VALUES
      (gen_random_uuid(),$1,$2,'configuracion.gestionar','laboratorio',NULL),(gen_random_uuid(),$1,$3,'configuracion.leer','laboratorio',NULL)`,[lab,admin,otro]);
    const tiene=async role=>Number((await c.query("SELECT count(*) FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2 AND permission='catalogo.gestionar' AND scope='laboratorio'",[lab,role])).rows[0].count);
    assert.equal(await tiene(admin),0);
    await c.query(sql);
    assert.equal(await tiene(admin),1);
    assert.equal(await tiene(otro),0);
    await c.query(sql);
    assert.equal(await tiene(admin),1,'la migración es idempotente');
  }finally{await c.query('ROLLBACK');c.release();}
});

test('instalación y semilla: todo rol con configuracion.gestionar tiene catalogo.gestionar', async () => {
  const faltan=(await owner.query(`SELECT r.label FROM role_permissions rp JOIN roles r ON (r.laboratory_id,r.id)=(rp.laboratory_id,rp.role_id)
    WHERE rp.laboratory_id=$1 AND rp.permission='configuracion.gestionar' AND rp.scope='laboratorio'
      AND NOT EXISTS(SELECT 1 FROM role_permissions x WHERE (x.laboratory_id,x.role_id)=(rp.laboratory_id,rp.role_id) AND x.permission='catalogo.gestionar')`,[await laboratorio(owner)])).rows;
  assert.deepEqual(faltan,[]);
  assert.ok(Number((await owner.query("SELECT count(*) FROM role_permissions WHERE permission='catalogo.gestionar'")).rows[0].count)>0,'algún rol administra el catálogo');
});
