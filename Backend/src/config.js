import 'dotenv/config';

const entero = (valor, porDefecto) => {
  const numero = Number.parseInt(valor, 10);
  return Number.isFinite(numero) ? numero : porDefecto;
};

const lista = (valor, porDefecto) => {
  const elementos = String(valor ?? '')
    .split(',')
    .map((parte) => parte.trim().toLowerCase())
    .filter(Boolean);
  return elementos.length ? elementos : porDefecto;
};

const PRODUCCION = /^(producci[oó]n|production|prod)$/i.test(process.env.NODE_ENV ?? 'desarrollo');
const SECRETAS_INSECURAS = ['secreto-solo-desarrollo', 'secreto-de-clave', 'cambiar-esta-secreta', ''];
const CLAVES_INSECURAS = ['techmarket2026', 'postgres', 'cambiar-esta-clave', ''];
const LIMITE_IMAGENES_BYTES = 5 * 1024 * 1024;
const limiteImagenesConfigurado = entero(process.env.ARCHIVO_MAXIMO_BYTES, LIMITE_IMAGENES_BYTES);

export const config = {
  entorno: process.env.NODE_ENV || 'desarrollo',
  produccion: PRODUCCION,
  puerto: entero(process.env.PUERTO, 4100),
  // Detrás de un proxy inverso se define CONFIANZA_PROXY con el número de saltos o 'true'.
  confianzaProxy: process.env.CONFIANZA_PROXY === undefined ? 'loopback' : process.env.CONFIANZA_PROXY,
  baseDatos: {
    host: process.env.DB_HOST || '127.0.0.1',
    puerto: entero(process.env.DB_PUERTO, 5432),
    usuario: process.env.DB_USUARIO || 'techmarket2',
    clave: process.env.DB_CLAVE || 'techmarket2026',
    nombre: process.env.DB_NOMBRE || 'techmarket2',
    usuarioAdministrador: process.env.DB_USUARIO_ADMIN || 'postgres',
    claveAdministrador: process.env.DB_CLAVE_ADMIN || '',
    // ssl=verify-full debe usarse en proveedores administrados; en local basta con 'disable'.
    ssl: (process.env.DB_SSL || 'disable').toLowerCase() === 'disable' ? false : { rejectUnauthorized: true },
  },
  tokens: {
    secreta: process.env.SECRETA_TOKEN || 'secreto-solo-desarrollo',
    caducidadHoras: entero(process.env.CADUCIDAD_SESION_HOURS, 12),
    maximasPorUsuario: entero(process.env.SESIONES_MAXIMAS, 5),
  },
  login: {
    intentosMaximos: entero(process.env.INTENTOS_MAXIMOS, 2),
    bloqueoMinutos: entero(process.env.BLOQUEO_MINUTOS, 30),
  },
  recuperacion: {
    expiraMinutos: entero(process.env.RECUPERACION_MINUTOS, 15),
    revelarEnDesarrollo: !PRODUCCION && /^(1|true|si|yes)$/i.test(process.env.MOSTRAR_ENLACE_RECUPERACION ?? '1'),
  },
  // Origen(es) permitidos para CORS. Varios valores separados por coma.
  origenesFrontend: lista(process.env.ORIGEN_FRONTEND, ['http://localhost:3000', 'http://127.0.0.1:3000']),
  archivos: {
    directorio: process.env.DIRECTORIO_ARCHIVOS || 'uploads',
    // Máximo absoluto de 5 MB para la imagen, incluso si .env contiene un valor mayor.
    maximoBytes: Math.min(Math.max(1, limiteImagenesConfigurado), LIMITE_IMAGENES_BYTES),
    maximoPorUsuario: entero(process.env.ARCHIVOS_MAXIMOS_POR_USUARIO, 50),
    rutaPublica: '/uploads',
    // Una imagen de 5 MB ocupa aproximadamente 6.7 MB al viajar en base64.
    cuerpoMaximo: process.env.ARCHIVO_CUERPO_MAXIMO || '8mb',
  },
  limites: {
    global: { maximo: entero(process.env.LIMITE_GLOBAL, 600), ventanaSegundos: 60 },
    escritura: { maximo: entero(process.env.LIMITE_ESCRITURA, 60), ventanaSegundos: 60 },
    autenticacion: { maximo: entero(process.env.LIMITE_AUTENTICACION, 12), ventanaSegundos: 60 },
    recuperacion: { maximo: entero(process.env.LIMITE_RECUPERACION, 5), ventanaSegundos: 300 },
    archivos: { maximo: entero(process.env.LIMITE_ARCHIVOS, 20), ventanaSegundos: 60 },
  },
  cuerpoMaximo: process.env.CUERPO_MAXIMO || '100kb',
  bitacora: !/^(0|false|no)$/i.test(process.env.BITACORA ?? '1'),
};

// Falla al arrancar si en producción se dejó un secreto de ejemplo: es mejor un
// despliegue roto que una API firmando sesiones con una clave conocida.
export const problemasConfiguracion = () => {
  const problemas = [];
  if (SECRETAS_INSECURAS.includes(config.tokens.secreta) || config.tokens.secreta.length < 32) {
    problemas.push('SECRETA_TOKEN debe ser un valor único de al menos 32 caracteres (nada de ejemplos).');
  }
  if (CLAVES_INSECURAS.includes(config.baseDatos.clave)) {
    problemas.push('DB_CLAVE está usando un valor de ejemplo; define una contraseña real.');
  }
  if (!config.origenesFrontend.every((origen) => /^https?:\/\//.test(origen))) {
    problemas.push('ORIGEN_FRONTEND debe listar URLs completas (https://tudominio.local).');
  }
  if (config.produccion && config.origenesFrontend.includes('*')) {
    problemas.push('En producción no se permite ORIGEN_FRONTEND=* .');
  }
  return problemas;
};

export const validarConfiguracion = () => {
  const problemas = problemasConfiguracion();
  if (config.produccion && problemas.length) {
    throw new Error(`Configuración insegura:\n- ${problemas.join('\n- ')}`);
  }
  if (problemas.length) {
    console.warn(`[seguridad] Configuración de desarrollo con avisos:\n- ${problemas.join('\n- ')}`);
  }
};

export const opcionesConexion = (extras = {}) => ({
  host: config.baseDatos.host,
  port: config.baseDatos.puerto,
  user: config.baseDatos.usuario,
  password: config.baseDatos.clave,
  database: config.baseDatos.nombre,
  ssl: config.baseDatos.ssl,
  application_name: 'techmarket-api',
  ...extras,
});

export const roles = {
  comprador: 'comprador',
  vendedor: 'vendedor',
  administrador: 'administrador',
};

export const estadosUsuario = ['activo', 'pendiente', 'suspendido'];
export const estadosPedido = ['pendiente', 'en_camino', 'completado', 'cancelado'];
export const estadosReporte = ['abierto', 'en_revision', 'resuelto', 'rechazado'];
export const tiposReporte = ['producto', 'usuario', 'pedido'];
