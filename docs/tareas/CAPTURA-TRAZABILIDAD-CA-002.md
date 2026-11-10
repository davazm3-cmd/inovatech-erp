# Auditoría de trazabilidad CA 81–160, §11 de SPEC Captura de orden

Fuente: `docs/specs/SPEC-CAPTURA-ORDEN.md:9876–9975` del worktree `feat/captura-f1-validacion`. Inspección estática de aserciones en pruebas y rutas; **no se ejecutaron suites** en esta auditoría. «Parcial» significa que existe una aserción pertinente, pero no reproduce todo el dado/cuando/entonces de la fila. «Sin evidencia directa» significa que no identifiqué una prueba que afirme el resultado específico; no afirma que falte producto. «Externo» exige instalación o contrato físico ajeno al repositorio. Abreviaturas: `API/` = `production-board-v2/apps/api/test-erp/`; `U/` = `production-board-v2/tests/`; `calc` = prueba pura del calculador, insuficiente para certificar ruta pública/BD/pantalla.

| # | CA | Veredicto | Aserción comprobada y hueco preciso |
|---:|---|---|---|
| 81 | 078 | Parcial | `U/captura-odontograma.test.mjs:44` y API/paridad clínica comprueban roles de reposición e implante; falta caso sobredentadura 33/43, precio 6,500 y aditamentos por línea. |
| 82 | 079 | Parcial | `API/captura-paridad-cuatro-contratos.test.js:6` verifica aviso de arcada declarada distinta; faltan los cuatro avisos del conector/unilateral configurado. |
| 83 | 080 | Parcial | `API/captura-cotizacion.test.js:148` rechaza cantidad inválida; falta guarda Michigan CASO-020, $1,170 y fórmula visible. |
| 84 | 081 | Sin evidencia directa | No hallé aserción que cree dos guardas/UP para «ambas arcadas», total $3,600 y rechazo del concepto de una arcada. |
| 85 | 082 | Parcial | `API/captura-paridad-clinica.test.js:17` verifica `ARCADA_NO_ADMITIDA`; `U/captura-odontograma.test.mjs:50` valida datos clínicos; faltan 36 cruzado y sugerencias 16 / 16+36 de pantalla. |
| 86 | 083 | Parcial | `U/captura-odontograma.test.mjs:56` verifica excepción no cobrable; falta extra de diente de guarda 16 y total aritmético. |
| 87 | 084 | Parcial | `U/captura-odontograma.test.mjs:56` verifica «Otro» de dato clínico; falta recorrido cobertura parcial anterior con grosor vacío. |
| 88 | 085 | Sin evidencia directa | Falta aserción de ajuste vinculado, modelo por arcada y gancho 17 admitido/37 rechazado en CASO-046. |
| 89 | 086 | Parcial | `API/captura-paridad-clinica.test.js:19` rechaza cantidad cero; `API/captura-cotizacion.test.js:148` cantidad fraccionaria. Falta CASO-048/064 completo y tope UI. |
| 90 | 087 | Sin evidencia directa | Falta búsqueda de Hyrax y estado vacío con enlace funcional. |
| 91 | 088 | Parcial | `API/captura-paridad-cuatro-contratos.test.js:7` rechaza concepto Servicios bajo tipo ortodoncia; falta guía quirúrgica/modelo por arcada, descuento y `ARCADA_REQUERIDA`. |
| 92 | 089 | Sin evidencia directa | Falta ajuste de guarda propia/externa con referencia o descripción y rechazo sin aparato. |
| 93 | 250 | Parcial | `API/captura-catalogo.test.js:71` valida sitio planeado solo en Servicios; `U/captura-odontograma.test.mjs:33` comprueba estado imposible. Falta circuito de guía 36/46 y modelo que no declara papel. |
| 94 | 090 | Parcial | `API/captura-cotizacion.test.js:21` afirma urgencia al final; falta desglose visible CASO-007 con frases/panel y origen. |
| 95 | 091 | Parcial | `API/captura-catalogo.test.js:65,78`, `API/captura-cotizacion.test.js:174` afirman unidad cerrada y activación; falta cambio de unidad del modelo con precio pendiente en UI. |
| 96 | 092 | Parcial | `API/captura-paridad-clinica.test.js:19` rechaza 0; `API/captura-cotizacion.test.js:148` rechaza fracción. Falta cantidad extra enviada para corona 13–17 y nombre del campo. |
| 97 | 093 | Parcial | `API/captura-catalogo.test.js:105` y `API/captura-cotizacion.test.js:148,253` prohíben precio de incluido y evitan importe ficticio; falta descuento al incluido y desglose literal de CASO-007. |
| 98 | 094 | Parcial | `API/captura-paridad-clinica.test.js:16,25` afirma corona en ausente bloqueada y 11 elementos sin precio; falta metamorfismo de póntico/pilar/conector/color sin cambio de importe. |
| 99 | 095 | Parcial | `API/captura-paridad-clinica.test.js:25` comprueba 250+1300=1550; falta origen «lista» en ambos renglones y caso sin segmento/especial. (C1, David 2026-11-09: ya no hay segmentos; basta sin precio especial.) |
| 100 | 096 | Parcial | `API/captura-cotizacion.test.js:52,73` verifica regla, redondeo y fuera de alcance; faltan paridades completas 93/93 y 26/26 y las excepciones concretas. |
| 101 | 097 | Parcial | `API/captura-cotizacion.test.js:63` ejercita excepción/inactivación; falta CASO-054, retirar sin motivo y señal de revisión al bajar lista. |
| 102 | 098 | Parcial | `API/captura-cotizacion.test.js:63,124` verifica especial fuera de regla y dentista; falta CASO-008 3×850+3×410=3780. |
| 103 | 099 | Parcial | `API/captura-cotizacion.test.js:63,154` conserva origen/metadatos; falta comprobar respuesta y pantalla con congelamiento de revisión/%/paso para las tres líneas S-11. |
| 104 | 100 | Parcial | `API/captura-precios.test.js:36,45` separa claves pilar/póntico y rechaza claves ajenas; falta puente sin precio de póntico y migración de versión a «por unidad». |
| 105 | 101 | Parcial | `API/captura-cotizacion.test.js:63` inactiva segmento; falta lista de clientes afectados y total CASO-054 $1,300. **Retirado (C1, David 2026-11-09):** ya no hay segmentos que inactivar. |
| 106 | 102 | Parcial | `API/captura-cotizacion.test.js:183` asegura «sin cotizar» sin total parcial; falta lectura portal sin economía y aceptación/producción 409 con lista. |
| 107 | 103 | Parcial | `API/captura-precios.test.js:30`, `API/captura-cotizacion.test.js:79,199` distinguen cero sin cargo; falta retiro por migración y total de caso concreto. |
| 108 | 104 | Parcial | `API/captura-comercial.test.js:68`, `API/captura-cotizacion.test.js:98` prueban motivo/XOR/no negativo; faltan 10.12345, 403 por economía y puente $2,998.80. |
| 109 | 105 | Parcial | `API/captura-cotizacion.test.js:98,133` verifica rechazo al exceder y al bajar precio; falta respuesta de error con todos sus detalles y CASO-069. |
| 110 | 235 | Parcial | `API/captura-cotizacion.test.js:133`, `API/captura-paridad-k-financiera.test.js:47,63` verifican retiro por identidad/material; falta aviso *antes* de guardar y circuito CASO-069/021 de UI. |
| 111 | 106 | Parcial | `API/captura-cotizacion.test.js:106` aplica ajuste; falta caso Hawley $900+$150, rechazo total libre y auditoría del motivo. |
| 112 | 107 | Parcial | `API/captura-cotizacion.test.js:124` comprueba exclusión de especiales configurada; faltan los tres estados de `comercial.descuento_dentista` y cifras 810/1170/1053. |
| 113 | 108 | Parcial | `API/captura-cotizacion.test.js:140,234` y `API/captura-cotizacion-registro.test.js:90` afirman subtotal por trabajo y total; falta matriz exacta 1053/1066/4430 y línea textual del 20%. |
| 114 | 109 | Parcial | `API/captura-cotizacion.test.js:21` cubre fórmula genérica; falta recotización CASO-024 30→25 con una sola línea vigente. |
| 115 | 110 | Parcial | `API/captura-cotizacion.test.js:116,148,210` cubre redondeo, texto decimal y desborde; faltan ambos ejemplos exactos 4.015/2.175 en JSON+BD. |
| 116 | 111 | Parcial | `API/captura-cotizacion.test.js:45,220,226` rechaza políticas ausentes; falta integración de repetición sin trato configurado por ruta pública. |
| 117 | 112 | Parcial | `API/captura-portal-cotizacion.test.js:45` rechaza importe suministrado por portal; falta preview CASO-021 exacto $4,798.80 y pantalla servidora. |
| 118 | 113 | Parcial | `API/captura-cotizacion-registro.test.js:78,83,133` cubre vigencia por cambios económicos y guardado; falta secuencia integral con portal, conversión y revisor sin economía. |
| 119 | 114 | Parcial | `API/captura-cotizacion.test.js:154` valida metadatos; falta reimpresión desde fila congelada y CHECK de neto negativo. |
| 120 | 115 | Parcial | `API/captura-cotizacion-registro.test.js:133` crea cotización real; falta comparación UI 1100→1150, motivo requerido y 403 clínica. |
| 121 | 116 | Parcial | `API/captura-portal-cotizacion.test.js:71` afirma aviso financiero solo economía vigente, replay/revocación; falta CASO-004 con delta literal 1100→1150 y personal sin aviso. |
| 122 | 233 | Parcial | `API/captura-portal-cotizacion.test.js:29,37,45,51,57` verifica preview referenciada, cambio de precio y ausencia de alta prematura; falta todos los actores y comparación pixel/flujo de pantalla del criterio. |
| 123 | 117 | Parcial | `API/captura-cotizacion-registro.test.js:94` bloquea cotización nueva tras congelación; falta verificar las tres rutas de trabajo y lectura con importe congelado. |
| 124 | 118 | Parcial | `U/captura-portal-cotizacion.e2e.mjs:54` usa conversión real; falta cotejo de todos los estados/avisos del criterio. |
| 125 | 119 | Parcial | `U/captura-restauracion-edicion.e2e.mjs:54` confirma edición aceptada con cotización recalculada; falta matriz de recotización y actoría completa. |
| 126 | 120 | Parcial | `API/captura-plan-publico.test.js:47` aplica propuesta de plan al resolver solicitud; falta verificación completa del flujo de solicitud/aviso/precio que exige CA-120. |
| 127 | 121 | Parcial | `API/captura-fechas.test.js` y `U/captura-fechas.test.mjs` distinguen fechas; falta aserción de los tres rótulos en detalle, hoja, portal y exportación. |
| 128 | 122 | Parcial | `U/captura-fechas.test.mjs:45` rechaza fecha con hora; `U/captura-restauracion-edicion.e2e.mjs:54` cubre compromisos; falta ayer/10 días y contrapropuesta visible. |
| 129 | 237 | Parcial | `U/captura-fechas.test.mjs:40` comprueba fecha por trabajo solo en multitrabajo; falta modal y reasignación al quitar un trabajo. |
| 130 | 123 | Parcial | `API/ordenes-estados.test.js` y `API/captura-fechas.test.js` manejan recepción separada; falta caso digital y corrección posaceptación sin mover compromiso. |
| 131 | 124 | Parcial | `API/captura-fechas.test.js:18,21,28,45` afirma ausencia de calendario 409, cierres, revisión futura y validez SQL; falta aceptación inmóvil ante feriado añadido y propuesta de revisión recotizada. |
| 132 | 125 | Parcial | `API/captura-fechas.test.js:41` afirma falta días no equivale a cero; `API/captura-catalogo.test.js:65` no activa incompleto; falta `produccion.plazos` sin efecto. |
| 133 | 126 | Parcial | `API/captura-fechas.test.js:21,32`, `U/captura-fechas.test.mjs:4,9` verifican viernes, sábado, cero y zona; falta CASO-049/050 con fechas exactas y explicación de versiones visible. |
| 134 | 127 | Parcial | `U/captura-fechas.test.mjs:27` valida anterior a recepción/motivo; falta todas las mutaciones posaceptación y aviso a clínica por caso. |
| 135 | 236 | Parcial | `U/captura-fechas.test.mjs:33` afirma motivos lista/Otro/500; faltan rechazo fuera de lista, 501 y alcance de dos laboratorios por API. |
| 136 | 128 | Parcial | `U/captura-fechas.test.mjs:45`, `API/captura-paridad-siete-circuito.test.js` cubren máximo de orden/consumidores; falta lectura explícita de Tablero, Producción, Logística e Inteligencia y puntualidad del trabajo. |
| 137 | 129 | Sin evidencia directa | No identifiqué aserción de `urgent_marked_by` para dentista, personal actuando por él y captura telefónica, ni rechazo del % enviado por portal en el mismo circuito. |
| 138 | 130 | Parcial | `API/captura-cotizacion.test.js:21,32,192` prueba urgencia sin %, límites y falta de total; `API/captura-comercial.test.js:57` rechaza porcentaje no urgente; falta retiro de urgencia con aviso y auditoría anterior. |
| 139 | 131 | Sin evidencia directa | Falta afirmación de Destajo por UP de implantes urgentemente y texto de Producción con «repetición» restringida. |
| 140 | 234 | Parcial | `API/captura-paridad-siete-circuito.test.js` cubre prioridad productiva; falta prueba integral adelantando compromiso con motivo y comprobando prioridad sobre *todos* los normales. |
| 141 | 132 | Parcial | `API/captura-elementos.test.js:7,14`, `API/captura-catalogos-config.test.js:8` validan unión, «Otro» y catálogo sin dinero; faltan 13 casos y tipo sin lista 409. |
| 142 | 133 | Parcial | `API/captura-paridad-clinica.test.js:25` crea orden con elementos y `API/captura-plan-publico.test.js` distingue borrador; falta matriz vacío/enlace/archivo y presupuesto convertido. |
| 143 | 134 | Parcial | `API/captura-paridad-clinica.test.js:25` afirma 11 elementos, $1,550 y solo líneas concepto/material; falta verificar evento de demanda Inventarios y texto de UI. |
| 144 | 135 | Parcial | `API/captura-elementos.test.js:7` afirma aviso no bloqueante e historia de cabecera; falta matriz solicitantes y bloqueo tras recepción. |
| 145 | 136 | Parcial | `API/captura-catalogos-config.test.js:7`, `API/captura-pruebas.test.js:8,15`, `API/captura-paridad-clinica.test.js:20` validan catálogo, precio prohibido y «Otro» sin política; faltan tercera prueba con tope y retiro del tope. |
| 146 | 137 | Parcial | `API/captura-plan-guardado.test.js:19`, `API/captura-plan-publico.test.js:40,44,46` prueban atomicidad/historia; cancelar prueba enviada por `edicion` da 409 a propósito. `API/captura-pruebas.test.js:19–25` verifica evento de cancelación solo desde «creada». Falta aserción operativa de `enviada→cancelada` y confirmación UI antes de reemplazar plan. |
| 147 | 138 | Parcial | `U/captura-pruebas.test.mjs:2` afirma dos transiciones independientes sin espera; falta dos pruebas reales de CASO-029 en una misma orden por API. |
| 148 | 139 | Parcial | `U/captura-pruebas.test.mjs:3` afirma ajuste sin nota y segundo intento; falta ciclo API con segundo ajuste, aprobación, atribución completa y tiempos de ambos lados. |
| 149 | 140 | Parcial | `API/captura-pruebas-grants.test.js:20` separa read/approve; falta matriz actoría personal/admin/laboratorio/dentista con y sin cuenta y canal requerido. |
| 150 | 141 | Sin evidencia directa | No identifiqué prueba que lea ambos avisos tras envío y ajuste, con intento y nota. |
| 151 | 142 | Parcial | `API/captura-pruebas.test.js:19` rechaza evento antes de aceptación y conserva cancelación; `API/captura-paridad-siete-circuito.test.js` trata orden/UP; falta prueba integral de terminar/entregar con aviso sin motivo y motivo, y cierre de prueba al cancelar. |
| 152 | 143 | Externo + parcial | Hay lógica R-142/R-143 y pruebas lógicas, pero falta DEC-1/RUT-04: prueba física de que estación se pausa durante tiempo con dentista y vuelve al responder. No declarar cerrado sin protocolo físico. |
| 153 | 144 | Parcial | `API/captura-adjuntos.test.js:12` prueba bytes/autor/replay y validación de contenido en otras pruebas; falta navegador con tres archivos, fallo, subiendo, tope y nombre 201. |
| 154 | 145 | Evidencia sustancial | `API/dentistas.test.js` afirma 60 MiB aceptado, 60 MiB+1/DICOM 61 MiB rechazados 413, STL 40/45 MiB con política y 409 sin límite; log aislado `cap_ca145_exact_a2.log` 15/15. Revisar mensaje exacto UI al cerrar. |
| 155 | 146 | Evidencia sustancial | `API/captura-adjuntos.test.js:16` afirma orientación, metadatos ausentes y SHA; `U/captura-fotos.test.mjs:4,9` no redimensiona; `U/captura-fotos-vistas.e2e.mjs:14` cubre miniatura, visor, impresión y descarga; log 1/1. |
| 156 | 147 | Parcial | `API/captura-adjuntos.test.js:13,15` afirma interna oculta, compartida visible, comercial oculta para dentista y reclasificación append-only; falta administrador de clínica, reversión y órdenes cerradas en misma prueba. |
| 157 | 148 | Parcial | `API/captura-adjuntos.test.js:14,15` afirma retiro/restauración con eventos y contenido intacto, propiedad portal; falta orden aceptada/entregada y mensajes de ayuda en pantalla. |
| 158 | 149 | Evidencia sustancial | `API/captura-escaneo.test.js:7,9,10,11` afirma URL literal HTTPS, retiro/eventos sin revisión, bloqueos; `U/captura-escaneo.test.mjs:3–6` cubre causas, puerto, credenciales, barra y 2049; falta atribución autor/fecha explícita en caso. |
| 159 | 246 | Evidencia sustancial | `API/captura-escaneo.test.js:8,9` afirma reemplazo por omisión, adicional, historial y `ENLACE_NO_VIGENTE`; `U/captura-escaneo.test.mjs:7` afirma selección cuando hay dos. Falta V-347 visible en UI. |
| 160 | 150 | Externo + parcial | `API/captura-exocad.test.js:42,43,45,46` verifica exportación interna, hash, evento/registro, obsolescencia, permisos y rechazo presupuesto/cancelada; falta abrir archivo en instalación real DentalDB/WorkParams para certificar contenido por diente. No encontré instalación real autorizada. |

## Prioridad de trabajo implementable

1. Probar y corregir si procede `enviada→cancelada` de CA-137 por `/pruebas/:proof/eventos`, incluida UI y evento persistido. No cambiar la restricción de `cancelled_proofs` en la edición general sin demostrar necesidad.
2. Añadir pruebas API/browser de los recorridos completos que hoy solo tienen pruebas puras: CA-081, 085, 087–089, 100, 104, 109, 112, 121–123, 129, 131, 138–141.
3. Ejecutar comparación exacta de las 44 sondas financieras/clínicas y 10 K contra respuesta pública y valores congelados. Los tests del calculador no certifican esa capa.
4. Coordinar prueba física R-143 y apertura exocad real R-150 con el laboratorio, sin usar datos reales de LABDEN en este repositorio.
