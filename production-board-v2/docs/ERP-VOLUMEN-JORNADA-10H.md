# Jornada local de diez horas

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

El comando siguiente usa la cuota habitual de PostgreSQL de **2 CPU y 3 GiB**:
sirve para diagnóstico a esa capacidad y no se compara con la aceptación de
8 CPU y 3 GiB. Para la aceptación de 8 CPU, comprobar la cuota real con
`docker inspect` antes y durante la jornada, elevar sólo el contenedor aislado
de PostgreSQL y restaurar la cuota original de 2 CPU en un bloque `finally`,
también si falla el arnés. Registrar ambas cuotas y el resultado de la
restauración junto al informe. No cambiar la cuota de otros recursos ni
iniciar la jornada de aceptación sin un envoltorio que garantice esa
restauración. Desde
`production-board-v2`, con Node 22 y el Compose local de escala ya disponible:

```sh
ERP_COMPOSE_PROJECT=inovatech-escala-20261009 ERP_DB_PORT=55465 ERP_OIDC_PORT=58092 \
  node dev/erp/entorno-prueba.mjs --caso jornada_10h --sin-servidores -- \
  node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_p5_anual_compacto \
  dev/erp/volumen/verificar-concurrencia.mjs --modo mixto --rondas 3 \
  --primera-fria --preparar-cola --segundos 36000 --pausa-ms 60000 \
  --intervalo-escritura-ms 360000 --escrituras --jornada-10h \
  --resultado /private/tmp/inovatech-jornada-10h.json
```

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
