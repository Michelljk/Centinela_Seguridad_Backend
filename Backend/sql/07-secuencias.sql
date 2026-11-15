-- Alinea las secuencias tras insertar identificadores explícitos en el sembrado.
-- Aplicar siempre después de sql/02 … sql/06.

SELECT setval(pg_get_serial_sequence('roles', 'id'), (SELECT MAX(id) FROM roles));
SELECT setval(pg_get_serial_sequence('usuarios', 'id'), (SELECT MAX(id) FROM usuarios));
SELECT setval(pg_get_serial_sequence('sesiones', 'id'), (SELECT MAX(id) FROM sesiones));
SELECT setval(pg_get_serial_sequence('categorias', 'id'), (SELECT MAX(id) FROM categorias));
SELECT setval(pg_get_serial_sequence('productos', 'id'), (SELECT MAX(id) FROM productos));
SELECT setval(pg_get_serial_sequence('pedidos', 'id'), (SELECT MAX(id) FROM pedidos));
SELECT setval(pg_get_serial_sequence('pedido_items', 'id'), (SELECT MAX(id) FROM pedido_items));
SELECT setval(pg_get_serial_sequence('resenas', 'id'), (SELECT MAX(id) FROM resenas));
SELECT setval(pg_get_serial_sequence('reportes', 'id'), (SELECT MAX(id) FROM reportes));
