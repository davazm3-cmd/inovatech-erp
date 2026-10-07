// Contrato de privilegios del runtime para 063_guardas_alta_nomina.sql.
// No concede tablas ni columnas: payroll_payments y payroll_periods siguen bajo el INSERT de tabla de 025. Lo nuevo son los
// disparadores que limitan ese INSERT (R31): un pago nace vigente, sin datos de reverso, y un periodo nace abierto, sin
// cancelación. El verificador exige que existan y estén habilitados.
export const MIGRACION = '063_guardas_alta_nomina.sql';
export const PRIVILEGIOS = {
  guardedBy: {
    payroll_payments: [['guard_payroll_payment_insert', 'guard_payroll_payment_insert']],
    payroll_periods: [['guard_payroll_period_insert', 'guard_payroll_period_insert']],
  },
};
