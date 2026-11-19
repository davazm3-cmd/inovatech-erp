# Lista de arranque del laboratorio

Creada el 2026-11-19 por decisión de David. Solo pasos de configuración **sin valor de fábrica** que el laboratorio
debe hacer antes de operar. Un paso por línea, con su referencia. Lo que no esté hecho deja el comando que lo necesita
detenido o la regla sin efecto.

| # | Paso | Quién | Referencia |
|---|---|---|---|
| 1 | Delegar `payments.manual.record` a cada recepcionista (Configuración › pagos manuales); sin él, Recepción no registra el anticipo (403 `FACULTAD_PAGO_REQUERIDA`) | Administración | SPEC-CAPTURA-ORDEN R-251 «la facultad se delega»; DECISIONES-RESPUESTAS-LABORATORIO-20261109 C11 |
| 2 | Capturar el porcentaje de `comercial.pago_anticipado`; sin él no hay descuento por pronto pago ni de «Volumen» | Dirección o Administración | SPEC R-251, R-253; DECISIONES 11-09 C2, C11 |
| 3 | Dar de alta los grupos de pago («Volumen: cobro mensual y descuento fijo» y «Pago semanal») con los días de crédito de cada cliente (por construir) | Dirección o Administración | SPEC R-253, CA-253; DECISIONES 11-09 C11; PREGUNTAS COB-02, COB-05 |
| 4 | Declarar `ERP_ARCHIVOS_PROVEEDOR` (`s3`, `bytea` o `disco`) en el servicio de la API; con `APP_ENV=produccion` la API no arranca sin ella (desde la fase 2) | Operación (David autoriza) | `ERP-ARCHIVOS-ALMACENAMIENTO.md`; `ERP-OPERACION-PILOTO.md` §1 (fase 2) |
