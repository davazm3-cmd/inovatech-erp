# P7 · Frescura acotada: resúmenes y reportes calculados una vez y compartidos

> **Días, horas y datos ficticios (David, 2026-12-07).** Las pruebas de carga de 26 000 órdenes parten de días, horarios y
> datos FICTICIOS: el laboratorio todavía no arranca. Lo que importa es medir la velocidad del sistema con esa carga, no el
> día de la semana ni la hora reales. Ninguna corrida se condiciona a un día hábil o a un horario real ni se invalida por
> ellos: `dev/erp/volumen/reanclar.mjs --al-reloj` desplaza la copia justo antes de medir para que «ahora» sea una mañana
> hábil de sus datos, a cualquier hora y cualquier día reales, y el arnés usa ese reloj ficticio (`reanclar.desfase_s`).
> Donde este documento diga «de miércoles a viernes», «entre 8:00 y 20:00» o «día hábil» para cuándo medir, se refiere
> al reloj ficticio de la copia, no al calendario real.

Decisión de David (2026-10-17), tras revisar la estrategia: opción 1, «lo que hace cualquier ERP». Los atrasos son
provisionales; el laboratorio los confirma (PRO-36 del cuestionario):
- **Panel principal** (resumen de Órdenes, resumen de Producción, avisos): hasta **1 minuto** de atraso.
- **Reportes de gestión** (Salud del dato, Diferencias de inventario, Rentabilidad, Consumo por UP): hasta **15 minutos**,
  con botón «Actualizar».
- **Siguen al momento:** el tablero de Producción, las listas de trabajo y todas las escrituras. *(Las cuatro listas de
  LIS-30 ya no: ver abajo.)*

Cada pantalla con atraso muestra «actualizado hace X». El atraso queda como configuración ajustable.

