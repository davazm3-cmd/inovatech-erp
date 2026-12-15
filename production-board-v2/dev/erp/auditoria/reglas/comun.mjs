// Piezas compartidas por las reglas de la auditoría (RAU-62): leer el árbol, analizar JS/JSX y describir un aviso.
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import {parse} from '@babel/parser';
import traverseModulo from '@babel/traverse';

export const traverse = traverseModulo.default ?? traverseModulo;
export const API = 'production-board-v2/apps/api/src', WEB = 'production-board-v2/apps/web/src';

/** Fuente de un árbol del ERP: `raiz` es la carpeta del repositorio. Guarda en memoria lo ya analizado. */
export function abrirFuente(raiz) {
  const textos = new Map(), arboles = new Map(), ilegibles = [];
  const texto = (archivo) => {
    if (!textos.has(archivo)) textos.set(archivo, existsSync(path.join(raiz, archivo)) ? readFileSync(path.join(raiz, archivo), 'utf8') : null);
    return textos.get(archivo);
  };
  const archivos = (carpeta, patron = /\.(js|jsx|mjs)$/) => {
    const base = path.join(raiz, carpeta);
    if (!existsSync(base)) return [];
    return readdirSync(base, {recursive: true}).map((f) => path.posix.join(carpeta, String(f).split(path.sep).join('/'))).filter((f) => patron.test(f) && !f.includes('node_modules/')).sort();
  };
  const arbol = (archivo) => {
    if (!arboles.has(archivo)) {
      let a = null;
      try { a = parse(texto(archivo), {sourceType: 'module', plugins: ['jsx'], errorRecovery: false}); } catch (e) { ilegibles.push(`${archivo}: ${e.message}`); }
      arboles.set(archivo, a);
    }
    return arboles.get(archivo);
  };
  return {raiz, texto, archivos, arbol, ilegibles};
}

export const codigo = (f, archivo, nodo, largo = 200) => f.texto(archivo).slice(nodo.start, nodo.end).replace(/\s+/g, ' ').slice(0, largo);
export const aviso = (f, archivo, nodo, mensaje) => ({archivo, linea: nodo.loc.start.line, mensaje, codigo: codigo(f, archivo, nodo)});

/** Recorre los archivos de una carpeta que contienen `pista` y junta los avisos de `visitar(archivo, arbol, avisar)`. */
export function recorrer(f, carpetas, pista, visitar) {
  const avisos = [];
  for (const archivo of carpetas.flatMap((c) => f.archivos(c))) {
    if (!pista.test(f.texto(archivo))) continue;
    const a = f.arbol(archivo);
    if (a) visitar(archivo, a, (nodo, mensaje) => avisos.push(aviso(f, archivo, nodo, mensaje)));
  }
  return avisos;
}

/** Texto de una cadena o plantilla, con cada interpolación como ${…}. */
export const textoSql = (n) => (n.type === 'TemplateLiteral' ? n.quasis.map((q) => q.value.cooked ?? q.value.raw).join('${…}') : n.value);
