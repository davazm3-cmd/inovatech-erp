-- 266 · Inventarios: marca «pieza entera» en el perfil del artículo (D5, DEC-INV-7; David, 2026-10-30, opción B).
-- Un artículo marcado no mueve cantidades fraccionarias por consumo, traspaso, merma, devolución, surtido, recepción ni carga
-- inicial: la fracción solo se consume desde una unidad abierta (inventory_open_units). La regla vive en la API
-- (dominio/inventarios.js, exigirPiezaEntera). Sin valor de fábrica: ningún artículo viene marcado; el laboratorio dice cuáles
-- son pieza entera. Sin datos.
ALTER TABLE public.inventory_sku_profiles ADD COLUMN whole_units boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.inventory_sku_profiles.whole_units IS 'D5: pieza entera; una fracción solo se mueve mediante una unidad abierta.';
GRANT UPDATE(whole_units) ON public.inventory_sku_profiles TO innovatech_api;
