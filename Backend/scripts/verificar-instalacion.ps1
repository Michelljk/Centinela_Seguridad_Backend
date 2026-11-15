param(
  [string]$Api = 'http://localhost:4100'
)

$ErrorActionPreference = 'Stop'
$Script:Fallos = 0
$ClavePrueba = 'Cliente.2026'
$CorreoPrueba = "verificable$([DateTimeOffset]::Now.ToUnixTimeSeconds())@correo.com"

function Escribir([string]$Nombre, [string]$Estado) {
  Write-Host ("{0,-52} {1}" -f $Nombre, $Estado)
}

function Comprobar([string]$Nombre, $Esperado, $Recibido) {
  if ([string]$Recibido -like "*$($Esperado)*") {
    Escribir $Nombre 'ok'
  } else {
    Escribir $Nombre "FALLA (esperado: $Esperado | recibido: $Recibido)"
    $Script:Fallos += 1
  }
}

function ComprobarNumero([string]$Nombre, $Esperado, $Recibido) {
  if ([string]$Esperado -eq [string]$Recibido) {
    Escribir $Nombre 'ok'
  } else {
    Escribir $Nombre "FALLA (esperado: $Esperado | recibido: $Recibido)"
    $Script:Fallos += 1
  }
}

function Solicitar {
  param(
    [string]$Metodo,
    [string]$Ruta,
    [string]$Token = '',
    $Cuerpo = $null
  )

  $parametros = @{ Method = $Metodo; Uri = "$Api$Ruta"; ContentType = 'application/json' }
  if ($Token) { $parametros.Headers = @{ Authorization = "Bearer $Token" } }
  if ($null -ne $Cuerpo) { $parametros.Body = (ConvertTo-Json $Cuerpo -Depth 5) }

  try {
    return Invoke-RestMethod @parametros
  } catch {
    if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
      return ($_.ErrorDetails.Message | ConvertFrom-Json)
    }
    return $null
  }
}

function EstadoHttp {
  param(
    [string]$Metodo,
    [string]$Ruta,
    [string]$Token = '',
    $Cuerpo = $null
  )

  $parametros = @{ Method = $Metodo; Uri = "$Api$Ruta"; ContentType = 'application/json' }
  if ($Token) { $parametros.Headers = @{ Authorization = "Bearer $Token" } }
  if ($null -ne $Cuerpo) { $parametros.Body = (ConvertTo-Json $Cuerpo -Depth 5) }

  try {
    $respuesta = Invoke-WebRequest @parametros -UseBasicParsing
    return $respuesta.StatusCode
  } catch {
    if ($_.Exception.Response) {
      return [int]$_.Exception.Response.StatusCode
    }
    return 0
  }
}

Write-Host 'Verificacion de instalacion - PowerShell'
Write-Host '----- conexion y acceso -------------------------------'

Comprobar 'GET /api/health' 'conectada' (Solicitar -Metodo GET -Ruta '/api/health').baseDeDatos
Comprobar 'raiz de la API' 'TechMarket API' (Solicitar -Metodo GET -Ruta '/').aplicacion
Comprobar 'rutas sin sesion' 'iniciada' (Solicitar -Metodo GET -Ruta '/api/users').error

$admin = Solicitar -Metodo POST -Ruta '/api/auth/login' -Cuerpo @{ correo = 'admin@techmarket.mx'; clave = 'Admin.2026' }
$cliente = Solicitar -Metodo POST -Ruta '/api/auth/login' -Cuerpo @{ correo = 'alex.garcia@correo.com'; clave = 'Cliente.2026' }

