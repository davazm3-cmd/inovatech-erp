-- LOG-03 (David, 2026-12-01, DV-1201-12): el cobro que registra el mensajero guarda el saldo esperado que tenía la orden en ese momento
-- (el saldo vigente de sus cargos, calculado con SALDOS_CTE de Finanzas, sin bloquear ni rechazar el cobro). Caja lo muestra y compara siempre
-- contra este valor, no contra el saldo de hoy: una vez conciliado el pago, el saldo actual ya lo descontó y engañaría.
-- Nulo cuando el cobro no tiene orden o la orden no tiene cargos, y en los cobros registrados antes de esta migración: ahí Caja dice «Sin saldo»
-- y no se rellena con el saldo actual. Solo se escribe al registrar: el runtime no recibe UPDATE sobre la columna (el INSERT de la tabla ya lo tiene).
-- Aditiva: sin datos de ejemplo.
ALTER TABLE public.logistics_cash_custody ADD COLUMN expected_balance numeric(14,2);

