# Diccionario Kogui/Español

PWA de búsqueda sin conexión con contribuciones, revisión y administración de permisos. La aplicación usa HTML, CSS y JavaScript, un Worker de Cloudflare en TypeScript y una base de datos D1.

## Cómo funciona

| Rol | Permisos |
|---|---|
| Visitante | Buscar en el diccionario y consultarlo sin conexión después de la primera carga |
| Lector | Iniciar sesión, proponer palabras, correcciones y traducciones, revisar el estado de sus propuestas y editarlas mientras estén abiertas |
| Editor | Lo anterior, publicar cambios directamente y aprobar o denegar propuestas ajenas |
| Administrador | Lo anterior, aprobar de inmediato, cerrar propuestas sin aplicarlas y asignar o retirar permisos de editor |

Dos editores distintos deben aprobar la misma versión para aplicarla automáticamente. Una denegación es una revisión que puede modificarse mientras la propuesta siga abierta. El administrador puede cerrarla mediante una acción independiente. Editar una propuesta crea otra versión y reinicia sus aprobaciones. Si cambió la entrada original, se requiere actualizar la referencia antes de aplicar la propuesta. No se incluye la eliminación de entradas.

D1 guarda entradas con múltiples traducciones, permisos por diccionario, propuestas, revisiones y cambios publicados. Hay un administrador por diccionario después de su inicialización. La interfaz actual contiene solo Kogui/Español. La creación de otros diccionarios queda para una etapa posterior.

## Requisitos

- Node.js 22 o posterior y npm
- Python 3 para las pruebas de integración locales
- Una cuenta de Cloudflare para desplegar y una aplicación OAuth de Google para iniciar sesión

## Desarrollo local

### Pruebas manuales con cuentas locales

```sh
npm ci
npm run qa
```

