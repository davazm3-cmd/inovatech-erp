# Oráculo de dinero de la Captura de orden

`calc-spec.mjs` (v2, 2026-10-05) aplica las reglas de precio de `docs/specs/SPEC-CAPTURA-ORDEN.md` (R-29, R-45, R-90 a
R-111, R-130, R-235 y §7) a los 70 casos del laboratorio ficticio Vértice. No importa código del sistema: es la referencia
contra la que se compara la implementación (`docs/specs/PLAN-CONSTRUCCION-CAPTURA-ORDEN.md` §1.4, punto 3).

C1 (David, 2026-11-09): los segmentos ya no cotizan. `calc-spec.mjs` cotiza a precio de lista a los doctores de Convenio
clínicas (DOC-03, DOC-04 y DOC-22). Aclaración de David (2026-11-19): son doctores normales con datos ficticios, no
clínicas de volumen ni de pago semanal (R-253); su esperado es la regla general: precio de lista, o lista menos el
descuento solo si el caso cumple el pronto pago (R-251). `calc-spec.mjs` no modela el pronto pago, así que sus nueve
casos (CASO-006, 008, 018, 020, 041, 054, 060, 065 y 070) llevan desde el 2026-11-19 el total esperado a lista en
`vertice/2_casos.json`, con saldo recalculado contra lo pagado, igual que en C5: los pagos de entrada no se tocaron, así
que los seis casos ya pagados quedan con saldo (p. ej. CASO-006: 2,600 con 2,340 pagados, saldo 260). Los segmentos de
Vértice quedan como dato informativo (`segmentos_informativo` y `segmentos_como_regla`), fuera del `resumen` que compara
el CI.

```sh
node tests/oraculo/calc-spec.mjs          # lee vertice/ y reescribe resultados-spec.json
```

C5 (David, 2026-11-10): sin descuento por línea. Los totales esperados de CASO-021 (antes 4,798.80, ahora 5,400.00), CASO-022 (1,910 → 2,300), CASO-033 (100 → 350) y CASO-069 (600 → 1,400) se corrigieron en `vertice/2_casos.json`, con saldo recalculado contra lo pagado; sus `descuentos_por_linea` siguen como entrada y prueban que se ignoran con el aviso DESCUENTO_RETIRADO (S-08, S-44).

Resultado de referencia: total 70/70, desglose 70/70, saldo 69/70, sondas S-01 a S-44 (sin S-06, S-09, S-31, S-32 ni S-41, retiradas con el descuento del dentista o el descuento por línea, ni S-05, S-10, S-42 y S-43, retiradas con la urgencia el 2026-12-06; ya no hay recargo) 35/35 y
comprobaciones K 8/8 (sin K-04 ni K-05). Un cambio en `resultados-spec.json` que no venga de un cambio aprobado en la SPEC es un error.

## Datos de Vértice (`vertice/`)

- `1_laboratorio_y_catalogo.json`: laboratorio, segmentos (solo datos de Vértice; el ERP ya no usa segmentos, C1 David 2026-11-09), elementos enviados, 175 conceptos y 32 doctores.
- `2_casos.json`: 70 órdenes de trabajo con el total esperado (`esperado`).

Anonimización (decisión de David del 2026-10-05: «en la superficie, no en la esencia»):
- inventados: laboratorio, catálogo, precios, segmentos (solo de Vértice), políticas, nombres de doctores y pacientes, correos (`.test`),
  folios, enlaces e instrucciones;
- fechas desplazadas 364 días (52 semanas) hacia atrás: se conservan intervalos y días de la semana;
- sin cambios: contenido clínico (dientes, tipos, arcadas, colores, cantidades), estados, pruebas, forma de pago y la
  proporción pagada, y la estructura de cada caso.

Rarezas que se dejaron a propósito: CASO-064 (compromiso anterior a la entrada), CASO-033 y CASO-069 (traen descuentos por
línea que desde C5 se ignoran con aviso) y CASO-026, 049 y 050 (pendientes ya pagadas).
