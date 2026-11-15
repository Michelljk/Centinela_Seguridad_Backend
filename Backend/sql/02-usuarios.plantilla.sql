INSERT INTO usuarios (id, nombre, correo, clave, rol_id, estado, telefono, ubicacion, creado_en, ultimo_acceso)
VALUES
  (1, 'Laura Méndez', 'admin@techmarket.mx', '__CLAVE_ADMIN__', 1, 'activo', '55 5555 0100', 'Ciudad de México', '2026-01-10 09:00:00', '2026-11-14 08:40:00'),
  (2, 'Nexo Digital', 'ventas@nexodigital.mx', '__CLAVE_VENDEDOR__', 2, 'activo', '55 5555 0182', 'Ciudad de México', '2026-02-02 11:20:00', '2026-11-13 20:10:00'),
  (3, 'Pixel Store', 'hola@pixelstore.mx', '__CLAVE_VENDEDOR__', 2, 'activo', '81 1234 5566', 'Monterrey', '2026-02-18 16:05:00', '2026-11-12 18:22:00'),
  (4, 'PC Forge', 'contacto@pcforge.mx', '__CLAVE_VENDEDOR__', 2, 'pendiente', '33 2222 8899', 'Guadalajara', '2026-03-04 10:45:00', NULL),
  (5, 'Alex García', 'alex.garcia@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '55 1111 2222', 'Ciudad de México', '2026-05-11 13:00:00', '2026-11-14 07:55:00'),
  (6, 'Camila Torres', 'camila.torres@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '55 2222 3333', 'Tlalnepantla', '2026-05-20 09:30:00', '2026-11-13 19:05:00'),
  (7, 'Diego Reyes', 'diego.reyes@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '55 3333 4444', 'Naucalpan', '2026-06-01 15:10:00', '2026-11-12 10:20:00'),
  (8, 'Lucía Morales', 'lucia.morales@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '55 4444 5555', 'Coyoacán', '2026-06-14 12:25:00', '2026-11-11 21:40:00'),
  (9, 'Sofía Núñez', 'sofia.nunez@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '55 5555 6666', 'Benito Juárez', '2026-07-02 08:50:00', '2026-11-10 17:05:00'),
  (10, 'Andrés Gil', 'andres.gil@correo.com', '__CLAVE_CLIENTE__', 3, 'suspendido', '55 6666 7777', 'Iztapalapa', '2026-07-19 18:35:00', '2026-10-28 12:00:00'),
  (11, 'Paulina Ruiz', 'paulina.ruiz@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '55 7777 8888', 'Polanco', '2026-08-05 10:15:00', '2026-11-09 16:45:00'),
  (12, 'Jorge Medina', 'jorge.medina@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '55 8888 9999', 'Del Valle', '2026-08-22 14:00:00', '2026-11-08 09:30:00'),
  (13, 'María López', 'maria.lopez@correo.com', '__CLAVE_VENDEDOR__', 2, 'pendiente', '55 9999 0000', 'Santa Fe', '2026-09-03 11:45:00', '2026-11-07 13:20:00'),
  (14, 'Carlos Ruiz', 'carlos.ruiz@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '55 1010 2020', 'Roma Norte', '2026-09-15 09:20:00', '2026-11-06 18:10:00'),
  (15, 'Ana Pérez', 'ana.perez@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '55 3030 4040', 'Condesa', '2026-10-01 16:30:00', '2026-11-05 11:00:00'),
  (16, 'Luis Gómez', 'luis.gomez@correo.com', '__CLAVE_CLIENTE__', 3, 'activo', '55 5050 6060', 'Narvarte', '2026-10-12 10:05:00', '2026-11-04 15:25:00'),
  (17, 'Elena Díaz', 'elena.diaz@correo.com', '__CLAVE_CLIENTE__', 3, 'pendiente', '55 7070 8080', 'Coyoacán', '2026-10-25 13:40:00', NULL);

INSERT INTO perfiles_vendedor (usuario_id, tienda, descripcion) VALUES
  (2, 'Nexo Digital', 'Tienda especializada en tecnología y accesorios para crear, jugar y trabajar.'),
  (3, 'Pixel Store', 'Monitores y periféricos para creadores de contenido.'),
  (4, 'PC Forge', 'Componentes y equipos ensamblados a la medida.'),
  (13, 'Audio Selecto', 'Audífonos y equipo de sonido de alta fidelidad.');