Comprobar 'login administrador' 'administrador' $admin.usuario.rol
Comprobar 'login vendedor' 'vendedor' (Solicitar -Metodo POST -Ruta '/api/auth/login' -Cuerpo @{ correo = 'ventas@nexodigital.mx'; clave = 'Vendedor.2026' }).usuario.rol
Comprobar 'login comprador' 'comprador' $cliente.usuario.rol
Comprobar 'perfil autenticado' 'alex.garcia@correo.com' (Solicitar -Metodo GET -Ruta '/api/auth/me' -Token $cliente.token).usuario.correo
Comprobar 'catalogo de roles' 'administrador' ((Solicitar -Metodo GET -Ruta '/api/roles' -Token $admin.token).roles -join ',')
Comprobar 'CRUD como comprador' 'requiere el rol: administrador' (Solicitar -Metodo GET -Ruta '/api/users' -Token $cliente.token).error

Write-Host '----- usuarios y roles --------------------------------'

Comprobar 'busqueda legitima' 'Pixel Store' (Solicitar -Metodo GET -Ruta '/api/users?busqueda=Pixel' -Token $admin.token).usuarios[0].nombre
ComprobarNumero 'porPagina limitado a 100' 100 (Solicitar -Metodo GET -Ruta '/api/users?porPagina=9999' -Token $admin.token).porPagina

$alta = Solicitar -Metodo POST -Ruta '/api/auth/register' -Cuerpo @{
  nombre = 'Cuenta Verificable'
  correo = $CorreoPrueba
  clave  = $ClavePrueba
  rol    = 'comprador'
}
if ($alta.token) { Escribir 'registro de comprador' 'ok' } else { Escribir 'registro de comprador' 'FALLA (sin token)'; $Script:Fallos += 1 }
Comprobar 'correo duplicado' 'registrado' (Solicitar -Metodo POST -Ruta '/api/auth/register' -Cuerpo @{ nombre = 'Duplicado'; correo = $CorreoPrueba; clave = $ClavePrueba }).error
$falso = Solicitar -Metodo POST -Ruta '/api/auth/register' -Cuerpo @{ nombre = 'Falso Admin'; correo = "falso$([DateTimeOffset]::Now.ToUnixTimeSeconds())@correo.com"; clave = $ClavePrueba; rol = 'administrador' }
Comprobar 'rol privilegiado ignorado' 'comprador' $falso.usuario.rol

$id = $alta.usuario.id
ComprobarNumero 'alta visible en el CRUD' $id (Solicitar -Metodo GET -Ruta "/api/users?busqueda=$([uri]::EscapeDataString($CorreoPrueba))" -Token $admin.token).usuarios[0].id
Comprobar 'edicion de usuario' 'vendedor' (Solicitar -Metodo PUT -Ruta "/api/users/$id" -Token $admin.token -Cuerpo @{ rol = 'vendedor'; nombre = 'Cuenta Verificable' }).usuario.rol
Comprobar 'suspension' 'suspendido' (Solicitar -Metodo PATCH -Ruta "/api/users/$id/status" -Token $admin.token -Cuerpo @{ estado = 'suspendido' }).usuario.estado
Comprobar 'acceso suspendido' 'suspendida' (Solicitar -Metodo POST -Ruta '/api/auth/login' -Cuerpo @{ correo = $CorreoPrueba; clave = $ClavePrueba }).error
Comprobar 'reactivacion' 'activo' (Solicitar -Metodo PATCH -Ruta "/api/users/$id/status" -Token $admin.token -Cuerpo @{ estado = 'activo' }).usuario.estado
Comprobar 'bloqueo del autodesgrado' 'tu propio rol' (Solicitar -Metodo PUT -Ruta '/api/users/1' -Token $admin.token -Cuerpo @{ rol = 'comprador' }).error

Write-Host '----- controles de seguridad ------------------------'

