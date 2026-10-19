-- 189 · Catálogo de captura para Administración (David, 2026-10-18).
-- La instalación y la semilla dan a «Administración del laboratorio» todos los permisos no protegidos que existen al crear
-- el rol (roles-propuestos.js). Un laboratorio instalado antes de la 105 se quedó sin `catalogo.gestionar`, y como nadie
-- puede cambiar el rol al que pertenece, ningún usuario podía declarar los conceptos de la Captura de orden. Se concede a
-- los roles que ya administran la configuración (`configuracion.gestionar`), con alcance de laboratorio. No crea roles,
-- usuarios ni conceptos; los demás roles los ajusta el laboratorio en Configuración › Roles y permisos.
INSERT INTO public.role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id)
SELECT gen_random_uuid(),rp.laboratory_id,rp.role_id,'catalogo.gestionar','laboratorio',NULL
FROM public.role_permissions rp
WHERE rp.permission='configuracion.gestionar' AND rp.scope='laboratorio'
  AND NOT EXISTS(SELECT 1 FROM public.role_permissions x WHERE (x.laboratory_id,x.role_id)=(rp.laboratory_id,rp.role_id)
    AND x.permission='catalogo.gestionar' AND x.scope='laboratorio');
