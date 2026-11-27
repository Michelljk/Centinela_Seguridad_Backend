import { Router } from 'express';
import * as direcciones from '../datos/direcciones.js';
import * as metodos from '../datos/metodos.js';
import { autenticar } from '../intermediarios/autenticar.js';
import { requerirAuth } from '../intermediarios/autorizacion.js';
import { ErrorHttp } from '../intermediarios/error.js';
import { sanitizarEntrada } from '../seguridad/entrada.js';
import { limitar } from '../seguridad/limite.js';
import { limpiarTexto, sinMarcado } from '../validar/texto.js';

// Autogestión de la propia cuenta: libreta de direcciones y medios de pago.
//
// No existe parámetro de usuario en la URL: el destinatario se toma SIEMPRE de la
// sesión (req.usuario.id), así que otro id de dirección o de tarjeta simplemente
// devuelve 404. Es el patrón inverso al de /api/users, reservado a administración.
const router = Router();
const idValido = (valor) => /^[1-9]\d{0,8}$/.test(String(valor));
const escribir = limitar('perfil', 'escritura');
const MAX_DIRECCIONES = 8;
const MAX_METODOS = 6;

// Las guardas van por ruta, no en router.use: montado en /api, un use global
// interceptaría también las rutas desconocidas y convertiría su 404 en 401.
const privado = [autenticar, requerirAuth, sanitizarEntrada];

// ------------------------------------------------------------------ direcciones
// La dirección de entrega solo pide lo que un repartidor necesita: quién recibe,
// un teléfono, ciudad, país y comentarios. Todo lo demás es opcional y se acepta
// por si una cuenta conserva una dirección guardada con el formulario antiguo.
const validarDireccion = (datos) => {
  const campos = {
    alias: limpiarTexto(datos.alias, 40) || 'Envío',
    destinatario: limpiarTexto(datos.destinatario, 120),
    ciudad: limpiarTexto(datos.ciudad, 80),
    pais: limpiarTexto(datos.pais, 60) || 'El Salvador',
    telefono: limpiarTexto(datos.telefono, 30),
    instrucciones: limpiarTexto(datos.instrucciones, 280),
    calle: limpiarTexto(datos.calle, 120),
    numeroExterior: limpiarTexto(datos.numeroExterior, 20),
    numeroInterior: limpiarTexto(datos.numeroInterior, 20),
    colonia: limpiarTexto(datos.colonia, 80),
    municipio: limpiarTexto(datos.municipio, 80),
    estado: limpiarTexto(datos.estado, 60),
    codigoPostal: limpiarTexto(datos.codigoPostal, 10),
  };
  if (campos.alias.length < 2) throw new ErrorHttp(400, 'El nombre de la dirección es demasiado corto.', 'alias');
  if (campos.destinatario.length < 3) throw new ErrorHttp(400, 'Escribe el nombre de quien recibe.', 'destinatario');
  if (campos.ciudad.length < 2) throw new ErrorHttp(400, 'Escribe la ciudad de entrega.', 'ciudad');
  if (campos.pais.length < 2) throw new ErrorHttp(400, 'Escribe el país de entrega.', 'pais');
  if (!/^[0-9 +()-]{7,30}$/.test(campos.telefono)) {
    throw new ErrorHttp(400, 'El teléfono debe tener al menos 7 dígitos.', 'telefono');
  }
  if (campos.codigoPostal && !/^[0-9A-Za-z -]{3,10}$/.test(campos.codigoPostal)) {
    throw new ErrorHttp(400, 'El código postal no tiene un formato válido.', 'codigoPostal');
  }
  return campos;
};

router.get('/direcciones', ...privado, async (req, res, next) => {
  try {
    res.json({ direcciones: await direcciones.listar(req.usuario.id) });
  } catch (error) { next(error); }
});

router.post('/direcciones', ...privado, escribir, async (req, res, next) => {
  try {
    validarDireccion(req.body ?? {});
    if (await direcciones.contar(req.usuario.id) >= MAX_DIRECCIONES) {
      throw new ErrorHttp(409, `Solo puedes guardar ${MAX_DIRECCIONES} direcciones.`);
    }
    const creada = await direcciones.crear(req.usuario.id, req.body);
    res.status(201).json({ mensaje: 'Dirección guardada.', direccion: creada });
  } catch (error) { next(error); }
});

router.put('/direcciones/:id', ...privado, escribir, async (req, res, next) => {
  try {
    if (!idValido(req.params.id)) throw new ErrorHttp(400, 'La dirección indicada no es válida.', 'id');
    validarDireccion(req.body ?? {});
    const actualizada = await direcciones.actualizar(req.usuario.id, req.params.id, req.body);
    if (!actualizada) throw new ErrorHttp(404, 'La dirección indicada no existe.');
    res.json({ mensaje: 'Dirección actualizada.', direccion: actualizada });
  } catch (error) { next(error); }
});

router.post('/direcciones/:id/predeterminada', ...privado, escribir, async (req, res, next) => {
  try {
    if (!idValido(req.params.id)) throw new ErrorHttp(400, 'La dirección indicada no es válida.', 'id');
    if (!(await direcciones.marcarPredeterminada(req.usuario.id, req.params.id))) {
      throw new ErrorHttp(404, 'La dirección indicada no existe.');
    }
    res.json({ mensaje: 'Dirección predeterminada actualizada.', direcciones: await direcciones.listar(req.usuario.id) });
  } catch (error) { next(error); }
});

