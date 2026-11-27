import pg from 'pg';
import { config } from '../config.js';
const { Client } = pg;
const { nombre, usuario, clave, host, puerto, usuarioAdministrador, claveAdministrador } = config.baseDatos;
const ident = (s) => {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(s)) throw new Error('Identificador PostgreSQL inválido.');
  return `"${s}"`;
};
const literal = (s) => `'${String(s).replaceAll("'", "''")}'`;
const opcionesAdmin = { host, port: puerto, user: usuarioAdministrador, password: claveAdministrador };
const db = new Client({ ...opcionesAdmin, database: 'postgres' });
try {
  await db.connect();
  const role = await db.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [usuario]);
  if (!role.rowCount) await db.query(`CREATE ROLE ${ident(usuario)} LOGIN PASSWORD ${literal(clave)}`);
  else await db.query(`ALTER ROLE ${ident(usuario)} WITH LOGIN PASSWORD ${literal(clave)}`);
  const existe = await db.query('SELECT 1 FROM pg_database WHERE datname=$1', [nombre]);
  if (!existe.rowCount) {
    await db.query(`CREATE DATABASE ${ident(nombre)} OWNER ${ident(usuario)} ENCODING 'UTF8' TEMPLATE template0`);
  } else {
    await db.query(`ALTER DATABASE ${ident(nombre)} OWNER TO ${ident(usuario)}`);
  }
  await db.end();
  const destino = new Client({ ...opcionesAdmin, database: nombre });
  await destino.connect();
  await destino.query(`ALTER SCHEMA public OWNER TO ${ident(usuario)}`);
  await destino.query(`GRANT ALL ON SCHEMA public TO ${ident(usuario)}`);
  await destino.end();
  console.log(`Rol y base de datos "${nombre}" disponibles para la aplicación.`);
} catch (e) {
  console.error('No se pudo crear rol/base PostgreSQL:', e.message);
  console.error('Revisa DB_USUARIO_ADMIN, DB_CLAVE_ADMIN y que PostgreSQL esté iniciado.');
  process.exitCode = 1;
} finally { await db.end().catch(() => {}); }
