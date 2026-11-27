# TechMarket · Marketplace con vulnerabilidades controladas

Proyecto académico de desarrollo, despliegue y ataque ético en un entorno de laboratorio.
Aplicación web de marketplace con roles, desplegada en una máquina virtual con Ubuntu Server.

> Las vulnerabilidades de este proyecto son **intencionales**, están aisladas y documentadas.
> No exponer esta aplicación a internet.

Los textos entre `<...>` o marcados como **PENDIENTE** deben completarse antes de la entrega.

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
| Servidor web | Nginx | Sirve el frontend y hace proxy inverso de `/api/` hacia la API. Aplica rate limiting y cabeceras de seguridad. |
| Backend | Node.js 20 + Express | Autenticación con token Bearer, roles y consultas con el driver directo de PostgreSQL (sin ORM). Corre en Docker. |
| Base de datos | PostgreSQL 16 | En Docker, en red interna, sin puertos publicados. |
| Administración BD | Adminer | Solo accesible desde la VM (`127.0.0.1:8081`). |
| Frontend | Vite + JavaScript | Se compila a archivos estáticos que sirve Nginx. |
| Contenedores | Docker + Docker Compose | Base de datos, Adminer y API. |
| Firewall | UFW | Solo SSH (22) y HTTP (80). |
| Control de versiones | Git + GitHub + GitFlow | Ver sección 6. |

No se usan ORM, Helmet, csurf, express-validator ni librerías que oculten las vulnerabilidades.

### 2.2 Diagrama

```
Navegador (red del laboratorio)
        │  HTTP :80
        ▼
┌─────────────────────────────── Máquina virtual Ubuntu Server ───────────────────────────────┐
│  Nginx :80                                                                                  │
│   ├── /            → archivos estáticos del frontend  (/var/www/techmarket)                 │
│   ├── /uploads/    → imágenes subidas (solo lectura, sin ejecución)                         │
│   └── /api/        → proxy a 127.0.0.1:4100                                                 │
│                                                                                             │
│  Docker (red interna interna_v2)                                                            │
│   ├── api        Node/Express  :4100                                                        │
│   ├── basedatos  PostgreSQL 16 :5432  (sin puerto publicado)                                │
│   └── adminer    127.0.0.1:8081                                                             │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

Flujo de una solicitud: Navegador → Nginx → API Express (autenticación y rol) → PostgreSQL.

### 2.3 Estructura de carpetas

```
Proyecto-seguridad/
├── install.sh                          # instalador automático
├── README.md
├── Centinela_Seguridad_Backend/
│   └── Backend/
│       ├── src/                        # rutas, controladores, acceso a datos
│       ├── sql/                        # 01-esquema … 07-secuencias (se ejecutan al crear la BD)
│       ├── tests/
│       ├── scripts/
│       ├── despliegue/
│       │   ├── nginx/techmarket.conf   # proxy inverso, límites y cabeceras
│       │   └── systemd/                # alternativa sin Docker (no se usa en este despliegue)
│       ├── Dockerfile
│       ├── docker-compose.yml
│       ├── docker-compose.dev.yml
│       ├── .env.example
│       └── COMPRAS_Y_FACTURAS.md
└── Centinela_Seguridad_Frontend/
    ├── index.html
    ├── styles.css
    ├── src/
    ├── vite.config.js                  # el proxy /api solo aplica en desarrollo
    └── package.json
