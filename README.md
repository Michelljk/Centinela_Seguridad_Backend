# TechMarket · Marketplace con vulnerabilidades controladas

Proyecto académico de desarrollo, despliegue y ataque ético en un entorno de laboratorio.
Aplicación web de marketplace con roles, desplegada en una máquina virtual con Ubuntu Server.

> Las vulnerabilidades de este proyecto son **intencionales**, están aisladas y documentadas.
> No exponer esta aplicación a internet.

---

## Índice

1. [Descripción y roles](#1-descripción-y-roles)
2. [Arquitectura](#2-arquitectura)
3. [Guía de instalación y despliegue](#3-guía-de-instalación-y-despliegue)
4. [Usuarios y credenciales de prueba](#4-usuarios-y-credenciales-de-prueba)
5. [Vulnerabilidades implementadas](#5-vulnerabilidades-implementadas)
6. [Flujo de trabajo en GitHub](#6-flujo-de-trabajo-en-github)
7. [Problemas conocidos y solución de errores](#7-problemas-conocidos-y-solución-de-errores)
8. [Mantenimiento](#8-mantenimiento)

---

## 1. Descripción y roles

TechMarket permite publicar, consultar y comprar productos de tecnología. Todas las vistas
restringidas exigen sesión válida, y el backend verifica autenticación y rol en cada endpoint
(no depende de ocultar botones en el frontend).

| Rol | Vistas | Responsabilidades |
|---|---|---|
| Público | Index, Login, Register | Consultar el catálogo, ver detalle de productos, crear cuenta e iniciar sesión. |
| Comprador | Catálogo autenticado, carrito, checkout, facturas | Seleccionar productos, confirmar cantidades, generar factura y consultar su historial. |
| Vendedor | Panel de vendedor, productos propios | Crear y actualizar publicaciones: precio, stock, imagen y descripción. |
| Administrador | Panel administrativo | CRUD completo de usuarios y productos. |

---

## 2. Arquitectura

### 2.1 Tecnologías

| Capa | Tecnología | Notas |
|---|---|---|
| Sistema operativo | Ubuntu Server LTS | En máquina virtual (VirtualBox). |
| Servidor web | Nginx | Único punto de entrada (:80). Sirve el frontend y hace proxy inverso de `/api/` hacia la API. Aplica rate limiting y cabeceras de seguridad. |
| Backend | Node.js 20 + Express | Se ejecuta como servicio **systemd** en `127.0.0.1:4100` (solo localhost). Autenticación con token Bearer, roles y consultas con el driver directo de PostgreSQL (sin ORM). |
| Base de datos | PostgreSQL 16 | En Docker (solo PostgreSQL), escucha únicamente en `127.0.0.1:5432`. |
| Frontend | Vite + JavaScript | Se compila a archivos estáticos que sirve Nginx. |
| Contraseñas | scrypt (módulo nativo de Node) | Sin librerías externas de seguridad. |
| Firewall | UFW | Solo SSH (22) y HTTP (80). |
| Control de versiones | Git + GitHub + GitFlow | Ver sección 6. |

No se usan ORM, Helmet, csurf, express-validator ni librerías que oculten las vulnerabilidades.

### 2.2 Diagrama

```
Navegador (red del laboratorio, cable Ethernet RJ45)
        │  HTTP :80
        ▼
┌──────────────────── Máquina virtual Ubuntu Server ────────────────────┐
│  Nginx :80   (único punto de entrada)                                 │
│   ├── /          → frontend estático (/var/www/techmarket)            │
│   ├── /uploads/  → imágenes subidas (solo lectura, sin ejecución)     │
│   └── /api/      → proxy a 127.0.0.1:4100                             │
│                                                                       │
│  API Node/Express (servicio systemd) — 127.0.0.1:4100  (solo local)   │
│        │  driver pg                                                   │
│        ▼                                                              │
│  PostgreSQL 16 (Docker) — 127.0.0.1:5432  (solo local)                │
└───────────────────────────────────────────────────────────────────────┘
```

Flujo de una solicitud: Navegador → Nginx → API Express (autenticación y rol) → PostgreSQL.

### 2.3 Estructura de carpetas

```
Centinela_Seguridad_Backend/
├── README.md
└── Backend/
    ├── server.js                       # arranque: valida config y abre el puerto 4100
    ├── package.json
    ├── docker-compose.yml              # solo PostgreSQL 16 (host network, localhost)
    ├── Dockerfile
    ├── COMPRAS_Y_FACTURAS.md
    ├── sql/                            # 01-esquema … 10 (esquema y datos de prueba)
    ├── scripts/                        # crear-env, preparar-base, generar-usuarios, verificar
    ├── tests/                          # incluye vulnerabilidades-controladas.test.js
    ├── pruebas-kali/
    │   └── vuln2-tipos-contenido.sh    # comprueba la vulnerabilidad de MIME (5.1)
    ├── despliegue/
    │   ├── systemd/techmarket-api.service
    │   └── nginx/
    │       ├── nginx.conf                       # config segura (nosniff global)
    │       └── location-header-vulnerable.conf  # fragmento de la vuln 5.1 (MIME)
    └── src/
        ├── app.js, config.js
        ├── rutas/                      # auth, usuarios, productos, compras, reportes…
        │   └── reportes.js             # ← VULN 5.2 (IDOR) y 5.3 (CSV)
        ├── seguridad/                  # clave (scrypt), token, intentos, límites, entrada
        ├── intermediarios/             # autenticar, autorizacion, errores, bitácora
        ├── datos/                      # consultas SQL por módulo
        └── validar/                    # validación de texto/enteros

Centinela_Seguridad_Frontend/
├── index.html
├── styles.css
├── src/
├── vite.config.js                      # el proxy /api solo aplica en desarrollo
└── package.json
```

### 2.4 Modelo de datos

Los scripts de `Backend/sql/` crean el esquema (usuarios, catálogo, pedidos y facturas, reseñas,
reportes y secuencias) y cargan los datos de prueba.

### 2.5 Endpoints principales

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/health` | Estado de la API. |
| POST | `/api/auth/register` | Registro. |
| POST | `/api/auth/login` | Inicio de sesión (devuelve token Bearer). |
| GET | `/api/products` | Catálogo. |
| POST | `/api/orders` | Confirmar pedido (comprador). |
| GET | `/api/invoices` | Historial de facturas propias. |
| GET | `/api/invoices/:id` | Detalle de factura. |
| GET · POST | `/api/reports` | Crear y listar reportes de moderación. |
| GET | `/api/reports/export` | Exportación CSV del histórico de moderación (ver vulnerabilidades 5.2 y 5.3). |

Contrato completo en `Backend/COMPRAS_Y_FACTURAS.md`.

---

## 3. Guía de instalación y despliegue

Despliegue manual sobre Ubuntu Server: PostgreSQL en Docker, la API como servicio systemd y Nginx
como servidor web. **Tiempo objetivo en el laboratorio: menos de 30 minutos** — hagan una
instalación de prueba completa antes de la entrega y cronométrenla.

Reemplazar `IP_VM` por la IP de la VM (`hostname -I`).

### 3.1 Crear la máquina virtual (VirtualBox)

| Parámetro | Valor |
|---|---|
| Tipo / versión | Linux / Ubuntu (64-bit) |
| Memoria | 4 GB (mínimo 2 GB) |
| CPU | 2 |
| Disco | 25 GB, dinámico |
| Red, adaptador 1 | **Adaptador puente**, enlazado a la tarjeta que usa el equipo |

Instalar **Ubuntu Server LTS** con OpenSSH server y un usuario con sudo.

> La VM **no debe exponerse a internet** (sin reenvío de puertos, DMZ ni túneles). Confirmar el modo
> de red del Laboratorio 4 con el docente.

### 3.2 Paquetes base

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl nginx ufw openssl

# Node.js 20 LTS
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# Docker (para PostgreSQL)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && newgrp docker
```

Si el puerto 80 está ocupado por Apache: `sudo systemctl disable --now apache2`.

### 3.3 Clonar el proyecto

```bash
sudo mkdir -p /opt/techmarket && sudo chown -R $USER:$USER /opt/techmarket
git clone <URL_REPOSITORIO_BACKEND> /opt/techmarket
cd /opt/techmarket/Backend
```

> Se clona en `/opt/techmarket` para que el backend quede en `/opt/techmarket/Backend`,
> que es la ruta que espera el servicio systemd.

### 3.4 Variables de entorno

Crear el archivo `.env` dentro de `/opt/techmarket/Backend`:

```bash
openssl rand -hex 48     # copiar el resultado para SECRETA_TOKEN
nano .env
```

Contenido (sin espacios alrededor del `=`):

```
PUERTO=4100
NODE_ENV=produccion
SECRETA_TOKEN=<resultado_de_openssl>
DB_HOST=127.0.0.1
DB_PUERTO=5432
DB_NOMBRE=techmarket2
DB_USUARIO=techmarket2
DB_CLAVE=<clave_de_la_app>
DB_USUARIO_ADMIN=postgres
DB_CLAVE_ADMIN=<clave_admin_postgres>
ORIGEN_FRONTEND=http://IP_VM
```

### 3.5 Base de datos y dependencias

```bash
cd /opt/techmarket/Backend
docker compose up -d        # levanta PostgreSQL 16 (solo en localhost)
npm ci
npm run db:preparar         # crea la base y la estructura
npm run db:datos            # carga usuarios, catálogo, reportes, etc.
npm run db:credenciales     # genera las credenciales de prueba
```

### 3.6 API como servicio (systemd)

```bash
sudo useradd -r -s /usr/sbin/nologin techmarket 2>/dev/null || true
sudo chown -R techmarket:techmarket /opt/techmarket
sudo cp despliegue/systemd/techmarket-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now techmarket-api
sudo systemctl status techmarket-api
curl -i http://127.0.0.1:4100/api/health
```

### 3.7 Frontend

```bash
git clone <URL_REPOSITORIO_FRONTEND> /opt/techmarket-frontend
cd /opt/techmarket-frontend
npm ci
export VITE_API_BASE_URL=/api
npm run build
sudo mkdir -p /var/www/techmarket
sudo cp -r dist/* /var/www/techmarket/
sudo chown -R www-data:www-data /var/www/techmarket
```

### 3.8 Nginx

```bash
sudo cp /opt/techmarket/Backend/despliegue/nginx/nginx.conf /etc/nginx/sites-available/techmarket.conf
sudo ln -sf /etc/nginx/sites-available/techmarket.conf /etc/nginx/sites-enabled/techmarket.conf
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
curl -i http://127.0.0.1/api/health
```

### 3.9 Firewall

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw enable
sudo ufw status numbered
```

Si hay una regla `DENY` sobre el puerto 80, borrarla: `sudo ufw delete <numero>`.

### 3.10 Activar la vulnerabilidad de servidor (VULN 5.1 · MIME)

> Necesario para que la vulnerabilidad de servidor sea **explotable y reproducible** durante la evaluación.

Editar `/etc/nginx/sites-available/techmarket.conf` y, **dentro del bloque `server { ... }`**, agregar:

```nginx
include /opt/techmarket/Backend/despliegue/nginx/location-header-vulnerable.conf;
```

```bash
sudo nginx -t && sudo systemctl reload nginx
curl -i http://IP_VM/lab/vulnerabilidad/header-mime    # debe salir text/plain y sin nosniff
```

### 3.11 Verificación final

Desde otro equipo de la red:

```powershell
ping IP_VM
Test-NetConnection IP_VM -Port 80
```

Abrir `http://IP_VM`: debe cargar el frontend. Probar registro, login y catálogo.

### 3.12 Red y exposición

- Puertos accesibles desde la red: **22 (SSH)** y **80 (Nginx)**, nada más.
- La API (`4100`) y PostgreSQL (`5432`) escuchan **solo en localhost**: no son accesibles desde la red.
- Documentar la exposición: `sudo ufw status verbose` y `sudo ss -tlnp`.

---

## 4. Usuarios y credenciales de prueba

Cuentas que crean los scripts de `Backend/sql/02-usuarios.sql`.

| Rol | Correo | Clave |
|---|---|---|
| Administrador | `admin@correo.com` | `Admin.2026` |
| Vendedor | `vendedor@correo.com` | `Vendedor.2026` |
| Vendedor | `pixelstore@correo.com` | `Vendedor.2026` |
| Comprador | `lucia.morales@correo.com` | `Cliente.2026` |
| Comprador | `alex.garcia@correo.com` | `Cliente.2026` |

> Son cuentas de laboratorio. No usar contraseñas reales al registrarse.
> Las contraseñas se almacenan con **scrypt**. El login bloquea la cuenta tras **2 intentos fallidos**
> durante 30 minutos (por eso no se eligió fuerza bruta como vulnerabilidad en la aplicación).

---

## 5. Vulnerabilidades implementadas

Requisito: al menos una de código y una de servidor. Todas son explotables, reproducibles y están aisladas
al proyecto (no comprometen el equipo anfitrión ni la red del laboratorio).

Resumen:

| ID | Vulnerabilidad | Nivel |
|---|---|---|
| 5.1 | Content-Type mal configurado / MIME sniffing | Servidor |
| 5.2 | IDOR / autorización insuficiente en la exportación de reportes | Código |
| 5.3 | Inyección de fórmulas en CSV | Código |

En los comandos, `IP_VM` es la IP de la máquina víctima.

### 5.1 Servidor: Content-Type mal configurado / MIME sniffing

| Campo | Detalle |
|---|---|
| Categoría | Servidor: mala configuración del header Content-Type (ausencia de `X-Content-Type-Options: nosniff`). |
| Ubicación | `Backend/despliegue/nginx/location-header-vulnerable.conf`, incluido en el bloque `server` de Nginx. Ruta expuesta: `/lab/vulnerabilidad/header-mime`. |
| Cómo se introdujo | El fragmento sirve una respuesta HTML con `default_type text/plain` y vacía la cabecera `X-Content-Type-Options`, anulando el `nosniff` global que sí aplica la `nginx.conf` base. |
| Por qué es una falla | Un navegador con MIME sniffing puede interpretar como HTML/JS un contenido entregado como texto plano, a pesar del tipo declarado. |
| Impacto | Contenido controlado por el usuario servido como "texto" puede ejecutarse como HTML/JS (riesgo tipo XSS) y permite el engaño de tipos de archivo. |

> Activación: el fragmento debe estar incluido en el bloque `server` de Nginx durante la evaluación
> (ver paso 3.10). Sin él, la `nginx.conf` base ya envía `nosniff` en todo el sitio.

**Reproducción**

```bash
curl -i http://IP_VM/lab/vulnerabilidad/header-mime
# Se observa: Content-Type: text/plain  y  SIN  X-Content-Type-Options: nosniff
```

O con el script incluido:

```bash
bash Backend/pruebas-kali/vuln2-tipos-contenido.sh http://IP_VM
```

**Evidencia:** captura de las cabeceras (`Content-Type: text/plain`, sin `nosniff`).

**Corrección**

Retirar el `include` del fragmento vulnerable del bloque `server` y recargar Nginx. La `nginx.conf`
base ya envía `X-Content-Type-Options: nosniff` en todo el sitio.

```bash
sudo nginx -t && sudo systemctl reload nginx
```

**Evidencia tras la corrección:** la ruta `/lab/vulnerabilidad/header-mime` deja de existir.

### 5.2 Código: IDOR / autorización insuficiente en la exportación de reportes

| Campo | Detalle |
|---|---|
| Categoría | Código: IDOR (Insecure Direct Object Reference) / autorización insuficiente a nivel de función. |
| Ubicación | `Backend/src/rutas/reportes.js`, ruta `GET /export` (`/api/reports/export`). |
| Cómo se introdujo | El router aplica `router.use(autenticar, requerirAuth, sanitizarEntrada)`, pero la ruta `/export` se registró **sin** `exigirRol(roles.administrador)` (a diferencia de `/resumen`, que sí lo tiene). Además confía en los parámetros `autorId` y `alcance=detallado` que manda el cliente. |
| Por qué es una falla | Cualquier cuenta autenticada —incluido un comprador— descarga el histórico completo de moderación. Con `alcance=detallado` se incluyen columnas sensibles (**Correo** del reportante y **Nota interna**) de reportes de **otras cuentas**. Las rutas `GET /` y `GET /:id` sí filtran por autor; `/export` no valida nada. |
| Impacto | Fuga de datos personales (correos) e información interna de moderación; escalada de privilegios (un comprador accede a datos que solo debería ver la administración). |

**Reproducción**

1. Iniciar sesión como **comprador** y guardar el token:

```bash
TOKEN=$(curl -s -X POST "http://IP_VM/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"correo":"lucia.morales@correo.com","clave":"Cliente.2026"}' \
  | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")
```

2. Descargar **todo** el histórico de moderación con datos sensibles:

```bash
curl -s "http://IP_VM/api/reports/export?alcance=detallado" \
  -H "Authorization: Bearer $TOKEN" -o fuga-reportes.csv
cat fuga-reportes.csv
```

3. Enfocar a un autor/moderador concreto (por ejemplo el administrador, `autorId=1`):

```bash
curl -s "http://IP_VM/api/reports/export?autorId=1&alcance=detallado" \
  -H "Authorization: Bearer $TOKEN"
```

Resultado esperado: HTTP 200 y un CSV con columnas `... Correo, Nota interna ...` y correos como
`admin@correo.com` / `vendedor@correo.com`, todo desde una sesión de comprador.

**Evidencia:** captura del CSV descargado desde la cuenta de comprador.

**Corrección**

En `Backend/src/rutas/reportes.js`, proteger la ruta con el rol de administrador:

```js
router.get('/export', exigirRol(roles.administrador), async (req, res, next) => {
  // ...
});
```

Alternativa (si se quiere permitir que cada cuenta exporte solo lo suyo): forzar
`autorId = req.usuario.id` para quienes no son administradores y bloquear `alcance=detallado`,
igual que ya hace la ruta `GET /`.

**Evidencia tras la corrección:** el export desde una cuenta de comprador devuelve `403`.

### 5.3 Código: inyección de fórmulas en CSV

| Campo | Detalle |
|---|---|
| Categoría | Código: inyección de fórmulas en CSV (CSV Formula Injection). |
| Ubicación | `Backend/src/rutas/reportes.js`, ruta `GET /export`, función `celda()`. |
| Cómo se introdujo | `celda()` escapa comillas y comas para el formato CSV, pero deja intactos los signos iniciales (`=`, `+`, `-`, `@`). El texto del reporte (`motivo`) se exporta tal cual. |
| Por qué es una falla | Un `motivo` que empieza con `=`, `+`, `-` o `@` se exporta sin neutralizar. Al abrir el CSV en Excel o LibreOffice, la celda se evalúa como **fórmula**. |
| Impacto | Ejecución de fórmulas en la máquina de quien abra el CSV; con payloads tipo `=HYPERLINK(...)` o DDE, posible robo de datos o ejecución de comandos. |

**Reproducción**

1. Con cualquier cuenta autenticada, crear un reporte con un payload de fórmula en el `motivo`:

```bash
curl -s -X POST "http://IP_VM/api/reports" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"tipo":"producto","referencia":1,"motivo":"=1+1 prueba de inyeccion de formula"}'
```

2. Exportar el CSV (el propio atacante vía 5.2, o la administración al moderar) y abrirlo en una hoja de cálculo:

```bash
curl -s "http://IP_VM/api/reports/export?alcance=detallado" \
  -H "Authorization: Bearer $TOKEN" -o inyeccion.csv
```

Resultado esperado: la celda del motivo muestra el resultado de la fórmula (`=1+1` → `2`), no el texto literal.

**Evidencia:** captura del CSV abierto en Excel/LibreOffice evaluando la fórmula.

**Corrección**

En la función `celda()`, anteponer un apóstrofo a toda celda que empiece con un carácter peligroso:

```js
const celda = (valor) => {
  let texto = String(valor ?? '');
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return `"${texto.replaceAll('"', '""')}"`;
};
```

**Evidencia tras la corrección:** el CSV conserva el texto literal sin evaluarlo.

---

## 6. Flujo de trabajo en GitHub

- Ramas permanentes: `main` (entrega) y `develop` (integración).
- Ramas de apoyo: `feature/*`, `release/*`, `hotfix/*`.
- Integración mediante Pull Requests hacia `develop` y `main`.
- Commits frecuentes con mensajes descriptivos (por ejemplo `feat:`, `fix:`, `test:`, `docs:`).

Ejemplo:

```bash
git checkout develop && git pull
git checkout -b feature/nombre-de-la-funcionalidad
# ... cambios y commits ...
git push -u origin feature/nombre-de-la-funcionalidad
# abrir Pull Request hacia develop
```

---

## 7. Problemas conocidos y solución de errores

| Problema | Causa | Solución |
|---|---|---|
| Nginx no arranca (`bind() to 0.0.0.0:80 failed`) | Apache ocupa el puerto 80 | `sudo systemctl disable --now apache2` y `sudo systemctl restart nginx` |
| Desde otro equipo no carga, pero en la VM sí | Regla `DENY` del puerto 80 en UFW antes del `ALLOW` | `sudo ufw status numbered` y `sudo ufw delete <numero>` |
| Errores de CORS o login que falla | `ORIGEN_FRONTEND` apunta a `localhost` | Poner `http://IP_VM` en `.env` y `sudo systemctl restart techmarket-api` |
| La API no inicia | `.env` con token/clave de ejemplo, muy cortos o con espacios | Usar valores fuertes (`openssl rand -hex 48`) y revisar `.env` |
| `502 Bad Gateway` | La API no está corriendo | `sudo systemctl status techmarket-api` y `sudo journalctl -u techmarket-api -n 50` |
| La API no conecta a la base | PostgreSQL no está arriba o `DB_CLAVE` no coincide | `docker compose ps` y revisar `DB_*` en `.env` |
| Frontend con errores al compilar | `node_modules` de Windows en Linux | `rm -rf node_modules` y recompilar |
| `curl: orden no encontrada` | No instalado | `sudo apt install -y curl` |

**Limitaciones conocidas del proyecto:**

- La API avisa de que `CONFIANZA_PROXY` no está definida: tras Nginx, la IP del cliente se ve como la del proxy,
  lo que afecta al bloqueo por intentos fallidos.
- La recuperación de contraseña aún no tiene endpoints en el backend.

---

## 8. Mantenimiento

```bash
# API (systemd)
sudo systemctl status techmarket-api            # estado
sudo journalctl -u techmarket-api -f            # logs de la API
sudo systemctl restart techmarket-api           # reiniciar

# Nginx
sudo tail -f /var/log/nginx/techmarket.error.log
sudo systemctl reload nginx

# Base de datos (Docker)
cd /opt/techmarket/Backend
docker compose ps                               # estado de PostgreSQL
docker compose logs -f basedatos

# Reiniciar la base de datos desde cero (BORRA los datos)
docker compose down -v
docker compose up -d
npm run db:preparar && npm run db:datos && npm run db:credenciales
```

Apagar ordenadamente: `sudo shutdown now`.