**Decidido el 2026-11-20 (David, LIS-30 en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261120.md`); construido en la rama
`feat/lis-30` (2026-11-26).**
- **Listas de Órdenes, Tablero de producción, Consumo UP y Diferencias:** hasta **30 s** de atraso, como tope. Quien hizo
  el cambio lo ve de inmediato en su sesión.
- **Panel principal:** sigue en 1 minuto.
- **Diseño aprobado:** opción 3a con 30 s, más la consulta de Diferencias y el precalentado; 3b en espera.
- Sustituye, solo para esas cuatro listas, el «siguen al momento» de arriba y la decisión del 2026-10-18 de §3.
- **Cómo quedó (2026-11-26, respuestas de David al plan):**
  - Atraso en `ERP_FRESCURA_LISTAS_S`: de 1 a 30 s, 30 de fábrica; 31 o más se rechaza al arrancar (30 s es el tope).
  - Fuera de producción también 0: listas siempre exactas. El arnés de pruebas arranca así la API, salvo la suite de LIS-30, que pide 30 s (`--frescura-listas 30`); con `APP_ENV=produccion`, 0 no arranca (David, 2026-11-26).
  - El autor: tras su comando, su sesión lee exacto durante el atraso más 5 s. En pantalla, la página que ve no se vacía
    al releer, y en el Tablero de producción la tarjeta cambia de columna con la respuesta del comando. Órdenes y Consumo
    UP no se parchean: sus respuestas no traen lo que muestra la fila («solo web, sin API», David).
  - Las cuatro listas dicen «Actualizado hace…», con la hora de la foto. La estación sigue exacta y no lo muestra.
  - Un 409 en los comandos de Consumo UP y Diferencias avisa que la lista cambió y la vuelve a leer; no se escribe nada.
    Quien recibe un 409 queda como autor durante el atraso, así que esa relectura es exacta.
  - Corregir orden y abrir la entrega quedan como estaban. El precalentado sigue en 7 s. El recálculo por tandas queda
    fuera, con 3b.
  - Diferencias: su meta es el presupuesto vigente, 4 s de p95.
    Medición del 2026-11-26 en el Mac, base de volumen de 4 037 órdenes (20 187 trabajos, 26 868 líneas de material), un
    solo usuario y la lectura exacta: p95 0,34 s, consulta principal 0,25 s. Ya cumple; no se optimizó (David, 2026-11-26).
    A 26 000 órdenes se estima ≈ 2 s por extrapolación lineal (supuesto nuestro, no medido); se confirma en la próxima
    jornada en Linux que David autorice.

Reglas de trabajo (misma revisión):
- Medir solo en Linux, con corridas de 15 min, sin repetir por detalles de validez si el resultado ya es claro.
- Las metas que no vienen del laboratorio se marcan como «supuesto nuestro».

## 1. Hipótesis verificada (sin correr nada nuevo)

Fuente: `ur_jornada_1016_linux.json` (plan de uso real §6.3), campo `api.sql_fijas` y `api.sql`. Es la jornada real,
339 escrituras por hora, en Linux.

| Familia de consultas | Ejecuciones/h | Tiempo de base | Parte |
|---|---|---|---|
| `auditoria_conteo`: conteos de la auditoría de inventario, anidada en Salud | 5 384 | 31 946 s | **72 %** |
| `lista_unidades`: tablero de Producción | 616 | 3 851 s | 9 % |
| Resumen de Órdenes: 60 días, sin caché, una vez por sondeo | 1 187 | 3 689 s | 8 % |
| Diferencias (`WITH base …`) | 200 | 1 125 s | 3 % |
| Todo lo demás | | ≈ 3 600 s | 8 % |

El total suma 44 256 s de consulta en una hora. Incluye la espera de una base saturada: sirve para comparar entre
familias, no como costo aislado.

Cuántas veces se rehízo cada lectura en esa hora:
- Salud 222 veces y su auditoría 166, es decir 3 a 4 por minuto;
- Consumo 282, el corte de Órdenes 302, Diferencias 187 y Rentabilidad 67;
- una vuelta del refrescador de lecturas tardó 44 s, y 13 vueltas fallaron.

Los lectores agotaron su espera de 10 s entre 92 y 225 veces por lectura. Es la causa de los «sin respuesta» y de los 503.

Conclusión: casi toda la carga de la base es **rehacer reportes de gestión tras cada escritura** y **recalcular el resumen
de Órdenes en cada sondeo**. Con los atrasos elegidos:
- Salud pasaría de 166–222 cálculos por hora a 4 o menos;
- el resumen de Órdenes, de ≈ 1 200 a 60 o menos.

Eso quita del orden del 80 % del tiempo de base. La opción 1 del análisis de fondo, recalcular solo cuando cambia algo
visible, no toca nada de esto.

## 2. Diseño

Una sola pieza común en `dominio/salud-cache.js`, que ya usan todas estas lecturas: **frescura acotada por caché**.
- La clave de esas cachés deja de incluir la última transacción. La entrada vale hasta `calculado_en + atraso`.
- Un lector nunca calcula dentro de su petición mientras haya una entrada, aunque esté vieja: recibe la última y, si
  venció, dispara un refresco en segundo plano. Solo el primer lector tras el arranque calcula, o espera al calentamiento.
- El refresco sigue siendo una foto exacta de la base, en una sola transacción de solo lectura. Lo que cambia es cuándo
  se toma la foto, no su exactitud.
- Las escrituras dejan de invalidar estas cachés. El refrescador de lecturas las rehace por temporizador, y solo si
  alguien las miró en los últimos 10 minutos y hubo algún cambio desde la última foto.
- La respuesta incluye `calculado_en`. La web muestra «actualizado hace X».
- «Actualizar» (`?actualizar=1`, en reportes y en el botón del panel) hace la lectura exacta de siempre: compara con la
  base y solo recalcula si algo cambió desde la última foto; si nada cambió devuelve la misma. Sustituye al supuesto
  anterior de «no recalcular si la foto tiene menos de 1 minuto»: el camino exacto ya evita el recálculo inútil. El
  sondeo del panel y la recarga tras un comando usan la foto compartida.
- El refrescador de lecturas no rehace estas cachés en cada COMMIT: solo al arrancar (semilla), al vencer su vigencia o
  por el temporizador, al 75 % del atraso.

El resumen de Órdenes no tiene caché hoy. Pasa a una de 1 minuto con el mismo mecanismo. El de Producción guarda una
foto por facetas que vence al minuto o, antes, cuando vence la preparación del tablero de la que salió.

Detalles de construcción:
- Salud recuerda la unión de las lecturas previstas de sus módulos: una petición servida desde la foto no lee módulos, y
  sin la unión el refresco por temporizador fallaba por lecturas no previstas.
- La auditoría de inventario anidada en Salud se lee siempre exacta dentro del cálculo de Salud.
- Las pruebas que comprueban el valor tras cada cambio leen con `?actualizar=1`; las del tablero leen por el camino exacto
  (resumen con `?actualizar=1` o cortes del tablero). Ninguna aserción se rebajó.
- Falla previa y ajena: `inteligencia.test.js` «alertas: reglas configuradas…» falla también en df21185 limpio (depende
  de la fecha).

## 3. Sprints

| Sprint | Meta | Comprobación |
|---|---|---|
| **S1 · Salud a 15 min** | Pieza común + Salud y su auditoría con frescura de 15 min; `calculado_en` en la respuesta | Pruebas de la caché y de Salud en el arnés; `auditoria_conteo` ≤ 8 ejecuciones por corrida de 15 min |
| **S2 · Panel a 1 min** | Resumen de Órdenes y de Producción con frescura de 1 min; «actualizado hace X» en el panel | Pruebas; corrida de 15 min en Linux: resumen de Producción, de Órdenes y Salud **sin fallas** |
| **S3 · Reportes a 15 min + botón** | Diferencias, Rentabilidad y Consumo por UP con frescura de 15 min; «Actualizar» y «hace X» en sus pantallas | Pruebas y navegador; corrida de 15 min |
| **S4 · Cierre** | Memoria de la base: `work_mem` y paralelismo acotados para que no se caiga; una corrida de 60 min de jornada real en Linux; documentación y PR | Corrida de 60 min sin fallas ni OOM |

**Estado al 2026-10-17 (sin commit).** S1 y S2 construidos y probados en el arnés. De S3 quedó hecho Salud (botón
«Actualizar» y «actualizado hace X» en su pantalla) y Rentabilidad (foto de 15 min; el «Actualizar» de Finanzas y los
cambios hechos en Finanzas piden la lectura exacta). **Diferencias y Consumo por UP siguen exactos**, pendientes de David:
- los datos dicen poco a favor: Diferencias es ≈ 3 % del tiempo de base y Consumo no aparece aparte (está en el 8 % de
  «todo lo demás»); el grueso (Salud, 72 %, y resumen de Órdenes, 8 %) ya está atendido;
- Diferencias es una lista de trabajo (ahí se aceptan las diferencias) y la lectura de Consumo alimenta los formularios
  de consumo, merma, devolución y rendimiento para elegir la UP: con 15 min de atraso, lo recién registrado no aparecería.
Decisión de David (2026-10-18): Diferencias y Consumo por UP se quedan exactos, al momento. *(Sustituida para sus listas
por LIS-30, 2026-11-20: hasta 30 s; ver arriba.)*

**Puerta de abandono.** Si después de S2 la corrida de 15 min sigue con más del 5 % de fallas en el resumen de Producción o
en Salud, se detiene la construcción. Entonces se lleva a David lo medido junto con dos salidas: el tamaño del servidor o
la opción 3. El tope del total es una semana.

**Cuándo se puede medir.** A cualquier hora y cualquier día (David, 2026-12-07): los días, horas y datos son ficticios.
`reanclar.mjs --al-reloj` deja la copia en una mañana de miércoles a viernes de sus datos justo antes de medir, de modo que
hace 30 días cae en día hábil de la copia. *(Antes decía: solo de miércoles a viernes, entre 8:00 y 20:00 reales.)*

## 4. Lo que no cambia
- Las escrituras siguen exactas y al momento. El tablero de Producción y los cortes de las listas también, salvo las
  cuatro listas de LIS-30 (hasta 30 s; el autor lee exacto).
- Un laboratorio por instalación; los filtros por `laboratory_id` no se tocan.
- Las pruebas de paridad de cada lectura se conservan: el valor calculado debe ser el mismo de antes, solo cambia cuándo
  se calcula.
