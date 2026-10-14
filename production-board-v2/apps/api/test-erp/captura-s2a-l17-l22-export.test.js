import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';

let app,http,actor,patient,grant;
const lab=config.labId;
before(async()=>{
 const user=randomUUID();patient=`Paciente L22 ${randomUUID().slice(0,8)} SINTÉTICO`;
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[lab,user,'Exportador L22 SINTÉTICO']);
 for(const permission of ['ordenes.leer','ordenes.exportar_pacientes']){
  const id=randomUUID();await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES($1,$2,$3,$4,'laboratorio')",[id,lab,user,permission]);
  if(permission==='ordenes.exportar_pacientes')grant=id;
 }
 app=await nuevaApp({dispatcher:false});http=cliente(app);actor=await sesion(user);
 await capturarOrden(http,await sesion('recepcion'),{patient});
});
after(async()=>{await app?.close();await owner.end();});
const csv=async()=>{const r=await http.raw(actor,{url:'/api/v1/tablero/ordenes.csv'});assert.equal(r.status,200,JSON.stringify(r.body));return String(r.body).replace(/^﻿/,'');};

test('L22: CSV añade Paciente con concesión y la omite inmediatamente tras revocación',async()=>{
 const allowed=await csv();assert.match(allowed.split('\r\n')[0],/^Folio,Paciente,Dentista,/);assert.ok(allowed.includes(patient));
 await owner.query('DELETE FROM user_grants WHERE laboratory_id=$1 AND id=$2',[lab,grant]);
 const denied=await csv();assert.match(denied.split('\r\n')[0],/^Folio,Dentista,/);assert.ok(!denied.includes('Paciente,')&&!denied.includes(patient));
});
