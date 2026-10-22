import {test} from 'node:test';
import assert from 'node:assert/strict';
import {leerLibroSeguro, construirPlantilla, RechazoArchivo} from '../apps/api/src/dominio/xlsx-seguro.js';
import {maliciosos, valido, filaOk, libro, ENCABEZADO} from './soporte/xlsx-sinteticos.mjs';

// Filtro de seguridad de la importación de clientes desde Excel (respuesta 25, David 2026-10-22): cada archivo sintético
// malicioso se rechaza con su motivo; los válidos y la plantilla se leen. Sin base de datos.
const leer = (nombre, contenido) => leerLibroSeguro({nombre, contenido, hoja: 'Clientes'});

for (const m of maliciosos()) {
  test(`rechaza ${m.nombre} con motivo ${m.motivo}`, () => {
    assert.throws(() => leer(m.nombre, m.contenido), e => e instanceof RechazoArchivo && e.motivo === m.motivo && e.message.length > 10, m.nombre);
  });
}

test('un libro válido se lee: filas por número de fila y celdas de texto, número y compartidas', () => {
  const filas = leer('clientes.xlsx', valido(7));
  assert.deepEqual(filas[1].slice(0, 2), ['Nombre *', 'Estado *']);
  assert.equal(filas[2][0], 'Clínica sintética 7');
  assert.equal(filas[2][8], 'email;whatsapp');
});
test('texto con número negativo o más no se confunde con fórmula; entidades predefinidas se decodifican', () => {
  const f = filaOk(2, {4: 'Calle &amp; 5 de mayo <norte>', 5: '-12.5'});
  const filas = leer('a.xlsx', libro([ENCABEZADO, f.map(v => v.replace('&amp;', '&'))]));
  assert.equal(filas[2][4], 'Calle & 5 de mayo <norte>');
  assert.equal(filas[2][5], '-12.5');
});
test('la plantilla descargable pasa su propio filtro y trae los encabezados con las obligatorias marcadas', () => {
  const p = construirPlantilla({hoja: 'Clientes', columnas: ['Nombre *', 'Estado *', 'Código'], instrucciones: ['Instrucciones']});
  assert.deepEqual(leer('plantilla.xlsx', p)[1], ['Nombre *', 'Estado *', 'Código']);
});
test('el nombre no decide: .XLSX en mayúsculas pasa y .xlsx con firma ajena se rechaza', () => {
  assert.ok(leer('A.XLSX', valido()));
  assert.throws(() => leer('a.xlsx', Buffer.from('PK\x05\x06' + '\0'.repeat(30))), RechazoArchivo);
});

test('teléfonos con «+» o «-» inicial y la celda «-» se aceptan; «+» o «-» seguidos de letras o «=», y «=», «@», tabulador y retorno se rechazan', () => {
  for (const ok of ['+52 55 1234 5678', '-', '+52 (55) 1234-5678', '55-1234.5678/9']) {
    assert.equal(leer('t.xlsx', libro([ENCABEZADO, filaOk(3, {5: ok})]))[2][5], ok, ok);
  }
  for (const mal of ['+SUMA(1;1)', '-cmd', '+52 cmd', '-=1', '+=1', '=1+1', '@SUM(A1)', '\t55', '\r55', '+1+1']) {
    assert.throws(() => leer('t.xlsx', libro([ENCABEZADO, filaOk(3, {5: mal})])), e => e instanceof RechazoArchivo && e.motivo === 'FORMULA_EN_TEXTO', JSON.stringify(mal));
  }
});

const REL_HOJA = (tipo, destino, extra = ' TargetMode="External"') => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${tipo}" Target="${destino}"${extra}/></Relationships>`;
const HIPER = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink';
const conRelHoja = (tipo, destino) => libro([ENCABEZADO, filaOk(4)], {partes: [['xl/worksheets/_rels/sheet1.xml.rels', REL_HOJA(tipo, destino)]]});

test('hipervínculos automáticos de Excel en la hoja: mailto:, http: y https: se aceptan y se lee el texto de la celda', () => {
  for (const destino of ['mailto:clinica@example.invalid', 'http://ejemplo.invalid/x', 'https://ejemplo.invalid/x']) {
    assert.equal(leer('h.xlsx', conRelHoja(HIPER, destino))[2][0], 'Clínica sintética 4', destino);
  }
});
test('relaciones externas que no son hipervínculo seguro se rechazan: file:, UNC, javascript:, externalLink, oleObject, o hyperlink fuera de la hoja', () => {
  for (const destino of ['file:///C:/x.xlsx', '\\\\\\\\servidor\\\\recurso', 'javascript:alert(1)', 'ftp://ejemplo.invalid/x']) {
    assert.throws(() => leer('h.xlsx', conRelHoja(HIPER, destino)), e => e instanceof RechazoArchivo && e.motivo === 'VINCULOS_EXTERNOS', destino);
  }
  for (const tipo of ['externalLink', 'oleObject', 'package', 'image']) {
    assert.throws(() => leer('h.xlsx', conRelHoja(`http://schemas.openxmlformats.org/officeDocument/2006/relationships/${tipo}`, 'https://ejemplo.invalid/x')),
      e => e instanceof RechazoArchivo && e.motivo === 'VINCULOS_EXTERNOS', tipo);
  }
  const enLibro = libro([ENCABEZADO, filaOk(4)], {relLibro: '<Relationship Id="rId9" Type="' + HIPER + '" Target="https://ejemplo.invalid/x" TargetMode="External"/>'});
  assert.throws(() => leer('h.xlsx', enLibro), e => e instanceof RechazoArchivo && e.motivo === 'VINCULOS_EXTERNOS');
});
