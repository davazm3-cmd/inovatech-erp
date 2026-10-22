import {inflateRawSync, deflateRawSync, crc32} from 'node:zlib';

// Filtro de seguridad para libros de Excel (.xlsx) que entran al ERP (respuesta 25 del cuestionario de Captura, David
// 2026-10-22: «que no se acepten archivos modificados, debe haber un filtro que no acepte archivos con macros, con código
// malicioso, etc.»). Sin dependencias: lector de zip estricto sobre node:zlib y lector propio del XML de hoja.
//
// Orden de las comprobaciones (cada rechazo lanza RechazoArchivo con un motivo estable y un texto claro; nada se guarda):
//   1. nombre y extensión (solo .xlsx), tamaño y firma de los primeros bytes, ANTES de abrir el contenido;
//   2. directorio del zip leído SIN descomprimir: entradas, tamaños declarados, razón de compresión, rutas, cifrado,
//      duplicados y datos traslapados; solo entonces se descomprime, con tope por entrada, y se verifica el CRC;
//   3. contenido: partes de macros, ActiveX, OLE, vínculos externos e interfaz personalizada; tipos de contenido; relaciones
//      externas; XML con DOCTYPE/ENTITY (XXE); fórmulas; tipos de celda; textos que empiezan como fórmula.
// El libro nunca se ejecuta ni se abre con una biblioteca de Excel: solo se leen los textos y números de la hoja «Clientes».

export const LIMITES = Object.freeze({
  bytes: 5 * 1024 * 1024, entradas: 200, descomprimido: 50 * 1024 * 1024, razon: 100, razonDesde: 64 * 1024,
  filas: 2001, columnas: 30, textoCelda: 10000,
});

export class RechazoArchivo extends Error {
  constructor(motivo, mensaje) {super(mensaje);this.motivo = motivo;}
}
const rechazar = (motivo, mensaje) => {throw new RechazoArchivo(motivo, mensaje);};

// ── 1. Nombre, tamaño y firma ───────────────────────────────────────────────────────────────────────────────
const EXTENSIONES_RECHAZADAS = {
  xlsm: ['MACROS', 'Los libros con macros (.xlsm) no se aceptan. Guarde el archivo como «Libro de Excel (.xlsx)» sin macros.'],
  xlsb: ['FORMATO_NO_ADMITIDO', 'El formato binario (.xlsb) no se acepta. Guarde el archivo como «Libro de Excel (.xlsx)».'],
  xls: ['FORMATO_NO_ADMITIDO', 'El formato antiguo (.xls) puede ocultar macros y no se acepta. Guarde el archivo como «Libro de Excel (.xlsx)».'],
  xltm: ['MACROS', 'Las plantillas con macros (.xltm) no se aceptan.'],
  csv: ['FORMATO_NO_ADMITIDO', 'Solo se aceptan libros de Excel (.xlsx), no archivos de texto (.csv).'],
};
const OLE = Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]);
const ZIP = Buffer.from([0x50, 0x4B, 0x03, 0x04]);

export function revisarEnvoltura({nombre, contenido}) {
  if (typeof nombre !== 'string' || !nombre.trim() || nombre.length > 255 || /[\0-\x1f]/.test(nombre)) rechazar('NOMBRE_INVALIDO', 'El nombre del archivo no es válido.');
  const ext = /\.([^.\\/]+)$/.exec(nombre.trim())?.[1]?.toLowerCase() ?? '';
  if (EXTENSIONES_RECHAZADAS[ext]) rechazar(...EXTENSIONES_RECHAZADAS[ext]);
  if (ext !== 'xlsx') rechazar('FORMATO_NO_ADMITIDO', 'Solo se aceptan libros de Excel con extensión .xlsx.');
  if (!Buffer.isBuffer(contenido) || !contenido.length) rechazar('ARCHIVO_VACIO', 'El archivo está vacío.');
  if (contenido.length > LIMITES.bytes) rechazar('ARCHIVO_GRANDE', `El archivo pesa más de ${LIMITES.bytes / 1048576} MiB.`);
  if (contenido.subarray(0, 8).equals(OLE)) rechazar('FORMATO_NO_ADMITIDO', 'El contenido es un documento antiguo de Office (OLE), que puede ocultar macros, aunque el nombre diga .xlsx.');
  if (!contenido.subarray(0, 4).equals(ZIP)) rechazar('FORMATO_NO_ADMITIDO', 'El contenido no es un libro de Excel (.xlsx): el nombre no coincide con el archivo.');
}

