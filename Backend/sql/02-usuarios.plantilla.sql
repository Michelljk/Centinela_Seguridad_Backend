INSERT INTO usuarios (id, nombre, correo, clave, rol_id, estado, telefono, ubicacion, creado_en, ultimo_acceso)
VALUES
  (1, 'Laura Méndez', 'admin@correo.com', '__CLAVE_ADMIN__', 1, 'activo', '503 7000 0100', 'San Salvador', '2026-01-10 09:00:00', '2026-11-14 08:40:00'),
  (2, 'Nexo Digital', 'vendedor@correo.com', '__CLAVE_VENDEDOR__', 2, 'activo', '503 7000 0182', 'San Salvador', '2026-02-02 11:20:00', '2026-11-13 20:10:00'),
  (3, 'Pixel Store', 'pixelstore@correo.com', '__CLAVE_VENDEDOR__', 2, 'activo', '503 7000 0203', 'Santa Tecla', '2026-02-18 16:05:00', '2026-11-12 18:22:00'),
  (4, 'PC Forge', 'pcforge@correo.com', '__CLAVE_VENDEDOR__', 2, 'pendiente', '503 7000 0304', 'Antiguo Cuscatlán', '2026-03-04 10:45:00', NULL),
  (5, 'Alex García', 'alex.garcia@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '503 7000 0405', 'San Salvador', '2026-05-11 13:00:00', '2026-11-14 07:55:00'),
  (6, 'Camila Torres', 'camila.torres@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '503 7000 0506', 'Santa Ana', '2026-05-20 09:30:00', '2026-11-13 19:05:00'),
  (7, 'Diego Reyes', 'diego.reyes@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '503 7000 0607', 'San Miguel', '2026-06-01 15:10:00', '2026-11-12 10:20:00'),
  (8, 'Lucía Morales', 'lucia.morales@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '503 7000 0708', 'Mejicanos', '2026-06-14 12:25:00', '2026-11-11 21:40:00'),
  (9, 'Sofía Núñez', 'sofia.nunez@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '503 7000 0809', 'Soyapango', '2026-07-02 08:50:00', '2026-11-10 17:05:00'),
  (10, 'Andrés Gil', 'andres.gil@correo.com', '__CLAVE_CLIENTE__', 3, 'suspendido', '503 7000 0910', 'San Miguel', '2026-07-19 18:35:00', '2026-10-28 12:00:00'),
  (11, 'Paulina Ruiz', 'paulina.ruiz@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '503 7000 1011', 'Santa Tecla', '2026-08-05 10:15:00', '2026-11-09 16:45:00'),
  (12, 'Jorge Medina', 'jorge.medina@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '503 7000 1112', 'San Salvador', '2026-08-22 14:00:00', '2026-11-08 09:30:00'),
  (13, 'María López', 'maria.lopez@correo.com', '__CLAVE_VENDEDOR__', 2, 'pendiente', '503 7000 1213', 'San Salvador', '2026-09-03 11:45:00', '2026-11-07 13:20:00'),
  (14, 'Carlos Ruiz', 'carlos.ruiz@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '503 7000 1314', 'Santa Ana', '2026-09-15 09:20:00', '2026-11-06 18:10:00'),
  (15, 'Ana Pérez', 'ana.perez@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '503 7000 1415', 'La Libertad', '2026-10-01 16:30:00', '2026-11-05 11:00:00'),
  (16, 'Luis Gómez', 'luis.gomez@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '503 7000 1516', 'San Salvador', '2026-10-12 10:05:00', '2026-11-04 15:25:00'),
  (17, 'Elena Díaz', 'elena.diaz@correo.com', '__CLAVE_CLIENTE__', 3, 'pendiente', '503 7000 1617', 'Mejicanos', '2026-10-25 13:40:00', NULL);

INSERT INTO perfiles_vendedor (usuario_id, tienda, descripcion) VALUES
  (2, 'Nexo Digital', 'Tienda especializada en tecnología y accesorios para crear, jugar y trabajar.'),
  (3, 'Pixel Store', 'Monitores y periféricos para creadores de contenido.'),
  (4, 'PC Forge', 'Componentes y equipos ensamblados a la medida.'),
  (13, 'Audio Selecto', 'Audífonos y equipo de sonido de alta fidelidad.');
