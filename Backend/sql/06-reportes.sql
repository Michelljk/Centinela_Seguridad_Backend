INSERT INTO reportes (tipo, referencia, motivo, estado, autor_id, asignado_a, resolucion, creado_en, resuelto_en) VALUES
  ('producto', 1248, 'La imagen no coincide con la descripción del anuncio.', 'abierto', 2, NULL, NULL, '2026-11-12 09:20:00', NULL),
  ('usuario', 10, 'Actividad inusual en el inicio de sesión de la cuenta.', 'en_revision', 1, 1, NULL, '2026-11-11 17:05:00', NULL),
  ('producto', 1170, 'Producto duplicado en el catálogo del vendedor.', 'abierto', 13, NULL, NULL, '2026-11-09 12:40:00', NULL),
  ('pedido', 6, 'El comprador no recibió el artículo en la dirección indicada.', 'resuelto', 7, 1, 'Reembolso aprobado y pedido marcado como entregado.', '2026-11-08 08:10:00', '2026-11-10 15:30:00'),
  ('producto', 8, 'Stock agotado y la publicación sigue disponible.', 'abierto', 5, NULL, NULL, '2026-11-07 19:55:00', NULL),
  ('pedido', 7, 'El pago en tienda no se reflejó en el pedido.', 'rechazado', 8, 1, 'El pago sigue pendiente en el proveedor; se contactó al cliente.', '2026-11-05 10:25:00', '2026-11-06 14:00:00');
