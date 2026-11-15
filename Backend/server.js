import { crearApp } from './src/app.js';
import { config } from './src/config.js';
import { cerrarPool } from './src/datos/conexion.js';
import { purgarVencidas } from './src/datos/sesiones.js';

const app = crearApp();

const servidor = app.listen(config.puerto, () => {
  console.log(`TechMarket API escuchando en http://localhost:${config.puerto} (${config.entorno})`);
});

const temporizador = setInterval(() => {
  purgarVencidas().catch((error) => console.error('[sesiones]', error.message));
}, 6 * 60 * 60 * 1000);

const apagar = (señal) => {
  console.log(`\nRecibida ${señal}, cerrando la API...`);
  clearInterval(temporizador);
  servidor.close(async () => {
    await cerrarPool();
    process.exit(0);
  });
};

process.on('SIGINT', () => apagar('SIGINT'));
process.on('SIGTERM', () => apagar('SIGTERM'));
