import test from'node:test';import assert from'node:assert/strict';
import{resolverTratoRepeticion,TEXTO_MOTIVO_REPETICION_REQUERIDO,textoCasoCancelacion}from'../shared/captura-casos.mjs';
import{MARCA_DIFIERE_REPETICION}from'../apps/web/src/components/captura/repeticionOrdenFormulario.mjs';
// Decisiones de David, 2026-10-21 (oleada 4, G4R).
test('decisión 20: la repetición sin motivo da 422 MOTIVO_REQUERIDO con texto',()=>{
 for(const reasonCode of[null,undefined,'','  ']){const r=resolverTratoRepeticion({reasonCode,reasonCatalog:[],settings:{},settingsRevision:1});assert.equal(r.error.status,422);assert.equal(r.error.code,'MOTIVO_REQUERIDO');assert.equal(r.error.message,TEXTO_MOTIVO_REPETICION_REQUERIDO);}
});
test('decisión 41a: la marca de diferencia con la original es fija y legible',()=>{assert.equal(MARCA_DIFIERE_REPETICION,'Difiere de la original');});
test('decisión 44a: el texto de cancelación cuenta las demás órdenes del caso',()=>{assert.match(textoCasoCancelacion(2),/2 órdenes más/);});
test('decisión 44a y 16: concordancia del texto con n=1 y n=3',()=>{assert.equal(textoCasoCancelacion(1),'Esta orden es parte de un caso con 1 orden más. Cancelarla no toca las demás.');assert.equal(textoCasoCancelacion(3),'Esta orden es parte de un caso con 3 órdenes más. Cancelarla no toca las demás.');});
