-- 10 · Dirección de envío simplificada y puerta de aprobación de tiendas
--
-- Este archivo es idempotente: se puede correr varias veces y sobre una base ya
-- sembrada. Cumple dos cosas:
--
-- 1) La libreta de direcciones deja de exigir la guía catastral completa. Una
--    cuenta solo necesita: quién recibe, teléfono, ciudad, país y los
--    comentarios para el repartidor. Las columnas antiguas siguen existiendo
--    (los pedidos viejos conservan su texto congelado) pero pasan a ser
--    opcionales para no romper el historial.
--
-- 2) Deja constancia del índice que usa el panel de administración para listar
--    las tiendas que esperan aprobación.

BEGIN;

-- ------------------------------------------------------------------ direcciones
-- Campos que ya no son obligatorios.
ALTER TABLE direcciones_envio ALTER COLUMN alias           DROP NOT NULL;
ALTER TABLE direcciones_envio ALTER COLUMN calle           DROP NOT NULL;
ALTER TABLE direcciones_envio ALTER COLUMN numero_exterior DROP NOT NULL;
ALTER TABLE direcciones_envio ALTER COLUMN colonia         DROP NOT NULL;
ALTER TABLE direcciones_envio ALTER COLUMN municipio       DROP NOT NULL;
ALTER TABLE direcciones_envio ALTER COLUMN estado          DROP NOT NULL;
ALTER TABLE direcciones_envio ALTER COLUMN codigo_postal   DROP NOT NULL;

-- CHECK que exigía código postal de cinco dígitos: se quita, el país y la
-- ciudad mandan ahora y hay clientes que escriben "CP 22100" o no lo ponen.
ALTER TABLE direcciones_envio DROP CONSTRAINT IF EXISTS ck_direcciones_cp;
ALTER TABLE direcciones_envio DROP CONSTRAINT IF EXISTS ck_direcciones_calle;
ALTER TABLE direcciones_envio DROP CONSTRAINT IF EXISTS ck_direcciones_alias;
ALTER TABLE direcciones_envio DROP CONSTRAINT IF EXISTS ck_direcciones_municipio;
ALTER TABLE direcciones_envio DROP CONSTRAINT IF EXISTS ck_direcciones_colonia;

-- Defaults para que un INSERT corto quede consistente con los viejos.
ALTER TABLE direcciones_envio ALTER COLUMN alias           SET DEFAULT 'Envío';
ALTER TABLE direcciones_envio ALTER COLUMN pais            SET DEFAULT 'El Salvador';
ALTER TABLE direcciones_envio ALTER COLUMN instrucciones   TYPE VARCHAR(280);

-- El destinatario y el teléfono siguen validándose en la aplicación; el país
-- tiene mínimo para que el destino impreso en la factura sea legible.
ALTER TABLE direcciones_envio DROP CONSTRAINT IF EXISTS ck_direcciones_destinatario;
ALTER TABLE direcciones_envio ADD CONSTRAINT ck_direcciones_destinatario
  CHECK (char_length(trim(destinatario)) >= 3);
ALTER TABLE direcciones_envio DROP CONSTRAINT IF EXISTS ck_direcciones_ciudad;
ALTER TABLE direcciones_envio ADD CONSTRAINT ck_direcciones_ciudad
  CHECK (char_length(trim(ciudad)) >= 2);
ALTER TABLE direcciones_envio DROP CONSTRAINT IF EXISTS ck_direcciones_pais;
ALTER TABLE direcciones_envio ADD CONSTRAINT ck_direcciones_pais
  CHECK (char_length(trim(pais)) >= 2);
ALTER TABLE direcciones_envio DROP CONSTRAINT IF EXISTS ck_direcciones_telefono;
ALTER TABLE direcciones_envio ADD CONSTRAINT ck_direcciones_telefono
  CHECK (telefono ~ '^[0-9 +()-]{7,30}$');

-- Nombre legible de la dirección cuando no se usa alias.
UPDATE direcciones_envio SET alias = 'Envío' WHERE alias IS NULL OR trim(alias) = '';
ALTER TABLE direcciones_envio ALTER COLUMN alias SET NOT NULL;

-- ------------------------------------------------------------------- aprobación
-- El panel de administración consulta "vendedores pendientes" muchas veces por
-- sesión; este índice mantiene barata esa lectura.
CREATE INDEX IF NOT EXISTS idx_usuarios_estado_rol
  ON usuarios (estado, rol_id);

COMMIT;

-- Comentario final: los productos de una tienda pendiente se ocultan del
-- catálogo público y del checkout en la capa de datos (src/datos/productos.js y
-- src/rutas/compras.js). No hace falta cambiar nada más aquí.
