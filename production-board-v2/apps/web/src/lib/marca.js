// Nombre e identidad visual del laboratorio (Configuración › Datos generales e Identidad visual), entregados por la sesión.
// - Color primario: botones y acentos (variables --primary, --ring y las del menú lateral).
// - Color secundario: encabezados de las pantallas (h1).
// - Tipografía: la familia del panel. Como hoy con Inter, se usa la fuente si está instalada; si no, la del sistema.
// Sin ajuste, la interfaz conserva sus valores de fábrica. Solo el tema claro: el oscuro no tiene variante de marca.
let nombre = null;
export const nombreLaboratorio = () => nombre;

const FUENTES = {
  inter: "'Inter', ui-sans-serif, system-ui, sans-serif",
  plex: "'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif",
  system: 'ui-sans-serif, system-ui, sans-serif',
};

// '#1a73e8' → '217 82% 51%' (formato de las variables de color de la interfaz). Null si no es un color #rrggbb.
export function hexAHsl(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return null;
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let h = 0;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d !== 0) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  // H-109: con dos decimales (antes enteros) el color aplicado es el que eligió el laboratorio: el redondeo aclaraba #1a73e8 y su
  // contraste con el texto blanco bajaba de 4.51:1 a 4.45:1.
  const d2 = (v) => Math.round(v * 100) / 100;
  h = d2(h * 60 < 0 ? h * 60 + 360 : h * 60);
  return `${h} ${d2(s * 100)}% ${d2(l * 100)}%`;
}

// H-109: contraste WCAG entre dos colores #rrggbb (null si alguno no es válido). Configuración › Identidad visual lo usa para
// avisar (sin impedir guardar) cuando el color primario deja el texto blanco de los botones por debajo de 4.5:1, o el secundario
// no se lee sobre el fondo de la pantalla.
export function contrasteHex(a, b) {
  const lum = (hex) => {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
    if (!m) return null;
    const [r, g, bl] = m.slice(1).map((x) => { const v = parseInt(x, 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const x = lum(a), y = lum(b);
  if (x === null || y === null) return null;
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
// Fondos contra los que se mide: el primario es el fondo de los botones (texto blanco) y el color de los enlaces sobre la tarjeta
// o sobre el gris de las filas (--muted); el secundario, el de los títulos sobre el fondo de la pantalla (--background).
export const CONTRA = { blanco: ['#ffffff', '#e9edf1'], fondo: ['#f2f4f8'] };
// El contraste más bajo del color contra esos fondos (null si el color no es válido).
export function contrasteMinimo(hex, fondos) {
  const r = fondos.map((f) => contrasteHex(hex, f));
  return r.some((x) => x === null) ? null : Math.min(...r);
}

// Hoja de estilo con las reglas de la marca; sin ajustes no hay reglas.
export function reglasMarca(branding) {
  const reglas = [];
  const primario = hexAHsl(branding?.color_primario);
  if (primario) reglas.push(`:root:not(.dark){--primary:${primario};--ring:${primario};--sidebar-primary:${primario};--sidebar-ring:${primario};}`);
  const secundario = hexAHsl(branding?.color_secundario);
  if (secundario) reglas.push(`:root:not(.dark) h1{color:hsl(${secundario});}`);
  if (FUENTES[branding?.fuente]) reglas.push(`body{font-family:${FUENTES[branding.fuente]};}`);
  return reglas.join('\n');
}

export function aplicarSesion(session) {
  nombre = session?.laboratory_name || null;
  if (typeof document === 'undefined') return;
  const css = reglasMarca(session?.branding);
  let el = document.getElementById('marca-laboratorio');
  if (!css) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('style');
    el.id = 'marca-laboratorio';
    document.head.appendChild(el);
  }
  el.textContent = css;
}
