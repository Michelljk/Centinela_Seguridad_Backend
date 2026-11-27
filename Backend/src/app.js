import express from 'express';
import cors from 'cors';
import { resolve } from 'node:path';
import { config } from './config.js';
import authRoutes from './rutas/auth.js';
import usuariosRoutes from './rutas/usuarios.js';
import saludRoutes from './rutas/salud.js';
import rolesRoutes from './rutas/roles.js';
import comprasRoutes from './rutas/compras.js';
import productosRoutes from './rutas/productos.js';
import reportesRoutes from './rutas/reportes.js';
import resenasRoutes from './rutas/resenas.js';
import perfilRoutes from './rutas/perfil.js';
import panelRoutes from './rutas/panel.js';
import archivosRoutes from './rutas/archivos.js';
import { manejarErrores, rutaNoEncontrada } from './intermediarios/manejar-error.js';
import { sanitizarEntrada } from './seguridad/entrada.js';
import { limitar } from './seguridad/limite.js';
import { bitacora } from './intermediarios/bitacora.js';

const esHTTPS = (origen) => String(origen ?? '').startsWith('https://');

// Cabeceras de respuesta. La API solo devuelve JSON, así que la CSP más estricta
// posible es válida: cualquier navegador que intente interpretar un cuerpo como
// documento HTML se queda sin guiones de script.
const encabezadosSeguros = (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=(), payment=(), usb=()');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Vary', 'Origin');
  if (config.produccion) {
    // 6 meses de HSTS una vez que el dominio se sirve por TLS.
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  res.removeHeader('X-Powered-By');
  next();
};

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const HEADERS = ['Accept', 'Authorization', 'Content-Type'];

// CORS con lista blanca. Un origen desconocido no recibe cabeceras CORS y el
// navegador bloquea la lectura de la respuesta.
const corsConfig = {
  origin: (origen, criterio) => {
    if (!origen) return criterio(null, false); // peticiones sin Origin: curl, servicios, prefetch
    if (config.origenesFrontend.includes('*')) return criterio(null, true);
    if (config.origenesFrontend.includes(origen.toLowerCase())) return criterio(null, true);
    return criterio(null, false);
  },
  methods: METHODS,
  allowedHeaders: HEADERS,
  maxAge: 600,
};

const INDEX = {
  aplicacion: 'TechMarket API',
  version: '1.1.0',
  endpoints: {
    health: 'GET /api/health',
    register: 'POST /api/auth/register',
    login: 'POST /api/auth/login',
    logout: 'POST /api/auth/logout',
    recovery: 'POST /api/auth/forgot-password · POST /api/auth/reset-password',
    profile: 'GET|PUT /api/auth/me',
    users: 'GET|POST /api/users · GET|PUT|DELETE /api/users/:id · PATCH /api/users/:id/status · POST /api/users/:id/unlock',
    roles: 'GET /api/roles',
    products: 'GET /api/products · GET /api/products/categories · GET /api/products/manage · GET|PUT|DELETE /api/products/:id · POST /api/products · PATCH /api/products/:id/stock · PATCH /api/products/:id/status',
    reviews: 'GET /api/products/:id/reviews · POST /api/products/:id/reviews · PUT|DELETE /api/reviews/:id',
    orders: 'POST|GET /api/orders · GET /api/orders/:id · PATCH /api/orders/:id/status',
    invoices: 'GET /api/invoices · GET /api/invoices/:id',
    reports: 'GET|POST /api/reports · GET /api/reports/resumen · GET|PATCH /api/reports/:id',
    panel: 'GET /api/seller/dashboard · GET /api/seller/sales · GET /api/admin/dashboard · GET /api/admin/sales',
    uploads: 'POST /api/uploads · GET /uploads/:archivo',
  },
};

export const crearApp = () => {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.confianzaProxy);
  app.set('etag', false);
  app.set('jsonp callback name', null);
  app.use(bitacora);
  app.use(encabezadosSeguros);
  app.use(cors(corsConfig));
  app.use(limitar('global', 'global'));

  // La ruta de imágenes debe recibir primero su límite especial. Si el parser
  // JSON general (100 KB) se ejecuta antes, rechaza la carga antes de que llegue
  // el parser de 8 MB pensado para el base64 de imágenes de hasta 5 MB.
  const cuerpoImagen = [
    express.json({ limit: config.archivos.cuerpoMaximo }),
    (req, _res, next) => { req.esSubida = true; next(); },
    sanitizarEntrada,
  ];
  app.use(['/api/uploads', '/api/archivos'], cuerpoImagen, archivosRoutes);

  // Las demás solicitudes conservan el límite reducido para JSON ordinario.
  app.use(express.json({ limit: config.cuerpoMaximo }));
  app.use(sanitizarEntrada);

  app.get('/', (_req, res) => res.json(INDEX));
  app.use('/api/auth', authRoutes);
  app.use('/api/users', usuariosRoutes);
  app.use('/api/roles', rolesRoutes);
  app.use(['/api/products', '/api/productos'], productosRoutes);
  app.use(['/api/reports', '/api/reportes'], reportesRoutes);
  app.use('/api', panelRoutes);
  app.use('/api', saludRoutes);
  app.use('/api', resenasRoutes);
  app.use('/api', perfilRoutes);
  app.use('/api', comprasRoutes);

  // Imágenes subidas por los vendedores. Nombres aleatorios, sin listado de
  // directorios y con la CSP más restrictiva: nunca se interpretan como HTML.
  const directorioArchivos = resolve(config.archivos.directorio);
  app.use(config.archivos.rutaPublica, express.static(directorioArchivos, {
    index: false,
    dotfiles: 'ignore',
    fallthrough: true,
    etag: true,
    lastModified: false,
    maxAge: '1d',
    setHeaders: (res) => {
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; sandbox");
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', esHTTPS(config.origenesFrontend[0]) ? 'cross-origin' : 'same-site');
      res.setHeader('Cache-Control', 'public, max-age=86400');
    },
  }));
  app.use(rutaNoEncontrada);
  app.use(manejarErrores);
  return app;
};
