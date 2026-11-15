import 'dotenv/config';

const entero = (valor, porDefecto) => {
  const numero = Number.parseInt(valor, 10);
  return Number.isFinite(numero) ? numero : porDefecto;
};

export const config = {
  entorno: process.env.NODE_ENV || 'desarrollo',
  puerto: entero(process.env.PUERTO, 4000),
  baseDatos: {
    host: process.env.DB_HOST || '127.0.0.1',
    puerto: entero(process.env.DB_PUERTO, 5432),
    usuario: process.env.DB_USUARIO || 'techmarket',
    clave: process.env.DB_CLAVE || 'techmarket2026',
    nombre: process.env.DB_NOMBRE || 'techmarket',
    usuarioAdministrador: process.env.DB_USUARIO_ADMIN || 'postgres',
    claveAdministrador: process.env.DB_CLAVE_ADMIN || '',
  },
  tokens: {
    secreta: process.env.SECRETA_TOKEN || 'secreto-solo-desarrollo',
    caducidadHoras: entero(process.env.CADUCIDAD_SESION_HOURS, 12),
  },
  login: {
    intentosMaximos: entero(process.env.INTENTOS_MAXIMOS, 2),
    bloqueoMinutos: entero(process.env.BLOQUEO_MINUTOS, 15),
  },
  origenFrontend: process.env.ORIGEN_FRONTEND || 'http://localhost:3000',
};

export const opcionesConexion = (extras = {}) => ({
  host: config.baseDatos.host,
  port: config.baseDatos.puerto,
  user: config.baseDatos.usuario,
  password: config.baseDatos.clave,
  database: config.baseDatos.nombre,
  ...extras,
});

export const roles = {
  comprador: 'comprador',
  vendedor: 'vendedor',
  administrador: 'administrador',
};

export const estadosUsuario = ['activo', 'pendiente', 'suspendido'];
