INSERT INTO categorias (id, nombre, icono) VALUES
  (1, 'Laptops', 'laptop'),
  (2, 'Audio', 'audio'),
  (3, 'Periféricos', 'peripherals'),
  (4, 'Monitores', 'monitor'),
  (5, 'Componentes', 'components');

INSERT INTO productos (id, nombre, descripcion, precio, stock, imagen, categoria_id, vendedor_id, estado, creado_en) VALUES
  (1, 'MacBook Air M3', 'Laptop ultradelgada con chip M3, 16 GB de memoria unificada y 512 GB de almacenamiento.', 24999.00, 12, NULL, 1, 2, 'publicado', '2026-06-01 10:00:00'),
  (2, 'Sony WH-1000XM5', 'Audífonos con cancelación de ruido activa y 30 horas de batería.', 6999.00, 8, NULL, 2, 2, 'publicado', '2026-06-05 12:30:00'),
  (3, 'Keychron K2 Pro', 'Teclado mecánico compacto con switches hot-swap y conexión multidispositivo.', 2399.00, 24, NULL, 3, 2, 'publicado', '2026-06-11 09:15:00'),
  (4, 'LG UltraGear 27”', 'Monitor 27 pulgadas QHD 165 Hz con 1 ms de respuesta.', 8299.00, 5, NULL, 4, 3, 'publicado', '2026-07-02 16:40:00'),
  (5, 'GeForce RTX 4070 Super', 'Tarjeta gráfica de 12 GB para juegos en 1440p y creación de contenido.', 13999.00, 4, NULL, 5, 4, 'pausado', '2026-07-20 11:05:00'),
  (6, 'Logitech MX Master 3S', 'Ratón ergonómico silencioso con carga rápida y scroll MagSpeed.', 1899.00, 16, NULL, 3, 2, 'publicado', '2026-08-01 08:50:00'),
  (7, 'Samsung Galaxy Tab S9', 'Tableta de 11 pulgadas con S Pen incluido y pantalla AMOLED.', 15499.00, 7, NULL, 1, 3, 'publicado', '2026-08-14 13:20:00'),
  (8, 'Audífonos HyperX Cloud III', 'Headset gaming con drivers de 53 mm y micretáfono desmontable.', 1799.00, 0, NULL, 2, 2, 'agotado', '2026-09-02 10:35:00');
