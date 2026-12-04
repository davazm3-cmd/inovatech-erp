// Marca del autor (LIS-30a, David 2026-11-20): quien confirma un cambio lo ve de inmediato en su sesión. Tras el COMMIT de
// un comando con marca y resultado no rechazado, la persona (user_id) lee sus listas exactas, en todas sus pestañas y
// dispositivos, durante el atraso de las listas más un margen: pasado ese plazo, cualquier foto servida (≤ atraso) es
// posterior a su COMMIT. Vive en memoria del proceso, una por configuración: basta con una instancia de la API, como se
// despliega hoy; con réplicas tendría que pasar a la base.
// El margen cubre también la diferencia de reloj entre la API (Date.now) y la base (hora de la instantánea de la foto):
// con NTP es de milisegundos.
const MARGEN_MS=5_000;
const registros=new WeakMap();
const de=config=>{let r=registros.get(config);if(!r){r=new Map();registros.set(config,r);}return r;};

export function marcarAutor(config,userId,ahora=Date.now()){
  const atraso=config?.frescura?.listasMs;
  // Con atraso 0 (arnés de pruebas) las listas ya son exactas: no hay nada que marcar.
  if(!userId||!Number.isFinite(atraso)||atraso<=0)return;
  const r=de(config);
  // Limpieza perezosa: el mapa no pasa del número de personas con un cambio reciente.
  if(r.size>64)for(const [k,hasta] of r)if(hasta<=ahora)r.delete(k);
  r.delete(userId);r.set(userId,ahora+atraso+MARGEN_MS);
}

// ¿Esta persona confirmó un cambio dentro del plazo? Entonces su lectura de lista es exacta, no la foto.
export function autorReciente(config,userId,ahora=Date.now()){
  if(!userId)return false;
  const r=registros.get(config),hasta=r?.get(userId);
  if(hasta===undefined)return false;
  if(hasta<=ahora){r.delete(userId);return false;}
  return true;
}

// Opciones de lectura de una lista de LIS-30 para esta persona. Quien no escribió acepta la foto. El autor lee exacto y
// no espera la reserva del refrescador: calcula con su propia instantánea, que ya incluye su COMMIT. Esa espera (hasta
// 10 s, ESPERA_RESERVA_MAX_MS) era la que retrasaba al autor en la jornada de Railway del 2026-11-21 (David, 2026-12-03).
export function opcionesLista(config,userId){
  return autorReciente(config,userId)?{foto:false,esperarReserva:false}:{foto:true};
}