ComprobarNumero 'inyeccion SQL sin resultados' 0 (Solicitar -Metodo GET -Ruta "/api/users?busqueda=$([uri]::EscapeDataString("x' OR 1=1 OR u.correo LIKE 'y"))" -Token $admin.token).total
ComprobarNumero 'comilla sin cerrar sin error' 0 (Solicitar -Metodo GET -Ruta "/api/users?busqueda=$([uri]::EscapeDataString("x' AND"))" -Token $admin.token).total
ComprobarNumero 'UNION SELECT neutralizado' 0 (Solicitar -Metodo GET -Ruta "/api/users?busqueda=$([uri]::EscapeDataString("' UNION SELECT id, correo FROM usuarios --"))" -Token $admin.token).total
Comprobar 'IDOR: el perfil ignora el parametro' 'alex.garcia@correo.com' (Solicitar -Metodo GET -Ruta '/api/auth/me?usuario_id=1' -Token $cliente.token).usuario.correo

$lista = Solicitar -Metodo GET -Ruta '/api/users?porPagina=100' -Token $admin.token
ComprobarNumero 'el hash de la clave no se expone' 0 ((ConvertTo-Json $lista -Depth 6 | Select-String -Pattern 'scrypt' -AllMatches).Matches.Count)

$encabezados = Invoke-WebRequest -UseBasicParsing -Uri "$Api/api/health"
Comprobar 'cabecera X-Content-Type-Options' 'nosniff' ($encabezados.Headers['X-Content-Type-Options'] -join '')
Comprobar 'cabecera X-Frame-Options' 'DENY' ($encabezados.Headers['X-Frame-Options'] -join '')
Comprobar 'cabecera Cache-Control' 'no-store' ($encabezados.Headers['Cache-Control'] -join '')
if ($encabezados.Headers.Keys -contains 'X-Powered-By') {
  Escribir 'X-Powered-By ausente' 'FALLA (el encabezado aparece)'
  $Script:Fallos += 1
} else {
  Escribir 'X-Powered-By ausente' 'ok'
}

ComprobarNumero 'primer intento fallido' 401 (EstadoHttp -Metodo POST -Ruta '/api/auth/login' -Cuerpo @{ correo = $CorreoPrueba; clave = 'Fallida.0001' })
ComprobarNumero 'segundo intento fallido bloquea' 429 (EstadoHttp -Metodo POST -Ruta '/api/auth/login' -Cuerpo @{ correo = $CorreoPrueba; clave = 'Fallida.0002' })
ComprobarNumero 'el bloqueo aplica aunque acierte' 429 (EstadoHttp -Metodo POST -Ruta '/api/auth/login' -Cuerpo @{ correo = $CorreoPrueba; clave = $ClavePrueba })
Comprobar 'desbloqueo administrativo' 'desbloqueada' (Solicitar -Metodo POST -Ruta "/api/users/$id/unlock" -Token $admin.token).mensaje
ComprobarNumero 'acceso restablecido' 200 (EstadoHttp -Metodo POST -Ruta '/api/auth/login' -Cuerpo @{ correo = $CorreoPrueba; clave = $ClavePrueba })
Comprobar 'ruta desconocida' 'no existe' (Solicitar -Metodo GET -Ruta '/api/no-existe').error
Comprobar 'token inventado' 'iniciada' (Solicitar -Metodo GET -Ruta '/api/auth/me' -Token 'no-es-un-token').error

Write-Host '----- limpieza -------------------------------------'

Solicitar -Metodo POST -Ruta '/api/auth/logout' -Token $cliente.token | Out-Null
Comprobar 'token revocado al cerrar sesion' 'iniciada' (Solicitar -Metodo GET -Ruta '/api/auth/me' -Token $cliente.token).error
ComprobarNumero 'cuenta de prueba eliminada' 204 (EstadoHttp -Metodo DELETE -Ruta "/api/users/$id" -Token $admin.token)
EstadoHttp -Metodo DELETE -Ruta "/api/users/$($falso.usuario.id)" -Token $admin.token | Out-Null
ComprobarNumero 'el historial protege la cuenta' 409 (EstadoHttp -Metodo DELETE -Ruta '/api/users/5' -Token $admin.token)

Write-Host '-----------------------------------------------------'
if ($Script:Fallos -eq 0) {
  Write-Host 'Instalacion verificada: todos los chequeos pasaron.'
} else {
  Write-Host "Instalacion con $($Script:Fallos) chequeo(s) fallido(s). Revisa el contenedor de PostgreSQL y el archivo .env."
}

exit $Script:Fallos