```

### 2.4 Modelo de datos

Los scripts de `Backend/sql/` crean el esquema (usuarios, catálogo, pedidos y facturas, reseñas,
reportes y secuencias). Se ejecutan automáticamente **solo la primera vez** que se crea el volumen de
PostgreSQL.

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

Hay dos formas: **automática** (recomendada para el laboratorio) o **manual** (para entender cada paso).
Tiempo objetivo en el laboratorio: menos de 30 minutos.

### 3.1 Crear la máquina virtual

Valores recomendados en VirtualBox:

| Parámetro | Valor |
|---|---|
| Tipo / versión | Linux / Ubuntu (64-bit) |
| Memoria | 4 GB (mínimo 2 GB) |
| CPU | 2 |
| Disco | 25 GB, dinámico |
| Red, adaptador 1 | **Adaptador puente**, enlazado a la tarjeta que usa el equipo (Wi-Fi o Ethernet) |

> Confirmar con el docente el modo de red del Laboratorio 4. La VM **no debe exponerse a internet**:
> no configurar reenvío de puertos en el router, ni DMZ, ni túneles públicos.

Instalar **Ubuntu Server LTS**: idioma y teclado a elección, instalar OpenSSH server, crear un usuario
con sudo. Al terminar, actualizar:

```bash
sudo apt update && sudo apt upgrade -y
```

### 3.2 Obtener el proyecto

Con internet y GitHub:

```bash
sudo mkdir -p /opt/techmarket && sudo chown $USER:$USER /opt/techmarket
git clone <URL_DEL_REPOSITORIO> /opt/techmarket
cd /opt/techmarket
```

Desde un zip (USB o descarga):

```bash
sudo apt install -y unzip
sudo mkdir -p /opt/techmarket && sudo chown $USER:$USER /opt/techmarket
unzip ~/Downloads/Proyecto-seguridad.zip -d /opt/techmarket
cd /opt/techmarket
ls -a        # si hay una carpeta intermedia, entrar en ella hasta ver Backend y Frontend
```

### 3.3 Instalación automática

```bash
cd /opt/techmarket
sudo bash install.sh
```

El script instala dependencias y Docker, desactiva Apache, detecta la IP, genera `.env` con secretos
aleatorios, levanta los contenedores, compila y publica el frontend, configura Nginx y UFW, y verifica
el resultado.

Opciones:

```bash
sudo CERRAR_4100=1 bash install.sh    # aplica la corrección de la vulnerabilidad del puerto 4100
sudo IP=192.168.0.50 bash install.sh  # fuerza una IP
sudo SKIP_BUILD=1 bash install.sh     # no recompila el frontend
```

Al terminar muestra la URL. Abrir `http://IP_DE_LA_VM` desde otro equipo de la red.

### 3.4 Instalación manual (paso a paso)

Reemplazar `IP_VM` por la IP de la VM (`hostname -I`).

