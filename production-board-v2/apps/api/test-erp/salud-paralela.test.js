import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,sesion} from './helpers.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';
import {authFor} from '../src/security.js';
import {contexto} from '../src/dominio/inteligencia.js';
import {calcularSaludParalela} from '../src/dominio/salud-paralela.js';
import {saludDato} from '../src/dominio/inteligencia.js';
import {poolRuntime} from '../src/conexiones.js';
const principal=poolRuntime(config, {max:1}),auxiliar=poolRuntime(config, {max:1});let admin;
before(async()=>{await exigirBaseDePrueba(owner,config.db.database);admin=await sesion('admin');});
after(async()=>{await principal.end();await auxiliar.end();await owner.end();});
const errores=r=>r.conflictos.find(x=>x.id==='inventario_custodia_bitacora')?.conteo??0;
const abrir=async()=>{const c=await principal.connect();await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');return {c,ctx:await contexto(c,config,await authFor(c,config,admin.token))};};

test('un auxiliar ocupado no serializa otro perfil ni cambia sus resultados',async()=>{
 const {c,ctx}=await abrir();
 try{
  const expected=await saludDato(c,ctx);
  const busy={totalCount:1,idleCount:0,connect(){throw Error('No se debe esperar en el auxiliar ocupado');}};
  assert.deepEqual(await calcularSaludParalela(c,ctx,busy),expected);
 }finally{await c.query('ROLLBACK');c.release();}
});

test('ambas conexiones ven la misma historia aunque se confirme una corrección después del corte',async()=>{
 const row=(await owner.query("SELECT * FROM inventory_custody_entries WHERE laboratory_id=$1 AND kind='consumido' ORDER BY id LIMIT 1",[config.labId])).rows[0];assert.ok(row);
 const old=await abrir(),writer=await owner.connect();let liberado=false,cambiado=false;
 try{
  const esperado=errores(await calcularSaludParalela(old.c,old.ctx,auxiliar));
  await writer.query('BEGIN');await writer.query('SET LOCAL session_replication_role=replica');
  await writer.query('UPDATE inventory_custody_entries SET quantity=quantity+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,row.id]);await writer.query('COMMIT');cambiado=true;
  assert.equal(errores(await calcularSaludParalela(old.c,old.ctx,auxiliar)),esperado,'el auxiliar importa el corte antiguo');
  await old.c.query('ROLLBACK');old.c.release();liberado=true;
  const fresh=await abrir();try{assert.equal(errores(await calcularSaludParalela(fresh.c,fresh.ctx,auxiliar)),esperado+1,'un corte nuevo ve la corrección');}
  finally{await fresh.c.query('ROLLBACK');fresh.c.release();}
 }finally{
  if(!liberado){await old.c.query('ROLLBACK');old.c.release();}
  await writer.query('ROLLBACK');
  if(cambiado){await writer.query('BEGIN');await writer.query('SET LOCAL session_replication_role=replica');
   await writer.query('UPDATE inventory_custody_entries SET quantity=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,row.id,row.quantity]);await writer.query('COMMIT');
  }
  writer.release();
 }
});

test('un error drena las consultas, revierte el auxiliar y permite volver a usarlo',async()=>{
 const {c,ctx}=await abrir();
 try{
  await owner.query('REVOKE SELECT ON stock_balances FROM innovatech_api');
  await assert.rejects(calcularSaludParalela(c,ctx,auxiliar),e=>['42501','25P02'].includes(e.code));
 }finally{await c.query('ROLLBACK');c.release();await owner.query('GRANT SELECT ON stock_balances TO innovatech_api');}
 assert.equal((await auxiliar.query('SELECT 1 AS n')).rows[0].n,1,'no quedó una transacción abortada');
 assert.equal((await owner.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND usename=$1 AND xact_start IS NOT NULL",[config.db.user])).rows[0].n,0);
 const fresh=await abrir();try{await calcularSaludParalela(fresh.c,fresh.ctx,auxiliar);}
 finally{await fresh.c.query('ROLLBACK');fresh.c.release();}
});
