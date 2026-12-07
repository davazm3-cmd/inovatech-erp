import {test,after} from 'node:test';import assert from 'node:assert/strict';
import {owner} from './helpers.js';
import {cotizarCaptura} from '../src/dominio/captura-cotizacion.js';
import {casosVinculados,entradaCasoSimple,esperadoCaso,casosReferencia,resultadosReferencia} from '../../../tests/captura-paridad-binding.mjs';
after(()=>owner.end());
const quote=i=>cotizarCaptura(owner,i),sample=id=>entradaCasoSimple(casosReferencia.find(c=>c.id===id));
// No importa/ejecuta calc-spec, ni usa precios/cantidades calculados por el oráculo como entradas.
for(const caso of casosVinculados)test(`CA000 parcial motor NUEVO ${caso.id}: subtotal y total (sin recargo) independientes`,async()=>{
 const input=entradaCasoSimple(caso),before=structuredClone(input),r=await quote(input);
 assert.equal(r.estado,'cotizada');assert.deepEqual({subtotal:r.subtotal,total:r.total},{subtotal:esperadoCaso(caso).subtotal,total:esperadoCaso(caso).subtotal});assert.deepEqual(input,before);
});
const probe=(id,run)=>test(`CA000 parcial ${id} motor NUEVO: esperado referencia independiente`,()=>run(resultadosReferencia.sondas.find(s=>s.id===id).esperado));
probe('S-01',async expected=>{const i=sample('CASO-004');i.trabajos[0].lineas.find(l=>l.clase==='material').precio_lista=null;const r=await quote(i);assert.equal(r.estado,expected.estado);assert.deepEqual([...new Set(r.pendientes.map(p=>p.codigo))],expected.pendientes);});
probe('S-02',async expected=>{const i=sample('CASO-004');i.trabajos[0].lineas.find(l=>l.clase==='material').precio_lista='0.00';const r=await quote(i);assert.equal(r.estado,expected.estado);assert.deepEqual([...new Set(r.pendientes.map(p=>p.codigo))],expected.pendientes);});
probe('S-03',async expected=>{const i=sample('CASO-004'),l=i.trabajos[0].lineas.find(l=>l.clase==='material');l.precio_lista='0.00';l.sin_cargo=true;l.motivo_sin_cargo='Sin cargo S-03 (ejemplo)';assert.equal((await quote(i)).total,expected.total);});
probe('S-07',async e=>{const i=sample('CASO-007');i.segmento={id:'convenio-ejemplo',revision:'1',activo:true,pct:'10',paso:'decena',alcance:['fija/principal','fija/material'],excepciones:[]};const r=await quote(i);assert.equal(r.subtotal,e.subtotal);assert.equal(r.total,e.subtotal);});
probe('S-08',async e=>{const i=sample('CASO-007');i.trabajos[0].lineas[0].descuento={pct:'10',motivo:'Descuento S-08 (ejemplo)'};const r=await quote(i);/* C5 (David, 2026-11-10): el descuento propio no se aplica y avisa; sin él el total es el subtotal */assert.equal(r.subtotal,e.subtotal);assert.equal(r.total,e.subtotal);assert.ok(r.avisos.some(a=>a.codigo==='DESCUENTO_RETIRADO'&&a.linea_id===i.trabajos[0].lineas[0].id));});
