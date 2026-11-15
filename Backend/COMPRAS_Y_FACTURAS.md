# Compras y facturas — aporte en el backend oficial de TechMarket

Compatible con el backend de grupo Centinela (`develop` en commit `602f7ca`).
Usa la autenticación Bearer ya existente (`src/intermediarios/autenticar.js`) y el
esquema PostgreSQL del equipo. **No añade otra aplicación Express, otro Docker
Compose ni otra base de datos.**

## Endpoints

| Método | Ruta | Rol | Respuesta |
|---|---|---|---|
| GET | `/api/products` o `/api/productos` | Público | `{ "products": [...] }` |
| POST | `/api/orders` o `/api/pedidos` | Comprador | `{ "invoice": {...} }` con HTTP 201 |
| GET | `/api/orders` o `/api/pedidos` | Comprador / administrador | `{ "invoices": [...] }` |
| GET | `/api/orders/:id` o `/api/pedidos/:id` | Comprador propietario / administrador | `{ "invoice": {...} }` |
| GET | `/api/invoices` o `/api/facturas` | Comprador / administrador | `{ "invoices": [...] }` |
| GET | `/api/invoices/:id` o `/api/facturas/:id` | Comprador propietario / administrador | `{ "invoice": {...} }` |

`invoices` representa facturas ficticias derivadas de `pedidos` y `pedido_items`;
no requiere una tabla `facturas` adicional. El ID de factura es el ID de pedido.
La consulta solo entrega pedidos del comprador autenticado (administrador puede ver todos).

Ejemplo (después de hacer login en `/api/auth/login` y recibir `token`):

```http
POST /api/orders
Authorization: Bearer <TOKEN_DE_COMPRADOR>
Content-Type: application/json

{"items":[{"productId":3,"quantity":1}]}
```

No se reciben precios, descuentos ni totales del cliente: se extraen de PostgreSQL
con bloqueo `FOR UPDATE` y se calculan en centavos. Toda la compra usa una sola
transacción. Se conserva nombre, cantidad, precio e importe en cada `pedido_item`.
El envío ficticio es 149 cuando el subtotal no supera 999 y gratuito si lo supera,
coherente con el carrito previo. No se procesan pagos reales.

### Probar sin borrar los datos existentes

Dentro de `Backend/`:

```bash
node --test tests/compras.test.js
npm run pruebas:unitarias
```

Para probar con PostgreSQL, usa la configuración de Docker que ya proporciona
el equipo y la documentación de instalación del propio repositorio. No ejecutes
`npm run db:esquema`, `npm run db:preparar` ni `docker compose down -v` en una
base con datos del grupo: `sql/01-esquema.sql` contiene `DROP TABLE`.

**Nota de integración frontend:** el API del grupo usa `Authorization: Bearer
<token>`, no cookies `express-session`. El frontend viejo debe adaptar
`auth-api.js`, `session.js` y `shop-api.js` antes de una prueba visual completa.
La recuperación de contraseña todavía no está implementada en este backend y
requiere acuerdo con el responsable de autenticación antes de añadir rutas.

Las pruebas de compras en base real (concurrente, falta de stock, propietario)
se deben completar en una BD de laboratorio antes de aprobar el PR.
