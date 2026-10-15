// Emisor de cambios de negocio por pool (P7, opción A). Avisa, dentro del mismo proceso, cuando una transacción que deja
// marca en `health_changes` está por confirmarse, se confirmó o se revirtió, para que un refrescador reconstruya las
// versiones compartidas al confirmar y no cuando llega el primer lector. No persiste nada, no cruza procesos y, sin
// suscriptores, no hace nada: el comportamiento del ERP no depende de él.
//  · anunciar(): el comando llegó al negocio y va a hacer COMMIT (confirmado o rechazado: ambos dejan marca, migración 096).
//  · confirmar(): el COMMIT terminó (también lo llaman el despachador y el planificador tras sus propios COMMIT).
//  · cancelar(): la transacción anunciada se revirtió.
// Un suscriptor es un objeto con cualquiera de esos tres métodos; sus errores se registran y nunca afectan al comando.
const emisores=new WeakMap();

export function crearEmisorCambios(registrarError=e=>console.error(JSON.stringify({level:'error',where:'cambios',message:String(e?.message??e).slice(0,300)}))) {
  const suscriptores=new Set();
  let anunciadas=0,confirmadas=0,canceladas=0;
  const avisar=(metodo)=>{for(const s of suscriptores){try{s[metodo]?.();}catch(e){registrarError(e);}}};
  return Object.freeze({
    anunciar(){anunciadas++;avisar('anunciar');},
    confirmar(){confirmadas++;avisar('confirmar');},
    cancelar(){canceladas++;avisar('cancelar');},
    suscribir(suscriptor){
      if(suscriptor===null||typeof suscriptor!=='object')throw new TypeError('Suscriptor de cambios inválido');
      suscriptores.add(suscriptor);return ()=>{suscriptores.delete(suscriptor);};
    },
    get suscriptores(){return suscriptores.size;},
    get contadores(){return {anunciadas,confirmadas,canceladas};},
  });
}

// Un emisor por pool de conexiones: los comandos, el despachador y el planificador comparten el pool de la aplicación y
// no necesitan que se les pase nada más.
export function emisorDe(pool) {
  let emisor=emisores.get(pool);
  if(!emisor){emisor=crearEmisorCambios();emisores.set(pool,emisor);}
  return emisor;
}
