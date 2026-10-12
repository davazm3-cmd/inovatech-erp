// El registro de Salud guarda una marca por transacción, sin tabla ni actor.
// Estas señales sólo identifican filas que aún son visibles al terminar el ensayo.
export const TABLAS_SENALES=Object.freeze({
  dispatcher:['event_deliveries'],
  planificador:['scheduler_runs'],
  preparacion:['users','user_roles'],
  negocio:['orders','order_admin','works','work_versions'],
});

export function atribuirMarca({xid,horizonteInicial,senales,escrituraConfirmada=false}) {
  if(BigInt(xid)<=BigInt(horizonteInicial))return 'preparacion';
  const presentes=Object.entries(senales).filter(([,filas])=>filas>0).map(([nombre])=>nombre);
  const dispatcher=presentes.some(t=>TABLAS_SENALES.dispatcher.includes(t));
  const planificador=presentes.some(t=>TABLAS_SENALES.planificador.includes(t));
  const negocio=presentes.some(t=>TABLAS_SENALES.negocio.includes(t));
  if(escrituraConfirmada)return dispatcher||planificador?'sin_atribuir':'escritura_usuario';
  if([dispatcher,planificador,negocio].filter(Boolean).length!==1)return 'sin_atribuir';
  return dispatcher?'dispatcher':planificador?'planificador':'negocio';
}

export function resumirMarcas(marcas,horizonteInicial) {
  const resultado={preparacion:0,dispatcher:0,planificador:0,escritura_usuario:0,negocio:0,sin_atribuir:0};
  for(const marca of marcas)resultado[atribuirMarca({...marca,horizonteInicial,
    escrituraConfirmada:marca.escritura_confirmada??false})]++;
  return resultado;
}

// El incumplimiento del SLA es un resultado válido del diagnóstico. Una ronda
// ausente o un sondeo fallido sí impide usarlo como evidencia de atribución.
export function diagnosticoValido({muestras,erroresMedicion}) {
  return Number.isInteger(muestras)&&muestras>0&&erroresMedicion.length===0;
}
