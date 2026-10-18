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
