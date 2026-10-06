// Operador: prepara los datos SINTÉTICOS del ensayo en la base propia (perfil h021-review). Idempotente.
// - Clientes y contextos de orden de prueba (tests/h021-fixtures.mjs, herramienta de pruebas existente).
// - Un ítem de catálogo crítico (removible, dental-v1/total) con versión de receta SIN líneas, para que la orden
//   real llegue a cuarentena por DEMANDA_CRITICA_VACIA con el consumidor real.
import {randomUUID} from 'node:crypto';
import {h021Fixture,ids} from '../../tests/h021-fixtures.mjs';
const NAME='Prótesis total sin receta · ENSAYO SINTÉTICO';
const {db,config}=await h021Fixture();
try {
 const L=config.labId;
 let item=(await db.query('SELECT item_id FROM catalog_item_versions WHERE laboratory_id=$1 AND display_name=$2',[L,NAME])).rows[0]?.item_id;
 if(!item) {
  item=randomUUID();const c=await db.connect();
  try {
   await c.query('BEGIN');
   await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[L,item]);
   await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,$3,'conjunto_sintetico','dental-v1/total',true)",[L,item,NAME]);
   await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic) VALUES($1,$2,1,1,'receta vacía del ensayo sintético',true)",[L,item]);
   await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES($1,$2,1,1)',[L,item]);
   await c.query('COMMIT');
  } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 }
 const skus=(await db.query("SELECT code,unit FROM skus WHERE laboratory_id=$1 AND active AND synthetic ORDER BY code",[L])).rows;
 console.log(JSON.stringify({base:config.db.database,item_critico:{id:item,nombre:NAME},contexto_propio_dentista_a:ids.own,skus_para_resolver:skus},null,1));
} finally {await db.end();}
