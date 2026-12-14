BEGIN;
DO $$
DECLARE num text; d jsonb; lista jsonb;
BEGIN
 IF current_database()<>'chefsy_test' THEN RAISE EXCEPTION 'Solo base aislada'; END IF;
 num:=public.club_alta_manual('1100000025','María Pérez','operador');
 d:=public.club_detalle_socio(num);
 IF d->>'altaPor' IS DISTINCT FROM 'operador' OR d->>'desde' IS NULL OR d->>'tienePin'<>'false'
    OR d->>'solicitud' IS NOT NULL OR d->>'saldo'<>'0' OR d->>'verificado'<>'false'
    OR NOT EXISTS(SELECT FROM chefsy_club.eventos WHERE concepto='Alta manual '||num AND actor='operador')
 THEN RAISE EXCEPTION 'Alta manual incorrecta'; END IF;
 BEGIN
   PERFORM public.club_alta_manual('1100000025','Otro','operador');
   RAISE EXCEPTION 'Aceptó un duplicado';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'SOCIO_EXISTENTE' THEN RAISE; END IF; END;
 lista:=public.club_buscar_socios('maria perez',0,'manual');
 IF lista#>>'{socios,0,numero}' IS DISTINCT FROM num OR lista->>'total'<>'1'
   OR public.club_buscar_socios('+54 9 11 0000-0025',0,'sinPin')->>'total'<>'1'
   OR public.club_buscar_socios(lower(num),0,'todos')->>'total'<>'1'
 THEN RAISE EXCEPTION 'Falló la búsqueda'; END IF;
 PERFORM public.club_solicitar_acceso('1100000025','María Pérez','1879','MRPA-25',false);
 IF public.club_buscar_socios('1100000025',0,'pendiente')->>'total'<>'1' THEN RAISE EXCEPTION 'Falta pendiente'; END IF;
 PERFORM public.activar_solicitud_pin('MRPA-25','otro');
 d:=public.club_detalle_socio(num);
 IF d->>'altaPor' IS DISTINCT FROM 'operador' OR d#>>'{solicitud,estado}' IS DISTINCT FROM 'aprobada'
    OR d->>'tienePin'<>'true' OR d::text LIKE '%MRPA-25%' THEN RAISE EXCEPTION 'Activación incorrecta'; END IF;
 INSERT INTO public.puntos_cuentas(telefono) VALUES ('1100000026');
 IF public.club_buscar_socios('1100000026',0,'manual')->>'total'<>'0' THEN RAISE EXCEPTION 'Origen inventado'; END IF;
 INSERT INTO public.pedidos(id,telefono,total,estado,productos,created_at)
 VALUES('socio-test','1100000025',5000,'entregado','[{"nombre":"Pizza"}]',now());
 d:=public.club_detalle_socio(num);
 IF d->>'consumo'<>'5000' OR d->>'saldo'<>'250' OR d->>'favorito' IS DISTINCT FROM 'Pizza'
   OR d#>>'{actividad,0,puntos}' IS DISTINCT FROM '250' THEN RAISE EXCEPTION 'Detalle de compras incorrecto'; END IF;
END $$;
ROLLBACK;
