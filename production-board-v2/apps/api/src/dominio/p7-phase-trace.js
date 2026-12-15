const PHASES = {
  production_summary:new Set(['calcular_tablero','resumen_tablero']),
  production_cut:new Set(['calcular_tablero','filtrar_ordenar','compactar_corte','comprimir_bloques','guardar_consulta','posiciones','persistir_version']),
  orders_cut:new Set(['preparar_contexto','resolver_corte','persistir_version','guardar_consulta']),
  consumption_cut:new Set(['resolver_corte','guardar_consulta']),
};
// Sentencias de guardarConsulta (LIS-30 sprint 6), comunes a los tres cortes.
const GUARDAR=['gc_bloqueo','gc_vencidos','gc_propios','gc_insertar','gc_items'];
const SPANS = {
  production_cut:new Set(GUARDAR),
  orders_cut:new Set(['ordenes_sql','proyectar_comprimir',...GUARDAR]),
  consumption_cut:new Set(['unidades_sql','materiales_sql','lotes_sql','materiales_trabajo_sql','kpi_trabajo_sql','preparar_bloques',...GUARDAR]),
};

function memoria() {
  const {rss,heapUsed,external,arrayBuffers}=process.memoryUsage();
  return {rss,heap_used:heapUsed,external,array_buffers:arrayBuffers};
}

function milisegundos(ns) { return Math.round(Number(ns)/1e3)/1e3; }

// Los nombres de ruta y fase son literales del servidor; nunca se registran filtros, IDs ni respuestas.
export function crearTrazaFases(route,{enabled=process.env.P7_PHASE_TRACE==='1',write=line=>console.info(line)}={}) {
  if (!enabled) return null;
  if (!Object.hasOwn(PHASES,route)) throw new Error('Ruta de traza desconocida');
  const started=process.hrtime.bigint(),cpuBefore=process.cpuUsage(),memoryBefore=memoria();
  let phaseStarted=started,phaseCpu=cpuBefore,phaseMemory=memoryBefore,finished=false;
  const phases={},spans={};
  return {
    mark(name) {
      if (finished || !PHASES[route].has(name) || Object.hasOwn(phases,name)) throw new Error('Fase de traza inválida');
      const now=process.hrtime.bigint(),cpuNow=process.cpuUsage(),memoryNow=memoria();
      phases[name]={ms:milisegundos(now-phaseStarted),cpu_user_us:cpuNow.user-phaseCpu.user,
        cpu_system_us:cpuNow.system-phaseCpu.system,memory_before:phaseMemory,memory_after:memoryNow};
      phaseStarted=now;phaseCpu=cpuNow;phaseMemory=memoryNow;
    },
    async measure(name,fn) {
      if (!SPANS[route]?.has(name) || typeof fn!=='function') throw new Error('Medición de traza inválida');
      // El refrescador de lecturas vuelve a correr el productor recordado después de que la petición terminó: se calcula
      // sin registrar, para que el diagnóstico no rompa el refresco ni cambia la respuesta del ERP.
      if (finished) return fn();
      const before=process.hrtime.bigint(),cpuStart=process.cpuUsage(),memoryStart=memoria();
      try { return await fn(); }
      finally {
        const now=process.hrtime.bigint(),cpuNow=process.cpuUsage();
        (spans[name]??=[]).push({ms:milisegundos(now-before),cpu_user_us:cpuNow.user-cpuStart.user,
          cpu_system_us:cpuNow.system-cpuStart.system,memory_before:memoryStart,memory_after:memoria()});
      }
    },
    finish() {
      if (finished) return;
      finished=true;
      const now=process.hrtime.bigint(),cpuNow=process.cpuUsage();
      try {
        write(JSON.stringify({event:'p7_phase_trace',route,scope:'handler_elapsed_process_resources',momento:new Date().toISOString(),ms:milisegundos(now-started),
          cpu_user_us:cpuNow.user-cpuBefore.user,cpu_system_us:cpuNow.system-cpuBefore.system,
          memory_before:memoryBefore,memory_after:memoria(),phases,...(Object.keys(spans).length?{spans}:{})}));
      } catch { /* El diagnóstico no cambia la respuesta del ERP. */ }
    },
  };
}

// Lecturas incrementales (LIS-30): una línea por producción con el modo y, si volvió a la lectura completa, el motivo.
// Solo literales del servidor y conteos; nunca IDs ni filtros.
export function trazaIncremental(lista,{modo,motivo=null,releidas=0,filas=0},{enabled=process.env.P7_PHASE_TRACE==='1',write=line=>console.info(line)}={}) {
  if(!enabled)return;
  try{write(JSON.stringify({event:'p7_incremental',lista,modo,motivo,releidas,filas,momento:new Date().toISOString()}));}
  catch{/* El diagnóstico no cambia la respuesta del ERP. */}
}
