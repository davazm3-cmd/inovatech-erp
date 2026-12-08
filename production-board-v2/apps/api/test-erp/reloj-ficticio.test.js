import {test} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config} from './helpers.js';
import {densidadFrontera,leerDesfase} from '../../../dev/erp/volumen/uso-real.mjs';

// Días, horas y datos ficticios en las pruebas de carga (David, 2026-12-07): el arnés lee el desfase que dejó
// reanclar.mjs --al-reloj y decide horario y días hábiles con el reloj de la copia (real − desfase), no con el real.
test('reloj ficticio: leerDesfase y la guarda de fronteras usan el desfase de la copia',async()=>{
  const c=await owner.connect();
  try {
    await c.query('BEGIN');
    assert.equal(await leerDesfase(c),0,'sin reanclar --al-reloj el reloj es el real');
    await c.query("SET LOCAL reanclar.desfase_s = '123.5'");
    assert.equal(await leerDesfase(c),123.5);
    await c.query("SET LOCAL reanclar.desfase_s = 'abc'");
    await assert.rejects(()=>leerDesfase(c),/desfase_s inválido/);
    const zona=config.laboratoryTimezone;
    // Desfase que deja «hace 30 días» del reloj de la copia en un miércoles a las 10:00, sea cual sea el día real.
    const {desfase}=(await c.query(`WITH f AS (SELECT now()-interval '30 days' AS f),
        m AS (SELECT (date_trunc('week',(f.f AT TIME ZONE $1))+interval '2 days 10 hours') AS miercoles_local FROM f)
      SELECT extract(epoch FROM f.f-(m.miercoles_local AT TIME ZONE $1))::float8 AS desfase FROM f,m`,[zona])).rows[0];
    const real=await densidadFrontera(c,{labId:config.labId,zona});
    const ficticio=await densidadFrontera(c,{labId:config.labId,zona,desfaseS:desfase});
    assert.equal(ficticio.dia_semana_frontera,3,'la frontera cae en miércoles del reloj de la copia');
    const esperadoReal=Number((await c.query(`SELECT extract(isodow FROM (now()-interval '30 days') AT TIME ZONE $1)::int AS d`,[zona])).rows[0].d);
    assert.equal(real.dia_semana_frontera,esperadoReal,'sin desfase, el día real');
    await c.query('ROLLBACK');
  } catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;} finally {c.release();}
});