// ── 2. Zip estricto ─────────────────────────────────────────────────────────────────────────────────────────
function nombreSeguro(nombre) {
  if (!nombre || /[\0-\x1f\\]/.test(nombre) || nombre.startsWith('/') || /^[A-Za-z]:/.test(nombre) || nombre.split('/').includes('..') || nombre.includes('//')) {
    rechazar('RUTA_PELIGROSA', `El archivo contiene una ruta interna no permitida («${nombre.replace(/[^\x20-\x7e]/g, '?').slice(0, 80)}»).`);
  }
}

export function leerZip(buf) {
  const fin = buf.length;
  let eocd = -1;
  for (let p = fin - 22; p >= Math.max(0, fin - 22 - 65535); p--) {
    if (buf.readUInt32LE(p) === 0x06054b50 && p + 22 + buf.readUInt16LE(p + 20) === fin) {eocd = p;break;}
  }
  if (eocd < 0) rechazar('ZIP_CORRUPTO', 'El archivo no es un zip válido.');
  const disco = buf.readUInt16LE(eocd + 4), discoDir = buf.readUInt16LE(eocd + 6), enDisco = buf.readUInt16LE(eocd + 8), total = buf.readUInt16LE(eocd + 10);
  const tamDir = buf.readUInt32LE(eocd + 12), offDir = buf.readUInt32LE(eocd + 16);
  if (total === 0xFFFF || tamDir === 0xFFFFFFFF || offDir === 0xFFFFFFFF) rechazar('ZIP_CORRUPTO', 'Los zip de formato ampliado (zip64) no se aceptan.');
  if (disco || discoDir || enDisco !== total || offDir + tamDir > eocd) rechazar('ZIP_CORRUPTO', 'El directorio del zip es inconsistente.');
  if (total > LIMITES.entradas) rechazar('ZIP_ENTRADAS', `El archivo tiene ${total} partes internas; el máximo es ${LIMITES.entradas}.`);
  const entradas = [], vistos = new Set();
  let p = offDir, suma = 0;
  for (let i = 0; i < total; i++) {
    if (p + 46 > offDir + tamDir || buf.readUInt32LE(p) !== 0x02014b50) rechazar('ZIP_CORRUPTO', 'El directorio del zip está dañado.');
    const flags = buf.readUInt16LE(p + 8), metodo = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const ln = buf.readUInt16LE(p + 28), le = buf.readUInt16LE(p + 30), lc = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    if (p + 46 + ln + le + lc > offDir + tamDir) rechazar('ZIP_CORRUPTO', 'El directorio del zip está dañado.');
    const nombre = buf.toString('utf8', p + 46, p + 46 + ln);
    p += 46 + ln + le + lc;
    nombreSeguro(nombre);
    const clave = nombre.toLowerCase();
    if (vistos.has(clave)) rechazar('ZIP_DUPLICADOS', `El archivo repite la parte interna «${nombre.slice(0, 80)}».`);
    vistos.add(clave);
    if (flags & 0x41) rechazar('ZIP_CIFRADO', 'El archivo tiene partes cifradas con contraseña.');
    if (csize === 0xFFFFFFFF || usize === 0xFFFFFFFF) rechazar('ZIP_CORRUPTO', 'Los zip de formato ampliado (zip64) no se aceptan.');
    if (metodo !== 0 && metodo !== 8) rechazar('ZIP_CORRUPTO', 'El archivo usa un método de compresión no admitido.');
    if (nombre.endsWith('/')) {
      if (usize || csize) rechazar('ZIP_CORRUPTO', 'El directorio del zip es inconsistente.');
      continue;
    }
    suma += usize;
    if (suma > LIMITES.descomprimido) rechazar('ZIP_BOMBA', `El contenido descomprimido supera ${LIMITES.descomprimido / 1048576} MiB.`);
    if (usize >= LIMITES.razonDesde && (csize === 0 || usize / csize > LIMITES.razon)) {
      rechazar('ZIP_BOMBA', `La parte «${nombre.slice(0, 80)}» se comprime más de ${LIMITES.razon} a 1: se rechaza por posible bomba de compresión.`);
    }
    if (metodo === 0 && csize !== usize) rechazar('ZIP_CORRUPTO', 'El directorio del zip es inconsistente.');
    entradas.push({nombre, flags, metodo, crc, csize, usize, off});
  }
  // Datos: cada parte vive en su propio tramo; los tramos traslapados son la forma de los zip «quine» y bombas recursivas.
  const tramos = [];
  for (const e of entradas) {
    if (e.off + 30 > offDir || buf.readUInt32LE(e.off) !== 0x04034b50) rechazar('ZIP_CORRUPTO', 'Una parte del zip está dañada.');
    const ln = buf.readUInt16LE(e.off + 26), le = buf.readUInt16LE(e.off + 28);
    if (buf.toString('utf8', e.off + 30, e.off + 30 + ln) !== e.nombre) rechazar('ZIP_CORRUPTO', 'El nombre de una parte no coincide con el directorio del zip.');
    e.inicio = e.off + 30 + ln + le;
    if (e.inicio + e.csize > offDir) rechazar('ZIP_CORRUPTO', 'Una parte del zip se sale del archivo.');
    tramos.push([e.off, e.inicio + e.csize]);
  }
  tramos.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < tramos.length; i++) if (tramos[i][0] < tramos[i - 1][1]) rechazar('ZIP_TRASLAPE', 'Las partes internas del archivo se traslapan.');
  return entradas.map(e => {
    const crudo = buf.subarray(e.inicio, e.inicio + e.csize);
    let datos;
    try {datos = e.metodo === 0 ? Buffer.from(crudo) : inflateRawSync(crudo, {maxOutputLength: e.usize + 1});}
    catch {rechazar('ZIP_BOMBA', `La parte «${e.nombre.slice(0, 80)}» no se descomprime al tamaño que declara.`);}
    if (datos.length !== e.usize || crc32(datos) !== e.crc) rechazar('ZIP_CORRUPTO', `La parte «${e.nombre.slice(0, 80)}» está dañada o fue alterada.`);
    return {nombre: e.nombre, datos};
  });
}

