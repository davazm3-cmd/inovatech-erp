-- C5 (David, 2026-11-10: «PLA-02 / PLA-03: se retira el código del descuento de dentista»): las cotizaciones nuevas ya no
-- llevan política de descuento del dentista. La columna dentist_discount_settings_revision se conserva para lo ya cotizado,
-- pero deja de ser obligatoria; el resto de la regla de 112 queda igual.
DO $$
DECLARE nombre text;
BEGIN
 SELECT c.conname INTO STRICT nombre FROM pg_constraint c
  WHERE c.conrelid='public.order_quotes'::regclass AND c.contype='c'
   AND pg_get_constraintdef(c.oid) LIKE '%dentist_discount_settings_revision IS NOT NULL%';
 EXECUTE format('ALTER TABLE public.order_quotes DROP CONSTRAINT %I',nombre);
END $$;
ALTER TABLE public.order_quotes ADD CONSTRAINT order_quotes_cotizacion_completa CHECK(kind='legado' OR(priced_customer_id IS NOT NULL
 AND priced_dentist_id IS NOT NULL AND created_by IS NOT NULL AND context_id IS NOT NULL AND operation_id IS NOT NULL AND at IS NOT NULL
 AND pricing_settings_revision IS NOT NULL));
