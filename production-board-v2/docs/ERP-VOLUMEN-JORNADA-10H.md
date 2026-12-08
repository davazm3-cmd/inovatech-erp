# Jornada local de diez horas

> **Días, horas y datos ficticios (David, 2026-12-07).** Las pruebas de carga de 26 000 órdenes parten de días, horarios y
> datos FICTICIOS: el laboratorio todavía no arranca. Lo que importa es medir la velocidad del sistema con esa carga, no el
> día de la semana ni la hora reales. Ninguna corrida se condiciona a un día hábil o a un horario real ni se invalida por
> ellos: `dev/erp/volumen/reanclar.mjs --al-reloj` desplaza la copia justo antes de medir para que «ahora» sea una mañana
> hábil de sus datos, a cualquier hora y cualquier día reales, y el arnés usa ese reloj ficticio (`reanclar.desfase_s`).
> Donde este documento diga «de miércoles a viernes», «entre 8:00 y 20:00» o «día hábil» para cuándo medir, se refiere
> al reloj ficticio de la copia, no al calendario real.

> **Sin tope de memoria ni de CPU (David, 2026-11-18).** Se elimina cualquier tope de memoria o de CPU para la API, PostgreSQL, Keycloak y el portal. La prioridad es el rendimiento de la aplicación: usa la RAM y la CPU que necesite. Ninguna prueba, puerta, plan ni revisión reprueba o pide optimizar por memoria o CPU; se miden e informan solo para dimensionar el servidor. Las metas que deciden son los tiempos de respuesta que nota el usuario. Sustituye D-A3 (512 MiB y luego 1,25 GiB) y los 2 vCPU usados como meta en P6/P7; esas cifras de los informes son históricas. No son topes de este tipo el máximo de 70 MiB por archivo (R-145), los límites por IP (H-32) ni la cuota del Docker del Mac, que solo protege el equipo compartido: un resultado medido con esa cuota no define un límite del producto. Las metas o umbrales de memoria y CPU de este documento quedan sin efecto; las cifras son históricas.

Este arnés representa veinte sesiones sintéticas distintas que **inician** una
lectura principal cada minuto durante diez horas: 600 turnos por sesión,
12 000 en total. Un corte paginado agrega su lectura de página al mismo turno.
Una sesión escritora inicia un ciclo cada 360 segundos, hasta 100 ciclos; cada
ciclo captura una orden sintética, la corrige y la cancela. Los inicios están
anclados al comienzo de la jornada. Si una operación cruza su turno siguiente,
ese turno queda registrado como omitido y no se solapa ni se recupera con una
ráfaga. También se omite un turno cuyo inicio llegue más de 5 segundos tarde
(tolerancia provisional del planificador). La omisión o una escritura fallida
rechaza la jornada; cada atraso y su causa quedan en el checkpoint.

Usar sólo una copia anual marcada mediante `entorno-prueba.mjs`; este comando
no se ejecuta contra la base de trabajo. Antes de iniciar, reservar la ventana
de DB/CPU para que otras pruebas no contaminen la medición. La jornada es una
puerta posterior a una aceptación integrada de cinco minutos **verde sobre el
mismo SHA**; a la fecha de este runbook aún fallan los presupuestos de Resumen,
Corte, Órdenes, Salud, Consumo y RSS. No ejecutar diez horas para aprobar el
estado actual.

El envoltorio de cuota exige que el PostgreSQL aislado de
`inovatech-escala-20261009` esté en **2 CPU y 3 GiB**, comprueba etiquetas de
Compose y puerto, lo lleva a **8 CPU y 3 GiB** sólo durante el verificador y
restaura 2 CPU en `finally`. Comprueba CPU efectiva tanto si Docker informa
`NanoCpus` como si informa cuota/período. Cada minuto verifica que continúa
en 8 CPU y escribe `<resultado>.cuota.json` con inspecciones antes, durante y
después. Si falla una inspección, la ejecución o la restauración, el comando
termina con error. No modifica memoria ni otro contenedor. Desde
`production-board-v2`, con Node 22 y el Compose local de escala ya disponible:

```sh
ERP_COMPOSE_PROJECT=inovatech-escala-20261009 ERP_DB_PORT=55465 ERP_OIDC_PORT=58092 \
  node dev/erp/entorno-prueba.mjs --caso jornada_10h --sin-servidores -- \
  node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_p5_anual_compacto \
  dev/erp/volumen/cuota-postgres-jornada.mjs -- \
  dev/erp/volumen/verificar-concurrencia.mjs --modo mixto --rondas 3 \
  --primera-fria --preparar-cola --segundos 36000 --pausa-ms 60000 \
  --intervalo-escritura-ms 360000 --escrituras --jornada-10h \
  --resultado /private/tmp/inovatech-jornada-10h.json
```

El envoltorio acepta sólo ese verificador y la base sintética
`innovatech_erp_local_test_jornada_10h`; el archivo de resultado y los
archivos asociados deben ser nuevos. Tras SIGTERM o Ctrl+C espera la salida
del hijo y verifica la restauración. **SIGKILL o un apagón no pueden ejecutar
`finally`**: antes de cualquier repetición, inspeccionar manualmente el
contenedor exclusivo y, si sigue en 8 CPU, restaurarlo a 2 CPU con
`docker update --cpus 2 innovatech-escala-20261009-postgres-1` y verificar
con `docker inspect`. El preflight rechaza una cuota inicial distinta de
2 CPU; nunca corrige automáticamente un contenedor en estado inesperado.

El modo `--jornada-10h` exige exactamente esos intervalos y duración; las
pruebas cortas existentes conservan su pausa desde el final de cada ciclo.
El informe final contiene los p95 globales y de cada una de las diez horas,
errores, turnos omitidos, tiempos del escritor y muestras de PostgreSQL, Docker
y RSS de la API. Cada minuto se reemplaza atómicamente
`<resultado>.checkpoint.json`, modo `0600`. Contiene el plan, muestras y
ventanas acumuladas, sin cookies, tokens ni datos de pacientes. Si el proceso
se interrumpe antes del cierre, el último checkpoint con `final: false`
conserva hasta el minuto anterior; el archivo final puede no existir. La
escritura usa archivo temporal exclusivo, `fsync` de archivo y directorio y
`rename` en el mismo directorio. `--resultado` debe ser una ruta nueva para
no sobrescribir evidencia previa. El log de API queda en `<resultado>.api.log`.
El RSS horario se reinicia al comenzar la sostenida y se captura en el primer
tick de checkpoint tras cada frontera; `captura_offset_ms` deja visible el
posible retraso del tick y una pequeña superposición con la hora siguiente.
El pico global de la API permanece en el informe final.

La aprobación requiere 12 000 inicios de lectura, 100 ciclos confirmados,
cero turnos omitidos, cero errores HTTP y de medición, p95 de cada ruta dentro
de su presupuesto en cada hora, y RSS API menor o igual al presupuesto
provisional de 512 MiB. Los 20 inicios simultáneos del primer bloque y el
primer corte frío se evalúan en `rondas`; la jornada sostenida es una puerta
separada. No acredita AWS ni la recuperación coordinada en cuatro horas.
