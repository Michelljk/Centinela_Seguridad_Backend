import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import authRoutes from './rutas/auth.js';
import usuariosRoutes from './rutas/usuarios.js';
import saludRoutes from './rutas/salud.js';
import rolesRoutes from './rutas/roles.js';
import comprasRoutes from './rutas/compras.js';
import productosRoutes from './rutas/productos.js';
import { manejarErrores, rutaNoEncontrada } from './intermediarios/manejar-error.js';

const encabezadosSeguros = (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader('Cache-Control', 'no-store');
  res.removeHeader('X-Powered-By');
  next();
};

export const crearApp = () => {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use(encabezadosSeguros);
  app.use(cors({ origin: config.origenFrontend, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/', (_req, res) => {
    res.json({
      aplicacion: 'TechMarket API',
      version: '1.0.0',
      endpoints: {
        health: 'GET /api/health',
        register: 'POST /api/auth/register',
        login: 'POST /api/auth/login',
        logout: 'POST /api/auth/logout',
        profile: 'GET|PUT /api/auth/me',
        users: 'GET|POST /api/users · GET|PUT|DELETE /api/users/:id · PATCH /api/users/:id/status · POST /api/users/:id/unlock',
        roles: 'GET /api/roles',
        products: 'GET /api/products · GET /api/products/categories · GET /api/products/manage · GET|PUT|DELETE /api/products/:id · POST /api/products · PATCH /api/products/:id/stock · PATCH /api/products/:id/status',
        orders: 'POST|GET /api/orders · GET /api/orders/:id',
        invoices: 'GET /api/invoices · GET /api/invoices/:id',
      },
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', usuariosRoutes);
  app.use('/api/roles', rolesRoutes);
  app.use(['/api/products', '/api/productos'], productosRoutes);
  app.use('/api', saludRoutes);
  app.use('/api', comprasRoutes);

  app.use(rutaNoEncontrada);
  app.use(manejarErrores);

  return app;
};