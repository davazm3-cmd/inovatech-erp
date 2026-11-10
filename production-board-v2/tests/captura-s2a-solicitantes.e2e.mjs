import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {opcionesDentista} from './_selector-dentista.mjs';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')
  ||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)
  throw new Error('S2-A navegador exige arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const portalUser='a0000000-0000-4000-8000-000000000006';

test('CA-015/016 VP12: selector de solicitante respeta los cuatro contextos del portal',{timeout:180000},async()=>{
  const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
  try{
    const c=await db.connect();let fixture;
    try{
      await c.query('BEGIN');
      const clinic=(await c.query(`SELECT cp.customer_id,cd.dentist_id FROM customer_profiles cp
        JOIN customer_dentists cd ON (cd.laboratory_id,cd.customer_id)=(cp.laboratory_id,cp.customer_id)
        WHERE cp.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active ORDER BY cd.dentist_id LIMIT 1`,[LAB_ID])).rows[0];
      const independent=(await c.query(`SELECT cu.id AS customer_id,cd.dentist_id FROM customers cu
        JOIN customer_dentists cd ON (cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)
        WHERE cu.laboratory_id=$1 AND cu.kind='independent_dentist' AND cu.active AND cd.active
        ORDER BY cu.id LIMIT 1`,[LAB_ID])).rows[0];
      assert.ok(clinic&&independent,'actores sintéticos');
      const another=randomUUID();
      await c.query('INSERT INTO dentists(laboratory_id,id,display_name) VALUES($1,$2,$3)',[LAB_ID,another,'Otro solicitante S2-A SINTÉTICO']);
      await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id,active) VALUES($1,$2,$3,true)',[LAB_ID,clinic.customer_id,another]);
      const clinicIds=(await c.query(`SELECT d.id FROM customer_dentists cd JOIN dentists d
        ON (d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
        WHERE cd.laboratory_id=$1 AND cd.customer_id=$2 AND cd.active AND d.active`,
        [LAB_ID,clinic.customer_id])).rows.map(r=>r.id);
      const contexts={};
      for(const [name,kind,customer,dentist] of [
        ['admin','clinic_admin',clinic.customer_id,null],['staff','clinic_staff',clinic.customer_id,null],
        ['dentist','clinic_dentist',clinic.customer_id,clinic.dentist_id],
        ['independent','independent_dentist',independent.customer_id,independent.dentist_id],
      ]){
        const id=randomUUID();contexts[name]=id;
        await c.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id,dentist_scope_restricted)
          VALUES($1,$2,$3,$4,$5,$6,$7)`,[LAB_ID,id,portalUser,kind,customer,dentist,name==='staff']);
        for(const permission of ['orders.read','orders.create'])await c.query(`INSERT INTO order_context_grants
          (laboratory_id,context_id,permission) VALUES($1,$2,$3)`,[LAB_ID,id,permission]);
        if(name==='staff')await c.query(`INSERT INTO order_context_dentist_scope
          (laboratory_id,context_id,customer_id,dentist_id) VALUES($1,$2,$3,$4)`,
          [LAB_ID,id,clinic.customer_id,clinic.dentist_id]);
      }
      const nombreDe=async id=>(await c.query('SELECT display_name FROM dentists WHERE laboratory_id=$1 AND id=$2',[LAB_ID,id])).rows[0].display_name;
      const clinicNames=await Promise.all(clinicIds.map(nombreDe));
      const clinicDentistName=await nombreDe(clinic.dentist_id),independentDentistName=await nombreDe(independent.dentist_id);
      await c.query('COMMIT');
      fixture={contexts,clinicIds,clinicNames,clinicDentist:clinic.dentist_id,independentDentist:independent.dentist_id,clinicDentistName,independentDentistName};
    }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
    browser=await chromium.launch();
    const context=await browser.newContext(),page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(30000);
    await page.goto(`${base}/captura/ordenes`);
    await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
    await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
    await page.locator('#username').fill('logistica');
    await page.locator('#password').fill('Sintetico-local-123!');
    await page.locator('#kc-login').click();
    await page.waitForURL(url=>url.toString().startsWith(base));
    for(const [name,wanted] of Object.entries({
      admin:fixture.clinicNames,staff:[fixture.clinicDentistName],dentist:[fixture.clinicDentistName],
      independent:[fixture.independentDentistName],
    })){
      const loaded=page.waitForResponse(response=>{
        const url=new URL(response.url());
        return url.pathname==='/api/v1/captura/referencias'
          && url.searchParams.get('context_id')===fixture.contexts[name]&&response.status()===200;
      });
      await page.goto(`${base}/captura/ordenes?context=${fixture.contexts[name]}`);
      await loaded;
      // ARR-06: el selector busca en el servidor; se abre sin texto y se leen las opciones de la primera página.
      const names=await opcionesDentista(page);
      assert.deepEqual(names.slice().sort(),wanted.slice().sort(),name);
      await page.keyboard.press('Escape');
      await page.locator('[data-help-id="captura.ayuda"] > details > summary').click();
      const guide=page.getByRole('navigation',{name:'Temas de captura'}).getByText('Dentistas disponibles al capturar');
      await guide.click();
      const help=page.getByRole('navigation',{name:'Temas de captura'}).getByText('El administrador y el personal de la clínica eligen entre los dentistas vinculados',{exact:false});
      assert.match(await help.innerText(),/El dentista de clínica y el independiente solo se eligen a sí mismos/);
      assert.equal(await page.getByRole('alert').count(),0,name);
    }
    assert.deepEqual(errors,[]);
    await context.close();
  }finally{await browser?.close();await db.end();}
});
