import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,rm,stat} from 'node:fs/promises';
import {dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {crearEvidenciaApi,buscarEvidenciaAdjunto,registrarPeticion} from '../dev/erp/archivos/evidencia-api.mjs';

test('1000 verificaciones conservan evidencia íntegra y resumen acotado, incluso un retiro fuera de muestra',async()=>{
  const manifest={attachments:Array.from({length:1000},(_,id)=>({id:String(id),sha256:'a'.repeat(64)}))};
  const evidence=await crearEvidenciaApi(manifest);
  try {
    for(let id=0;id<1000;id++)await evidence.record({id:String(id),status:id===999?410:200,byte_size:65536,sha256:'a'.repeat(64)});
    const result=await evidence.close();await evidence.close();
    assert.equal(result.total,1000);assert.equal(result.samples.length,5);
    assert.deepEqual(result.statuses,{'200':999,'410':1});assert.equal(result.bytes_verified,999*65536);
    const bytes=await readFile(result.evidence.path);assert.equal(bytes.toString().trim().split('\n').length,1000);
    assert.equal(createHash('sha256').update(bytes).digest('hex'),result.evidence.sha256);
    assert.equal((await buscarEvidenciaAdjunto(result.evidence.path,'999')).status,410);
    assert.deepEqual(JSON.parse(await readFile(result.evidence.manifest_path,'utf8')),manifest);
    assert.equal((await stat(result.evidence.path)).mode&0o777,0o600);
    assert.equal((await stat(dirname(result.evidence.path))).mode&0o777,0o700);
    assert.ok(JSON.stringify(result).length<2000);await assert.rejects(evidence.record({id:'late'}),/cerrada/);
  } finally {await evidence.close();await rm(dirname(evidence.summary.evidence.path),{recursive:true,force:true});}
});
test('peticiones de adjuntos se agregan sin cardinalidad por UUID',()=>{
  const summary={};
  for(let n=0;n<1000;n++)registrarPeticion(summary,{ruta:`/api/v1/archivos/00000000-0000-4000-8000-${String(n).padStart(12,'0')}/contenido`,estado:200,duracion_ms:3});
  assert.deepEqual(summary,{'/api/v1/archivos/:id/contenido 200':{count:1000,total_ms:3000,max_ms:3}});
});
