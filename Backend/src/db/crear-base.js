import pg from 'pg';
import { config } from '../config.js';

const { Client } = pg;

const nombre = config.baseDatos.nombre;
const dueño = config.baseDatos.usuario;

if (!/^[a-z_][a-z0-9_]{0,62}$/.test(nombre) || !/^[a-z_][a-z0-9_]{0,62}$/.test(dueño)) {
  console.error('Los nombres de base de datos y usuario deben usar letras minúsculas, números o guion bajo.');
  process.exit(1);
}

const conexion = new Client({
  host: config.baseDatos.host,
  port: config.baseDatos.puerto,
  user: config.baseDatos.usuarioAdministrador,
  password: config.baseDatos.claveAdministrador,
  database: 'postgres',
});

await conexion.connect();

const existente = await conexion.query('SELECT 1 FROM pg_database WHERE datname = $1', [nombre]);

if (existente.rowCount === 0) {
  await conexion.query(`CREATE DATABASE "${nombre}" OWNER "${dueño}" ENCODING 'UTF8' TEMPLATE template0`);
}

await conexion.end();
console.log(`Base de datos "${nombre}" lista.`);
