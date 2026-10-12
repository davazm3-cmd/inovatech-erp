// La pausa se mide desde el final del ciclo, como en el protocolo original.
// No recortarla a la frontera evita que un temporizador temprano lance otro ciclo.
export async function ejecutarCadenciaEscrituras({deadline,intervaloMs,escribir,
  ahora=()=>performance.now(),esperar=ms=>new Promise(resolve=>setTimeout(resolve,ms))}) {
  if(!Number.isFinite(deadline)||!Number.isFinite(intervaloMs)||intervaloMs<=0)throw new Error('Cadencia inválida');
  let nextWrite=ahora(),ciclos=0;
  while(nextWrite<deadline){
    while(ahora()<nextWrite)await esperar(nextWrite-ahora());
    if(ahora()>=deadline)break;
    await escribir();ciclos++;
    nextWrite=ahora()+intervaloMs;
  }
  return ciclos;
}