Abre [http://localhost:8787/qa](http://localhost:8787/qa) para elegir visitante, lector, dos editores o administrador. La primera ejecución prepara una base D1 local independiente con el diccionario inicial. No se necesitan credenciales de Google para estas cuentas de prueba.

Vuelve a `/qa` para cambiar de cuenta. Para revisar desde dos cuentas al mismo tiempo, usa perfiles de navegador separados. Las sesiones de un mismo perfil se comparten entre pestañas. Los cambios se conservan en la base local de QA. Esta configuración es solo para pruebas locales y nunca debe desplegarse.

### Desarrollo con Google OAuth

```sh
npm ci
npm test
npm run db:local
npm run db:seed:local
npm run dev
```

Abre la dirección que muestre Wrangler, normalmente `http://localhost:8787`. Si cambias archivos de `src/`, ejecuta `npm run build` antes de recargar el servidor de desarrollo.

La búsqueda funciona sin credenciales de Google. Para probar las cuentas y los permisos desde el navegador, configura OAuth como se explica a continuación.

## Google OAuth

1. En Google Cloud Console, crea un cliente OAuth de tipo aplicación web. Configura la pantalla de consentimiento y los usuarios de prueba si la aplicación está en modo de prueba.
2. Registra como URI de redirección exacta `http://localhost:8787/api/auth/callback` para desarrollo. Para producción agrega `https://TU-WORKER.workers.dev/api/auth/callback`, o la dirección HTTPS del dominio que utilices.
3. Coloca el ID público del cliente en `GOOGLE_CLIENT_ID` de `wrangler.jsonc`.
4. Copia `.dev.vars.example` a `.dev.vars` y escribe allí el secreto de cliente para desarrollo. No lo incluyas en Git.
5. En producción configura el secreto con el comando siguiente después de crear el Worker.

```sh
npx --yes wrangler@4 secret put GOOGLE_CLIENT_SECRET
```

El servidor usa el flujo de código con PKCE, estado y nonce. Verifica la firma, emisor, audiencia y vencimiento del ID token. La sesión se guarda en una cookie HttpOnly y Secure en HTTPS. Los permisos se consultan en D1 en cada operación protegida.

## Despliegue

Los comandos remotos modifican recursos de tu cuenta de Cloudflare. Ejecuta primero la preparación local y confirma la cuenta y base de datos seleccionadas por Wrangler.

```sh
npx --yes wrangler@4 login
npx --yes wrangler@4 d1 create kogui-dictionary
```

Copia el `database_id` recibido a `wrangler.jsonc` en lugar del UUID de ceros. Configura `APP_ORIGIN` con el origen HTTPS exacto del Worker, sin barra final, y `GOOGLE_CLIENT_ID` con el ID público. Si aún no conoces la dirección `workers.dev`, puedes realizar un primer despliegue, consultar la URL y actualizar la configuración antes de habilitar el inicio de sesión.

```sh
npm run db:remote
npm run db:seed:remote
npm run deploy
npx --yes wrangler@4 secret put GOOGLE_CLIENT_SECRET
```

La importación inicial usa archivos pequeños y se puede reintentar. Revisa los límites de escritura de tu plan si se detiene. Usa la importación solo para inicializar la base. El archivo `data/kogui-seed.json` fija los identificadores de las 26.010 entradas originales. No lo regeneres después del despliegue. Los cambios posteriores se guardan en D1 y se sincronizan por revisión.

### Asignar el primer administrador

La persona administradora inicia sesión una vez. Un operador con acceso a D1 identifica su UUID y comprueba que corresponde a la cuenta correcta.

```sh
npx --yes wrangler@4 d1 execute kogui-dictionary --remote --command "SELECT id,display_name,email FROM users ORDER BY created_at DESC LIMIT 20"
npm run --silent admin:sql -- UUID_DEL_USUARIO > /tmp/kogui-admin.sql
npx --yes wrangler@4 d1 execute kogui-dictionary --remote --file /tmp/kogui-admin.sql
```

El script solo asigna el administrador si aún no existe y el usuario ya pertenece al diccionario. Comprueba el resultado del `SELECT`. Para desarrollo sustituye `--remote` por `--local`. La interfaz permite al administrador promover o degradar editores. La transferencia o recuperación de la cuenta administradora requiere una operación controlada del operador de la base de datos.

## Funcionamiento sin conexión

El service worker guarda la interfaz y la copia inicial. IndexedDB conserva las entradas y la última revisión sincronizada. Al recuperar la conexión, la aplicación descarga los cambios posteriores en páginas y guarda cada página de forma atómica. Los borradores se pueden guardar en el dispositivo. Enviar propuestas, publicar cambios, revisar y administrar permisos requiere conexión.

El navegador puede borrar almacenamiento local según su política. La primera carga requiere conexión. Las copias de datos y los borradores locales no están cifrados por la aplicación, así que evita guardar borradores sensibles en dispositivos compartidos.

## Copias de seguridad

Exporta D1 periódicamente y guarda el archivo en una ubicación privada. La exportación puede incluir datos de usuarios y sesiones. No lo publiques en Git.

```sh
npx --yes wrangler@4 d1 export kogui-dictionary --remote --output ./kogui-backup.sql
```

## Pruebas y límites

`npm test` compila TypeScript y ejecuta pruebas de revisión, permisos, aislamiento, conflictos, autenticación y sincronización. Las pruebas de API usan un adaptador SQLite transaccional. La autenticación real con Google y el entorno Cloudflare requieren una prueba posterior con tus credenciales y recursos.

La versión de `jose` instalada para las pruebas locales es 5.2.3. Antes de publicar, actualiza a la versión mayor mantenida y vuelve a ejecutar las pruebas y la auditoría de dependencias.

```sh
npm install jose@^6
npm audit
npm test
```

Workers y D1 tienen cuotas gratuitas. Si se supera una cuota diaria, las operaciones de API pueden fallar hasta que se restablezca. La búsqueda local y los recursos estáticos siguen disponibles cuando sus copias están almacenadas. Revisa el consumo en Cloudflare y prueba el tiempo de CPU de autenticación antes de abrir el servicio al público.

Documentación oficial

- [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/)
- [D1 y sus límites](https://developers.cloudflare.com/d1/platform/limits/)
- [Precios de D1](https://developers.cloudflare.com/d1/platform/pricing/)
- [Comandos de D1](https://developers.cloudflare.com/d1/cli-commands/)
- [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)

El formulario anterior de Google y sus scripts se conservan en el repositorio como referencia. La aplicación publicada utiliza el flujo de propuestas de D1.
