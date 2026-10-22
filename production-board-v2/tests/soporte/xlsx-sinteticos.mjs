import {deflateRawSync, crc32} from 'node:zlib';
import {crearZip, construirPlantilla} from '../../apps/api/src/dominio/xlsx-seguro.js';

// Libros de Excel SINTÉTICOS para probar el filtro de seguridad de la importación de clientes (respuesta 25). Ninguno trae
// código real: «malicioso» solo significa que contiene la estructura que el filtro debe rechazar.
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
export const ENCABEZADO = ['Nombre *', 'Estado *', 'Código', 'Razón social', 'Dirección', 'Teléfono', 'Correo', 'Horario', 'Canales', 'Zona', 'Contacto', 'Teléfono del contacto', 'Correo del contacto'];
const letra = i => String.fromCharCode(65 + i);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// celda: texto → inlineStr; {n:1} → número; {f:'1+1'} → fórmula; {t:'e'} etc. por XML crudo con {raw}
function celdaXml(v, ref) {
  if (v && typeof v === 'object' && 'raw' in v) return v.raw.replace('%REF%', ref);
  if (v && typeof v === 'object' && 'f' in v) return `<c r="${ref}"><f>${esc(v.f)}</f><v>2</v></c>`;
  if (v && typeof v === 'object' && 'n' in v) return `<c r="${ref}"><v>${v.n}</v></c>`;
  return `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`;
}
export function hoja(filas) {
  const datos = filas.map((f, r) => `<row r="${r + 1}">${f.map((v, i) => celdaXml(v, `${letra(i)}${r + 1}`)).join('')}</row>`).join('');
  return `${X}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${datos}</sheetData></worksheet>`;
}
const CT = extra => `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${extra}</Types>`;
const REL_RAIZ = `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
const LIBRO = `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Clientes" sheetId="1" r:id="rId1"/></sheets></workbook>`;
const REL_LIBRO = (extra = '') => `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>${extra}</Relationships>`;

// Libro válido mínimo; `cambios` permite añadir/sustituir partes: {partes:[[nombre,datos,opc]], ct:'', relLibro:'', sinHoja:true}
export function libro(filas, {partes = [], ct = '', relLibro = '', hojaXml = null, zipOpts = {}} = {}) {
  const base = [
    ['[Content_Types].xml', CT(`<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>${ct}`)],
    ['_rels/.rels', REL_RAIZ], ['xl/workbook.xml', LIBRO], ['xl/_rels/workbook.xml.rels', REL_LIBRO(relLibro)],
    ['xl/worksheets/sheet1.xml', hojaXml ?? hoja(filas)],
  ];
  return crearZip([...base, ...partes].map(([nombre, datos, o = {}]) => ({nombre, datos, ...o, ...zipOpts})));
}
export const filaOk = (n, extra = {}) => [`Clínica sintética ${n}`, 'activo', `SIN-${n}`, `Razón sintética ${n} SA`, 'Calle de ensayo 1', '55 0000 0000', `c${n}@example.invalid`, 'Lun-Vie 9-17', 'email;whatsapp', '', 'Contacto sintético', '55 1111 1111', `ct${n}@example.invalid`].map((v, i) => extra[i] ?? v);
export const valido = (n = 1, filas = [filaOk(n)]) => libro([ENCABEZADO, ...filas]);