**1. Paquetes y Docker**

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y nginx curl ufw openssl unzip
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && newgrp docker
docker --version && docker compose version
hostname -I
```

**2. Liberar el puerto 80** (Apache lo ocupa en algunas instalaciones)

```bash
sudo ss -tlnp | grep :80
sudo systemctl disable --now apache2
```

**3. Configurar el backend**

```bash
cd /opt/techmarket/Centinela_Seguridad_Backend/Backend
cp .env.example .env
openssl rand -hex 32          # copiar el resultado para SECRETA_TOKEN
nano .env
```

Variables a definir en `.env` (sin espacios alrededor del `=`):

```
NODE_ENV=produccion
DB_CLAVE=<clave_fuerte_sin_espacios>
SECRETA_TOKEN=<resultado_de_openssl>
ORIGEN_FRONTEND=http://IP_VM
```

> `NODE_ENV` va en español: `produccion`. Con `production` la API no activa las validaciones de producción.

```bash
sed -i 's|^EXPOSE 4000|EXPOSE 4100|' Dockerfile
```

**4. Levantar base de datos y API**

```bash
docker compose --profile api up -d --build
docker compose ps                         # basedatos y api deben estar "healthy"
docker compose logs api
curl -i http://127.0.0.1:4100/api/health
```

**5. Compilar y publicar el frontend**

```bash
cd /opt/techmarket/Centinela_Seguridad_Frontend
rm -rf node_modules
docker run --rm -v "$PWD":/app -w /app node:20-alpine sh -c "npm ci && npm run build"
sudo mkdir -p /var/www/techmarket/uploads
sudo cp -r dist/* /var/www/techmarket/
sudo chown -R www-data:www-data /var/www/techmarket
ls /var/www/techmarket                    # debe verse index.html y assets
```

El frontend llama a la API con la ruta relativa `/api`, por lo que no necesita más configuración.

**6. Nginx**

```bash
sudo cp /opt/techmarket/Centinela_Seguridad_Backend/Backend/despliegue/nginx/techmarket.conf /etc/nginx/sites-available/
sudo ln -s /etc/nginx/sites-available/techmarket.conf /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl enable --now nginx
curl -i http://127.0.0.1/api/health
```

**7. Firewall**

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw enable
sudo ufw status numbered
```

Si aparece una regla `DENY` sobre el puerto 80, borrarla (siempre el número más alto primero):

```bash
sudo ufw delete <numero>
```

**8. Verificación**

Desde otro equipo de la red:

```powershell
ping IP_VM
Test-NetConnection IP_VM -Port 80
```

Abrir `http://IP_VM`. Debe cargar el frontend; probar registro, login y catálogo.

### 3.5 Persistencia al reiniciar

Docker y Nginx quedan habilitados con el sistema y los contenedores usan `restart: unless-stopped`, por lo
que todo vuelve solo tras `sudo reboot`. Los datos de PostgreSQL persisten en el volumen `datos_postgres_v2`.

La IP se asigna por DHCP y puede cambiar. Si cambia:

```bash
cd /opt/techmarket/Centinela_Seguridad_Backend/Backend
sed -i "s|^ORIGEN_FRONTEND=.*|ORIGEN_FRONTEND=http://NUEVA_IP|" .env
docker compose --profile api up -d --force-recreate api
```

### 3.6 Red y exposición

- La VM usa una IP privada del laboratorio y **no se expone a internet** (sin reenvío de puertos ni túneles).
- Puertos accesibles desde la red: 22 (SSH), 80 (Nginx) y, mientras la vulnerabilidad esté activa, 4100.
- PostgreSQL no publica puertos. Adminer solo escucha en `127.0.0.1:8081`
  (acceso remoto con `ssh -L 8081:127.0.0.1:8081 usuario@IP_VM`).

Comandos para documentar la exposición:

```bash
sudo ufw status verbose
sudo ss -tlnp
```

---

## 4. Usuarios y credenciales de prueba

Cuentas que crean los scripts de `Backend/sql/02-usuarios.sql`. Verificar que cada credencial
funcione tras una instalación limpia.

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
| 5.1 | Puerto innecesario expuesto (4100) | Servidor |
| 5.2 | IDOR / autorización insuficiente en la exportación de reportes | Código |
| 5.3 | Inyección de fórmulas en CSV | Código |

En los comandos, `IP_VM` es la IP de la máquina víctima.

### 5.1 Servidor: puerto innecesario expuesto (puerto 4100)

| Campo | Detalle |
|---|---|
| Categoría | Servidor: puertos abiertos innecesarios. |
| Ubicación | `Backend/docker-compose.yml`, servicio `api`, sección `ports`. |
| Cómo se introdujo | La API se publica con `"4100:4100"`, es decir, en todas las interfaces de la VM. |
| Por qué es una falla | La API debería ser accesible solo a través de Nginx. Docker publica el puerto saltándose UFW, por lo que el firewall no lo protege. |
| Impacto | Se evitan el rate limiting de Nginx (login limitado a 5 solicitudes por minuto) y las cabeceras de seguridad. Permite fuerza bruta directa contra `/api/auth/login`. |

**Reproducción**

```bash
nmap -sV -p 1-10000 IP_VM
curl -i http://IP_VM:4100/api/products
```

```powershell
Test-NetConnection IP_VM -Port 4100     # TcpTestSucceeded : True
```

**Evidencia:** **PENDIENTE:** capturas del puerto abierto y de la API respondiendo directamente.

**Corrección**

En `docker-compose.yml`:

```yaml
ports:
  - "127.0.0.1:4100:4100"
```

```bash
docker compose --profile api up -d
```

Verificación: `Test-NetConnection IP_VM -Port 4100` debe dar `False` y `http://IP_VM` debe seguir funcionando.
También se puede instalar con `CERRAR_4100=1 bash install.sh`.

**Evidencia tras la corrección:** **PENDIENTE:** capturas.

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

**Evidencia:** **PENDIENTE:** capturas del CSV descargado desde la cuenta de comprador.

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

**Evidencia tras la corrección:** **PENDIENTE:** el export desde una cuenta de comprador debe devolver `403`.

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

**Evidencia:** **PENDIENTE:** captura del CSV abierto en Excel/LibreOffice evaluando la fórmula.

**Corrección**

En la función `celda()`, anteponer un apóstrofo a toda celda que empiece con un carácter peligroso:

```js
const celda = (valor) => {
  let texto = String(valor ?? '');
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return `"${texto.replaceAll('"', '""')}"`;
};
```

**Evidencia tras la corrección:** **PENDIENTE:** el CSV conserva el texto literal sin evaluarlo.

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
| Nginx no arranca (`bind() to 0.0.0.0:80 failed`) | Apache ocupa el puerto 80 | `sudo systemctl disable --now apache2` y `sudo systemctl start nginx` |
| Desde otro equipo no carga, pero en la VM sí | Regla `DENY` del puerto 80 en UFW antes del `ALLOW` | `sudo ufw status numbered` y `sudo ufw delete <numero>` |
| Errores de CORS o login que falla | `ORIGEN_FRONTEND` apunta a `localhost` | Poner `http://IP_VM` en `.env` y `docker compose --profile api up -d --force-recreate api` |
| La API no inicia en producción | `.env` con clave o token de ejemplo, muy cortos o con espacios | Usar valores fuertes (`openssl rand -hex 32`) |
| La API ignora cambios del `.env` | `restart` no relee el archivo | Usar `--force-recreate` |
| La API no arranca con `docker compose up` | El servicio tiene `profiles: ["api"]` | Usar `--profile api` |
| Frontend con errores al compilar | `node_modules` de Windows en Linux | `rm -rf node_modules` y recompilar |
| `502 Bad Gateway` | La API no está corriendo | `docker compose ps` y `docker compose logs api` |
| Cambié `DB_CLAVE` y la API no conecta | La BD conserva la clave con la que se creó | `docker compose --profile api down -v` y volver a levantar (borra datos) |
| `curl: orden no encontrada` | No instalado | `sudo apt install -y curl` |
| `install.sh` falla con `\r` | Fin de línea de Windows | `sed -i 's/\r$//' install.sh` |

**Limitaciones conocidas del proyecto (PENDIENTES del equipo):**

- La sección "Mis facturas" devolvió un error 500 en una prueba: revisar `docker compose logs api` mientras se reproduce.
- La API avisa de que `CONFIANZA_PROXY` no está definida: tras Nginx, la IP del cliente se ve como la del proxy,
  lo que afecta al bloqueo por intentos fallidos.
- La recuperación de contraseña aún no tiene endpoints en el backend.

---

## 8. Mantenimiento

```bash
cd /opt/techmarket/Centinela_Seguridad_Backend/Backend

docker compose ps                                   # estado
docker compose logs -f api                          # logs de la API
sudo tail -f /var/log/nginx/techmarket.error.log    # logs de Nginx
docker compose --profile api restart                # reiniciar servicios
sudo systemctl reload nginx                         # recargar Nginx
docker compose exec basedatos psql -U techmarket2 -d techmarket2 -c "\dt"   # tablas

# Reiniciar la base de datos desde cero (BORRA los datos)
docker compose --profile api down -v
docker compose --profile api up -d --build
```

Actualizar el proyecto:

```bash
cd /opt/techmarket && git pull
cd Centinela_Seguridad_Backend/Backend && docker compose --profile api up -d --build
# y recompilar el frontend (paso 5 de la instalación manual)
```

Apagar ordenadamente: `sudo shutdown now`.
