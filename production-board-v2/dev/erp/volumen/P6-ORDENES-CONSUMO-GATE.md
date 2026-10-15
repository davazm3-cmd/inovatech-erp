# Puerta mínima de cobertura para Órdenes y Consumo

2026-10-13. Diseño a partir de las sondas aisladas y del lector vigente;
ninguna migración ni ruta de producto está implementada. El estado técnico de
ambos fast paths es **NO GO**.

## Migración nueva, sin editar 101

1. Crear por flujo una tabla propia de cambios append-only, con clave de
   laboratorio, transacción y ámbito (`order`, `work`, `unit`, `global`). El
   trigger registra OLD y NEW en la misma transacción de negocio; al borrar
   debe conservarse la referencia vieja. Un cambio compartido genera
   `global`. Proteger tabla/estado contra UPDATE, DELETE, TRUNCATE y escrituras
   del rol API. No basar orden de commits en el valor de XID.
2. Órdenes: añadir cobertura directa para `order_terminations`,
   `catalog_item_routing`, `charges`,
   `payment_applications`, `charge_credits`, `collection_decisions` y
   `collection_decision_reversals`. Resolver `charge_id` a `order_id` dentro
   de la misma transacción, usando la referencia OLD/NEW cuando cambie la
   relación; si falta o es ambigua, registrar global. Catálogo/routing es
   global por fanout. No limitar la cobertura de órdenes a UP: hay órdenes
   sin UP y la ruta `cobranza=por-decidir` puede incluir canceladas fuera de
   la ventana. `inventory_pending_demand` es una vista de eventos, trabajos,
   `order_admin` y UP: certificar su definición y las marcas 101 de esas
   cuatro fuentes, sin crear un trigger ficticio sobre la vista.
3. Consumo: `skus` requiere global (edición real probada); también cubrir
   `stock_lots` e `inventory_sku_profiles` como fuentes compartidas. Para
   `inventory_custody_entries`, resolver por
   `delivery_movement_id` → `inventory_delivery_custody.work_id`, o global
   si no se puede. Las vías de `stock_movements` e instantáneas de costo
   necesitan marca propia por `work_id` o global cuando no se pueda demostrar
   una escritura acompañante cubierta. No atribuir la cobertura de una
   pérdida a su entrada de custodia: la prueba observó que el comando también
   actualiza la custodia entregada, marcada por 101.
4. Certificar de forma cerrada tablas, triggers habilitados `ALWAYS`,
   argumentos, función/definición SQL, índices, ACL, estado de proyección y
   fuentes transitivas. El certificado de 101 sigue siendo una condición
   necesaria para sus marcas, no suficiente para ninguno de los dos flujos.
   DDL, trigger ausente, recertificación tras pérdida de cobertura o reinicio
   sin estado certificado ⇒ lector canónico. Restaurar trigger exige
   reconstruir o verificar desde una instantánea consistente antes de abrir
   el fast path.

## Contrato de lectura

- Gate apagado por defecto. La primera validación del certificado debe ser
  acotada y reutilizable; no recorrer decenas de fuentes ni todo el historial
  de marcas en cada GET. Verificar su costo dentro del p95 total.
- Abrir en RR, resolver marcas visibles en esa instantánea, superponer fuente
  puntual sobre hechos certificados solo con overlay acotado. Marca global o
  demasiadas referencias ⇒ lector canónico en la misma solicitud. La lectura
  anterior al commit conserva su vista; la iniciada tras él ve marca o
  resultado nuevo. Reconciliar fila y marca en una sola transacción.
- Resumen, filtros, orden y top 50 salen del mismo conjunto visible. El corte
  ya guardado conserva sus bloques cinco minutos; cada página vuelve a
  validar actor y permisos. Economía/costos se suprimen antes de persistir
  una respuesta de un perfil sin permiso y ante revocación posterior.
- Datos dependientes de hora, fecha, zona o ventana se derivan con el reloj
  de la transacción, o disparan respaldo canónico en el cruce. Una bandera
  manual de TTL no sustituye esta garantía.

## Criterio de apertura

Exigir paridad profunda de respuesta HTTP, resumen, todas las páginas y
filtros con el lector actual; capturas, correcciones, cancelaciones, cobros,
edición de SKU, pérdida/cargo de custodia; permisos, RR antigua, commits
inversos, rollback, reinicio y pérdida/restauración de trigger. Medir WAL y
latencia de escritura, fallback, p95 y RSS con el arnés de cinco minutos.
Las sondas actuales prueban viabilidad de fila puntual y SQL de página, pero
no esa puerta. Por tanto no se crea aún la migración ni se activa runtime.

## Corte por referencias y caso histórico focal

La sonda `p6-orders-history-prototype.mjs` usa el clon anual descartable. Creó
por comandos reales una orden aprobada sin UP, aplicó un pago parcial y la
canceló; comprobó que conservaba saldo positivo. Sólo para situar el caso
fuera de la ventana, cambió `cancelled_at` a 90 días atrás como dueño en ese
clon, con disparadores suspendidos. Ese cambio artificial **no acredita**
cobertura ni reconciliación transaccional de marcas. La base se eliminó al
terminar el arnés.

