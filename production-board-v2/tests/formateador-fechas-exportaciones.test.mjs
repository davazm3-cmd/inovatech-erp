import {test} from 'node:test';
import assert from 'node:assert/strict';

// Las funciones exportadoras viven dentro de closures de rutas y no se exportan: se prueban
// las dos equivalencias que garantizan la paridad con el formateador reutilizado.
const ZONAS = ['America/Mexico_City', 'America/Tijuana', 'UTC', 'Pacific/Chatham'];
const OPC_FECHA_HORA = {year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'};

function marcas() {
 const ms = new Set();
 let semilla = 12345;
 const azar = () => (semilla = (semilla * 1103515245 + 12345) % 2147483648) / 2147483648;
 for (let i = 0; i < 1500; i++) ms.add(Date.UTC(2020, 0, 1) + Math.floor(azar() * 8 * 365 * 86400000));
 for (let y = 2020; y <= 2028; y++) {
  for (const [m, d] of [[1, 1], [12, 31], [2, 29], [2, 28], [3, 1]]) {
   if (m === 2 && d === 29 && new Date(Date.UTC(y, 1, 29)).getUTCMonth() !== 1) continue;
   for (const h of [0, 3, 6, 7, 8, 12, 23]) for (const mi of [0, 59]) ms.add(Date.UTC(y, m - 1, d, h, mi, 59, 999));
  }
  // transiciones de horario de verano de México, EE. UU. y Nueva Zelanda: alrededor de cada cambio
  for (const [m, d] of [[3, 8], [3, 14], [4, 1], [4, 7], [9, 24], [9, 30], [10, 25], [10, 31], [11, 1], [11, 7]]) {
   for (let h = 0; h < 24; h++) { ms.add(Date.UTC(y, m - 1, d, h, 0, 0)); ms.add(Date.UTC(y, m - 1, d, h, 30, 0)); }
  }
 }
 return [...ms];
}

test('Intl.DateTimeFormat reutilizado equivale a toLocaleString y toLocaleDateString por fila', () => {
 const ts = marcas();
 assert.ok(ts.length >= 2000, `se esperaban al menos 2000 marcas, hay ${ts.length}`);
 for (const timeZone of ZONAS) {
  const fmtFechaHora = new Intl.DateTimeFormat('sv-SE', {timeZone, ...OPC_FECHA_HORA});
  const fmtFecha = new Intl.DateTimeFormat('sv-SE', {timeZone});
  for (const t of ts) {
   const d = new Date(t);
   assert.equal(fmtFechaHora.format(d).slice(0, 16), d.toLocaleString('sv-SE', {timeZone}).slice(0, 16), `${timeZone} ${d.toISOString()} fecha y hora`);
   assert.equal(fmtFecha.format(d), d.toLocaleDateString('sv-SE', {timeZone}), `${timeZone} ${d.toISOString()} fecha`);
  }
 }
});