router.delete('/direcciones/:id', ...privado, escribir, async (req, res, next) => {
  try {
    if (!idValido(req.params.id)) throw new ErrorHttp(400, 'La dirección indicada no es válida.', 'id');
    if (!(await direcciones.eliminar(req.usuario.id, req.params.id))) {
      throw new ErrorHttp(404, 'La dirección indicada no existe.');
    }
    res.json({ mensaje: 'Dirección eliminada.', direcciones: await direcciones.listar(req.usuario.id) });
  } catch (error) { next(error); }
});

// ---------------------------------------------------------------- métodos de pago
const TIPOS = ['tarjeta', 'transferencia', 'paypal', 'efectivo', 'tienda'];

const validarMetodo = (datos) => {
  const tipo = String(datos.tipo ?? 'tarjeta').toLowerCase();
  if (!TIPOS.includes(tipo)) throw new ErrorHttp(400, `El medio debe ser: ${TIPOS.join(', ')}.`, 'tipo');
  const titular = limpiarTexto(datos.titular, 120);
  if (titular.length < 3) throw new ErrorHttp(400, 'Indica el titular del método de pago.', 'titular');

  if (tipo === 'tarjeta') {
    if (!metodos.esNumeroValido(datos.numero)) {
      throw new ErrorHttp(400, 'El número de tarjeta no es válido.', 'numero');
    }
    const mes = Number(datos.vencimientoMes);
    const anoTexto = String(datos.vencimientoAno ?? '').trim();
    const ano = anoTexto.length === 2 ? 2000 + Number(anoTexto) : Number(anoTexto);
    if (!(mes >= 1 && mes <= 12)) throw new ErrorHttp(400, 'El mes de vencimiento no es válido.', 'vencimientoMes');
    if (!Number.isInteger(ano) || ano < 2020 || ano > 2100) throw new ErrorHttp(400, 'El año de vencimiento no es válido.', 'vencimientoAno');
    const hoy = new Date();
    if (ano < hoy.getFullYear() || (ano === hoy.getFullYear() && mes < hoy.getMonth() + 1)) {
      throw new ErrorHttp(400, 'La tarjeta está vencida.', 'vencimientoMes');
    }
  }
  if (tipo === 'transferencia' && limpiarTexto(datos.banco, 60).length < 2) {
    throw new ErrorHttp(400, 'Indica el banco de la transferencia.', 'banco');
  }
  if (tipo === 'paypal' && !/.+@.+\..+/.test(limpiarTexto(datos.titular, 120))) {
    throw new ErrorHttp(400, 'Para PayPal indica el correo de la cuenta.', 'titular');
  }
  return { tipo, titular };
};

router.get('/metodos-pago', ...privado, async (req, res, next) => {
  try {
    res.json({ metodos: await metodos.listar(req.usuario.id) });
  } catch (error) { next(error); }
});

router.post('/metodos-pago', ...privado, escribir, async (req, res, next) => {
  try {
    const { tipo } = validarMetodo(req.body ?? {});
    if (await metodos.contar(req.usuario.id) >= MAX_METODOS) {
      throw new ErrorHttp(409, `Solo puedes guardar ${MAX_METODOS} métodos de pago.`);
    }
    const creado = await metodos.crear(req.usuario.id, { ...req.body, tipo });
    // El número completo nunca sale del proceso: se descarta tras validar.
    res.status(201).json({
      mensaje: tipo === 'tarjeta'
        ? 'Tarjeta guardada. Solo conservamos la marca y los últimos 4 dígitos.'
        : 'Método de pago guardado.',
      metodo: creado,
    });
  } catch (error) { next(error); }
});

router.post('/metodos-pago/:id/confirmar', ...privado, escribir, async (req, res, next) => {
  try {
    if (!idValido(req.params.id)) throw new ErrorHttp(400, 'El método indicado no es válido.', 'id');
    const confirmado = await metodos.confirmar(req.usuario.id, req.params.id);
    if (!confirmado) {
      const existe = await metodos.porUsuario(req.usuario.id, req.params.id);
      if (!existe) throw new ErrorHttp(404, 'El método indicado no existe.');
      throw new ErrorHttp(409, 'Ese método ya estaba confirmado.');
    }
    res.json({ mensaje: 'Método confirmado. Ya puedes usarlo al confirmar un pedido.', metodo: confirmado });
  } catch (error) { next(error); }
});

router.post('/metodos-pago/:id/predeterminado', ...privado, escribir, async (req, res, next) => {
  try {
    if (!idValido(req.params.id)) throw new ErrorHttp(400, 'El método indicado no es válido.', 'id');
    if (!(await metodos.marcarPredeterminado(req.usuario.id, req.params.id))) {
      throw new ErrorHttp(404, 'El método indicado no existe.');
    }
    res.json({ mensaje: 'Método predeterminado actualizado.', metodos: await metodos.listar(req.usuario.id) });
  } catch (error) { next(error); }
});

router.delete('/metodos-pago/:id', ...privado, escribir, async (req, res, next) => {
  try {
    if (!idValido(req.params.id)) throw new ErrorHttp(400, 'El método indicado no es válido.', 'id');
    if (!(await metodos.eliminar(req.usuario.id, req.params.id))) {
      throw new ErrorHttp(404, 'El método indicado no existe.');
    }
    res.json({ mensaje: 'Método eliminado.', metodos: await metodos.listar(req.usuario.id) });
  } catch (error) { next(error); }
});

export default router;