El lector canónico devolvió 4.095 filas para `por-decidir` y 4.094 para el
conjunto de 60 días: la diferencia fue exactamente esa cancelada antigua sin
UP. La selección SQL de la sonda coincidió con `coincideOrden` en 15 filtros,
incluido `por-decidir`; coincidieron resumen y las 82 páginas. Guardar las
referencias del corte tomó 7,90 ms y leer 50 RAW 6,05 ms, frente a 771,54 ms
para generar la fuente completa en esa corrida. El esquema experimental
ocupó 17,42 MB de filas actuales, 8,59 MB de versiones y 1,07 MB de refs
para dos cortes. No hubo validación HTTP, permisos ni presión concurrente.

La sonda conserva en JSON privado economía junto con el RAW únicamente para
probar paridad. En runtime se requiere separar hechos económicos restringidos
o impedir su exposición con ACL y proyección por perfil posterior a la
validación de permisos. Las versiones referidas deben retenerse hasta vencer
todos los cortes que las usan. Estos números no incluyen el costo de
reconciliación ni WAL de los comandos de negocio.

## Marca económica diferida, ensayo descartable

La misma sonda instala exclusivamente en su clon cinco disparadores de
restricción `DEFERRABLE INITIALLY DEFERRED` sobre `charges`,
`payment_applications`, `charge_credits`, `collection_decisions` y
`collection_decision_reversals`. La función de ensayo resuelve `OLD` y `NEW`
por `charge_id`/`decision_id` hasta `order_id`, registra marca global si no
puede atribuirla y, para cada orden atribuida, consulta sólo esa orden,
guarda versión nueva y reemplaza la fila actual antes del commit. La función
del disparador es `SECURITY DEFINER`, con `search_path` cerrado y nombres
calificados. La función SQL estática de lectura puntual usa el SQL canónico
vigente, que contiene nombres no calificados, por lo que su `search_path`
experimental incluye `public`; esto requiere una revisión formal antes de
una migración.

Una decisión real `se_cobra` y su reverso por API pasaron: la cancelada vieja
salió y volvió a entrar en el conjunto `por-decidir` en el mismo commit que
cada comando. Una RR abierta antes de cada commit conservó la versión previa;
los refs de un corte anterior siguieron resolviendo la versión vieja. La
fuente puntual tuvo p95 local de 4,35 ms en 12 lecturas. La decisión tardó
51,10 ms desde el helper de prueba, incluidos GET de revisión de cuenta y
POST; el POST de reverso tardó 16,68 ms. WAL observado entre LSN antes y
después de la decisión: 50.672 bytes, que incluye todas las escrituras del
comando y del disparador y es una sola corrida. No es una comparación A/B del
costo incremental; para abrir el gate hace falta ese ensayo bajo carga.

Una segunda corrida ejercitó por API real las cinco fuentes: dos cargos al
aprobar órdenes, una aplicación de pago, una nota de crédito al cancelar sin
pago, una decisión `se_cobra` y su reverso. Cada marca fue atribuida a la
orden y, tras el commit, la fila proyectada coincidió con la fuente puntual
canónica. La fuente puntual p95 de 12 lecturas fue 4,66 ms; la decisión del
helper 54,10 ms y el POST de reverso 20,47 ms. Estas cifras son locales y
secuenciales. Las relaciones económicas son inmutables por las guardas del
producto; el código experimental contempla OLD/NEW, pero aún no se ensayó
un cambio sintético de relación ni commits inversos en Cobro.

No hay `ENABLE ALWAYS`, certificado de
DDL/cobertura, permisos HTTP, exclusión de economía por perfil ni medición
de p95/RSS sostenidos. `innovatech_api` ya lee las tablas de Cobro: ACL de
una proyección no representa por sí sola autorización de usuario. En producto
la API deberá comprobar actor, permiso y hash en la misma RR antes de
resolver refs; la economía restringida no debe guardarse en un corte
compartido ni salir por un resolver sin esa comprobación. Gate apagado.

## Certificado experimental y orden de commits

La última corrida añadió un certificado privado de las cinco fuentes
económicas: disparadores `ALWAYS` diferidos, definición y revisión (`xmin`)
de cada trigger/función, ausencia de privilegios directos del rol API sobre
hechos/marcas/refs privados y sello de inicio de PostgreSQL. El ensayo dio
`true` inicialmente y `false` al deshabilitar un disparador, alterar una
función o simular un sello de reinicio distinto. Una alteración confirmada
de la guarda de cargo seguida por su restauración dejó el certificado en
`false`, porque la revisión del catálogo cambió; hace falta reconstruir desde
una instantánea consistente y recertificar antes de GO. Restaurar sólo el
disparador podría haber dejado escrituras invisibles durante la ausencia.

En dos conexiones de la base desechable, A empezó primero y B confirmó
primero; cada orden proyectada coincidió con su consulta puntual tras su
respectivo commit. Una RR anterior conservó ambas filas previas. El rollback
de otra actualización no dejó marca. Para hacer estas tres mutaciones
controladas se suspendió temporalmente la guarda de inmutabilidad de cargos
**sólo en el clon**, lo cual bajó correctamente el certificado. La prueba
acredita el mecanismo MVCC, no una vía permitida de negocio. `transaction_id`
se guarda para asociar cambios de una transacción y nunca se usa como orden
de commits. Resultado de esa corrida: fuente puntual p95 4,46 ms, decisión
HTTP del helper 63,08 ms, reverso 16,27 ms; cifras locales secuenciales.

Este certificado sólo cubre las cinco fuentes económicas. Falta unirlo con
la certificación cerrada de 101 y de las demás fuentes de Órdenes, así como
pruebas HTTP de autorización y la aceptación p95/RSS. No se instaló en la
ruta del ERP ni se creó migración; el gate permanece apagado.
