import test from 'node:test';
import {EXOCAD_VISIBLE} from '../shared/captura-interruptores.mjs';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {fuentesAyudaCaptura} from '../dev/erp/verificar-ayuda-captura.mjs';
import {fileURLToPath} from 'node:url';
import {GUIAS_CAPTURA,TODAS_LAS_GUIAS_CAPTURA,validarAyudaCaptura,responderAyudaCaptura,VERSION_AYUDA_CAPTURA,LIMITES_AYUDA_CAPTURA,TIPOS_AYUDA_CAPTURA} from '../shared/captura-ayuda.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const knownIds=new Set(fuentesAyudaCaptura(root).flatMap(({source})=>[...source.matchAll(/(?:data-help-id|helpId)="([a-z0-9.-]+)"/g)].map(m=>m[1])));
test('R227: todas guías publicadas y tipos del contrato tienen referencias reales',()=>assert.deepEqual(validarAyudaCaptura({knownIds,enabledTypes:TIPOS_AYUDA_CAPTURA,limits:LIMITES_AYUDA_CAPTURA}),[]));
test('CA227: falla si tipo habilitado no tiene guía',()=>assert.ok(validarAyudaCaptura({guides:GUIAS_CAPTURA.filter(g=>g.type!=='implante'),knownIds}).some(e=>e.includes('Tipo sin guía: implante'))));
test('CA227: falla una referencia inexistente',()=>{const guides=structuredClone(GUIAS_CAPTURA);guides[0].refs.push('captura.no-existe');assert.ok(validarAyudaCaptura({guides,knownIds}).some(e=>e.includes('Referencia inexistente')));});
test('CA227: paciente200 contradice límite servidor300; guía/texto y versión deben coincidir',()=>{
 const guides=structuredClone(GUIAS_CAPTURA),g=guides.find(g=>g.id==='captura.paciente');g.limits.patient_reference=200;g.text=g.text.replace('300','200');assert.ok(validarAyudaCaptura({guides,knownIds}).some(e=>e.includes('Límite distinto')));
 g.version='otra-version';assert.ok(validarAyudaCaptura({guides,knownIds}).some(e=>e.includes('Versión distinta')));
});
test('CA227: falla si la guía conserva 300 pero también anuncia paciente: 200 caracteres',()=>{
 const guides=structuredClone(GUIAS_CAPTURA),g=guides.find(item=>item.id==='captura.paciente');
 g.text+=' Paciente: 200 caracteres.';
 assert.ok(validarAyudaCaptura({guides,knownIds}).some(error=>error==='Límite contradictorio en captura.paciente: 200 caracteres'));
});
test('CA227/R240: la guía de chat explica la lectura individual al abrir',()=>{
 const text=GUIAS_CAPTURA.find(g=>g.id==='captura.chat').text;
 assert.match(text,/Abrir el chat marca los mensajes como leídos solo para la persona que lo abre/);
 assert.doesNotMatch(text,/no marca la lectura|acción explícita de marcar/);
});
test('R228: respuesta exclusivamente extractos publicados, sin eco del prompt ni llamada externa',()=>{
 const r=responderAyudaCaptura('¿Cómo guardar un borrador?');assert.equal(r.version,VERSION_AYUDA_CAPTURA);assert.ok(r.items.length);for(const item of r.items)assert.ok(GUIAS_CAPTURA.includes(item));
 for(const prompt of ['¿Cuánto cuesta mi orden SINTETICA-UUID?','¿Cómo se llama el paciente SINTETICO?','¿Qué dicen mis notas internas?']){const r=responderAyudaCaptura(prompt);assert.deepEqual(r.items,[]);assert.ok(!JSON.stringify(r).includes('SINTETICO'));}
 assert.deepEqual(responderAyudaCaptura('guardar',{version:'antigua'}).items,[]);
});

test('CA228: ignorar corpus inyectado y contexto personal; flag false no devuelve extractos',()=>{
 const external=[{version:VERSION_AYUDA_CAPTURA,keywords:['guardar'],text:'PACIENTE-PRIVADO',title:'Importe privado'}];
 const r=responderAyudaCaptura('guardar',{guides:external,order:{patient:'PACIENTE-PRIVADO'},role:'clinic_admin'});
 assert.ok(r.items.length);assert.doesNotMatch(JSON.stringify(r),/PACIENTE-PRIVADO|Importe privado/);
 assert.deepEqual(responderAyudaCaptura('guardar',{available:false}).items,[]);
 assert.equal(responderAyudaCaptura('guardar',{available:true}).items.length>0,true);
});
test('ayuda de nuevas acciones limita exocad al laboratorio y no promete restauración automática',()=>{
 assert.ok(!GUIAS_CAPTURA.some(g=>g.id==='captura.aprobacion-clinica')); // CAP-12: R-230 retirada
 assert.ok(GUIAS_CAPTURA.some(g=>g.id==='captura.repeticion'));
 assert.match(GUIAS_CAPTURA.find(g=>g.id==='captura.estado').text,/no restaura automáticamente/);
 assert.match(GUIAS_CAPTURA.find(g=>g.id==='captura.impresion').text,/Imprimir orden/);assert.doesNotMatch(GUIAS_CAPTURA.find(g=>g.id==='captura.impresion').text,/no prueba/);
 // El texto del tema se conserva aunque esté oculto (David, 2026-12-08, EXOCAD_VISIBLE=false); la aserción del interruptor va aparte.
 const exocad=TODAS_LAS_GUIAS_CAPTURA.find(g=>g.id==='captura.exocad');
 assert.ok(exocad);
 assert.match(exocad.text,/el portal nunca exporta/);
 assert.match(exocad.text,/permiso de exportación/);
 assert.match(exocad.text,/pendiente de verificación en DentalDB/);
 assert.equal(GUIAS_CAPTURA.some(g=>g.id==='captura.exocad'),EXOCAD_VISIBLE,'el tema de ayuda sigue al interruptor');
});
