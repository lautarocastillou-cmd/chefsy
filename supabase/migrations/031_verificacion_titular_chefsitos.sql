-- La marca del titular indica que completó una verificación de WhatsApp.
-- En recuperaciones de PIN no hace falta volver a marcar una cuenta existente.
BEGIN;

CREATE OR REPLACE FUNCTION public.club_completar_pin(huella text, referencia text, nombre_cliente text, pin text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s public.puntos_solicitudes_pin; c public.puntos_cuentas; h text:=public.hash_pin_puntos(pin);
BEGIN
  IF h IS NULL THEN RETURN 'invalido'; END IF;
  SELECT * INTO c FROM public.puntos_cuentas WHERE telefono=(
    SELECT telefono FROM public.puntos_solicitudes_pin WHERE navegador=huella AND codigo=referencia
  ) FOR UPDATE;
  IF NOT FOUND THEN RETURN 'cerrada'; END IF;
  SELECT * INTO s FROM public.puntos_solicitudes_pin WHERE navegador=huella AND codigo=referencia
    AND telefono=c.telefono AND estado='pendiente' FOR UPDATE;
  IF NOT FOUND OR s.verificado_en IS NULL OR s.verificado_en<=clock_timestamp()-interval '5 minutes'
    OR s.recuperacion<>(c.pin_hash IS NOT NULL) THEN RETURN 'cerrada'; END IF;
  IF NOT s.recuperacion AND length(trim(coalesce(nombre_cliente,''))) NOT BETWEEN 2 AND 60 THEN RETURN 'nombre'; END IF;
  UPDATE public.puntos_solicitudes_pin SET estado='aprobada',activado_en=clock_timestamp(),navegador=NULL,
    nombre=CASE WHEN NOT s.recuperacion THEN trim(nombre_cliente) END WHERE id=s.id;
  -- rotar_pin invalida las sesiones y otras solicitudes.
  UPDATE public.puntos_cuentas SET pin_hash=h,pin_creado_en=now(),pin_fijado_en=now(),
    pin_fijado_por='Titular por WhatsApp',actualizado_en=now(),
    nombre=CASE WHEN s.recuperacion THEN nombre ELSE trim(nombre_cliente) END WHERE telefono=c.telefono;
  IF NOT s.recuperacion THEN
    UPDATE chefsy_club.socios SET verificado=true WHERE telefono=c.telefono;
    INSERT INTO chefsy_club.eventos(actor,concepto,nota)
      VALUES('Sistema','WhatsApp verificado','El cliente completó la verificación y activó su PIN.');
  END IF;
  RETURN 'ok';
END $$;

REVOKE ALL ON FUNCTION public.club_completar_pin(text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_completar_pin(text,text,text,text) TO service_role;

-- La verificación queda ligada al flujo de WhatsApp. Guardar otros datos de
-- la ficha no puede establecer ni borrar esa marca.
CREATE OR REPLACE FUNCTION public.club_ficha(num text, cumpleanos text, invita text, confirmado boolean, actor text, motivo text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s chefsy_club.socios; padrino text;
BEGIN
 SELECT * INTO STRICT s FROM chefsy_club.socios WHERE numero=num FOR UPDATE;
 PERFORM 1 FROM public.puntos_cuentas WHERE telefono=s.telefono FOR UPDATE;
 IF invita IS NOT NULL THEN
   SELECT telefono INTO padrino FROM chefsy_club.socios WHERE numero=invita
     AND (verificado OR telefono=s.invitado_por) AND telefono<>s.telefono;
   IF NOT FOUND THEN RAISE EXCEPTION 'INVITACION'; END IF;
 END IF;
 IF padrino IS DISTINCT FROM s.invitado_por AND (s.invitado_por IS NOT NULL OR
   EXISTS(SELECT FROM chefsy_club.compras WHERE telefono=s.telefono)) THEN RAISE EXCEPTION 'INVITACION'; END IF;
 UPDATE chefsy_club.socios SET cumple=cumpleanos,invitado_por=padrino WHERE numero=num;
 INSERT INTO chefsy_club.eventos(actor,concepto,nota) VALUES(actor,'Ficha '||num,motivo);
END $$;

REVOKE ALL ON FUNCTION public.club_ficha(text,text,text,boolean,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_ficha(text,text,text,boolean,text,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
