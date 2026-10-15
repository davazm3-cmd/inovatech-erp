import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {fuentesAyudaCaptura,verificarAyudaCapturaEnFuentes} from '../dev/erp/verificar-ayuda-captura.mjs';
import {GUIAS_CAPTURA,guiaParaAnclaCaptura} from '../shared/captura-ayuda.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const sources=fuentesAyudaCaptura(root);
const rejected=(guides,sourcesOverride=sources)=>assert.throws(
 ()=>verificarAyudaCapturaEnFuentes(root,{guides,sources:sourcesOverride}),
 /Ayuda de captura inconsistente/,
);

test('CA-227: el corpus publicado pasa la misma puerta que usa Vite',()=>{
 const result=verificarAyudaCapturaEnFuentes(root);
 assert.ok(result.guides>=35);
 assert.ok(result.ids>=45);
});

test('CA-227: la compilación rechaza las tres mutaciones del criterio',()=>{
 rejected(GUIAS_CAPTURA.filter(guide=>guide.type!=='guardas'));
 const missing=structuredClone(GUIAS_CAPTURA);
 missing[0].refs.push('captura.no-existe');
 rejected(missing);
 const wrongLimit=structuredClone(GUIAS_CAPTURA);
 wrongLimit.find(guide=>guide.id==='captura.paciente').text+=' Paciente: 200 caracteres.';
 rejected(wrongLimit);
});

test('CA-227: la compilación rechaza regla, estado y permiso no publicados',()=>{
 for(const [field,value] of [['rules','R-999'],['states','estado-inexistente'],['permissions','permiso-inexistente']]){
  const guides=structuredClone(GUIAS_CAPTURA);
  guides.find(guide=>guide.id==='captura.editor')[field].push(value);
  rejected(guides);
 }
});

test('CA-227: una nueva ancla visible exige referencia exacta de una guía',()=>{
 const changed=sources.map((entry,index)=>index?entry:{...entry,source:entry.source.replace('data-help-id="captura.editor"','data-help-id="captura.editor.nuevo"')});
 rejected(GUIAS_CAPTURA,changed);
});

test('CA-227: el campo enfocado resuelve una guía de la versión publicada',()=>{
 assert.equal(guiaParaAnclaCaptura('captura.paciente')?.id,'captura.paciente');
 assert.equal(guiaParaAnclaCaptura('captura.trabajos.buscar')?.id,'captura.trabajos');
 assert.equal(guiaParaAnclaCaptura('captura.no-existe'),null);
});