// Maliciosos: cada uno devuelve {nombre, contenido, motivo}
export function maliciosos() {
  const f = [ENCABEZADO, filaOk(1)];
  const out = [];
  const m = (nombre, contenido, motivo) => out.push({nombre, contenido, motivo});
  m('macros.xlsx', libro(f, {partes: [['xl/vbaProject.bin', Buffer.from('VBA-SINTETICO-NO-EJECUTABLE')]]}), 'MACROS');
  m('tipo-macro.xlsx', libro(f, {ct: '<Override PartName="/xl/vbaProject.bin" ContentType="application/vnd.ms-office.vbaProject"/>'}), 'MACROS');
  m('tipo-macroenabled.xlsx', libro(f).toString('latin1').includes('x') ? libro(f, {ct: '<Override PartName="/xl/x.xml" ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/>'}) : null, 'MACROS');
  m('hoja-macros.xlsx', libro(f, {partes: [['xl/macrosheets/sheet1.xml', `${X}<worksheet/>`]]}), 'MACROS');
  m('dialogo.xlsx', libro(f, {partes: [['xl/dialogsheets/sheet1.xml', `${X}<worksheet/>`]]}), 'MACROS');
  m('activex.xlsx', libro(f, {partes: [['xl/activeX/activeX1.xml', `${X}<ocx/>`]]}), 'ACTIVEX');
  m('incrustado.xlsx', libro(f, {partes: [['xl/embeddings/oleObject1.bin', Buffer.from('OLE-SINTETICO')]]}), 'OBJETOS_INCRUSTADOS');
  m('vinculo-externo-parte.xlsx', libro(f, {partes: [['xl/externalLinks/externalLink1.xml', `${X}<externalLink/>`]]}), 'VINCULOS_EXTERNOS');
  m('interfaz.xlsx', libro(f, {partes: [['customUI/customUI.xml', `${X}<customUI/>`]]}), 'INTERFAZ_PERSONALIZADA');
  m('relacion-externa.xlsx', libro(f, {relLibro: '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://ejemplo.invalid/x" TargetMode="External"/>'}), 'VINCULOS_EXTERNOS');
  m('formula.xlsx', libro([ENCABEZADO, filaOk(1, {2: {f: '1+1'}})]), 'FORMULA');
  m('doctype.xlsx', libro(f, {hojaXml: `${X}<!DOCTYPE x [<!ENTITY a "b">]><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>`}), 'XXE');
  m('celda-cmd.xlsx', libro([ENCABEZADO, filaOk(1, {3: '=CMD()'})]), 'FORMULA_EN_TEXTO');
  m('celda-mas.xlsx', libro([ENCABEZADO, filaOk(1, {3: '+SUMA(1;1)'})]), 'FORMULA_EN_TEXTO');
  m('celda-arroba.xlsx', libro([ENCABEZADO, filaOk(1, {3: '@SUM(A1)'})]), 'FORMULA_EN_TEXTO');
  m('tipo-error.xlsx', libro([ENCABEZADO, filaOk(1, {3: {raw: '<c r="%REF%" t="e"><v>#REF!</v></c>'}})]), 'TIPO_CELDA');
  m('tipo-fecha.xlsx', libro([ENCABEZADO, filaOk(1, {3: {raw: '<c r="%REF%" t="d"><v>2026-01-01</v></c>'}})]), 'TIPO_CELDA');
  m('ruta-padre.xlsx', libro(f, {partes: [['../fuera.xml', '<x/>']]}), 'RUTA_PELIGROSA');
  m('ruta-absoluta.xlsx', libro(f, {partes: [['/etc/x.xml', '<x/>']]}), 'RUTA_PELIGROSA');
  m('ruta-barra-invertida.xlsx', libro(f, {partes: [['xl\\x.xml', '<x/>']]}), 'RUTA_PELIGROSA');
  m('cifrado.xlsx', libro(f, {partes: [['xl/secreto.xml', '<x/>', {flags: 1}]]}), 'ZIP_CIFRADO');
  m('duplicado.xlsx', libro(f, {partes: [['xl/worksheets/sheet1.xml', hoja(f)]]}), 'ZIP_DUPLICADOS');
  m('bomba.xlsx', libro(f, {partes: [['xl/relleno.xml', Buffer.alloc(8 * 1024 * 1024, 0x41)]]}), 'ZIP_BOMBA');
  m('muchas-entradas.xlsx', libro(f, {partes: Array.from({length: 210}, (_, i) => [`xl/media/p${i}.xml`, '<x/>'])}), 'ZIP_ENTRADAS');
  m('ejecutable.xlsx', libro(f, {partes: [['xl/media/x.exe', Buffer.from('MZ-SINTETICO')]]}), 'EJECUTABLE');
  m('sin-hoja.xlsx', libro(f, {relLibro: '', hojaXml: null}).length ? construirPlantillaSinHoja() : null, 'HOJA_AUSENTE');
  m('ole.xlsx', Buffer.concat([Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]), Buffer.alloc(512)]), 'FORMATO_NO_ADMITIDO');
  m('texto.xlsx', Buffer.from('Nombre,Estado\nX,activo\n'), 'FORMATO_NO_ADMITIDO');
  m('libro.xlsm', valido(), 'MACROS');
  m('libro.xls', valido(), 'FORMATO_NO_ADMITIDO');
  m('libro.xlsb', valido(), 'FORMATO_NO_ADMITIDO');
  m('libro.csv', Buffer.from('a,b'), 'FORMATO_NO_ADMITIDO');
  m('grande.xlsx', Buffer.concat([valido(), Buffer.alloc(5 * 1024 * 1024 + 1)]), 'ARCHIVO_GRANDE');
  m('corrupto.xlsx', Buffer.concat([valido().subarray(0, 200)]), 'ZIP_CORRUPTO');
  return out.filter(x => x.contenido);
}
function construirPlantillaSinHoja() {
  return construirPlantilla({hoja: 'Otra', columnas: ['A'], instrucciones: ['x']});
}
