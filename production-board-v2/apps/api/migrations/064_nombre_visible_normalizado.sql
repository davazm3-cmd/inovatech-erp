-- 064 · SEG-12 (H-75), seguimiento de la revisión de la etapa 3 del 2026-10-06 (R10 y R29): el nombre visible propio (Mi
-- cuenta) no puede ser el de otro usuario activo, tampoco escrito de otra forma que se ve igual. La 061 comparaba
-- lower(btrim(nombre)) con los espacios repetidos colapsados, así que el nombre de otra persona se copiaba con un espacio duro
-- (U+00A0), con la forma descompuesta de una letra acentuada (NFD), con un carácter invisible (U+200B, U+2060…) o con una
-- letra de otro alfabeto que se dibuja igual (la A cirílica, U+0410); y se aceptaba un nombre hecho solo de caracteres
-- invisibles. La 061 no se edita: aquí se redefine self_set_display_name con una clave de comparación normalizada,
-- display_name_key:
--  1. descomposición de compatibilidad (NFKD): el espacio duro y los demás espacios Unicode pasan a espacio, y las letras de
--     ancho completo, las ligaduras y los alfanuméricos matemáticos, a su letra básica; los acentos quedan como marcas aparte;
--  2. sin caracteres de control (salvo los espacios en blanco), sin caracteres de formato (Cf) y sin los demás invisibles por
--     omisión de Unicode (Default_Ignorable_Code_Point): espacios de ancho cero, unión de palabras, marcas de dirección,
--     selectores de variación, etiquetas, guion suave…;
--  3. todo espacio en blanco Unicode (tabulador, saltos de línea, espacio de ogam, separadores de línea y de párrafo) y los
--     rellenos que se dibujan como un espacio (rellenos hangul, braille en blanco) cuentan como un espacio;
--  4. las letras cirílicas y griegas que se dibujan igual que una latina cuentan como esa latina (subconjunto de
--     confusables.txt de Unicode, UTS #39), mayúsculas y minúsculas por separado: la H cirílica (U+041D) es una H; su
--     minúscula (U+043D), no;
--  5. composición (NFKC), minúsculas con la tabla de Unicode (colación pg_c_utf8: el mismo resultado sin importar la
--     configuración regional de la base) y espacios colapsados y recortados.
-- Además rechaza con DATOS_INVALIDOS (422) un nombre que queda vacío tras normalizar y uno con caracteres que cambian la
-- dirección del texto (U+202A–U+202E, U+2066–U+2069): con ellos el nombre se ve en un orden distinto del que se guarda y la
-- comparación ya no sirve. Se guarda, como en la 020 y la 061, el nombre recortado tal como se escribió.
-- Fuera de esta clave quedan los parecidos dentro del alfabeto latino (I mayúscula y l minúscula, «rn» y «m») y las letras
-- de otros alfabetos que no están en la lista: SEG-12 dejó como alternativa mostrar el usuario del proveedor de identidad
-- junto al nombre.
-- Los caracteres se escriben con su código (cadenas U&'…'): ninguno aparece tal cual en este archivo.
-- No concede privilegios nuevos al runtime: la clave solo la usa la función controlada, que corre como dueño;
-- CREATE OR REPLACE conserva los privilegios de self_set_display_name (ejecutable solo por el runtime, como en la 020).

CREATE FUNCTION public.display_name_key(nombre text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path=pg_catalog,pg_temp AS $$
 SELECT btrim(regexp_replace(lower(normalize(translate(
   regexp_replace(regexp_replace(normalize(nombre, NFKD),
     -- 2. Control (salvo espacios en blanco), formato (Cf) e invisibles por omisión (Default_Ignorable_Code_Point): fuera.
     U&'[\0001-\0008\000E-\001F\007F-\0084\0086-\009F\00AD\034F\0600-\0605\061C\06DD\070F\0890\0891\08E2\17B4\17B5\180B-\180F\200B-\200F\202A-\202E\2060-\206F\FE00-\FE0F\FEFF\FFF0-\FFFB\+0110BD\+0110CD\+013430-\+01343F\+01BCA0-\+01BCA3\+01D173-\+01D17A\+0E0000-\+0E0FFF]', '', 'g'),
     -- 3. Espacio en blanco Unicode y rellenos que se dibujan como espacio: un espacio.
     U&'[\0009-\000D\0085\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\2800\115F\1160\3164\FFA0]', ' ', 'g'),
   -- 4. Cirílicas y griegas que se dibujan como la latina de la misma posición:
   --    cirílicas mayúsculas 0405 S, 0406 I, 0408 J, 0410 A, 0412 B, 0415 E, 041A K, 041C M, 041D H, 041E O, 0420 P, 0421 C,
   --      0422 T, 0423 Y, 0425 X, 04AE Y, 04BA H, 04C0 I, 051A Q, 051C W;
   --    cirílicas minúsculas 0430 a, 0435 e, 043E o, 0440 p, 0441 c, 0443 y, 0445 x, 0455 s, 0456 i, 0458 j, 04AF y, 04BB h,
   --      04CF l, 0501 d, 051B q, 051D w;
   --    griegas mayúsculas 0391 A, 0392 B, 0395 E, 0396 Z, 0397 H, 0399 I, 039A K, 039C M, 039D N, 039F O, 03A1 P, 03A4 T,
   --      03A5 Y, 03A7 X, 037F J, 03F9 C, 03DC F;
   --    griegas minúsculas 03B1 a, 03B3 y, 03B9 i, 03BD v, 03BF o, 03C1 p, 03C5 u, 03F2 c, 03F3 j.
   U&'\0405\0406\0408\0410\0412\0415\041A\041C\041D\041E\0420\0421\0422\0423\0425\04AE\04BA\04C0\051A\051C'
   || U&'\0430\0435\043E\0440\0441\0443\0445\0455\0456\0458\04AF\04BB\04CF\0501\051B\051D'
   || U&'\0391\0392\0395\0396\0397\0399\039A\039C\039D\039F\03A1\03A4\03A5\03A7\037F\03F9\03DC'
   || U&'\03B1\03B3\03B9\03BD\03BF\03C1\03C5\03F2\03F3',
   'SIJABEKMHOPCTYXYHIQW' || 'aeopcyxsijyhldqw' || 'ABEZHIKMNOPTYXJCF' || 'ayivopucj'),
   NFKC) COLLATE pg_catalog.pg_c_utf8), ' +', ' ', 'g'))
$$;
REVOKE ALL ON FUNCTION public.display_name_key(text) FROM PUBLIC;
COMMENT ON FUNCTION public.display_name_key(text) IS
 'Clave de comparación del nombre visible (064, SEG-12): dos nombres que se ven iguales dan la misma clave. Vacía si el nombre solo trae espacios o caracteres invisibles.';

CREATE OR REPLACE FUNCTION public.self_set_display_name(actor uuid,operation uuid,new_name text)
RETURNS TABLE(changed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); old_name text; clave text;
BEGIN
 IF actor IS NULL OR operation IS NULL OR new_name IS NULL OR length(btrim(new_name)) NOT BETWEEN 1 AND 160
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: nombre de 1 a 160 caracteres'; END IF;
 -- 064: sin caracteres que cambian la dirección del texto (el orden en que se ve no sería el orden en que se compara) y sin
 -- quedar vacío al quitar los espacios y los invisibles.
 IF new_name ~ U&'[\202A-\202E\2066-\2069]'
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: el nombre visible no admite caracteres que cambian la dirección del texto'; END IF;
 clave:=public.display_name_key(new_name);
 IF clave='' THEN RAISE EXCEPTION 'DATOS_INVALIDOS: el nombre visible no puede ser solo espacios o caracteres invisibles'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation AND o.command='guardarPerfilPropio' AND o.status IS NULL)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: operación no reservada por el comando'; END IF;
 SELECT u.display_name INTO old_name FROM public.users u WHERE u.laboratory_id=lab AND u.id=actor AND u.active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NO_AUTORIZADO: actor inactivo o ajeno'; END IF;
 IF old_name IS DISTINCT FROM btrim(new_name) THEN
  -- SEG-12 (061, 064): ni el nombre de otro usuario activo ni otro que se ve igual (misma clave normalizada). El candado
  -- consultivo va por clave: dos cambios simultáneos a nombres que se ven iguales se ordenan.
  PERFORM pg_advisory_xact_lock(hashtextextended('nombre_visible:'||lab::text||':'||clave,0));
  IF EXISTS(SELECT 1 FROM public.users u WHERE u.laboratory_id=lab AND u.id<>actor AND u.active
    AND public.display_name_key(u.display_name)=clave)
  THEN RAISE EXCEPTION 'NOMBRE_EN_USO: otro usuario activo ya usa ese nombre visible o uno que se ve igual'; END IF;
  UPDATE public.users u SET display_name=btrim(new_name) WHERE u.laboratory_id=lab AND u.id=actor;
  INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
  VALUES(lab,gen_random_uuid(),actor,operation,'configuracion','usuario',actor,'nombre_propio_cambiado',jsonb_build_object('antes',old_name,'despues',btrim(new_name)));
 END IF;
 RETURN QUERY SELECT old_name IS DISTINCT FROM btrim(new_name);
END $$;
