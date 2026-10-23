// Códigos que se escanean en las estaciones de producción.
// Etiqueta de la UP: el QR y el Code128 llevan `UP-<número>`; el texto impreso para teclear lleva el código corto
// `<número>-<dígito>` con dígito verificador Luhn. Gafete: el código de barras lleva `GAF-<código de empleado>`.

const NUMERO = /^[1-9][0-9]{0,17}$/;
const EMPLEADO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;

// Dígito verificador Luhn (mod 10) del número de la UP.
export function digitoVerificador(numero) {
  const texto = String(numero);
  if (!NUMERO.test(texto)) throw new TypeError('número de UP inválido');
  let suma = 0;
  for (let i = 0; i < texto.length; i += 1) {
    let d = Number(texto[texto.length - 1 - i]);
    if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
    suma += d;
  }
  return (10 - (suma % 10)) % 10;
}

export function codigoCortoUnidad(numero) {
  return `${numero}-${digitoVerificador(numero)}`;
}

export function codigoBarrasUnidad(numero) {
  if (!NUMERO.test(String(numero))) throw new TypeError('número de UP inválido');
  return `UP-${numero}`;
}

export function codigoBarrasGafete(codigoEmpleado) {
  if (!EMPLEADO.test(String(codigoEmpleado))) throw new TypeError('código de empleado inválido');
  return `GAF-${codigoEmpleado}`;
}

// Interpreta lo leído. `manual` exige el código corto con dígito verificador; el lector y la cámara aceptan además
// el código de barras de la etiqueta, que ya trae su propia verificación.
export function leerCodigoEscaneo(texto, {manual = false} = {}) {
  const valor = String(texto ?? '').trim();
  const gafete = /^GAF-(.+)$/i.exec(valor);
  if (gafete) return EMPLEADO.test(gafete[1]) ? {tipo: 'gafete', codigoEmpleado: gafete[1]} : {tipo: 'invalido'};
  const corto = /^([0-9]+)-([0-9])$/.exec(valor);
  if (corto && NUMERO.test(corto[1])) {
    return digitoVerificador(corto[1]) === Number(corto[2])
      ? {tipo: 'unidad', numero: corto[1]}
      : {tipo: 'invalido', motivo: 'digito'};
  }
  const barras = /^UP-([0-9]+)$/i.exec(valor);
  if (barras && NUMERO.test(barras[1])) return manual ? {tipo: 'invalido', motivo: 'sin_digito'} : {tipo: 'unidad', numero: barras[1]};
  return {tipo: 'invalido'};
}
