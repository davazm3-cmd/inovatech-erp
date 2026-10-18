const trazas=new WeakMap();
const fases=new Set(['contexto','cola','version','equipos','espera_cache','salidas','coberturas','conflictos','brechas','inventario','fuentes','kpis','finalizar']);
const estados=new Set(['hit','wait','miss','fallback']);

const ms=desde=>Math.round(Number(process.hrtime.bigint()-desde)/1e3)/1e3;

// Diagnóstico opt-in. El contexto conserva su clave de caché y nunca se registran
// valores de negocio, actores, identificadores, consultas ni respuestas.
export function crearTrazaSalud({enabled=process.env.P7_PHASE_TRACE==='1',write=line=>console.info(line)}={}) {
  if(!enabled)return null;
  const inicio=process.hrtime.bigint(),duraciones={};
  let estado=null,causa=null,marcaCambio=null,colaPendiente=null,cerrada=false;
  return {
    async medir(nombre,fn){
      if(!fases.has(nombre))throw new Error('Fase Salud desconocida');
      const desde=process.hrtime.bigint();
      try{return await fn();}
      finally{duraciones[nombre]=(duraciones[nombre]??0)+ms(desde);}
    },
    cache(valor,motivo=null){
      if(!estados.has(valor))throw new Error('Estado de caché Salud desconocido');
      estado=valor;causa=motivo;
    },
    marca(cambio){marcaCambio=Boolean(cambio);},
    cola(pendientes){colaPendiente=Number(pendientes);},
    finish(){
      if(cerrada)return;
      cerrada=true;
      try{write(JSON.stringify({event:'p7_salud_trace',route:'health',scope:'handler',ms:ms(inicio),
        cache:estado,cache_reason:causa,mark_changed:marcaCambio,pending_outbox_capped:colaPendiente,
        phases_ms:duraciones}));}catch{/* La traza no cambia la respuesta. */}
    },
  };
}

export function asociarTrazaSalud(ctx,traza){if(traza)trazas.set(ctx,traza);return ctx;}
export function trazaSalud(ctx){return trazas.get(ctx)??null;}
