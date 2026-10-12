import {verificarPaquete, copiarPaquete} from './manifiesto.mjs';

const [source, target, ...extra] = process.argv.slice(2);
if (!source || extra.length) throw new Error('Uso: node dev/erp/archivos/verificar.mjs <paquete> [directorio-copia-nuevo]');
const manifest = await verificarPaquete(source);
const copy = target ? await copiarPaquete(source,target) : null;
console.log(JSON.stringify({verified:true,format:manifest.format,database:manifest.database,code_commit:manifest.code_commit,attachments:manifest.attachments.length,copy}));
