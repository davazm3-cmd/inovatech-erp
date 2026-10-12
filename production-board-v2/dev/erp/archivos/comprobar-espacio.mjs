// Guardia conservadora de disco antes de preparar o restaurar; sólo metadata del clúster de pruebas.
import {spawnSync} from 'node:child_process';
import {statfs} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {entornoRecuperacion} from './base-prueba.mjs';
import {APPLICATION_ID} from '../../../apps/api/src/database-identity.js';

export async function comprobarEspacio({client,container,directory=tmpdir(),database=null,bundleBytes=null,spareBytes=1073741824n}) {
  const name=database??(await client.query('SELECT current_database() AS name')).rows[0].name;
  if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(name))throw new Error('Disco sólo de bases de prueba');
  const marker=(await client.query("SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=$1",[name])).rows[0]?.marker;
  if(marker!=='entorno-prueba')throw new Error('Origen sin marca de arnés');
  const db=BigInt((await client.query('SELECT pg_database_size($1)::text AS bytes',[name])).rows[0].bytes);
  const bundle=bundleBytes===null?db:BigInt(bundleBytes);
  if(bundle<0n || spareBytes<0n)throw new Error('Presupuesto de disco inválido');
  const required=2n*db+2n*bundle+spareBytes;
  const fs=await statfs(resolve(directory),{bigint:true}),hostFree=fs.bavail*fs.bsize;
  const data=(await client.query('SHOW data_directory')).rows[0].data_directory;
  const output=spawnSync('docker',['exec',container,'df','-Pk',data],{encoding:'utf8'});
  if(output.status!==0)throw new Error('No se pudo comprobar disco de PostgreSQL');
  const tokens=output.stdout.trim().split('\n').at(-1).trim().split(/\s+/);
  if(tokens.length<6 || !/^[0-9]+$/.test(tokens[3]))throw new Error('Salida df no reconocida');
  const postgresFree=BigInt(tokens[3])*1024n;
  const result={database:name,database_bytes:db.toString(),bundle_bytes_budget:bundle.toString(),spare_bytes:spareBytes.toString(),required_bytes:required.toString(),host_free_bytes:hostFree.toString(),postgres_free_bytes:postgresFree.toString(),formula:'2*database+2*bundle+spare'};
  if(hostFree<required || postgresFree<required)throw new Error(`ESPACIO_INSUFICIENTE: ${JSON.stringify(result)}`);
  return result;
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const [database,...extra]=process.argv.slice(2);if(extra.length)throw new Error('Uso: comprobar-espacio.mjs [base-test-origen]');
  const {owner,container}=await entornoRecuperacion();
  try {
    // APPLICATION_ID se comprueba en la base del arnés al abrir; los orígenes históricos
    // se admiten únicamente como metadata de tamaño tras comprobar su marca.
    console.log(JSON.stringify({application:APPLICATION_ID,...await comprobarEspacio({client:owner,container,database})}));
  } finally {await owner.end();}
}
