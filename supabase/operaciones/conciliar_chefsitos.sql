-- Solo devuelve agregados. Ejecutar sobre el origen y sobre una restauración aislada.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT count(*) AS movimientos, coalesce(sum(puntos),0) AS saldo_neto,
       count(*) FILTER (WHERE concepto='canje') AS canjes
FROM public.puntos_movimientos;
SELECT count(*) AS cuentas, count(*) FILTER (WHERE saldo < 0) AS saldos_negativos
FROM (SELECT c.telefono, coalesce(sum(m.puntos),0) AS saldo
      FROM public.puntos_cuentas c LEFT JOIN public.puntos_movimientos m USING(telefono)
      GROUP BY c.telefono) s;
SELECT count(*) AS canjes_sin_pedido
FROM public.puntos_movimientos m LEFT JOIN public.pedidos p ON p.id=m.pedido_id
WHERE m.concepto='canje' AND p.id IS NULL;
SELECT count(*) AS pedidos_sin_debito_coincidente
FROM public.pedidos p WHERE p."metodoPago"='puntos' AND p.id LIKE 'canje-%'
  AND NOT EXISTS (SELECT FROM public.puntos_movimientos m WHERE m.pedido_id=p.id
    AND m.telefono=p.telefono AND m.concepto='canje' AND m.puntos=-p.puntos_gastados);
SELECT fecha, count(*) AS pedidos, sum(total) AS importe
FROM public.pedidos WHERE NOT coalesce(es_prueba,false) AND estado <> 'cancelado'
GROUP BY fecha ORDER BY fecha DESC LIMIT 14;
COMMIT;
