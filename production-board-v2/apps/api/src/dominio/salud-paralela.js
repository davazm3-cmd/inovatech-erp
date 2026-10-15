import {saludDato} from './inteligencia.js';
import {crearColaConsultas} from '../cola-consultas.js';

// Una conexión auxiliar por aplicación (pool max=1), fuera del pool ocupado por
// las sesiones que esperan el resultado compartido. Mismo rol, base y snapshot;
// no abre lecturas independientes ni cambia el límite de tiempo de SQL.
export async function calcularSaludParalela(c,ctx,auxiliar,{auditoriaInventario=null}={}) {
  // Un perfil distinto no espera detrás de otra evaluación completa. Mantiene
  // su propia conexión/instantánea y puede compartir la auditoría exacta;
  // nunca amplía el pool auxiliar ni ocupa otro turno en él.
  if(auxiliar.totalCount>0&&auxiliar.idleCount===0){
    await c.query('SET LOCAL max_parallel_workers_per_gather=0');
    return saludDato(c,ctx,{auditoriaInventario});
  }
  const segunda=await auxiliar.connect();let descartar=false;
  try {
    const {snapshot}=(await c.query('SELECT pg_export_snapshot() AS snapshot')).rows[0];
    // SET TRANSACTION SNAPSHOT exige un literal. Solo aceptar el identificador
    // hexadecimal que devolvió PostgreSQL; nunca proviene del navegador.
    if(!/^[0-9a-f]+-[0-9a-f]+-[0-9]+$/i.test(snapshot))throw new Error('Identificador de instantánea inválido');
    await segunda.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await segunda.query(`SET TRANSACTION SNAPSHOT '${snapshot}'`);
    // Ya hay dos ejecutores de lectura. Evitar añadir trabajadores internos por
    // consulta sobre las mismas CPU y multiplicar memoria compartida.
    await c.query('SET LOCAL max_parallel_workers_per_gather=0');
    await segunda.query('SET LOCAL max_parallel_workers_per_gather=0');
    let turno=0;
    const colas=[crearColaConsultas(c),crearColaConsultas(segunda)];
    const lecturas={
      cliente:c.cliente??c,
      query(...args){return colas[turno++%2].query(...args);},
      queryMeasured(sql,params,onTiming){
        const lane=turno++%2;
        return colas[lane].queryMeasured(sql,params,tiempos=>onTiming({...tiempos,lane}));
      },
    };
    return await saludDato(lecturas,ctx,{lecturasConcurrentes:true,auditoriaInventario});
  } finally {
    try{await segunda.query('ROLLBACK');}catch{descartar=true;}
    segunda.release(descartar);
  }
}
