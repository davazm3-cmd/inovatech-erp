// Retención de las marcas de Historial (269, history_change_purge; David 2026-12-12). history_changes y history_change_days
// solo admitían altas y crecían sin límite. Con el proceso servidor, un temporizador llama la retención: la primera vez poco
// después de arrancar (las marcas de las instancias anteriores ya no le sirven a nadie; se borran cuando se juntan las
// suficientes) y luego una vez al día. Solo borra si se
// juntaron al menos `minimo` marcas que sobran, por tandas de `lote` en transacciones cortas (cada una deja su propia marca, y
// con ella un recálculo de Historial; por eso no corre por unas cuantas filas). Con varias instancias de la API solo una lo
// hace: bloqueo consultivo de sesión sin esperar, como la limpieza de cortes de lectura (consultas-lectura.js).
const BLOQUEO = "hashtext('historial.retencion')";
export const RETENCION_HISTORIAL = Object.freeze({primeraMs: 10 * 60_000, cadaMs: 24 * 3_600_000, minimo: 50_000, lote: 20_000, maxTandas: 200});

export function iniciarRetencionHistorial(pool, opciones = {}) {
  const {primeraMs, cadaMs, minimo, lote, maxTandas} = {...RETENCION_HISTORIAL, ...opciones};
  const registrar = opciones.registrar ?? (() => {});
  let activa = null, detenida = false, intervalo = null;
  const pasada = async () => {
    const c = await pool.connect(); let fallo;
    try {
      if (!(await c.query(`SELECT pg_try_advisory_lock(${BLOQUEO}) AS ok`)).rows[0].ok) return null;
      try {
        let borradas = 0;
        for (let i = 0; i < maxTandas && !detenida; i++) {
          const n = (await c.query('SELECT public.history_change_purge($1,$2) AS n', [minimo, lote])).rows[0].n;
          borradas += n;
          // Con menos de un lote por tabla ya no quedan `minimo` marcas que sobren (o no había): termina.
          if (n < lote) break;
        }
        return borradas;
      } finally { await c.query(`SELECT pg_advisory_unlock(${BLOQUEO})`).catch(e => { fallo = e; }); }
    } catch (e) { fallo = e; throw e; }
    // Si no se pudo soltar el bloqueo, la conexión se descarta: al cerrarse, Postgres lo suelta.
    finally { c.release(fallo); }
  };
  const tick = () => {
    if (activa || detenida) return;
    activa = pasada().then(n => { if (n) registrar({nivel: 'info', evento: 'historial_marcas_retenidas', filas: n}); },
      e => registrar({nivel: 'aviso', evento: 'historial_retencion_fallo', codigo: e.code ?? null})).finally(() => { activa = null; });
  };
  const primera = setTimeout(() => { tick(); intervalo = setInterval(tick, cadaMs); intervalo.unref(); }, primeraMs);
  primera.unref();
  return {pasada, async stop() { if (detenida) return; detenida = true; clearTimeout(primera); clearInterval(intervalo); await activa; }};
}
