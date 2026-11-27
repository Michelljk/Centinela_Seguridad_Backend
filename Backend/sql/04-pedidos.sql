INSERT INTO pedidos (id, folio, comprador_id, estado, subtotal, envio, descuento, total, direccion, nota, creado_en) VALUES
  (1, 'TM-2026-00833', 5, 'completado', 1799.00, 0.00, 0.00, 1799.00, 'Calle Roble 121, Coyoacán', NULL, '2026-11-01 10:12:00'),
  (2, 'TM-2026-00834', 8, 'completado', 8299.00, 0.00, 500.00, 7799.00, 'Avenida Jerusalén 890, San Salvador', 'Enviar a recepción del edificio.', '2026-11-02 15:40:00'),
  (3, 'TM-2026-00835', 12, 'completado', 24999.00, 0.00, 0.00, 24999.00, 'Eje Central 45, Del Valle', 'Incluir factura con RFC.', '2026-11-03 09:05:00'),
  (4, 'TM-2026-00836', 11, 'en_camino', 3798.00, 0.00, 200.00, 3598.00, 'Insurgentes Sur 1602, Creditora', NULL, '2026-11-04 18:22:00'),
  (5, 'TM-2026-00837', 10, 'en_camino', 6999.00, 149.00, 0.00, 7148.00, 'Calzada de la Viga 330, Iztapalapa', NULL, '2026-11-05 11:48:00'),
  (6, 'TM-2026-00838', 9, 'completado', 2399.00, 0.00, 0.00, 2399.00, 'Reforma 100, Benito Juárez', NULL, '2026-11-06 08:30:00'),
  (7, 'TM-2026-00839', 8, 'pendiente', 1899.00, 149.00, 0.00, 2048.00, 'Avenida Jerusalén 890, San Salvador', 'Pago contra entrega.', '2026-11-07 20:15:00'),
  (8, 'TM-2026-00840', 7, 'completado', 4798.00, 0.00, 0.00, 4798.00, 'Bosque 45, Naucalpan', 'Dejar con el conserje.', '2026-11-08 12:03:00'),
  (9, 'TM-2026-00841', 6, 'en_camino', 24999.00, 0.00, 0.00, 24999.00, 'Cerrada del Bosque 12, Tlalnepantla', NULL, '2026-11-08 17:26:00'),
  (10, 'TM-2026-00842', 5, 'completado', 6999.00, 0.00, 0.00, 6999.00, 'Calle Roble 121, Coyoacán', NULL, '2026-11-09 09:58:00'),
  (11, 'TM-2026-00832', 14, 'cancelado', 15499.00, 0.00, 0.00, 15499.00, 'Av. Universidad 200, Coyoacán', 'Cliente solicitó cancelación.', '2026-10-29 14:10:00');

INSERT INTO pedido_items (pedido_id, producto_id, nombre_producto, precio_unitario, cantidad, importe) VALUES
  (1, 8, 'Audífonos HyperX Cloud III', 1799.00, 1, 1799.00),
  (2, 4, 'LG UltraGear 27”', 8299.00, 1, 8299.00),
  (3, 1, 'MacBook Air M3', 24999.00, 1, 24999.00),
  (4, 6, 'Logitech MX Master 3S', 1899.00, 2, 3798.00),
  (5, 2, 'Sony WH-1000XM5', 6999.00, 1, 6999.00),
  (6, 3, 'Keychron K2 Pro', 2399.00, 1, 2399.00),
  (7, 6, 'Logitech MX Master 3S', 1899.00, 1, 1899.00),
  (8, 3, 'Keychron K2 Pro', 2399.00, 2, 4798.00),
  (9, 1, 'MacBook Air M3', 24999.00, 1, 24999.00),
  (10, 2, 'Sony WH-1000XM5', 6999.00, 1, 6999.00),
  (11, 7, 'Samsung Galaxy Tab S9', 15499.00, 1, 15499.00);
