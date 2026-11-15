import { Router } from 'express';
import { config, roles } from '../config.js';
import * as usuarios from '../datos/usuarios.js';
import * as sesiones from '../datos/sesiones.js';
import { claveInsegura, generarHash, verificarClave } from '../seguridad/clave.js';
import { crearToken } from '../seguridad/token.js';
import * as intentos from '../seguridad/intentos.js';
import { esCorreoValido, limpiarTexto, normalizarCorreo } from '../validar/texto.js';
import { autenticar } from '../intermediarios/autenticar.js';
import { requerirAuth } from '../intermediarios/autorizacion.js';
import { ErrorHttp } from '../intermediarios/error.js';

const router = Router();

const ROLES_PUBLICOS = [roles.comprador, roles.vendedor];
const BLOQUEO = 'Demasiados intentos fallidos. Vuelve a intentar más tarde.';

const emitirSesion = async (usuario) => {
  const token = crearToken({
    usuario: { id: usuario.id, rol: usuario.rol },
    caducidadHoras: config.tokens.caducidadHoras,
    secreta: config.tokens.secreta,
  });
  await sesiones.abrir({ usuarioId: usuario.id, token, caducidadHoras: config.tokens.caducidadHoras });
  return token;
};

const bloqueoActivo = (hasta) => {
  if (!hasta) return 0;
  const restante = new Date(hasta).getTime() - Date.now();
  return restante > 0 ? Math.ceil(restante / 60000) : 0;
};

router.post('/register', async (req, res, next) => {
  try {
    const nombre = limpiarTexto(req.body?.nombre, 120);
    const correo = normalizarCorreo(req.body?.correo);
    const clave = String(req.body?.clave ?? '');
    const rol = ROLES_PUBLICOS.includes(req.body?.rol) ? req.body.rol : roles.comprador;
    const tienda = limpiarTexto(req.body?.tienda, 120);

    if (nombre.length < 3) throw new ErrorHttp(400, 'El nombre debe tener al menos 3 caracteres.', 'nombre');
    if (!esCorreoValido(correo)) throw new ErrorHttp(400, 'El correo electrónico no es válido.', 'correo');

    const debil = claveInsegura(clave);
    if (debil) throw new ErrorHttp(400, debil, 'clave');
    if (rol === roles.vendedor && tienda.length < 3) throw new ErrorHttp(400, 'Indica el nombre de tu tienda.', 'tienda');

    if (await usuarios.porCorreo(correo)) throw new ErrorHttp(409, 'Ese correo ya está registrado.');

    const creado = await usuarios.crear({
      nombre,
      correo,
      claveHash: generarHash(clave),
      rol,
      estado: rol === roles.vendedor ? 'pendiente' : 'activo',
      telefono: limpiarTexto(req.body?.telefono, 30) || null,
      ubicacion: limpiarTexto(req.body?.ubicacion, 160) || null,
      tienda: rol === roles.vendedor ? tienda : null,
      descripcionTienda: limpiarTexto(req.body?.descripcionTienda, 400) || null,
    });

    const token = await emitirSesion(creado);
    res.status(201).json({ mensaje: 'Cuenta creada.', token, usuario: creado });
  } catch (error) {
    next(error);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const ip = req.ip;
    const correo = normalizarCorreo(req.body?.correo);
    const clave = String(req.body?.clave ?? '');

    if (!correo || !clave) throw new ErrorHttp(400, 'Indica correo y contraseña.');

    if (intentos.bloqueado(ip, correo)) {
      throw new ErrorHttp(429, `${BLOQUEO} Restan ${intentos.minutosRestantes(ip, correo)} minuto(s).`);
    }

    const cuenta = await usuarios.porCorreo(correo);
    const restante = bloqueoActivo(cuenta?.bloqueadoHasta);

    if (restante > 0) {
      throw new ErrorHttp(429, `${BLOQUEO} Restan ${restante} minuto(s).`);
    }

    const claveCorrecta = cuenta ? verificarClave(clave, cuenta.clave) : false;

    if (!cuenta || !claveCorrecta) {
      const registroIp = intentos.registrarFallo(ip, correo);
      let bloqueoCuenta = false;

      if (cuenta) {
        const fallo = await usuarios.registrarFallo(cuenta.id);
        if (fallo.agotar) {
          await usuarios.bloquear(cuenta.id);
          bloqueoCuenta = true;
        }
      }

      if (registroIp.bloqueado || bloqueoCuenta) {
        throw new ErrorHttp(429, `${BLOQUEO} Restan ${config.login.bloqueoMinutos} minuto(s).`);
      }

      throw new ErrorHttp(401, 'Correo o contraseña incorrectos.');
    }

    if (cuenta.estado === 'suspendido') throw new ErrorHttp(403, 'La cuenta está suspendida. Contacta al administrador.');

    intentos.registrarExito(ip, correo);
    await usuarios.registrarAcceso(cuenta.id);

    const perfil = await usuarios.porId(cuenta.id);
    const token = await emitirSesion(perfil);

    res.json({ mensaje: `Bienvenido, ${perfil.nombre}.`, token, usuario: perfil });
  } catch (error) {
    next(error);
  }
});

router.post('/logout', autenticar, requerirAuth, async (req, res, next) => {
  try {
    await sesiones.cerrar(req.token);
    res.json({ mensaje: 'Sesión cerrada.' });
  } catch (error) {
    next(error);
  }
});

router.get('/me', autenticar, requerirAuth, async (req, res, next) => {
  try {
    const perfil = await usuarios.porId(req.usuario.id);
    if (!perfil) throw new ErrorHttp(404, 'El usuario solicitado no existe.');
    res.json({ usuario: perfil, sesion: { expiraEn: req.sesion.expiraEn } });
  } catch (error) {
    next(error);
  }
});

router.put('/me', autenticar, requerirAuth, async (req, res, next) => {
  try {
    const nombre = limpiarTexto(req.body?.nombre, 120);
    if (nombre.length < 3) throw new ErrorHttp(400, 'El nombre debe tener al menos 3 caracteres.', 'nombre');

    const perfil = await usuarios.actualizarPerfil(req.usuario.id, {
      nombre,
      telefono: limpiarTexto(req.body?.telefono, 30) || null,
      ubicacion: limpiarTexto(req.body?.ubicacion, 160) || null,
      tienda: req.usuario.rol === roles.vendedor ? limpiarTexto(req.body?.tienda, 120) || null : null,
      descripcionTienda: limpiarTexto(req.body?.descripcionTienda, 400) || null,
    });

    res.json({ mensaje: 'Perfil actualizado.', usuario: perfil });
  } catch (error) {
    next(error);
  }
});

export default router;
