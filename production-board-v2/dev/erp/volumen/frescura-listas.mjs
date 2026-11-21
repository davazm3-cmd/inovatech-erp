// LIS-30 (David, 2026-11-20): Órdenes, Tablero de producción, Consumo UP y Diferencias pueden mostrar a quien no escribió una
// foto de hasta 30 s; quien escribió la ve exacta (LIS-30a). Paso 0 del plan (PROPUESTA-LECTURAS-30S-20261120.md §10): el
// arnés registra la hora de la foto (`calculado_en`) en cada lectura de esas listas y, con --autor-lee, cada escritor lee su
// lista justo después de escribir. Las lecturas del autor se informan aparte de las de los lectores, que son usuarios
// propios del arnés y nunca escriben.

// La ruta que trae la hora de la foto: el corte (POST) en las tres listas paginadas y el GET en Diferencias.
export const LISTAS_LIS30=Object.freeze({
  '/api/v1/tablero/ordenes/consultas':'ordenes',
  '/api/v1/produccion/tablero/consultas':'tablero',
  '/api/v1/inventario/consumo-up/lista/consultas':'consumo_up',
  '/api/v1/inventario/diferencias':'diferencias',
});
export const listaDe=ruta=>LISTAS_LIS30[String(ruta).split('?')[0]]??null;

// Qué lista abre cada escritor tras escribir: la de su propio trabajo. El pago no tiene lista entre las cuatro.
export const LECTURA_TRAS_ESCRIBIR=Object.freeze({
  captura:{path:'/api/v1/tablero/ordenes/consultas',body:{},page:'/api/v1/tablero/ordenes'},
  aprobacion:{path:'/api/v1/tablero/ordenes/consultas',body:{},page:'/api/v1/tablero/ordenes'},
  entrega:{path:'/api/v1/tablero/ordenes/consultas',body:{},page:'/api/v1/tablero/ordenes'},
  avance:{path:'/api/v1/produccion/tablero/consultas',body:{},page:'/api/v1/produccion/tablero'},
  inspeccion:{path:'/api/v1/produccion/tablero/consultas',body:{},page:'/api/v1/produccion/tablero'},
  consumo:{path:'/api/v1/inventario/consumo-up/lista/consultas',body:{},page:'/api/v1/inventario/consumo-up/lista'},
  surtido:{path:'/api/v1/inventario/diferencias'},
});

// Edad de la foto respecto a la petición: desde su hora hasta el inicio (cota inferior) y hasta el fin (cota superior) de la
// petición. La API decide con su reloj de base en algún punto entre ambos. Sin `calculado_en` válido: null.
export function edadFoto({calculado_en,inicioEpoch,finEpoch}){
  const t=Date.parse(calculado_en??'');
  if(!Number.isFinite(t))return null;
  return {calculado_en,edad_inicio_ms:inicioEpoch-t,edad_fin_ms:finEpoch-t};
}

const cuantil=(xs,q)=>{if(!xs.length)return null;const v=[...xs].sort((a,b)=>a-b);return v[Math.max(0,Math.ceil(v.length*q)-1)];};
// Resumen por lista y por grupo (`lector`: navegación de quien no escribe; `autor`: lectura tras escribir). Tiempo de la
// petición (p50, p95, máximo) y edad de la foto; `sobre_tope` cuenta las lecturas cuya edad al inicio ya pasaba del tope.
export function resumenFrescura(muestras,{topeMs=30_000}={}){
  const grupos={};
  for(const m of muestras){
    const lista=listaDe(m.ruta);if(!lista)continue;
    const g=(grupos[lista]??={})[m.origen==='autor'?'autor':'lector']??={n:0,ok:0,ms:[],edad_inicio:[],edad_fin:[],sin_hora:0,estados:{}};
    g.n++;g.estados[m.status]=(g.estados[m.status]??0)+1;
    if(!(m.status>=200&&m.status<300))continue;
    g.ok++;g.ms.push(m.ms);
    if(m.foto)g.edad_inicio.push(m.foto.edad_inicio_ms),g.edad_fin.push(m.foto.edad_fin_ms);else g.sin_hora++;
  }
  return Object.fromEntries(Object.entries(grupos).map(([lista,gs])=>[lista,Object.fromEntries(Object.entries(gs).map(([k,g])=>[k,{
    n:g.n,ok:g.ok,estados:g.estados,sin_hora:g.sin_hora,
    ms:{p50:cuantil(g.ms,.5),p95:cuantil(g.ms,.95),max:g.ms.length?Math.max(...g.ms):null},
    edad_ms:{p50:cuantil(g.edad_inicio,.5),p95:cuantil(g.edad_inicio,.95),max_inicio:g.edad_inicio.length?Math.max(...g.edad_inicio):null,
      max_fin:g.edad_fin.length?Math.max(...g.edad_fin):null},
    sobre_tope:g.edad_inicio.filter(e=>e>topeMs).length,
  }]))]));
}
