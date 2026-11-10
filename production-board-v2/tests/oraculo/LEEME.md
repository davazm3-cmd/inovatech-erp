# Oráculo de dinero de la Captura de orden

`calc-spec.mjs` (v2, 2026-10-05) aplica las reglas de precio de `docs/specs/SPEC-CAPTURA-ORDEN.md` (R-29, R-45, R-90 a
R-111, R-130, R-235 y §7) a los 70 casos del laboratorio ficticio Vértice. No importa código del sistema: es la referencia
contra la que se compara la implementación (`docs/specs/PLAN-CONSTRUCCION-CAPTURA-ORDEN.md` §1.4, punto 3).

C1 (David, 2026-11-09): los segmentos ya no cotizan. Los casos de Convenio y Maquila (CASO-054, -006, -020, S-11) se cotizan a
precio de lista; `calc-spec.mjs` y `resultados-spec.json` están por actualizar (otro frente, no se tocan en este documento).

```sh
node tests/oraculo/calc-spec.mjs          # lee vertice/ y reescribe resultados-spec.json
```

Resultado de referencia: total 70/70, recargo 70/70, desglose 70/70, saldo 69/70, sondas S-01 a S-44 (sin S-06, S-31 ni S-32, retiradas con el descuento del dentista) 41/41 y
comprobaciones K 10/10. Un cambio en `resultados-spec.json` que no venga de un cambio aprobado en la SPEC es un error.

## Datos de Vértice (`vertice/`)

- `1_laboratorio_y_catalogo.json`: laboratorio, segmentos (solo datos de Vértice; el ERP ya no usa segmentos, C1 David 2026-11-09), elementos enviados, 175 conceptos y 32 doctores.
- `2_casos.json`: 70 órdenes de trabajo con el total esperado (`esperado`).

Anonimización (decisión de David del 2026-10-05: «en la superficie, no en la esencia»):
- inventados: laboratorio, catálogo, precios, segmentos (solo de Vértice), políticas, nombres de doctores y pacientes, correos (`.test`),
  folios, enlaces e instrucciones;
- fechas desplazadas 364 días (52 semanas) hacia atrás: se conservan intervalos y días de la semana;
- sin cambios: contenido clínico (dientes, tipos, arcadas, colores, cantidades), estados, pruebas, forma de pago y la
  proporción pagada, y la estructura de cada caso.

Rarezas que se dejaron a propósito: CASO-064 (compromiso anterior a la entrada), CASO-033 y CASO-069 (descuentos por
línea grandes) y CASO-026, 049 y 050 (pendientes ya pagadas).
