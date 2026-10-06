import {readdir} from 'node:fs/promises';

// Registro de ámbitos de configuración versionada (settings_versions). Cada archivo de este directorio exporta
// AMBITOS = {'modulo.ambito': {titulo, modulo, leer: [permisos], escribir: [permisos], esquema: zod estricto}}.
// Un ámbito sin versión vigente significa "no configurado": los comandos que lo necesitan responden
// 409 CONFIGURACION_PENDIENTE y las consultas lo informan; nunca hay valores por defecto en el código.
const AMBITOS = {};
{
  const dir = new URL('./', import.meta.url);
  const files = (await readdir(dir)).filter(f => f !== 'index.js' && /^[a-z0-9_-]+\.js$/.test(f)).sort();
  for (const file of files) {
    const mod = await import(new URL(file, dir).href);
    for (const [scope, def] of Object.entries(mod.AMBITOS ?? {})) {
      if (AMBITOS[scope]) throw new Error(`Ámbito de configuración duplicado: ${scope}`);
      if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(scope) || !def.esquema || !def.leer?.length || !def.escribir?.length) {
        throw new Error(`Ámbito de configuración inválido: ${scope}`);
      }
      AMBITOS[scope] = Object.freeze({...def, scope});
    }
  }
}
export function ambito(scope) {return AMBITOS[scope] ?? null;}
export function ambitos() {return Object.values(AMBITOS);}
