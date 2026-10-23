import {test,after} from 'node:test';import assert from 'node:assert/strict';
import {owner} from './helpers.js';
import {cotizarCaptura} from '../src/dominio/captura-cotizacion.js';
import {casosVinculados,entradaCasoSimple,esperadoCaso,casosReferencia,resultadosReferencia} from '../../../tests/captura-paridad-binding.mjs';
after(()=>owner.end());
const quote=i=>cotizarCaptura(owner,i),sample=id=>entradaCasoSimple(casosReferencia.find(c=>c.id===id));
// No importa/ejecuta calc-spec, ni usa precios/cantidades calculados por el oráculo como entradas.
for(const caso of casosVinculados)test(`CA000 parcial motor NUEVO ${caso.id}: subtotal/recargo/total independientes`,async()=>{
 const input=entradaCasoSimple(caso),before=structuredClone(input),r=await quote(input);
 assert.equal(r.estado,'cotizada');assert.deepEqual({subtotal:r.subtotal,recargo:r.recargo,total:r.total},esperadoCaso(caso));assert.deepEqual(input,before);
});
const probe=(id,run)=>test(`CA000 parcial ${id} motor NUEVO: esperado referencia independiente`,()=>run(resultadosReferencia.sondas.find(s=>s.id===id).esperado));
probe('S-01',async expected=>{const i=sample('CASO-004');i.trabajos[0].lineas.find(l=>l.clase==='material').precio_lista=null;const r=await quote(i);assert.equal(r.estado,expected.estado);assert.deepEqual([...new Set(r.pendientes.map(p=>p.codigo))],expected.pendientes);});
probe('S-02',async expected=>{const i=sample('CASO-004');i.trabajos[0].lineas.find(l=>l.clase==='material').precio_lista='0.00';const r=await quote(i);assert.equal(r.estado,expected.estado);assert.deepEqual([...new Set(r.pendientes.map(p=>p.codigo))],expected.pendientes);});
probe('S-03',async expected=>{const i=sample('CASO-004'),l=i.trabajos[0].lineas.find(l=>l.clase==='material');l.precio_lista='0.00';l.sin_cargo=true;l.motivo_sin_cargo='Sin cargo S-03 (ejemplo)';assert.equal((await quote(i)).total,expected.total);});
probe('S-05',async expected=>{const i=sample('CASO-007');i.trabajos[0].urgencia_pct=null;const r=await quote(i);assert.equal(r.estado,expected.estado);assert.deepEqual([...new Set(r.pendientes.map(p=>p.codigo))],expected.pendientes);});
probe('S-06',async e=>{const i=sample('CASO-007');i.politicas.descuento_dentista.activo=true;i.dentista.descuento_pct='10';const r=await quote(i);assert.equal(r.descuento_dentista,e.descuento_dentista);assert.equal(r.recargo,e.recargo);assert.equal(r.total,e.total);});
probe('S-07',async e=>{const i=sample('CASO-007');i.segmento={id:'convenio-ejemplo',revision:'1',activo:true,pct:'10',paso:'decena',alcance:['fija/principal','fija/material'],excepciones:[]};const r=await quote(i);for(const k of ['subtotal','recargo','total'])assert.equal(r[k],e[k]);});
probe('S-08',async e=>{const i=sample('CASO-007');i.trabajos[0].lineas[0].descuento={pct:'10',motivo:'Descuento S-08 (ejemplo)'};const r=await quote(i);for(const k of ['subtotal','recargo','total'])assert.equal(r[k],e[k]);});
probe('S-31',async e=>{const i=sample('CASO-004');delete i.politicas.descuento_dentista;await assert.rejects(quote(i),err=>err.code===e.bloqueo);});
probe('S-38',async e=>{const i=sample('CASO-029');for(const w of i.trabajos){w.urgente=w.id.includes('provisional');w.urgencia_pct=w.urgente?'30':null;}const r=await quote(i);assert.equal(r.total,e.total);assert.equal(r.recargo,e.recargo);assert.deepEqual(r.trabajos.map(w=>w.total).sort(),['3510.00','7800.00']);});
probe('S-43',async e=>{const i=sample('CASO-007');i.trabajos[0].urgencia_pct='30.5';const r=await quote(i);assert.equal(r.total,e.con_30_5.total);assert.equal(r.recargo,e.con_30_5.recargo);i.trabajos[0].urgencia_pct='30.125';await assert.rejects(quote(i),err=>err.code===e.con_30_125.bloqueo);});
