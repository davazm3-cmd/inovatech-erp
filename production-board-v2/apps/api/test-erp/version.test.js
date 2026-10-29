import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readdir} from 'node:fs/promises';
import {createApp} from '../src/app.js';
import {huellaCodigo} from '../src/huella.js';
import {owner,config} from './helpers.js';

// npm run erp:sincronizar (David, 2026-10-29) compara la huella y la última migración que informa cada API.
let app;
before(async()=>{app=await createApp(config);});
after(async()=>{await app.close();await owner.end();});
test('/api/v1/version informa la huella del código y la última migración aplicada, sin sesión',async()=>{
 const r=await app.inject({method:'GET',url:'/api/v1/version'});
 assert.equal(r.statusCode,200);
 const ultima=(await readdir(new URL('../migrations/',import.meta.url))).filter(n=>n.endsWith('.sql')).sort().at(-1);
 assert.deepEqual(r.json(),{huella:huellaCodigo(),migracion:ultima});
});
