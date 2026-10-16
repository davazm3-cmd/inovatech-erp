// Textos literales del panel «¿Cómo se calcula?» (SPEC-CAPTURA-ORDEN §10.15 y texto fijo por tipo de §10.8 a §10.13).
// Clave: categoría del trabajo (catalog_items.category). Un tipo sin texto en la SPEC no recibe uno inventado.
export const TITULO_COMO_SE_CALCULA = '¿Cómo se calcula?';

export const PARRAFO_COMUN_COMO_SE_CALCULA = 'Cada línea toma su precio de la lista, de su segmento o de un precio especial, y la columna "Origen" dice cuál. Después se restan los descuentos: el de la línea y, si el laboratorio lo activó, el del dentista. Al final, después de todos los descuentos, se suma el recargo de urgencia de cada trabajo urgente. Cada línea se redondea al centavo, mitad hacia arriba; el recargo, al mostrar la cotización.';

export const TEXTO_COMO_SE_CALCULA_POR_TIPO = {
  fija: {nombre: 'Fija', texto: 'Cada pieza se cobra con su mano de obra más su material. Los provisionales y los pilares de puente ya incluyen su material. En un puente, cada unidad se cobra con su precio por unidad más el material; si el laboratorio definió un precio por papel, el pilar de puente y el póntico tienen precio propio. Un diente ausente solo se cobra como póntico.'},
  implante: {nombre: 'Implantes', texto: 'Cada concepto de Implantes declara su unidad: por pieza, por unidad de puente, por arcada o por unidad. Si el laboratorio cobra aparte el pilar del implante, va en su propia línea. El estado Implante del diente no se cobra.'},
  removible: {nombre: 'Removible', texto: 'Se cobra la base según el tipo, la variante y el tamaño de la prótesis: extensión y número de piezas, que el sistema deduce de los dientes y los ganchos que marque. La total y la sobredentadura se cobran por arcada, sin tamaño. Lo incluido no se cobra aparte; los extras se cobran según su unidad. «Ambas arcadas» son dos prótesis.'},
  guardas: {nombre: 'Guarda', texto: 'Cada guarda es un aparato para una arcada. «Ambas arcadas» son dos guardas y se cobran las dos. Un aparato de doble arcada se cobra una vez. Los extras se cobran según su unidad.'},
  ortodoncia: {nombre: 'Ortodoncia', texto: 'Cada aparato se cobra por unidad.'},
  servicios: {nombre: 'Servicios', texto: 'Cada servicio se cobra según su unidad: por arcada, por pieza o por cantidad. Solo pide dientes si se cobra por pieza.'},
};

// Tipos distintos de los trabajos de la cotización, en el orden en que aparecen.
export function textosPorTipoCaptura(works) {
  const vistos = new Set(), salida = [];
  for (const w of works ?? []) {
    const t = w?.work_type;
    if (!t || vistos.has(t) || !TEXTO_COMO_SE_CALCULA_POR_TIPO[t]) continue;
    vistos.add(t);
    salida.push({tipo: t, ...TEXTO_COMO_SE_CALCULA_POR_TIPO[t]});
  }
  return salida;
}
