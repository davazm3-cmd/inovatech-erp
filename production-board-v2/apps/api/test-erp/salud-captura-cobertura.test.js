import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner} from './helpers.js';

after(async()=>owner.end());

test('Salud registra los cambios de todas las tablas del laboratorio, incluidas Captura',async()=>{
 const {rows}=await owner.query(`WITH tablas AS (
   SELECT c.oid,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relkind='r'
     -- Misma exclusión que la comprobación de cobertura de salud-cache.js (marcas propias y versiones de lectura).
     AND c.relname NOT IN ('health_changes','history_changes','history_change_days','history_new_orders','unit_changes','sessions','oidc_attempts','read_queries','read_query_items','production_board_versions','read_versions','read_version_items')
     AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND a.atttypid='uuid'::regtype AND NOT a.attisdropped))
 SELECT t.relname FROM tablas t LEFT JOIN pg_trigger g ON g.tgrelid=t.oid AND g.tgname='health_record_change'
   LEFT JOIN pg_trigger h ON h.tgrelid=t.oid AND h.tgname='health_record_truncate'
 WHERE g.tgenabled IS DISTINCT FROM 'A' OR g.tgfoid IS DISTINCT FROM 'public.health_record_change()'::regprocedure
   OR h.tgenabled IS DISTINCT FROM 'A' OR h.tgfoid IS DISTINCT FROM 'public.health_record_change()'::regprocedure
 ORDER BY t.relname`);
 assert.deepEqual(rows,[],'una tabla sin cobertura desactiva la reutilización de Salud');
});
