// Registro de entidades que admiten archivos adjuntos. Cada módulo declara, al registrarse, quién puede leer, subir
// y retirar archivos de su entidad y cómo comprobar que la entidad existe en el laboratorio. La descarga siempre
// vuelve a autorizar contra la entidad dueña: no hay URL ni token de almacenamiento.
const ENTIDADES = new Map();

export function registrarEntidadArchivo(entity, def) {
  if (!/^[a-z_]{1,60}$/.test(entity)) throw new Error(`Entidad de archivo inválida: ${entity}`);
  // El registro es por proceso: otra instancia de la app (pruebas, reinicio en proceso) vuelve a registrar el mismo
  // módulo; dos módulos distintos con la misma entidad siguen siendo un error de arranque.
  const previa = ENTIDADES.get(entity);
  if (previa && previa.modulo !== def.modulo) throw new Error(`Entidad de archivo duplicada: ${entity} (${previa.modulo} y ${def.modulo})`);
  if (!def.leer?.length || !def.subir?.length || !def.retirar?.length || typeof def.existe !== 'function') throw new Error(`Definición incompleta: ${entity}`);
  ENTIDADES.set(entity, Object.freeze({...def, entity}));
}
export function entidadArchivo(entity) {return ENTIDADES.get(entity) ?? null;}
// Unión de los permisos de una acción (leer, subir, retirar) en todas las entidades registradas: quien no tiene ninguno
// recibe 403 antes de consultar si un archivo existe.
export function permisosArchivo(accion) {return [...new Set([...ENTIDADES.values()].flatMap(d => d[accion]))];}

// Tipos admitidos: extensión → tipo MIME y comprobación de firma del contenido. Lo que no coincide se rechaza.
const ascii = (buf, start, text) => buf.length >= start + text.length && buf.toString('latin1', start, start + text.length) === text;
export const TIPOS = Object.freeze({
  png: {mime: 'image/png', firma: b => b.length > 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a},
  jpg: {mime: 'image/jpeg', firma: b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff},
  jpeg: {mime: 'image/jpeg', firma: b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff},
  webp: {mime: 'image/webp', firma: b => ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')},
  pdf: {mime: 'application/pdf', firma: b => ascii(b, 0, '%PDF-')},
  // STL ASCII empieza con "solid"; el binario tiene cabecera de 80 bytes + número de triángulos coherente con el tamaño.
  stl: {mime: 'model/stl', firma: b => ascii(b, 0, 'solid') || (b.length >= 84 && 84 + b.readUInt32LE(80) * 50 === b.length)},
  ply: {mime: 'application/x-ply', firma: b => ascii(b, 0, 'ply')},
  dcm: {mime: 'application/dicom', firma: b => ascii(b, 128, 'DICM')},
});
export function extension(fileName) {
  const m = /\.([A-Za-z0-9]{2,5})$/.exec(fileName);
  return m ? m[1].toLowerCase() : null;
}
