// Aviso informativo de tope de crédito al revisar una orden (docs/ERP-PENDIENTES.md, IMP-05).
//
// Regla documentada: con `finanzas.credito.avisar_tope_credito` activo, quien revisa ve un aviso —sin bloquear la
// aprobación— cuando el saldo del cliente más el importe de la orden supera su límite de crédito. El saldo y el límite
// solo llegan a quien tiene permiso de economía (la API los omite para los demás), así que sin ellos no hay aviso. Es el
// mismo criterio de saldo que Finanzas › Cuentas por cobrar («excede límite»: saldo > límite): el saldo no descuenta
// anticipos sin aplicar y esta función no cambia ningún cálculo de crédito; solo compara.
//
// Importe de la orden: el total de la lista de precios o, si el revisor fija un importe manual, ese importe. Sin importe
// (faltan precios y aún no hay manual) se compara solo el saldo.
// Aritmética exacta en centavos enteros: los importes llegan como texto decimal de numeric (hasta 4 decimales).
// Función pura, sin dependencias: la prueban tests/credito.test.mjs y el recorrido tests/erp-bloque-a.e2e.mjs.

const IMPORTE = /^(-?)(\d{1,14})(?:\.(\d{1,4}))?$/;

export function centavos(valor) {
  if (valor === null || valor === undefined) return null;
  const m = IMPORTE.exec(String(valor).trim());
  if (!m) return null;
  const diezmilesimos = BigInt(m[2]) * 10000n + BigInt((m[3] ?? '').padEnd(4, '0'));
  const c = (diezmilesimos + 50n) / 100n; // redondeo a centavos, mitad hacia arriba (como numeric)
  return m[1] ? -c : c;
}

const texto = (c) => {
  const signo = c < 0n ? '-' : '';
  const a = c < 0n ? -c : c;
  return `${signo}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
};

// Devuelve null si no corresponde avisar; si corresponde, los importes (texto con dos decimales) para mostrarlos.
export function evaluarTopeCredito({ avisar, saldo, limite, importe }) {
  if (avisar !== true) return null;
  const s = centavos(saldo);
  const l = centavos(limite);
  if (s === null || l === null) return null;
  const i = centavos(importe);
  const total = s + (i ?? 0n);
  if (total <= l) return null; // «supera» = estrictamente mayor, como en Finanzas
  return { saldo: texto(s), importe: i === null ? null : texto(i), total: texto(total), limite: texto(l), exceso: texto(total - l) };
}
