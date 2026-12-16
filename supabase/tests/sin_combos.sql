-- Los combos/promociones se cobran pero no generan Chefsitos.
BEGIN;
DO $$
DECLARE
  tel constant text := '1100000035';
  otorgados int;
  ganados_combo int;
BEGIN
  INSERT INTO public.productos(id,es_combo) VALUES ('combo-test',true),('suelto-test',false);
  INSERT INTO public.catalogo(id,productos)
  VALUES ('principal','[{"id":"blob-combo","esCombo":true},{"id":"blob-suelto","esCombo":false}]'::jsonb);
  UPDATE public.configuracion_operativa
     SET prioridades='{"puntos":{"activo":true,"cadaPesos":100}}'::jsonb
   WHERE id=1;

  -- $20.000 en combo + $10.000 suelto = base $10.000 => 100 Chefsitos.
  INSERT INTO public.pedidos(id,cliente,telefono,direccion,total,estado,"tipoEntrega","metodoPago",observaciones,hora,fecha,productos,created_at)
  VALUES ('sin-combo-1','Prueba',tel,'Local',30000,'entregado','retiro','efectivo','','20:00','2026-12-15',
    '[{"idCatalogo":"combo-test","cantidad":2,"precio":10000},{"idCatalogo":"suelto-test","cantidad":1,"precio":10000}]'::jsonb,
    now());

  SELECT coalesce(sum(puntos),0) INTO otorgados
    FROM public.puntos_movimientos WHERE telefono=tel AND concepto='pedido';
  IF otorgados <> 100 THEN
    RAISE EXCEPTION 'Los combos sumaron Chefsitos (esperado 100, dio %)', otorgados;
  END IF;

  -- Pedido solo de combos: no acredita nada y queda en cero.
  INSERT INTO public.pedidos(id,cliente,telefono,direccion,total,estado,"tipoEntrega","metodoPago",observaciones,hora,fecha,productos,created_at)
  VALUES ('sin-combo-2','Prueba',tel,'Local',20000,'entregado','retiro','efectivo','','20:05','2026-12-15',
    '[{"idCatalogo":"combo-test","cantidad":2,"precio":10000}]'::jsonb,
    now());
  SELECT coalesce(puntos_ganados,0) INTO ganados_combo FROM public.pedidos WHERE id='sin-combo-2';
  IF ganados_combo <> 0 THEN
    RAISE EXCEPTION 'Un pedido solo de combos acreditó % Chefsitos', ganados_combo;
  END IF;
  SELECT coalesce(sum(puntos),0) INTO otorgados
    FROM public.puntos_movimientos WHERE telefono=tel AND concepto='pedido';
  IF otorgados <> 100 THEN
    RAISE EXCEPTION 'El pedido solo de combos movió el saldo (dio %)', otorgados;
  END IF;

  -- El servidor marca el ítem combo al crear el pedido: se respeta aunque
  -- el producto no esté en ninguna tabla del catálogo.
  INSERT INTO public.pedidos(id,cliente,telefono,direccion,total,estado,"tipoEntrega","metodoPago",observaciones,hora,fecha,productos,created_at)
  VALUES ('sin-combo-4','Prueba',tel,'Local',7000,'entregado','retiro','efectivo','','20:07','2026-12-15',
    '[{"idCatalogo":"no-registrado","cantidad":1,"precio":7000,"sinChefsitos":true}]'::jsonb,
    now());
  SELECT coalesce(sum(puntos),0) INTO otorgados
    FROM public.puntos_movimientos WHERE telefono=tel AND concepto='pedido';
  IF otorgados <> 100 THEN
    RAISE EXCEPTION 'La marca sinChefsitos no se respetó (dio %)', otorgados;
  END IF;

  -- Un producto común sin marca sigue sumando, aunque no esté en el catálogo.
  INSERT INTO public.pedidos(id,cliente,telefono,direccion,total,estado,"tipoEntrega","metodoPago",observaciones,hora,fecha,productos,created_at)
  VALUES ('sin-combo-5','Prueba',tel,'Local',7000,'entregado','retiro','efectivo','','20:08','2026-12-15',
    '[{"idCatalogo":"no-registrado","cantidad":1,"precio":7000}]'::jsonb,
    now());
  SELECT coalesce(sum(puntos),0) INTO otorgados
    FROM public.puntos_movimientos WHERE telefono=tel AND concepto='pedido';
  IF otorgados <> 170 THEN
    RAISE EXCEPTION 'Un producto común dejó de sumar Chefsitos (dio %)', otorgados;
  END IF;

  -- También reconoce la marca desde el blob legacy del catálogo.
  INSERT INTO public.pedidos(id,cliente,telefono,direccion,total,estado,"tipoEntrega","metodoPago",observaciones,hora,fecha,productos,created_at)
  VALUES ('sin-combo-3','Prueba',tel,'Local',5000,'entregado','retiro','efectivo','','20:10','2026-12-15',
    '[{"idCatalogo":"blob-combo","cantidad":1,"precio":5000}]'::jsonb,
    now());
  SELECT coalesce(sum(puntos),0) INTO otorgados
    FROM public.puntos_movimientos WHERE telefono=tel AND concepto='pedido';
  IF otorgados <> 170 THEN
    RAISE EXCEPTION 'El combo del blob legacy sumó Chefsitos (dio %)', otorgados;
  END IF;
END $$;
ROLLBACK;
