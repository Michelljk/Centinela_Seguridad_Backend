import { crearApp } from './src/app.js';
import { config, validarConfiguracion } from './src/config.js';
import { cerrarPool } from './src/datos/conexion.js';
import { purgarVencidas } from './src/datos/sesiones.js';
import { purgar } from './src/datos/recuperacion.js';

// Antes de abrir el puerto se revisa la configuración: un despliegue en producción
// con secretos de ejemplo debe negarse a arrancar y no quedarse expuesto.
try {
  validarConfiguracion();
} catch (error) {
  console.error(`[arranque] ${error.message}`);
  process.exit(1);
}

const app = crearApp();

const servidor = app.listen(config.puerto, '127.0.0.1', () => {
  console.log(`TechMarket API escuchando en http://localhost:${config.puerto} (${config.entorno})`);
  if (config.produccion && !process.env.CONFIANZA_PROXY) {
    console.warn('[seguridad] NODE_ENV=produccion sin CONFIANZA_PROXY: req.ip será la del proxy, no la del cliente.');
  }
  if (!config.recuperacion.revelarEnDesarrollo) {
    console.warn('[correo] La recuperación de contraseña registra el enlace en el log; conecta un proveedor de correo antes de publicar.');
  }
});

// Purge periódico: sesiones caducadas y tokens de recuperación viejos.
const temporizador = setInterval(() => {
  purgarVencidas().catch((error) => console.error('[sesiones]', error.message));
  purgar().catch((error) => console.error('[recuperacion]', error.message));
}, 6 * 60 * 60 * 1000);

const apagar = (señal) => {
  console.log(`\nRecibida ${señal}, cerrando la API...`);
  clearInterval(temporizador);
  // Si alguien sigue conectado, el proceso no queda colgado indefinidamente.
  const limite = setTimeout(() => process.exit(1), 10000);
  servidor.close(async () => {
    clearTimeout(limite);
    await cerrarPool();
    process.exit(0);
  });
};

process.on('SIGINT', () => apagar('SIGINT'));
process.on('SIGTERM', () => apagar('SIGTERM'));
process.on('unhandledRejection', (razon) => console.error('[promesa] sin control:', razon?.message ?? razon));
process.on('uncaughtException', (error) => {
  console.error('[fatal] proceso no estable:', error);
  process.exit(1);
});
