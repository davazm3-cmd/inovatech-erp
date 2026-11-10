import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fuentesAyudaCaptura,verificarAyudaCapturaEnFuentes} from '../dev/erp/verificar-ayuda-captura.mjs';
import {GUIAS_CAPTURA,guiaParaAnclaCaptura} from '../shared/captura-ayuda.mjs';
import {inventariarAyudaCaptura,erroresIdentificadoresAyudaCaptura} from '../dev/erp/inventariar-ayuda-captura.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const sources=fuentesAyudaCaptura(root);
const rejected=(guides,sourcesOverride=sources)=>assert.throws(
 ()=>verificarAyudaCapturaEnFuentes(root,{guides,sources:sourcesOverride}),
 /Ayuda de captura inconsistente/,
);

test('CA-227: el corpus publicado pasa la misma puerta que usa Vite',()=>{
 const result=verificarAyudaCapturaEnFuentes(root);
 assert.ok(result.guides>=33);
 assert.ok(result.ids>=45);
});

test('CA-227: la compilación rechaza las tres mutaciones del criterio',()=>{
 rejected(GUIAS_CAPTURA.filter(guide=>guide.type!=='implante'));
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

test('CA-227: una regla o fila existentes en otra guía tampoco se aceptan',()=>{
 const wrongRule=structuredClone(GUIAS_CAPTURA);
 wrongRule.find(guide=>guide.id==='captura.repeticion').rules=['R-15'];
 assert.throws(()=>verificarAyudaCapturaEnFuentes(root,{guides:wrongRule}),/Reglas distintas de su guía/);
 const wrongRow=structuredClone(GUIAS_CAPTURA);
 wrongRow.find(guide=>guide.id==='captura.revision').permission_rows=['L9'];
 assert.throws(()=>verificarAyudaCapturaEnFuentes(root,{guides:wrongRow}),/Filas de permiso distintas de su guía/);
});

test('CA-227: las guías de pruebas y ajustes mantienen sus restricciones del servidor',()=>{
 const proof=structuredClone(GUIAS_CAPTURA);
 proof.find(guide=>guide.id==='captura.pruebas').text='Las pruebas se agregan o cancelan con motivo.';
 assert.throws(()=>verificarAyudaCapturaEnFuentes(root,{guides:proof}),/Motivo de pruebas distinto/);
 const adjustment=structuredClone(GUIAS_CAPTURA);
 adjustment.find(guide=>guide.id==='captura.ajustes-administrativos').text=adjustment.find(guide=>guide.id==='captura.ajustes-administrativos').text.replace('siempre que la orden aún no haya llegado a Terminada','sin restricciones de estado');
 assert.throws(()=>verificarAyudaCapturaEnFuentes(root,{guides:adjustment}),/Ajustes administrativos distintos/);
});

test('CA-227: los límites en prosa concuerdan con los validadores del servidor',()=>{
 const wrong=structuredClone(GUIAS_CAPTURA);
 wrong.find(guide=>guide.id==='captura.archivos').text=wrong.find(guide=>guide.id==='captura.archivos').text.replace('70 MiB','200 MiB');
 rejected(wrong);
 const missing=structuredClone(GUIAS_CAPTURA);
 delete missing.find(guide=>guide.id==='captura.chat').limits;
 rejected(missing);
 const originals=Object.fromEntries(Object.entries({attachments:'apps/api/src/modulos/archivos.js',messages:'apps/api/src/dominio/captura-mensajes.js',odontogram:'shared/captura-odontograma.mjs'}).map(([key,file])=>[key,readFileSync(path.join(root,file),'utf8')]));
 assert.throws(()=>verificarAyudaCapturaEnFuentes(root,{serverLimitSources:{...originals,attachments:originals.attachments.replace('const MAX_BYTES = 73400320','const MAX_BYTES = 52428800')}}),/Límite de ayuda distinto del servidor/);
});

test('CA-227: una nueva ancla visible exige referencia exacta de una guía',()=>{
 const changed=sources.map((entry,index)=>index?entry:{...entry,source:entry.source.replace('data-help-id="captura.editor"','data-help-id="captura.editor.nuevo"')});
 rejected(GUIAS_CAPTURA,changed);
});

test('CA-227: el campo enfocado resuelve una guía de la versión publicada',()=>{
 assert.equal(guiaParaAnclaCaptura('captura.paciente')?.id,'captura.paciente');
 assert.equal(guiaParaAnclaCaptura('captura.trabajo.material')?.id,'captura.trabajos');
 assert.equal(guiaParaAnclaCaptura('captura.no-existe'),null);
});

test('CA-227: cada pantalla, campo, error, estado y mensaje JSX tiene identificador y ayuda estables',()=>{
 assert.deepEqual(erroresIdentificadoresAyudaCaptura(),[]);
 const records=inventariarAyudaCaptura().records;
 for(const kind of ['pantalla','campo','error','estado','mensaje']){
  const record=records.find(item=>item.kind===kind);
  const changed=sources.map(item=>item.file.endsWith(record.file)?{...item,source:item.source.replace(`data-capture-id="${record.captureId}"`,'')}:item);
  assert.throws(()=>verificarAyudaCapturaEnFuentes(root,{sources:changed}),/Identificador de captura ausente/,kind);
 }
 const first=records.find(item=>item.kind==='campo');
 const second=records.find(item=>item.kind==='campo'&&item.captureId!==first.captureId);
 const duplicated=sources.map(item=>item.file.endsWith(second.file)?{...item,source:item.source.replace(`data-capture-id="${second.captureId}"`,`data-capture-id="${first.captureId}"`)}:item);
 assert.throws(()=>verificarAyudaCapturaEnFuentes(root,{sources:duplicated}),/Identificador de captura duplicado/);
 const custom=records.find(item=>item.kind==='campo'&&item.file.endsWith('/NotasInternas.jsx'));
 const withoutCustom=sources.map(item=>item.file.endsWith(custom.file)?{...item,source:item.source.replace(`data-capture-id="${custom.captureId}"`,'')}:item);
 assert.throws(()=>verificarAyudaCapturaEnFuentes(root,{sources:withoutCustom}),/Identificador de captura ausente/);
 const withoutInstance=sources.map(item=>item.file.endsWith('CapturaOrdenPage.jsx')?{...item,source:item.source.replace('data-capture-id="captura.captura-orden-page.choque-boca" data-capture-instance={x}>','data-capture-id="captura.captura-orden-page.choque-boca">')}:item);
 assert.throws(()=>verificarAyudaCapturaEnFuentes(root,{sources:withoutInstance}),/Instancia de captura ausente/);
});
