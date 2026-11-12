// Utilización de capacidad para mostrar: con capacidad total 0 o sin configurar no hay porcentaje (dividir entre 0 daba
// «3 ÷ 0 × 100 = 300%»); se muestra «Sin capacidad configurada» y el semáforo queda neutro.
export const TEXTO_SIN_CAPACIDAD = 'Sin capacidad configurada';
export const sinCapacidad = (total) => !(Number(total) > 0);
export const textoUtilizacion = (utilizacion, total) => (sinCapacidad(total) ? TEXTO_SIN_CAPACIDAD : `${utilizacion}%`);
