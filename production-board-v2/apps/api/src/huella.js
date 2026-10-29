import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

// Huella del código (David, 2026-10-29): hash del árbol de production-board-v2 en Git. Es la misma en dev y en main
// cuando tienen los mismos archivos, aunque sus commits de fusión sean distintos; `npm run erp:sincronizar` la compara
// en local, dev, main y Railway. Las imágenes de Railway no llevan .git: el despliegue escribe huella-codigo.json.
const raiz = fileURLToPath(new URL('../../..', import.meta.url));
const archivo = new URL('./huella-codigo.json', import.meta.url);

export function huellaCodigo(dir = raiz) {
  try {
    const {huella} = JSON.parse(readFileSync(archivo, 'utf8'));
    if (/^[0-9a-f]{12,40}$/.test(huella)) return huella.slice(0, 12);
  } catch {
    // Sin archivo: copia de trabajo con Git.
  }
  try {
    const git = (...args) => execFileSync('git', ['-C', dir, ...args], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim();
    const arbol = git('rev-parse', 'HEAD:./').slice(0, 12);
    // Con cambios sin commit el árbol no describe lo que corre: se marca para que la comparación falle.
    return git('status', '--porcelain', '--', '.') ? `${arbol}+cambios` : arbol;
  } catch {
    return 'desconocida';
  }
}
