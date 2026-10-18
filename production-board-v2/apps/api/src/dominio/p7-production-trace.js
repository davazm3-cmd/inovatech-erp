const FASES=new Set(['reloj','limites_vigencia','leer_datos_tablero','preparar_tablero','resumen_memo','version_tablero','modelo_compartido',
  'congelar_preparacion','espera_cache','construir_preparado','build_flow_model',
  'leer_unidades','leer_estructura','leer_historial','contexto_comercial',
  'leer_no_conformidades','leer_precision']);

// Los tiempos de la fuente pueden compartirse entre peticiones. Se registran
// sólo duraciones de pared; CPU y RSS del proceso no se atribuyen al productor.
export function crearTrazaDominioProduccion({enabled=process.env.P7_PHASE_TRACE==='1',write=line=>console.info(line)}={}) {
  if (!enabled) return null;
  const phases={};let finished=false;
  function registrar(name,started) {
    if (!FASES.has(name)) throw new Error('Fase de dominio desconocida');
    const ms=Math.round((performance.now()-started)*1000)/1000;
    const previous=phases[name];
    phases[name]={ms:Math.round(((previous?.ms??0)+ms)*1000)/1000,count:(previous?.count??0)+1};
  }
  return {
    async async(name,fn) {
      const started=performance.now();
      try { return await fn(); } finally { registrar(name,started); }
    },
    sync(name,fn) {
      const started=performance.now();
      try { return fn(); } finally { registrar(name,started); }
    },
    finish() {
      if (finished) return;
      finished=true;
      try { write(JSON.stringify({event:'p7_production_domain_phase',scope:'wall_time_shared_source',phases})); }
      catch { /* La instrumentación nunca altera la respuesta. */ }
    },
  };
}

export const medirAsync=(trace,name,fn)=>trace?trace.async(name,fn):fn();
export const medirSync=(trace,name,fn)=>trace?trace.sync(name,fn):fn();
