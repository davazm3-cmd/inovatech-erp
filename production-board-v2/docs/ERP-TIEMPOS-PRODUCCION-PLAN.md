# Tiempos de producción por paso y por producto — plan

Rama `feat/tiempos-produccion` (desde `dev` 3007fb8). Migración 187.

## Decisiones de David (2026-10-18)

- Opción en **Configuración → Tiempos de producción** para que el laboratorio cargue los tiempos de Fija, Removible e
  Implanto: **por paso y por producto**. Cada paso lleva tiempo mínimo y máximo con unidad (min, h, día), una marca
  «depende» con nota, o queda «sin dato». En los pasos que dependen del material o del producto, cada producto puede llevar
  su propio tiempo.
- Para calcular entregas y carga se usa el **máximo** del rango.
- «1 día» es **una jornada** del laboratorio: la jornada configurada en Producción → Plazos (`jornada_horas`).
- Una ruta se publica aunque tenga pasos sin tiempo; Riesgo de entrega avisa «estimación incompleta».
- El memo «Sobre implante» (16 pasos; 15 en el sistema) reemplaza a la lámina para todo implante.

## Antes de este cambio

- `route_nodes.estimated_minutes`: un entero por paso y por versión de ruta; se edita en Producción → Rutas y obliga a
  sacar una versión nueva. La regla `tiempos_definidos` es **bloqueante**: sin minutos en todos los pasos no se publica.
- El motor (`shared/flujo/motor.js`, `stdMin`) usa ese número o, sin él, los minutos estándar de la estación
  (Configuración → Capacidad).

## Diseño

- **Datos (187):** `production_time_sets` (un juego por ruta, o por ruta y producto; revisión propia para concurrencia) y
  `production_step_times` (por juego y `node_code`: mínimo y máximo con unidad, `depends`, nota). El paso se identifica
  por `node_code`, la identidad estable del nodo entre versiones (la usan ya las recetas), así que un tiempo no obliga a
  versionar la ruta y vale para las UP en curso. Llevan los disparadores de Salud: las cachés de estructura y tablero
  (fuente global) se invalidan al cambiar un tiempo. No son fuente de Historial ni de Unidades: sin recertificar.
  La migración no copia datos: mientras una ruta no tenga juego guardado, sus pasos usan los minutos de
  `route_nodes.estimated_minutes` tal cual (un 0 sigue valiendo 0); el primer guardado los reemplaza. El editor de rutas
  deja de pedir minutos y remite a esta pantalla. La regla `tiempos_definidos` pasa a advertencia: la ruta se publica.
- **Cálculo (`shared/flujo/tiempos.js`):** minutos efectivos = máximo (o el mínimo si solo hay mínimo); día × jornada.
  Sin número, o «día» sin jornada configurada → sin tiempo (se usa el estándar de la estación, como hoy) y la UP queda
  con estimación incompleta. Un producto con tiempo propio en un paso lo usa en lugar del de la ruta.
- **Estructura:** `/produccion/estructura` entrega los juegos; `prepararOperacion` arma `rutas["ruta@versión"]` con los
  minutos efectivos y `rutas["ruta@versión#producto"]` solo para productos con tiempos propios. El motor busca primero la
  clave del producto. La fila de UP lleva `catalog_item_id`.
- **Regla de publicación:** `tiempos_definidos` pasa a advertencia y se evalúa con los tiempos configurados.
- **Pantallas:** Configuración → Tiempos de producción (línea → ruta → pasos; productos de la ruta con sus tiempos
  propios), con el recuadro de datos del laboratorio. El editor de ruta deja de pedir minutos y muestra el tiempo
  configurado. Riesgo de entrega marca «estimación incompleta».

## Sprints

| Sprint | Meta | Verificación |
|---|---|---|
| S1 | Migración 187, privilegios, semillas, API de lectura y guardado con validaciones y bitácora | lint; test:api (caso propio); instalación desde cero |
| S2 | Cálculo: tiempos efectivos, clave por producto en el motor, estimación incompleta, regla en advertencia | npm test (motor, geometría, corte); test:api de rutas |
| S3 | Pantalla de Configuración, editor de ruta y Riesgo de entrega | build; prueba de navegador en el arnés |
| S4 | Portal de trabajo: ruta de implantes del memo con sus tiempos; jornada 12 h; prueba P-081 para David | captura del tablero y de Configuración |

**Puerta de abandono:** si la clave por producto rompe las pruebas de la versión compacta del tablero (P7) o de la
cobertura de Salud y no se arregla sin tocar sus contratos, se detiene y se informa a David con opciones.
