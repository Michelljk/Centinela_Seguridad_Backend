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
import { limitarFallos } from '../seguridad/limite.js';
import { sanitizarEntrada } from '../seguridad/entrada.js';
import * as recuperaciones from '../datos/recuperacion.js';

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

// Hash válido pero inalcanzable: se verifica cuando el correo no existe, de modo que
// un ataque de temporización no revele qué cuentas están registradas.
const HASH_INEXISTENTE = generarHash('Clave.De.Relleno.2026');

const bloqueoActivo = (hasta) => {
  if (!hasta) return 0;
  const restante = new Date(hasta).getTime() - Date.now();
  return restante > 0 ? Math.ceil(restante / 60000) : 0;
};

router.post('/register', limitarFallos('registro', 'autenticacion'), sanitizarEntrada, async (req, res, next) => {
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

router.post('/login', limitarFallos('inicio', 'autenticacion'), sanitizarEntrada, async (req, res, next) => {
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

    const claveCorrecta = verificarClave(clave, cuenta ? cuenta.clave : HASH_INEXISTENTE);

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


// ---------------------------------------------------------------
// Recuperación de contraseña. La respuesta es idéntica exista o no
// el correo, para no regalar una lista de cuentas registradas.
// ---------------------------------------------------------------
router.post(
  '/forgot-password',
  limitarFallos('recuperacion', 'recuperacion'),
  sanitizarEntrada,
  async (req, res, next) => {
    try {
      const correo = normalizarCorreo(req.body?.correo);
      const RESPUESTA = 'Si el correo está registrado, recibirás un enlace con instrucciones.';
      if (!esCorreoValido(correo)) {
        return res.status(202).json({ mensaje: RESPUESTA });
      }

      const cuenta = await usuarios.porCorreo(correo);
      let enlace = null;

      if (cuenta && cuenta.estado !== 'suspendido') {
        const { token, expiraEn } = await recuperaciones.crear({ usuarioId: cuenta.id, ip: req.ip });
        const destino = String(process.env.URL_FRONTEND || config.origenesFrontend[0]).replace(/\/$/, '');
        // El enlace se construiría con la URL pública del frontend.
        enlace = `${destino}/#/forgot-password?token=${token}`;
        // En el laboratorio no hay servicio de correo: se registra el enlace en el
        // log y solo se devuelve en el JSON cuando MOSTRAR_ENLACE_RECUPERACION=1.
        console.log(`[recuperacion] ${expiraEn.toISOString()} ${enlace}`);
      }

      return res.status(202).json({
        mensaje: RESPUESTA,
        ...(config.recuperacion.revelarEnDesarrollo && enlace ? { enlace, aviso: 'Desarrollo: el enlace se muestra porque no hay servicio de correo configurado.' } : {}),
      });
    } catch (error) {
      return next(error);
    }
  },
);

router.post('/reset-password', limitarFallos('restablecer', 'recuperacion'), sanitizarEntrada, async (req, res, next) => {
  try {
    const token = String(req.body?.token ?? '');
    const clave = String(req.body?.clave ?? '');

    if (token.length < 16) throw new ErrorHttp(400, 'El enlace de recuperación no es válido.');
    const debil = claveInsegura(clave);
    if (debil) throw new ErrorHttp(400, debil, 'clave');

    const resultado = await recuperaciones.consumirYCambiarClave(token, generarHash(clave));
    if (resultado.estado !== 'valido') {
      const mensajes = {
        invalido: 'El enlace de recuperación no es válido.',
        usado: 'El enlace de recuperación ya fue utilizado.',
        vencido: 'El enlace de recuperación expiró. Solicita uno nuevo.',
      };
      throw new ErrorHttp(400, mensajes[resultado.estado] ?? 'El enlace de recuperación no es válido.');
    }

    intentos.limpiarCorreo((await usuarios.porId(resultado.usuarioId))?.correo);
    res.json({ mensaje: 'Contraseña actualizada. Inicia sesión con la nueva clave.' });
  } catch (error) {
    next(error);
  }
});

// Autogestión del perfil: cada cuenta edita SUS datos. La capa de datos ya exponía
// actualizarPerfil, pero no había ninguna ruta que la llamara (el frontend pedía
// PUT /auth/me y recibía 404). El rol y el estado no se pueden tocar desde aquí.
router.put('/me', autenticar, requerirAuth, sanitizarEntrada, async (req, res, next) => {
  try {
    const nombre = limpiarTexto(req.body?.nombre, 120);
    if (nombre.length < 3) throw new ErrorHttp(400, 'El nombre debe tener al menos 3 caracteres.', 'nombre');
    const telefono = req.body?.telefono === undefined
      ? (req.usuario.telefono ?? null)
      : limpiarTexto(req.body.telefono, 30) || null;
    if (telefono && !/^[0-9 +()-]{7,30}$/.test(telefono)) {
      throw new ErrorHttp(400, 'El teléfono no tiene un formato válido.', 'telefono');
    }
    const ubicacion = req.body?.ubicacion === undefined
      ? (req.usuario.ubicacion ?? null)
      : limpiarTexto(req.body.ubicacion, 160) || null;
    const vendedor = req.usuario.rol === roles.vendedor;
    const tienda = vendedor && req.body?.tienda !== undefined ? limpiarTexto(req.body.tienda, 120) : null;
    if (tienda !== null && tienda.length < 3) {
      throw new ErrorHttp(400, 'El nombre de la tienda debe tener al menos 3 caracteres.', 'tienda');
    }
    const descripcionTienda = vendedor && req.body?.descripcionTienda !== undefined
      ? limpiarTexto(req.body.descripcionTienda, 400) || null
      : null;
    const actualizado = await usuarios.actualizarPerfil(req.usuario.id, {
      nombre, telefono, ubicacion, tienda, descripcionTienda,
    });
    res.json({ mensaje: 'Perfil actualizado.', usuario: actualizado });
  } catch (error) {
    if (error?.code === '23505') {
      return next(new ErrorHttp(409, 'Ese nombre de tienda ya está registrado.', 'tienda'));
    }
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



export default router;
