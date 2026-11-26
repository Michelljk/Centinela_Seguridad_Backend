import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Crea un .env de desarrollo a partir de .env.example con un SECRETA_TOKEN nuevo.
// No sustituye un .env existente salvo que se pida --forzar.
const raiz = dirname(dirname(fileURLToPath(import.meta.url)));
const ejemplo = join(raiz, '.env.example');
const destino = join(raiz, '.env');
const forzar = process.argv.includes('--forzar');

if (existsSync(destino) && !forzar) {
  console.log('Ya existe .env: no se modifica. Si quieres regenerarlo: npm run env:nuevo -- --forzar');
  process.exit(0);
}

const secreto = randomBytes(48).toString('hex');
let texto = readFileSync(ejemplo, 'utf8').replace(
  /^SECRETA_TOKEN=.*$/m,
  `SECRETA_TOKEN=${secreto}`,
);
if (!/^DB_CLAVE=(?!cambia-esta-clave)/m.test(texto)) {
  // En local se puede dejar el marcador, pero hay que poner la misma clave en sql/00.
  texto = texto.replace(/^DB_CLAVE=.*$/m, 'DB_CLAVE=local-dev-Clave2026');
}
writeFileSync(destino, texto);

console.log('Creado .env con un SECRETA_TOKEN aleatorio.');
console.log('Antes de seguir, revisa en .env:');
console.log('  DB_HOST / DB_PUERTO  (5432 para PostgreSQL local, 5433 con Docker Compose)');
console.log('  DB_NOMBRE y DB_USUARIO (deben coincidir con el rol que creaste)');
console.log('  DB_CLAVE (la misma que usaste en sql/00-usuario.sql)');
console.log('  DB_USUARIO_ADMIN y DB_CLAVE_ADMIN (solo los necesita npm run db:crear)');
