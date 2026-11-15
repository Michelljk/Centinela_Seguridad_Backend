import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { generarHash } from '../src/seguridad/clave.js';

const raiz = dirname(dirname(fileURLToPath(import.meta.url)));
const plantilla = readFileSync(join(raiz, 'sql/02-usuarios.plantilla.sql'), 'utf8');

const claves = {
  __CLAVE_ADMIN__: generarHash(process.env.CLAVE_ADMIN || 'Admin.2026'),
  __CLAVE_VENDEDOR__: generarHash(process.env.CLAVE_VENDEDOR || 'Vendedor.2026'),
  __CLAVE_CLIENTE__: generarHash(process.env.CLAVE_CLIENTE || 'Cliente.2026'),
};

const salida = Object.entries(claves).reduce(
  (texto, [marca, hash]) => texto.replaceAll(marca, hash),
  plantilla,
);

writeFileSync(join(raiz, 'sql/02-usuarios.sql'), salida);
console.log('sql/02-usuarios.sql generado con hashes scrypt para las cuentas de prueba.');
