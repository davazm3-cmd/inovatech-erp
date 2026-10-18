// Prueba de volumen completa (H-21, PRU-09): genera órdenes con los comandos reales, las reparte en el tiempo y mide las
// lecturas principales contra su presupuesto. Corre DENTRO del arnés, sobre su base de prueba recién sembrada:
//   node dev/erp/entorno-prueba.mjs --caso volumen --sin-servidores -- node dev/erp/volumen/correr.mjs [opciones]
// (npm run erp:volumen). Opciones: --ordenes 2000 --dias 365 --procesos 4 --abiertas <~2 semanas> --salida <json>
//   --solo-medir: no genera ni reparte (base ya generada, p. ej. restaurada de la caché de CI o conservada con --conservar).
// Las demás opciones pasan a medir.mjs (--factor, --usuarios, --repeticiones, --filtro).
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const args = process.argv.slice(2);
const opcion = (nombre, def) => {const i = args.indexOf(nombre); return i >= 0 ? args[i + 1] : def;};
const ordenes = Number(opcion('--ordenes', '2000')), dias = Number(opcion('--dias', '365')), procesos = opcion('--procesos', '4');
// Las órdenes de las últimas ~2 semanas quedan abiertas en estados intermedios (trabajo en curso).
const abiertas = opcion('--abiertas', String(Math.max(1, Math.round(ordenes * 14 / dias))));
const dir = fileURLToPath(new URL('.', import.meta.url));
const paso = (titulo, script, extra) => {
  console.log(`\n── ${titulo}`);
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [`${dir}${script}`, ...extra], {stdio: 'inherit', env: process.env});
  console.log(`── ${titulo}: ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  if (r.status !== 0) process.exit(r.status ?? 1);
};
if (!args.includes('--solo-medir')) {
  paso(`Generar ${ordenes} órdenes con los comandos reales (${procesos} procesos, ${abiertas} abiertas)`, 'generar.mjs',
    ['--ordenes', String(ordenes), '--procesos', procesos, '--abiertas', abiertas]);
  paso(`Repartir en ${dias} días`, 'repartir.mjs', ['--dias', String(dias),...args.filter(a=>['--laborables','--semilla-anterior'].includes(a))]);
}
const pasan = ['--factor', '--usuarios', '--repeticiones', '--filtro', '--salida'].flatMap(o => (opcion(o, null) === null ? [] : [o, opcion(o)]));
paso('Medir las lecturas principales', 'medir.mjs', [...pasan, ...args.filter(a => ['--sin-presupuesto', '--sin-carga', '--sin-meta-salud', '--sin-calentar'].includes(a))]);