// Escritor mínimo (plantilla descargable y archivos de prueba). `opciones` por entrada: {metodo:'store'|'deflate', flags}.
export function crearZip(entradas) {
  const locales = [], centrales = [];
  let off = 0;
  for (const {nombre, datos, metodo = 'deflate', flags = 0} of entradas) {
    const d = Buffer.isBuffer(datos) ? datos : Buffer.from(datos), n = Buffer.from(nombre, 'utf8');
    const c = metodo === 'store' ? d : deflateRawSync(d, {level: 9}), m = metodo === 'store' ? 0 : 8, crc = crc32(d);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0);l.writeUInt16LE(20, 4);l.writeUInt16LE(flags | 0x0800, 6);l.writeUInt16LE(m, 8);l.writeUInt32LE(0x58210000, 10);
    l.writeUInt32LE(crc, 14);l.writeUInt32LE(c.length, 18);l.writeUInt32LE(d.length, 22);l.writeUInt16LE(n.length, 26);
    const z = Buffer.alloc(46);
    z.writeUInt32LE(0x02014b50, 0);z.writeUInt16LE(20, 4);z.writeUInt16LE(20, 6);z.writeUInt16LE(flags | 0x0800, 8);z.writeUInt16LE(m, 10);z.writeUInt32LE(0x58210000, 12);
    z.writeUInt32LE(crc, 16);z.writeUInt32LE(c.length, 20);z.writeUInt32LE(d.length, 24);z.writeUInt16LE(n.length, 28);z.writeUInt32LE(off, 42);
    locales.push(l, n, c);centrales.push(z, n);
    off += 30 + n.length + c.length;
  }
  const dir = Buffer.concat(centrales), fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);fin.writeUInt16LE(entradas.length, 8);fin.writeUInt16LE(entradas.length, 10);fin.writeUInt32LE(dir.length, 12);fin.writeUInt32LE(off, 16);
  return Buffer.concat([...locales, dir, fin]);
}

