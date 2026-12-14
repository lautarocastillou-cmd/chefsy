BEGIN;
DO $$
DECLARE
 tel constant text:='1100000006';
 r jsonb:='{"id":"10000000-0000-4000-8000-000000000000","activa":true,"nombre":"Tres retiros","temporada":"","publico":"todos","desde":"2026-12-01","hasta":"2026-12-31","inicio":"20:00","fin":"21:00","condicion":"retiro","minimo":100,"dia":6,"meta":2,"presupuesto":150,"puntos":150,"multiplicador":1,"cupo":1,"repeticion":"mes"}';
 c jsonb:='{"activo":true,"opciones":{},"avanzados":true,"reglasPremios":true,"misiones":{},"premios":{"limite":{"limite":1}}}';
BEGIN
 INSERT INTO public.puntos_cuentas(telefono,pin_hash) VALUES(tel,public.hash_pin_puntos('1234'));
 UPDATE chefsy_club.reglas SET config=c||jsonb_build_object('retos',jsonb_build_array(r));
 FOR i IN 1..3 LOOP
   INSERT INTO public.pedidos(id,cliente,telefono,direccion,total,estado,"tipoEntrega","metodoPago",observaciones,hora,fecha,productos,created_at)
   VALUES('camp-'||i,'Test',tel,'Local',2000,'nuevo','retiro','efectivo','','20:30','2026-12-12','[]','2026-12-12 20:30:00-03');
   PERFORM public.acreditar_puntos_pedido(tel,'camp-'||i,100);
   UPDATE public.pedidos SET estado='entregado' WHERE id='camp-'||i;
 END LOOP;
 IF public.saldo_puntos(tel)<>450 THEN RAISE EXCEPTION 'Presupuesto o repetición'; END IF;
 IF (public.club_consulta('socios',tel,0)->'socios'->0->>'consumo')::numeric IS DISTINCT FROM 6000 THEN RAISE EXCEPTION 'Consumo socio'; END IF;
 IF public.club_consulta('panel','',0) ? 'versiones' OR public.club_consulta('versiones','',0) ? 'socios' THEN RAISE EXCEPTION 'Proyección del panel'; END IF;
 IF (public.club_panel('',0)->>'motor') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Panel'; END IF;
 INSERT INTO public.premios(id,producto_id,producto_nombre,precio_puntos,stock) VALUES('limite','a','Doble',100,3);
 PERFORM public.canjear_con_pedido(tel,'1234','limite','canje-test1','retiro','2026-12-12','21:00');
 BEGIN
   PERFORM public.canjear_con_pedido(tel,'1234','limite','canje-test2','retiro','2026-12-12','21:00');
   RAISE EXCEPTION 'Faltó límite';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PREMIO_NO_DISPONIBLE' THEN RAISE; END IF; END;
 IF NOT public.club_motor_disponible() THEN RAISE EXCEPTION 'Motor no disponible'; END IF;
 UPDATE chefsy_club.reglas SET config=config||'{"activo":false}'::jsonb;
 UPDATE public.pedidos SET estado='cancelado' WHERE id='camp-1';
 IF public.saldo_puntos(tel)<>250 THEN RAISE EXCEPTION 'La tercera compra todavía sostiene la meta'; END IF;
 UPDATE public.pedidos SET estado='cancelado' WHERE id='camp-3';
 IF public.saldo_puntos(tel)<>0 THEN RAISE EXCEPTION 'Meta sin compras suficientes'; END IF;
 UPDATE public.pedidos SET estado='cancelado' WHERE id='camp-2';
 UPDATE chefsy_club.reglas SET config=config||'{"activo":true}'::jsonb;
 IF public.saldo_puntos(tel)<>-100 THEN RAISE EXCEPTION 'Reversión'; END IF;
 -- Tras devolver también los tres créditos base, se repone saldo sintético para el canje.
 INSERT INTO public.puntos_movimientos(telefono,tipo,concepto,puntos) VALUES(tel,'credito','prueba',300);
 UPDATE chefsy_club.reglas SET config=config||'{"adjuntar":true}'::jsonb;
 INSERT INTO public.premios(id,producto_id,producto_nombre,precio_puntos,stock) VALUES('extra','extra','Papas',100,1);
 INSERT INTO public.pedidos(id,cliente,telefono,direccion,total,estado,"tipoEntrega","metodoPago",observaciones,hora,fecha,productos,created_at)
 VALUES('mixto','Test',tel,'Local',3000,'nuevo','retiro','efectivo','','20:30','2026-12-12','[]',now());
 PERFORM public.club_adjuntar(tel,'1234','extra','canje-mixto','mixto');
 PERFORM public.club_adjuntar(tel,'1234','extra','canje-mixto','mixto');
 IF public.saldo_puntos(tel)<>100 OR NOT EXISTS(SELECT FROM public.pedidos WHERE id='mixto' AND total=3000 AND jsonb_array_length(productos)=1)
 THEN RAISE EXCEPTION 'Premio adjunto duplicado'; END IF;
 UPDATE public.pedidos SET estado='cancelado' WHERE id='mixto';
 IF public.saldo_puntos(tel)<>200 OR (SELECT stock FROM public.premios WHERE id='extra')<>1 THEN RAISE EXCEPTION 'Reversión mixta'; END IF;
END $$;
ROLLBACK;
