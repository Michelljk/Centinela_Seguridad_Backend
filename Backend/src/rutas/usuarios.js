import { Router } from 'express';
import * as usuarios from '../datos/usuarios.js';
import * as sesiones from '../datos/sesiones.js';
import * as intentos from '../seguridad/intentos.js';
import { generarHash, claveInsegura } from '../seguridad/clave.js';
import { esCorreoValido, esEntero, limpiarTexto, normalizarCorreo } from '../validar/texto.js';
import { autenticar } from '../intermediarios/autenticar.js';
import { exigirRol, requerirAuth } from '../intermediarios/autorizacion.js';
import { ErrorHttp } from '../intermediarios/error.js';
import { roles as ROLES, estadosUsuario } from '../config.js';

const router = Router();

router.use(autenticar, requerirAuth, exigirRol(ROLES.administrador));

router.get('/', async (req, res, next) => {
  try {
    const pagina = Math.max(Math.trunc(Number(req.query.pagina) || 1), 1);
    const porPagina = Math.min(Math.max(Math.trunc(Number(req.query.porPagina) || 10), 1), 100);

    const resultado = await usuarios.listar({
      busqueda: req.query.busqueda ?? '',
      rol: limpiarTexto(req.query.rol, 20).toLowerCase(),
      estado: limpiarTexto(req.query.estado, 20).toLowerCase(),
      pagina,
      porPagina,
    });

    res.json({
      usuarios: resultado.usuarios,
      total: resultado.total,
      pagina: resultado.pagina,
      porPagina: resultado.porPagina,
      paginas: Math.ceil(resultado.total / resultado.porPagina) || 1,
    });
  } catch (error) {
    next(error);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    if (!esEntero(req.params.id, 1)) throw new ErrorHttp(400, 'El identificador debe ser un número entero.', 'id');
    const usuario = await usuarios.porId(req.params.id);
    if (!usuario) throw new ErrorHttp(404, 'El usuario solicitado no existe.');
    res.json({ usuario });
  } catch (error) {
    next(error);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const nombre = limpiarTexto(req.body?.nombre, 120);
    const correo = normalizarCorreo(req.body?.correo);
    const clave = String(req.body?.clave ?? '');
    const rol = limpiarTexto(req.body?.rol, 20).toLowerCase();
    const estado = limpiarTexto(req.body?.estado, 20).toLowerCase() || 'pendiente';

    if (nombre.length < 3) throw new ErrorHttp(400, 'El nombre debe tener al menos 3 caracteres.', 'nombre');
    if (!esCorreoValido(correo)) throw new ErrorHttp(400, 'El correo electrónico no es válido.', 'correo');
    if (!Object.values(ROLES).includes(rol)) throw new ErrorHttp(400, `El rol debe ser: ${Object.values(ROLES).join(', ')}.`, 'rol');
    if (!estadosUsuario.includes(estado)) throw new ErrorHttp(400, `El estado debe ser: ${estadosUsuario.join(', ')}.`, 'estado');

    const debil = claveInsegura(clave);
    if (debil) throw new ErrorHttp(400, debil, 'clave');
    if (await usuarios.porCorreo(correo)) throw new ErrorHttp(409, 'Ese correo ya está registrado.');

    const creado = await usuarios.crear({
      nombre,
      correo,
      claveHash: generarHash(clave),
      rol,
      estado,
      telefono: limpiarTexto(req.body?.telefono, 30) || null,
      ubicacion: limpiarTexto(req.body?.ubicacion, 160) || null,
      tienda: rol === ROLES.vendedor ? limpiarTexto(req.body?.tienda, 120) || nombre : null,
      descripcionTienda: limpiarTexto(req.body?.descripcionTienda, 400) || null,
    });

    res.status(201).json({ mensaje: 'Usuario creado.', usuario: creado });
  } catch (error) {
    next(error);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    if (!esEntero(req.params.id, 1)) throw new ErrorHttp(400, 'El identificador debe ser un número entero.', 'id');
    const existente = await usuarios.porId(req.params.id);
    if (!existente) throw new ErrorHttp(404, 'El usuario solicitado no existe.');

    const nombre = req.body?.nombre === undefined ? undefined : limpiarTexto(req.body.nombre, 120);
    const correo = req.body?.correo === undefined ? undefined : normalizarCorreo(req.body.correo);
    const rol = req.body?.rol === undefined ? undefined : limpiarTexto(req.body.rol, 20).toLowerCase();
    const estado = req.body?.estado === undefined ? undefined : limpiarTexto(req.body.estado, 20).toLowerCase();

    if (nombre !== undefined && nombre.length < 3) throw new ErrorHttp(400, 'El nombre debe tener al menos 3 caracteres.', 'nombre');
    if (correo !== undefined && !esCorreoValido(correo)) throw new ErrorHttp(400, 'El correo electrónico no es válido.', 'correo');
    if (rol !== undefined && !Object.values(ROLES).includes(rol)) throw new ErrorHttp(400, `El rol debe ser: ${Object.values(ROLES).join(', ')}.`, 'rol');
    if (estado !== undefined && !estadosUsuario.includes(estado)) throw new ErrorHttp(400, `El estado debe ser: ${estadosUsuario.join(', ')}.`, 'estado');

    if (correo && correo !== existente.correo && (await usuarios.porCorreo(correo))) {
      throw new ErrorHttp(409, 'Ese correo ya pertenece a otra cuenta.');
    }

    if (Number(req.params.id) === req.usuario.id && rol && rol !== existente.rol) {
      throw new ErrorHttp(400, 'No puedes cambiar tu propio rol desde esta cuenta.');
    }

    const actualizado = await usuarios.actualizar(req.params.id, {
      nombre,
      correo,
      rol,
      estado,
      telefono: req.body?.telefono === undefined ? undefined : limpiarTexto(req.body.telefono, 30) || null,
      ubicacion: req.body?.ubicacion === undefined ? undefined : limpiarTexto(req.body.ubicacion, 160) || null,
    });

    if (estado === 'suspendido') await sesiones.cerrarDeUsuario(req.params.id);

    res.json({ mensaje: 'Usuario actualizado.', usuario: actualizado });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id/status', async (req, res, next) => {
  try {
    if (!esEntero(req.params.id, 1)) throw new ErrorHttp(400, 'El identificador debe ser un número entero.', 'id');
    const estado = limpiarTexto(req.body?.estado, 20).toLowerCase();
    if (!estadosUsuario.includes(estado)) throw new ErrorHttp(400, `El estado debe ser: ${estadosUsuario.join(', ')}.`, 'estado');

    const existente = await usuarios.porId(req.params.id);
    if (!existente) throw new ErrorHttp(404, 'El usuario solicitado no existe.');
    if (Number(req.params.id) === req.usuario.id) throw new ErrorHttp(400, 'No puedes cambiar tu propio estado.');

    const actualizado = await usuarios.cambiarEstado(req.params.id, estado);
    if (estado === 'suspendido') await sesiones.cerrarDeUsuario(req.params.id);

    res.json({ mensaje: `Estado actualizado a ${estado}.`, usuario: actualizado });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/unlock', async (req, res, next) => {
  try {
    if (!esEntero(req.params.id, 1)) throw new ErrorHttp(400, 'El identificador debe ser un número entero.', 'id');
    const existente = await usuarios.porId(req.params.id);
    if (!existente) throw new ErrorHttp(404, 'El usuario solicitado no existe.');

    intentos.limpiarCorreo(existente.correo);
    const usuario = await usuarios.desbloquear(req.params.id);
    res.json({ mensaje: 'Cuenta desbloqueada.', usuario });
  } catch (error) {
    next(error);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    if (!esEntero(req.params.id, 1)) throw new ErrorHttp(400, 'El identificador debe ser un número entero.', 'id');
    const existente = await usuarios.porId(req.params.id);
    if (!existente) throw new ErrorHttp(404, 'El usuario solicitado no existe.');
    if (Number(req.params.id) === req.usuario.id) throw new ErrorHttp(400, 'No puedes eliminar tu propia cuenta.');

    const vinculos = await usuarios.relaciones(req.params.id);
    if (vinculos.pedidos || vinculos.productos) {
      throw new ErrorHttp(409, 'El usuario tiene historial en la tienda. Suspéndelo en lugar de eliminarlo.');
    }

    await usuarios.eliminar(req.params.id);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

export default router;
