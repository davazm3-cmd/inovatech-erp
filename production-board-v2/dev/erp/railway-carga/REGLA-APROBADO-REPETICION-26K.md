# Regla de aprobado · repetición de la jornada 26k en Railway

> **Días, horas y datos ficticios (David, 2026-12-07).** Las pruebas de carga de 26 000 órdenes parten de días, horarios y
> datos FICTICIOS: el laboratorio todavía no arranca. Lo que importa es medir la velocidad del sistema con esa carga, no el
> día de la semana ni la hora reales. Ninguna corrida se condiciona a un día hábil o a un horario real ni se invalida por
> ellos: `dev/erp/volumen/reanclar.mjs --al-reloj` desplaza la copia justo antes de medir para que «ahora» sea una mañana
> hábil de sus datos, a cualquier hora y cualquier día reales, y el arnés usa ese reloj ficticio (`reanclar.desfase_s`).
> Donde este documento diga «de miércoles a viernes», «entre 8:00 y 20:00» o «día hábil» para cuándo medir, se refiere
> al reloj ficticio de la copia, no al calendario real.

Escrita el 2026-11-19, antes de correr (punto 7 de David). No se cambia después de ver los números. La aplica el código
ya en este commit: `dev/erp/volumen/aceptacion-uso-real.mjs` (`evaluarUsoReal`) y las puertas de
`verificar-concurrencia.mjs` y `puerta-certificado.mjs`. El informe dirá «válida» y «cumple la meta» por separado.

## 1. Cuándo la corrida es válida (el arnés hizo lo previsto)

Si falla una sola de estas condiciones, la corrida no vale, no se informa como capacidad y se repite tras corregir el arnés.

| # | Condición |
|---|---|
| V1 | Puerta 1: `unit_change_valid()` y `history_change_valid()` en `true` y las tres guardas en ALWAYS, al preparar, al empezar a medir y al terminar |
| V2 | Puerta 2 (en caliente, antes de la hora): Unidades, Historial y el resumen de producción responden 200, las cachés `unidades` e `historial` aciertan y no reconstruyen por `coverage` |
| V3 | Puerta 3: cero reconstrucciones por `coverage` de `unidades` o `historial` durante la hora |
| V4 | La hora corre dentro del horario activo de la copia (8:00–20:00 en su reloj ficticio, no en el real) y la guarda de fronteras tiene al menos la mitad de la actividad de régimen. Si falla, se reancla con `--al-reloj` y se repite; nunca se espera a otro día u hora (David, 2026-12-07) |
| V5 | El plan de escrituras queda a ±10 % del ritmo nominal y se sostiene al menos el 90 % por hora (hecha, o no hecha por la API) |
| V6 | Ninguna respuesta 4xx en lecturas, ni escrituras rechazadas por el protocolo del arnés (4xx, excepción del escritor) ni sin candidato |
| V7 | Ninguna lectura de navegación omitida por atraso del reloj del arnés; retraso del generador p99 < 100 ms en cada minuto |
| V8 | Contadores de la API en los 60 minutos y al menos 50 de 60 contrastes de contenido con la base |
| V9 | La API no termina durante la hora (modo remoto: el relevo sigue «lista») |

## 2. Cuándo cumple la meta (el sistema), por ruta

Con la corrida válida, cumple la meta si se cumplen **todas** las filas. El p95 es el de la hora completa, como en la
jornada del 2026-11-19; la peor ventana de 5 minutos se informa aparte y no decide.

| Ruta | p95 de la hora | Errores |
|---|---:|---|
| `GET /api/v1/produccion/resumen` (navegación y sondeo) | ≤ 2 000 ms | 0 respuestas 5xx o sin respuesta; 0 con contenido mal |
| `POST /api/v1/produccion/tablero/consultas` | ≤ 2 000 ms | igual |
| `GET /api/v1/produccion/tablero` (página) | ≤ 2 000 ms | igual |
| `POST /api/v1/tablero/ordenes/consultas` | ≤ 600 ms | igual |
| `GET /api/v1/tablero/ordenes` (página) | ≤ 2 000 ms | igual |
| `GET /api/v1/tablero/ordenes/resumen` (sondeo) | ≤ 2 000 ms | igual |
| `GET /api/v1/avisos` (sondeo) | ≤ 2 000 ms | igual |
| `GET /api/v1/inteligencia/salud` | ≤ 2 000 ms | igual |
| `GET /api/v1/inventario/diferencias` | ≤ 4 000 ms | igual |
| `GET /api/v1/finanzas/rentabilidad/ordenes` | ≤ 1 500 ms | igual |
| `POST /api/v1/inventario/consumo-up/lista/consultas` | ≤ 1 000 ms | igual |
| `GET /api/v1/inventario/consumo-up/lista` (página) | ≤ 2 000 ms | igual |

Además, para todo el sistema:

- 0 contrastes con la base fuera de tolerancia.
- 0 escrituras con 5xx o sin respuesta y 0 omitidas por tener 20 en vuelo.
- 0 lecturas de navegación omitidas porque la anterior no terminó en su minuto.

## 3. Lo que se informa y no decide

- **Escrituras por tipo, p95.** No hay presupuesto acordado con el laboratorio. La fase de muestras de 30 min (40 de
  cada tipo raro) se informa aparte y no entra en la meta.
- **Memoria y CPU.** Se informan la memoria de la API (RSS, heap y external) y la del generador por separado, la CPU y
  los recursos de Railway. No hay tope (decisión de David del 2026-11-18).
- **Reparto por petición.** Pared, pool, SQL, serialización y armado, por ruta.
- **Comparación con los escalones del 18.** El resumen en caliente frente a 75.3 ms. La puerta 2 se detiene si supera
  175.3 ms (`referencia-caliente-20261118.json`).
- **Muestra insuficiente.** Todo p95 con menos de 20 muestras (ruta, ventana, origen o tipo de escritura) va marcado así
  (agregado el 2026-11-19 a pedido de David, antes de correr; es solo una marca y no cambia V1–V9 ni la meta).
- **Validez del resultado.** La capacidad medida vale para los recursos y parámetros de `pgcarga` y `carga` que el
  informe registre.
