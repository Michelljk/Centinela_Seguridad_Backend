-- Rol y base de datos de aplicación (PostgreSQL)
-- Ejecutar como superusuario: sudo -u postgres psql -f sql/00-usuario.sql
-- Con Docker no hace falta: la imagen oficial crea el rol y la base desde el .env

DO $script$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'techmarket') THEN
    CREATE ROLE techmarket LOGIN PASSWORD 'techmarket2026';
  END IF;
END;
$script$;

SELECT 'CREATE DATABASE techmarket OWNER techmarket'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'techmarket')\gexec

\c techmarket

GRANT ALL ON SCHEMA public TO techmarket;
ALTER SCHEMA public OWNER TO techmarket;
