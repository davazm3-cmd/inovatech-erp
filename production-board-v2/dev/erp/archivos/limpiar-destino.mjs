import {rm} from 'node:fs/promises';
// Todos los cierres se intentan incluso si owner.end rechaza. DROP conserva la
// marca obligatoria y nunca usa FORCE ni termina sesiones ajenas.
export async function limpiarDestino({restored,owner,admin,created,target,storage,objectsCreated,objectsDirectory},
  {eliminarDirectorio=directory=>rm(directory,{recursive:true,force:true})}={}) {
  let databaseRemoved=false;
  try {
    try {await restored?.end().catch(()=>{});}
    finally {await owner.end();}
  } finally {
    try {
      if(created) {
        if(!/^innovatech_erp_local_test_rec_[a-f0-9]{12}$/.test(target))throw new Error('Destino de recuperación inválido');
        const mark=(await admin.query("SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=$1",[target])).rows[0]?.marker;
        if(mark!=='entorno-prueba')throw new Error('No se elimina destino sin marca: investigar');
        await admin.query(`DROP DATABASE ${target}`);databaseRemoved=true;
      }
    } finally {
      await admin.end().catch(()=>{});
      await storage?.close();
      // Retener objetos si DROP no concluyó; pertenecen a un destino sin resolver.
      if(objectsCreated&&(!created||databaseRemoved))await eliminarDirectorio(objectsDirectory);
    }
  }
}
