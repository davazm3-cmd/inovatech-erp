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
// La página que la pantalla pide después del corte: el dato llega a la pantalla al terminar esta petición, con la hora del corte.
// Diferencias no tiene página: llega al terminar su GET.
export const PAGINAS_LIS30=Object.freeze({
  '/api/v1/tablero/ordenes':'ordenes',
  '/api/v1/produccion/tablero':'tablero',
  '/api/v1/inventario/consumo-up/lista':'consumo_up',
});
const paginaDe=ruta=>PAGINAS_LIS30[String(ruta).split('?')[0]]??null;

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
// `pantallaEpoch` (opcional): cuándo el dato llegó a la pantalla (fin de la página, o del GET de Diferencias).
// `cambioEpoch` (opcional, lectura del autor): fin de su escritura confirmada. La foto incluye el cambio si se tomó después.
export function edadFoto({calculado_en,inicioEpoch,finEpoch,pantallaEpoch,cambioEpoch}){
  const t=Date.parse(calculado_en??'');
  if(!Number.isFinite(t))return null;
  return {calculado_en,edad_inicio_ms:inicioEpoch-t,edad_fin_ms:finEpoch-t,
    ...(pantallaEpoch===undefined?{}:{edad_pantalla_ms:pantallaEpoch-t}),
    ...(cambioEpoch===undefined?{}:{incluye_cambio:t>=cambioEpoch})};
}

const cuantil=(xs,q)=>{if(!xs.length)return null;const v=[...xs].sort((a,b)=>a-b);return v[Math.max(0,Math.ceil(v.length*q)-1)];};
// Resumen por lista y por grupo (`lector`: navegación de quien no escribe; `autor`: lectura tras escribir). Tiempo de la
// petición (p50, p95, máximo) y edad de la foto; `sobre_tope` cuenta las lecturas cuya edad al inicio ya pasaba del tope.
export function resumenFrescura(muestras,{topeMs=30_000}={}){
  const grupos={};
  const grupo=(lista,m)=>(grupos[lista]??={})[m.origen==='autor'?'autor':'lector']??={n:0,ok:0,ms:[],edad_inicio:[],edad_fin:[],
    pantalla:[],con_cambio:0,sin_cambio:0,sin_hora:0,estados:{}};
  const pantallaYCambio=(g,m)=>{if(m.foto?.edad_pantalla_ms!==undefined)g.pantalla.push(m.foto.edad_pantalla_ms);
    if(m.foto?.incluye_cambio===true)g.con_cambio++;else if(m.foto?.incluye_cambio===false)g.sin_cambio++;};
  for(const m of muestras){
    const pagina=paginaDe(m.ruta);
    // La página solo aporta la edad en pantalla; la inclusión del cambio se cuenta una vez, en el corte.
    if(pagina){if(m.status>=200&&m.status<300&&m.foto?.edad_pantalla_ms!==undefined)grupo(pagina,m).pantalla.push(m.foto.edad_pantalla_ms);continue;}
    const lista=listaDe(m.ruta);if(!lista)continue;
    const g=grupo(lista,m);
    g.n++;g.estados[m.status]=(g.estados[m.status]??0)+1;
    if(!(m.status>=200&&m.status<300))continue;
    g.ok++;g.ms.push(m.ms);
    if(m.foto)g.edad_inicio.push(m.foto.edad_inicio_ms),g.edad_fin.push(m.foto.edad_fin_ms);else g.sin_hora++;
    pantallaYCambio(g,m);
  }
  return Object.fromEntries(Object.entries(grupos).map(([lista,gs])=>[lista,Object.fromEntries(Object.entries(gs).map(([k,g])=>[k,{
    n:g.n,ok:g.ok,estados:g.estados,sin_hora:g.sin_hora,
    ms:{p50:cuantil(g.ms,.5),p95:cuantil(g.ms,.95),max:g.ms.length?Math.max(...g.ms):null},
    edad_ms:{p50:cuantil(g.edad_inicio,.5),p95:cuantil(g.edad_inicio,.95),max_inicio:g.edad_inicio.length?Math.max(...g.edad_inicio):null,
      max_fin:g.edad_fin.length?Math.max(...g.edad_fin):null,
      p95_pantalla:cuantil(g.pantalla,.95),max_pantalla:g.pantalla.length?Math.max(...g.pantalla):null},
    sobre_tope:g.edad_inicio.filter(e=>e>topeMs).length,sobre_tope_pantalla:g.pantalla.filter(e=>e>topeMs).length,
    con_cambio:g.con_cambio,sin_cambio:g.sin_cambio,
  }]))]));
}
