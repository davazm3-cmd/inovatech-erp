import {test} from 'node:test';
import assert from 'node:assert/strict';
import {importeEnPesos, textoPreciosFaltantes, textoPrecioCeroSinDeclarar, textoDescuentoDoble,
  textoDescuentoMayorQueLinea, textoDescuentoHeredadoMayorQueLinea, textoPorcentajeInvalido,
  textoDescuentoSinMotivo, textoDescuentoSeQuitara} from '../shared/captura-textos-cotizacion.mjs';

test('importeEnPesos: miles, dos decimales, sin flotantes', () => {
  assert.equal(importeEnPesos('1500.00'), '$1,500.00');
  assert.equal(importeEnPesos('1400'), '$1,400.00');
  assert.equal(importeEnPesos('0.5'), '$0.50');
  assert.equal(importeEnPesos('1234567.89'), '$1,234,567.89');
  assert.equal(importeEnPesos('-12.00'), '-$12.00');
  assert.equal(importeEnPesos('abc'), 'abc');
});
test('V-080 con economía y sin economía', () => {
  assert.equal(textoPreciosFaltantes({conceptos: ['Corona', 'Puente']}),
    'No se puede aceptar: 2 concepto(s) no tienen precio: Corona, Puente. Complete sus precios en el catálogo.');
  assert.equal(textoPreciosFaltantes({conceptos: 'Corona (trabajo 1)', n: 1}),
    'No se puede aceptar: 1 concepto(s) no tienen precio: Corona (trabajo 1). Complete sus precios en el catálogo.');
  assert.equal(textoPreciosFaltantes({conceptos: ['Corona'], economia: false}),
    'No se puede aceptar: falta el precio de Corona. Avise a quien administra los precios.');
});
test('V-081', () => {
  assert.equal(textoPrecioCeroSinDeclarar({concepto: 'Corona'}),
    'Corona tiene precio $0 sin declararse «sin cargo». Corrija el precio, márquelo «sin cargo» o declárelo «incluido» en Corona (versión nueva del concepto con unidad «incluido») en el catálogo.');
});
test('V-082', () => assert.equal(textoDescuentoDoble(), 'Use porcentaje o monto en el descuento, no los dos.'));
test('V-083 y variante heredada', () => {
  assert.equal(textoDescuentoMayorQueLinea({descuento: '1500.00', concepto: 'Corona', restante: '1400.00'}),
    'El descuento ($1,500.00) es mayor que lo que queda de la línea «Corona» ($1,400.00). Escriba un descuento de hasta $1,400.00.');
  assert.equal(textoDescuentoHeredadoMayorQueLinea({descuento: '1000.00', concepto: 'Corona'}),
    'Con el nuevo precio, el descuento de $1,000.00 de «Corona» deja la línea en negativo. Quite o cambie el descuento.');
});
test('V-084', () => assert.equal(textoPorcentajeInvalido(), 'El porcentaje va de 0 a 100, con hasta 4 decimales.'));
test('V-324', () => assert.equal(textoDescuentoSinMotivo({concepto: 'Corona'}), 'Elija el motivo del descuento de «Corona».'));
test('V-319', () => {
  assert.equal(textoDescuentoSeQuitara({linea: 'Corona', que: 'el concepto'}), 'El descuento de Corona se quitará porque cambió el concepto.');
  assert.equal(textoDescuentoSeQuitara({linea: 'Corona', que: ['el concepto', 'el material']}),
    'El descuento de Corona se quitará porque cambió el concepto y el material.');
});
