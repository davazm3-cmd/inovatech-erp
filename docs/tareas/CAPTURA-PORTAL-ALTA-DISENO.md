# CA-028 · Alta y ciclo de usuarios del portal · diseño para revisión

Estado: implementación CA-028 realizada en `feat/captura-f1-validacion`; la regresión API completa pasó y la de navegador sigue en curso. Preparado el 2026-10-12 y actualizado el 2026-10-13. No implica decisión nueva del laboratorio.

## Contrato confirmado

- R-28 y CA-028 (§6.1 y §11.1 de la SPEC): el laboratorio da de alta, suspende y da de baja a los usuarios del portal y sus contextos mediante comando controlado en la base, con motivo y bitácora. El administrador de clínica solo solicita el alta de su personal; no concede acceso.
- Cada cuenta tiene rol de portal: administrador de clínica, dentista de clínica, personal de clínica o dentista independiente. El personal puede restringirse a dentistas o sucursales; ausencia de restricción significa toda su clínica. No hay personal en la cuenta de un dentista independiente (DEC-CAP-68).
- El comando no concede permisos internos del laboratorio ni economía al personal de clínica. `clientes.independientes.portal_independientes` apagado impide invitar al dentista independiente (R-229, V-317). El cliente y el laboratorio se resuelven en el servidor, nunca desde una facultad declarada por el navegador.
- La identidad sigue el alta por invitación de TRV-04/AUD-18 (`057_alta_por_invitacion.sql`): código de un uso, huella en la base, vinculación OIDC al aceptar. La cuenta con economía exige segundo factor (R-17). No se habilita autoservicio de laboratorios ni envío de correo.

## Brecha inicial, antes de la implementación

- `user_invitations` y `accept_user_invitation` crean identidad, usuario y roles internos; hoy no crean `order_contexts`. La invitación actual permite `proposed_role_ids`, incompatible con dar roles internos a usuarios del portal sin una validación adicional.
- `104_captura_actores.sql` ya crea `order_context_dentist_scope`, `order_context_branch_scope` y `capture_save_staff_scope`, pero esta última solo cambia el alcance de un contexto de personal ya existente. No implementa alta/suspensión/baja.
- `customerContext` y autorización de órdenes leen contextos activos y restringen por cliente, dentista y sucursal. `authFor` lee sesión y facultades internas; el segundo factor hoy se comprueba para permisos internos de economía, mientras `orders.economy.read` es una concesión del contexto y necesita comprobación propia para portal.
- El CRM tiene ficha y configuración de clínica; `PortalClinica.jsx` es vista previa interna. Su texto anterior a la SPEC dice que no hay acceso externo: al implementar interfaz se debe actualizar esa afirmación.

## Diseño de implementación

1. Crear migración incremental con tabla de intención de invitación portal: `(laboratory_id, invitation_id)` como clave, `customer_id`, `context_id`, `kind`, `dentist_id` cuando corresponda, ámbitos opcionales y motivo. Referencias compuestas al laboratorio, registro inmutable y ningún secreto OIDC. La función controlada prepara esta intención dentro de `invitarUsuario` y exige `configuracion.usuarios`, operación reservada de esa invitación, `proposed_role_ids=[]`, cliente activo del tipo correcto, vínculo de dentista y ámbitos activos de esa clínica. Para independiente exige la configuración vigente encendida. No basta un contexto global de Recepción para autorizarla.
2. Al aceptar la invitación OIDC, materializar el contexto y sus concesiones en la misma transacción que crea la identidad. Revalidar cliente, vínculos y ámbitos porque pudieron cambiar mientras la invitación estuvo pendiente. Si falla, revertir todo y conservar la invitación pendiente. Concesiones cerradas: `orders.create` y `orders.read` para todos; `orders.economy.read` únicamente para administrador de clínica y dentista independiente. Insertar restricciones de personal y una entrada de bitácora con actor, cliente, rol y motivo. Prohibir contextos portal duplicados para esa cuenta.
3. Función controlada de ciclo de vida, con `configuracion.usuarios`, operación reservada, motivo y transición explícita `activo → suspendido → activo` o `activo/suspendido → baja` terminal. Desactivar contexto, elevar `auth_revision` y revocar sesiones en suspensión/baja. La baja no borra identidades ni historia. Registrar cada transición en bitácora; denegar automodificación.
4. Solicitud de alta: comando propio para `clinic_admin` activo de esa clínica, con nombre, correo y motivo. Guarda solicitud inmutable atribuida al usuario/contexto, sin invitación, identidad, contexto ni permisos. Lectura por laboratorio administrador y por la clínica propia; no revelar solicitudes de otras clínicas. La invitación posterior del laboratorio puede referenciar la solicitud para cerrar trazabilidad, sin asumir aprobación automática.
5. API e interfaz: ampliar el flujo existente de Configuración › Invitaciones para que el laboratorio elija cliente y rol portal, y formularios de suspensión/baja con motivo. Exponer a `clinic_admin` una solicitud sencilla. La API autoriza antes de validar datos o mostrar existencia de recursos; las respuestas de rechazo no incluyen correo ajeno ni identificadores de cliente de otra clínica. El código de invitación solo aparece una vez en la respuesta, como hoy.
6. Segundo factor: al abrir sesión OIDC y en cada acceso económico del portal exigir `sessions.second_factor` según la política existente. Si el token no acredita segundo factor, no consumir la invitación de administrador de clínica o independiente. Probar también una sesión anterior al cambio de rol.

