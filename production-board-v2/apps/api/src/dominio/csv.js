// Lectura de un CSV capturado por el laboratorio (UTF-8, con o sin BOM). Separador coma o punto y coma, detectado en la
// cabecera (Excel en español puede usar punto y coma). Comillas dobles con "" como escape y saltos de línea CRLF o LF, también
// dentro de comillas. Devuelve las filas no vacías con sus celdas tal cual; una comilla sin cerrar es un error del archivo.
export function leerCsv(texto) {
  const s = String(texto ?? '').replace(/^﻿/, '');
  const primera = s.split(/\r?\n/, 1)[0] ?? '';
  const separador = primera.includes(';') && !primera.includes(',') ? ';' : ',';
  const filas = [];
  let fila = [], celda = '', comillas = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (comillas) {
      if (ch !== '"') celda += ch;
      else if (s[i + 1] === '"') {celda += '"'; i++;}
      else comillas = false;
    } else if (ch === '"' && celda === '') comillas = true;
    else if (ch === separador) {fila.push(celda); celda = '';}
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      fila.push(celda); filas.push(fila); fila = []; celda = '';
    } else celda += ch;
  }
  if (comillas) throw new Error('el archivo tiene una comilla sin cerrar');
  if (celda !== '' || fila.length) {fila.push(celda); filas.push(fila);}
  return {separador, filas: filas.filter(f => f.some(x => x.trim() !== ''))};
}

// Nombre de columna normalizado: minúsculas, sin acentos ni espacios extremos y con guion bajo en lugar de espacios.
export const columnaCsv = x => x.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, '_');