// ── 3. XML estricto ─────────────────────────────────────────────────────────────────────────────────────────
// Solo se admiten elementos con atributos entre comillas, texto y las cinco entidades predefinidas más referencias numéricas.
// Cualquier otra construcción (DOCTYPE, ENTITY, CDATA, comentarios, instrucciones de proceso salvo la declaración inicial) se
// rechaza antes de leer valores.
const ENTIDADES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};
function decodificar(texto) {
  return texto.replace(/&(#x[0-9A-Fa-f]{1,6}|#[0-9]{1,7}|[A-Za-z]+);/g, (_, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!(cp === 9 || cp === 10 || cp === 13 || (cp >= 32 && cp <= 0xD7FF) || (cp >= 0xE000 && cp <= 0x10FFFF && cp !== 0xFFFE && cp !== 0xFFFF))) rechazar('XML_INVALIDO', 'El libro contiene un carácter no permitido.');
      return String.fromCodePoint(cp);
    }
    if (!(e in ENTIDADES)) rechazar('XXE', 'El libro declara o usa entidades XML propias (posible ataque XXE).');
    return ENTIDADES[e];
  });
}
export function revisarXml(nombre, datos) {
  if ((datos[0] === 0xFF && datos[1] === 0xFE) || (datos[0] === 0xFE && datos[1] === 0xFF)) rechazar('XML_INVALIDO', `La parte «${nombre}» no está en UTF-8.`);
  let xml = datos.toString('utf8');
  if (xml.charCodeAt(0) === 0xFEFF) xml = xml.slice(1);
  if (/<!\s*(DOCTYPE|ENTITY|ELEMENT|ATTLIST|NOTATION)/i.test(xml)) rechazar('XXE', `La parte «${nombre}» declara un DOCTYPE o una entidad XML (posible ataque XXE).`);
  const decl = /^<\?xml\b[^>]*\?>/.exec(xml);
  if (decl) {
    const cod = /encoding\s*=\s*["']([^"']+)["']/i.exec(decl[0])?.[1];
    if (cod && !/^utf-?8$/i.test(cod)) rechazar('XML_INVALIDO', `La parte «${nombre}» no está en UTF-8.`);
    xml = xml.slice(decl[0].length);
  }
  if (/<\?|<!|\0/.test(xml)) rechazar('XML_INVALIDO', `La parte «${nombre}» contiene construcciones XML no admitidas.`);
  return xml;
}
const ETIQUETA = /<(\/)?([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/)?>|([^<]+)/y;
const ATRIBUTO = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/g;
export function* tokensXml(xml, nombre = 'xml') {
  ETIQUETA.lastIndex = 0;
  const pila = [];
  while (ETIQUETA.lastIndex < xml.length) {
    const m = ETIQUETA.exec(xml);
    if (!m) rechazar('XML_INVALIDO', `La parte «${nombre}» no es un XML bien formado.`);
    if (m[5] !== undefined) {yield {tipo: 'texto', texto: decodificar(m[5])};continue;}
    const nom = m[2].split(':').pop();
    if (m[1]) {
      if (pila.pop() !== nom) rechazar('XML_INVALIDO', `La parte «${nombre}» no es un XML bien formado.`);
      yield {tipo: 'cierre', nom};
      continue;
    }
    const attrs = {};
    for (const a of m[3].matchAll(ATRIBUTO)) attrs[a[1].split(':').pop()] = decodificar(a[2] ?? a[3]);
    yield {tipo: 'apertura', nom, attrs, propia: !!m[4]};
    if (m[4]) yield {tipo: 'cierre', nom};
    else pila.push(nom);
  }
  if (pila.length) rechazar('XML_INVALIDO', `La parte «${nombre}» no es un XML bien formado.`);
}

// ── 4. Contenido del libro ──────────────────────────────────────────────────────────────────────────────────
const RUTAS_PROHIBIDAS = [
  [/vbaproject|vbadata/i, 'MACROS', 'El libro contiene macros (proyecto VBA).'],
  [/^xl\/macrosheets\//i, 'MACROS', 'El libro contiene hojas de macros de Excel 4.'],
  [/^xl\/dialogsheets\//i, 'MACROS', 'El libro contiene hojas de diálogo.'],
  [/^xl\/activex\//i, 'ACTIVEX', 'El libro contiene controles ActiveX.'],
  [/^xl\/ctrlprops\//i, 'ACTIVEX', 'El libro contiene controles de formulario.'],
  [/^xl\/embeddings\//i, 'OBJETOS_INCRUSTADOS', 'El libro contiene objetos incrustados.'],
  [/oleobject/i, 'OBJETOS_INCRUSTADOS', 'El libro contiene objetos OLE.'],
  [/^xl\/externallinks\//i, 'VINCULOS_EXTERNOS', 'El libro contiene vínculos a otros libros.'],
  [/^customui\//i, 'INTERFAZ_PERSONALIZADA', 'El libro contiene una cinta de opciones personalizada.'],
  [/\.(exe|dll|com|bat|cmd|ps1|vbs|vbe|js|jse|wsf|hta|scr|lnk|jar|sh|html?|svg|swf|msi)$/i, 'EJECUTABLE', 'El libro contiene un archivo ejecutable o de código.'],
];
const TIPOS_PROHIBIDOS = /macroEnabled|vnd\.ms-office\.vbaProject|activeX|oleObject/i;
const TIPOS_CELDA = new Set(['s', 'inlineStr', 'str', 'n', 'b']);
const NUMERO = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const TELEFONICO = /^[+-][0-9 ().\/-]*$/;
const NUMERO_TEXTO = /^[+-]?\d+(\.\d+)?$/;

function columnaDe(ref) {
  const letras = /^([A-Z]{1,3})([0-9]{1,7})$/.exec(ref ?? '');
  if (!letras) rechazar('XML_INVALIDO', 'Una celda tiene una referencia inválida.');
  let n = 0;
  for (const ch of letras[1]) n = n * 26 + ch.charCodeAt(0) - 64;
  return {columna: n, fila: Number(letras[2])};
}
function comprobarTexto(ref, texto) {
  if (texto.length > LIMITES.textoCelda) rechazar('CELDA_GRANDE', `La celda ${ref} tiene más de ${LIMITES.textoCelda} caracteres.`);
  // Se admite «+» o «-» inicial solo si el resto no tiene letras ni «=» ni «@» (teléfono «+52 55 1234 5678», celda «-»).
  if (/^[=+\-@\t\r]/.test(texto) && !NUMERO_TEXTO.test(texto) && !TELEFONICO.test(texto)) {
    rechazar('FORMULA_EN_TEXTO', `La celda ${ref} empieza con «${texto[0] === '\t' || texto[0] === '\r' ? 'un carácter de control' : texto[0]}», que Excel interpretaría como fórmula. Quite ese carácter.`);
  }
}
function cadenasCompartidas(xml, nombre) {
  const lista = [];
  let actual = null, dentroT = false, fonetica = 0;
  for (const t of tokensXml(xml, nombre)) {
    if (t.tipo === 'apertura') {
      if (t.nom === 'si') actual = '';
      else if (t.nom === 'rPh') fonetica++;
      else if (t.nom === 't' && actual !== null && !fonetica) dentroT = true;
    } else if (t.tipo === 'cierre') {
      if (t.nom === 'si') {lista.push(actual);actual = null;}
      else if (t.nom === 'rPh') fonetica--;
      else if (t.nom === 't') dentroT = false;
    } else if (dentroT) actual += t.texto;
  }
  return lista;
}
// Devuelve las filas de la hoja como Map(columna→texto) y rechaza fórmulas, tipos no admitidos y textos con forma de fórmula.
function leerHoja(xml, nombre, compartidas) {
  const filas = [];
  let celda = null, campo = null, textoV = '', textoIs = '', enIs = false, fonetica = 0;
  for (const t of tokensXml(xml, nombre)) {
    if (t.tipo === 'apertura') {
      if (t.nom === 'f') rechazar('FORMULA', `La hoja «${nombre}» contiene fórmulas. Pegue solo valores (Pegado especial › Valores).`);
      if (t.nom === 'c') {
        const {columna, fila} = columnaDe(t.attrs.r);
        const tipo = t.attrs.t ?? 'n';
        if (!TIPOS_CELDA.has(tipo)) rechazar('TIPO_CELDA', `La celda ${t.attrs.r} usa un tipo de dato no admitido («${tipo}»).`);
        if (columna > LIMITES.columnas || fila > LIMITES.filas) rechazar('HOJA_GRANDE', `La hoja excede ${LIMITES.filas - 1} clientes o ${LIMITES.columnas} columnas.`);
        celda = {ref: t.attrs.r, columna, fila, tipo};textoV = '';textoIs = '';
      } else if (celda && t.nom === 'v') campo = 'v';
      else if (celda && t.nom === 'is') enIs = true;
      else if (celda && enIs && t.nom === 'rPh') fonetica++;
      else if (celda && enIs && t.nom === 't' && !fonetica) campo = 'is';
    } else if (t.tipo === 'cierre') {
      if (t.nom === 'v' || t.nom === 't') campo = null;
      else if (t.nom === 'rPh') fonetica--;
      else if (t.nom === 'is') enIs = false;
      else if (t.nom === 'c' && celda) {
        let valor = null;
        if (celda.tipo === 'inlineStr') valor = textoIs;
        else if (textoV !== '') {
          if (celda.tipo === 's') {
            const i = Number(textoV);
            if (!Number.isInteger(i) || i < 0 || i >= compartidas.length) rechazar('XML_INVALIDO', `La celda ${celda.ref} apunta a un texto inexistente.`);
            valor = compartidas[i];
          } else if (celda.tipo === 'n') {
            if (!NUMERO.test(textoV.trim())) rechazar('TIPO_CELDA', `La celda ${celda.ref} no tiene un número válido.`);
            valor = textoV.trim();
          } else if (celda.tipo === 'b') {
            if (textoV !== '0' && textoV !== '1') rechazar('TIPO_CELDA', `La celda ${celda.ref} no tiene un valor lógico válido.`);
            valor = textoV;
          } else valor = textoV;
        }
        if (valor !== null && (celda.tipo === 's' || celda.tipo === 'inlineStr' || celda.tipo === 'str')) comprobarTexto(celda.ref, valor);
        if (valor !== null && valor !== '') {
          (filas[celda.fila] ??= new Map()).set(celda.columna, valor);
        }
        celda = null;campo = null;
      }
    } else if (celda && campo === 'v') textoV += t.texto;
    else if (celda && campo === 'is') textoIs += t.texto;
  }
  return filas;
}
function relaciones(xml, nombre) {
  const mapa = new Map();
  for (const t of tokensXml(xml, nombre)) {
    if (t.tipo !== 'apertura' || t.nom !== 'Relationship') continue;
    // Excel convierte en hipervínculo los correos y URLs tecleados: se admiten solo en las hojas, solo de tipo hyperlink y solo
    // mailto:, http: o https: (el ERP no sigue enlaces; únicamente lee el texto de la celda). Todo lo demás se rechaza.
    const externa = (t.attrs.TargetMode ?? '').toLowerCase() === 'external';
    const hiperenlaceSeguro = /^xl\/worksheets\/_rels\/[^/]+\.rels$/i.test(nombre) && /\/relationships\/hyperlink$/i.test(t.attrs.Type ?? '') && /^(mailto:|https?:)/i.test((t.attrs.Target ?? '').trim());
    if (externa && !hiperenlaceSeguro) rechazar('VINCULOS_EXTERNOS', `La parte «${nombre}» enlaza a un recurso externo (${(t.attrs.Target ?? '').slice(0, 60)}).`);
    mapa.set(t.attrs.Id, t.attrs.Target);
  }
  return mapa;
}

// Revisa el archivo completo y devuelve las filas de la hoja `hoja` como arreglos de texto (columna 1 = índice 0). Lanza
// RechazoArchivo ante cualquier hallazgo; nunca devuelve parcialmente.
export function leerLibroSeguro({nombre, contenido, hoja}) {
  revisarEnvoltura({nombre, contenido});
  const partes = new Map();
  for (const {nombre: n, datos} of leerZip(contenido)) {
    for (const [patron, motivo, texto] of RUTAS_PROHIBIDAS) {
      if (patron.test(n) && !(/\.bin$/i.test(n) && /^xl\/printerSettings\//i.test(n) && patron === RUTAS_PROHIBIDAS[0][0])) rechazar(motivo, `${texto} Guárdelo como libro .xlsx sin ese contenido.`);
    }
    partes.set(n, datos);
  }
  if (!partes.has('[Content_Types].xml') || !partes.has('xl/workbook.xml')) rechazar('NO_ES_LIBRO', 'El archivo no es un libro de Excel (.xlsx) válido.');
  const xmls = new Map();
  for (const [n, datos] of partes) if (/\.(xml|rels)$/i.test(n)) xmls.set(n, revisarXml(n, datos));
  if (TIPOS_PROHIBIDOS.test(xmls.get('[Content_Types].xml'))) rechazar('MACROS', 'El libro declara macros, controles ActiveX u objetos OLE en sus tipos de contenido.');
  for (const [n, xml] of xmls) if (/\.rels$/i.test(n)) relaciones(xml, n);
  // Hoja pedida: nombre en workbook.xml → relación → parte.
  const rels = relaciones(xmls.get('xl/_rels/workbook.xml.rels') ?? '<Relationships/>', 'xl/_rels/workbook.xml.rels');
  let destino = null;
  for (const t of tokensXml(xmls.get('xl/workbook.xml'), 'xl/workbook.xml')) {
    if (t.tipo === 'apertura' && t.nom === 'sheet' && t.attrs.name === hoja) destino = rels.get(t.attrs.id);
  }
  if (!destino) rechazar('HOJA_AUSENTE', `El libro no tiene una hoja llamada «${hoja}». Use la plantilla del ERP.`);
  const ruta = destino.startsWith('/') ? destino.slice(1) : `xl/${destino}`;
  if (!/^xl\/worksheets\/[A-Za-z0-9_-]+\.xml$/.test(ruta) || !xmls.has(ruta)) rechazar('NO_ES_LIBRO', 'La hoja del libro no es una hoja de cálculo válida.');
  const compartidas = xmls.has('xl/sharedStrings.xml') ? cadenasCompartidas(xmls.get('xl/sharedStrings.xml'), 'xl/sharedStrings.xml') : [];
  let filas = null;
  // Todas las hojas se revisan (fórmulas y tipos), no solo la que se lee: una hoja oculta no debe pasar.
  for (const [n, xml] of xmls) {
    if (!/^xl\/worksheets\/[^/]+\.xml$/.test(n)) continue;
    const leidas = leerHoja(xml, n, compartidas);
    if (n === ruta) filas = leidas;
  }
  return filas.map(f => f ? Array.from({length: Math.max(...f.keys())}, (_, i) => f.get(i + 1) ?? '') : null);
}

// ── 5. Plantilla descargable ────────────────────────────────────────────────────────────────────────────────
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const letra = i => String.fromCharCode(65 + i);
function hojaXml(filas, {anchos = [], negritaFila1 = false} = {}) {
  const cols = anchos.length ? `<cols>${anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const datos = filas.map((fila, r) => `<row r="${r + 1}">${fila.map((v, i) => `<c r="${letra(i)}${r + 1}" t="inlineStr"${negritaFila1 && r === 0 ? ' s="1"' : ''}><is><t>${esc(v)}</t></is></c>`).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${datos}</sheetData></worksheet>`;
}
export function construirPlantilla({hoja, columnas, instrucciones}) {
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const partes = [
    ['[Content_Types].xml', `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(hoja)}" sheetId="1" r:id="rId1"/><sheet name="Instrucciones" sheetId="2" r:id="rId2"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${X}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', hojaXml([columnas], {anchos: columnas.map(c => Math.max(14, c.length + 4)), negritaFila1: true})],
    ['xl/worksheets/sheet2.xml', hojaXml(instrucciones.map(t => [t]), {anchos: [110]})],
  ];
  return crearZip(partes.map(([nombre, datos]) => ({nombre, datos})));
}
