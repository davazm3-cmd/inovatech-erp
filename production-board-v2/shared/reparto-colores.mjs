// ESC-C4 (David, 2026-11-19: «Constrúyelo»): colores de reparto del laboratorio, tomados de su calendario de zonas
// (foto del 2026-11-19) y de las respuestas de Notion A1–A4 (2026-10-19). Cada bulto lleva dos marcas: el color del DÍA de
// entrega y el color de la ZONA (ruta). Lo comparten la API (zonas de fábrica) y la pantalla (etiqueta del bulto).

// Colores con nombre. `texto` es el color de la letra que se lee sobre ese fondo.
export const COLORES_REPARTO = Object.freeze({
  naranja: Object.freeze({nombre: 'Naranja', fondo: '#F08A3C', texto: '#FFFFFF'}),
  rosa: Object.freeze({nombre: 'Rosa', fondo: '#E0457B', texto: '#FFFFFF'}),
  azul_cielo: Object.freeze({nombre: 'Azul cielo', fondo: '#1BA6DF', texto: '#FFFFFF'}),
  verde: Object.freeze({nombre: 'Verde', fondo: '#16A04A', texto: '#FFFFFF'}),
  morado: Object.freeze({nombre: 'Morado', fondo: '#6A4DB8', texto: '#FFFFFF'}),
  rojo: Object.freeze({nombre: 'Rojo', fondo: '#D7303F', texto: '#FFFFFF'}),
  azul_marino: Object.freeze({nombre: 'Azul marino', fondo: '#232A6E', texto: '#FFFFFF'}),
  amarillo: Object.freeze({nombre: 'Amarillo', fondo: '#F5E400', texto: '#000000'}),
  gris: Object.freeze({nombre: 'Gris', fondo: '#9A9A9A', texto: '#FFFFFF'}),
});

// Día de la semana ISO (1 = lunes … 7 = domingo). El laboratorio reparte de lunes a viernes.
export const DIAS_REPARTO = Object.freeze({
  1: Object.freeze({nombre: 'Lunes', color: 'naranja'}),
  2: Object.freeze({nombre: 'Martes', color: 'rosa'}),
  3: Object.freeze({nombre: 'Miércoles', color: 'azul_cielo'}),
  4: Object.freeze({nombre: 'Jueves', color: 'verde'}),
  5: Object.freeze({nombre: 'Viernes', color: 'morado'}),
  6: Object.freeze({nombre: 'Sábado', color: null}),
  7: Object.freeze({nombre: 'Domingo', color: null}),
});

// Zonas de reparto del laboratorio: código del catálogo «zonas», nombre, color y días en que sale (calendario del
// laboratorio). Son las zonas de fábrica: el laboratorio las edita, agrega o desactiva en Configuración › Zonas de entrega.
export const ZONAS_REPARTO_FABRICA = Object.freeze([
  {code: 'atlacomulco-ixtlahuaca', label: 'Atlacomulco/Ixtlahuaca', color: 'rojo', dias: [1, 3, 5]},
  {code: 'jilotepec', label: 'Jilotepec', color: 'rojo', dias: [1, 3, 5]},
  {code: 'santiago', label: 'Santiago', color: 'naranja', dias: [2, 4]},
  {code: 'lerma', label: 'Lerma', color: 'naranja', dias: [2, 4]},
  {code: 'metepec', label: 'Metepec', color: 'morado', dias: [1, 2, 3, 4, 5]},
  {code: 'cdmx', label: 'CDMX', color: 'rosa', dias: [1, 3, 5]},
  {code: 'centro', label: 'Centro', color: 'verde', dias: [1, 2, 3, 4, 5]},
  {code: 'ixtapan', label: 'Ixtapan', color: 'azul_marino', dias: [1]},
  {code: 'tenancingo', label: 'Tenancingo', color: 'azul_marino', dias: [3, 5]},
  {code: 'valle', label: 'Valle', color: 'amarillo', dias: [2]},
  {code: 'xona', label: 'Xona', color: 'amarillo', dias: [4]},
  {code: 'zina', label: 'Zina', color: 'gris', dias: [2, 4]},
  // Última fila del calendario, cortada en la foto (David, 2026-11-19: «se llama ZUMPANGO»); la franja visible es amarilla.
  {code: 'zumpango', label: 'Zumpango', color: 'amarillo', dias: [3]},
].map(z => Object.freeze({...z, dias: Object.freeze(z.dias)})));

// 'AAAA-MM-DD' → día de reparto {numero, nombre, color} (color null en fin de semana); null si la fecha no es válida.
export function diaDeReparto(fecha) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fecha ?? ''));
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return null;
  const numero = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  return {numero, ...DIAS_REPARTO[numero]};
}

// Color con nombre → {nombre, fondo, texto}; null si no existe.
export const colorReparto = clave => (Object.hasOwn(COLORES_REPARTO, clave ?? '') ? COLORES_REPARTO[clave] : null);