## Decisiones de implementación consideradas

- Rol de `clinic_dentist`: la SPEC le niega economía por regla general, aunque R-20 distingue ciertas lecturas; fijar la matriz exacta en el test de aceptación y no dar economía por analogía. Las concesiones propuestas arriba son conservadoras.
- Una identidad OIDC puede tener más de un contexto por diseño previo; para la nueva invitación portal conviene una cuenta por cliente/rol hasta que una decisión explícita permita multirol. No afectar contextos heredados sin migración de datos.
- La solicitud de la clínica no incluye provisionalmente dentistas/sucursales deseados: el laboratorio fija el alcance al invitar. Si se desea que la solicitud transporte ese alcance, validar el vínculo y registrar la propuesta sin convertirla en concesión.

## Pruebas de aceptación

- En arnés aislado: invitación portal y aceptación OIDC crean usuario, contexto, concesiones y ámbito; `proposed_role_ids` no puede conceder permisos internos. La operación se revierte completa si el cliente, dentista o sucursal se desactiva antes de aceptar.
- Personal de clínica sin economía ni facultades internas; con ámbito restringido solo ve/captura lo permitido. Intentos de incluir clínica, dentista o sucursal ajenos responden 403/422 sin revelar datos.
- Independiente con opción apagada responde 422 `OPCION_NO_DISPONIBLE`; ninguna cuenta/contexto se crea. Administrador de clínica solo registra solicitud; no puede invitar, suspender, dar de baja ni aprobar su propia solicitud.
- Suspensión revoca sesiones y acceso inmediato; reactivación exige nueva sesión; baja es terminal y conserva bitácora. Reintento de clave idempotente reproduce resultado; motivo vacío se rechaza.
- Administrador de clínica e independiente sin segundo factor no abren sesión con acceso económico. Logs y auditoría no contienen código de invitación, token, cookies ni credenciales.
- Ejecutar focal API/DB con `dev/erp/entorno-prueba.mjs`, instalación sin semillas, `test:db-isolation` y luego regresión global. No ejecutar sobre la base de trabajo.

## Implementación y verificación al 2026-10-13

- La migración `173_captura_usuarios_portal.sql` contiene intención de invitación, activación transaccional al vincular OIDC, ciclo controlado, solicitud inmutable, bitácora y guardas de concesiones internas. Las invitaciones siguen mostrando el código una sola vez; no se almacena en la intención portal ni en la auditoría.
- API e interfaz: administración de accesos portal en Configuración › Usuarios; solicitud de personal desde el contexto administrador de clínica. Las lecturas se limitan a `configuracion.usuarios` o a la clínica propia. El contexto global Recepción no concede administración de cuentas.
- La política de segundo factor se comprueba antes de consumir la invitación económica y en cada acceso económico del contexto. El retorno OIDC también rechaza la identidad portal administrada si todos sus contextos están suspendidos, sin crear una sesión nueva. La prueba focal usa un proveedor OIDC falso y cubre suspensión, revocación, reingreso bloqueado y reactivación.
- Verificado tras la guarda OIDC: `npm run build` y `npm run lint` con salida 0; unitarias 473/473; focal API CA-028/OIDC 3/3; `git diff --check` limpio. `npm run test:db-isolation` pasó 37/37 + 4/4 + 30/30 en clúster desechable y la instalación sin semillas desde vacío pasó 1/1. La migración 166 incluye bitácora de Salud para sus tres tablas nuevas.
- La regresión API completa pasó 1462/1462 en once grupos aislados, sin fallidas, omitidas ni canceladas (`/private/tmp/captura-api-final166.log`). Falta evidencia de navegador. No hay despliegue ni datos reales involucrados.
