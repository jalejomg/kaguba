# Kaugian — Diccionarios colaborativos

PWA de diccionarios multilingües con búsqueda sin conexión, contribuciones y revisión. Kogui/Español conserva su vocabulario y su identidad. La interfaz usa Preact, TypeScript estricto, Vite y CSS nativo. La API usa Hono en un Worker de Cloudflare en TypeScript y una base de datos D1.

## Cómo funciona

| Rol | Permisos |
|---|---|
| Visitante | Buscar en el diccionario y consultarlo sin conexión después de la primera carga |
| Lector | Iniciar sesión, proponer palabras, correcciones y traducciones, revisar el estado de sus propuestas y editarlas mientras estén abiertas |
| Editor | Lo anterior, publicar cambios directamente y aprobar o denegar propuestas ajenas |
| Administrador | Lo anterior, aprobar de inmediato, cerrar propuestas sin aplicarlas y asignar o retirar permisos de editor |

Dos editores distintos deben aprobar la misma versión para aplicarla automáticamente. Una denegación es una revisión que puede modificarse mientras la propuesta siga abierta. El administrador puede cerrarla mediante una acción independiente. Editar una propuesta crea otra versión y reinicia sus aprobaciones. Si cambió la entrada original, se requiere actualizar la referencia antes de aplicar la propuesta. No se incluye la eliminación de entradas.

D1 guarda entradas con múltiples traducciones, permisos por diccionario, propuestas, revisiones y cambios publicados. Cada diccionario activo se puede consultar sin iniciar sesión. En el catálogo se pueden solicitar nuevos pares, con inicio de sesión para enviar la solicitud. Los diccionarios aprobados comienzan vacíos y tienen un administrador. Los administradores pueden importar palabras publicadas de otro diccionario con el mismo idioma principal. La importación conserva entradas y traducciones propias de cada diccionario.

El catálogo está en `/list` y Kogui/Español sigue disponible en `/kogui-es`. El logotipo abre el catálogo y el par de idiomas abre el selector, con las descargas primero. Consulta el [estado de Kaugian v3](docs/migration/v3/STATUS.md) para verificar qué versión está desplegada en cada entorno.

## Requisitos

- Node.js 22.19 o posterior y npm
- Python 3 para las pruebas de integración locales
- Una cuenta de Cloudflare para desplegar y una aplicación OAuth de Google para iniciar sesión

## Desarrollo local

### Interfaz

```sh
npm ci
npm run dev:frontend
npm run typecheck:frontend
npm run build
```

Vite sirve la interfaz y el diccionario inicial con recarga en caliente. Usa `npm run qa` para trabajar con la API y las cuentas de prueba en el mismo origen. El modo Vite no registra el service worker.

`src/app/` reúne la aplicación. `src/features/` contiene búsqueda, cuenta, tema y contribuciones. `src/infrastructure/api.ts` concentra los contratos y las solicitudes HTTP. `src/pwa/` contiene el service worker y su registro. La compilación genera `public/` con recursos versionados de Vite y conserva las rutas del manifiesto, el diccionario y el service worker. El objetivo de compilación es Safari 15 y Chrome 90. Los formularios con diálogos nativos requieren Safari 15.4 o posterior.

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

Abre la dirección que muestre Wrangler, normalmente `http://localhost:8787`. Si cambias archivos de `src/`, ejecuta `npm run build:frontend` antes de recargar el servidor de desarrollo.

La búsqueda funciona sin credenciales de Google. Para probar las cuentas y los permisos desde el navegador, configura OAuth como se explica a continuación.

### Arquitectura de la API

`backend/worker.ts` entrega los recursos estáticos y delega las rutas de `/api/` a Hono. `backend/app.ts` registra los módulos de autenticación, plataforma, diccionarios, miembros, contribuciones e importación de vocabulario. `backend/http/` concentra las comprobaciones de origen, sesión e identificadores, la lectura acotada de JSON y la conversión de errores a respuestas. Las rutas públicas de diccionario no consultan sesiones.

Los servicios de cada módulo consultan D1 mediante sentencias preparadas. Conserva los lotes atómicos al cambiar propuestas, revisiones y permisos. La publicación pasa por `applied_changes` para que los disparadores de D1 comprueben versiones, permisos y aprobaciones y registren la revisión publicada. `backend/auth.ts` conserva el flujo de Google y las sesiones. `backend/qa-worker.ts` crea sesiones únicamente en QA local.

Ejecuta `npm test` para compilar y probar los contratos HTTP, OAuth con respuestas simuladas y transacciones SQLite. `npm run test:e2e` incluye pruebas de concurrencia sobre D1 local y regresiones de la interfaz y la PWA. El registro de resultados y despliegues está en [la documentación de migración](docs/migration/backend/VALIDATION.md).

### Contratos Hono RPC

`src/infrastructure/api.ts` ofrece los métodos que usan los componentes. Su cliente Hono RPC infiere parámetros, entradas y respuestas de `AppType` mediante una importación de tipo. El código del servidor se ejecuta en el Worker. Las solicitudes siguen usando Fetch del mismo origen, credenciales de sesión, cancelación y los límites de 12 segundos para la API y 10 segundos para sincronización.

Al agregar una ruta, registra su método en el módulo de la función y utiliza una respuesta JSON tipada con su código HTTP explícito. Lee el JSON mediante `validatedJson` para conservar el límite de bytes y aplica las comprobaciones de permisos y de dominio antes de realizar escrituras. Adapta la fachada y su validador de respuesta cuando cambie un contrato. La sincronización valida cada página antes de guardarla.

`npm run typecheck:frontend` incluye las pruebas de contrato en `tests/types/rpc.test.ts`. `npm test` prueba además URLs, métodos, cuerpos, errores y cancelación mediante Fetch simulado. Consulta los [resultados de la migración RPC](docs/migration/rpc/VALIDATION.md) para ver el alcance de las verificaciones.

## Google OAuth

1. En Google Cloud Console, crea un cliente OAuth de tipo aplicación web. Configura la pantalla de consentimiento y los usuarios de prueba si la aplicación está en modo de prueba.
2. Registra como URI de redirección exacta `http://localhost:8787/api/auth/callback` para desarrollo. Para producción agrega `https://kaugian.com/api/auth/callback`.
3. Coloca el ID público del cliente en `GOOGLE_CLIENT_ID` de `wrangler.jsonc`.
4. Copia `.dev.vars.example` a `.dev.vars` y escribe allí el secreto de cliente para desarrollo. No lo incluyas en Git.
5. En producción configura el secreto con el comando siguiente después de crear el Worker.

```sh
npx --yes wrangler@4 secret put GOOGLE_CLIENT_SECRET
```

El servidor usa el flujo de código con PKCE, estado y nonce. Verifica la firma, emisor, audiencia y vencimiento del ID token. La sesión se guarda en una cookie HttpOnly y Secure en HTTPS. Los permisos se consultan en D1 en cada operación protegida.

## Despliegue automático

El Worker de producción es `kogui-dictionary` y usa la base D1 del mismo nombre. La configuración de ambos está en `wrangler.jsonc`. El Worker de pruebas y su base `kogui-dictionary-preview` se mantienen separados.

En Cloudflare, abre **Workers & Pages**, selecciona `kogui-dictionary` y conecta el repositorio desde **Settings → Builds**. Autoriza la aplicación de Cloudflare en GitHub para `jalejomg/kaugian`. Configura la rama de producción como `main`, el directorio raíz como `/`, el comando de compilación como `npm test` y el comando de despliegue como `npm run deploy:production`. Desactiva las vistas previas automáticas si no se necesitan.

El token de compilación necesita permisos de escritura para Workers y D1 en la cuenta de producción. Si el token generado automáticamente no permite D1, selecciona un token de usuario con los permisos necesarios en la configuración de Builds. Los secretos del token se guardan en Cloudflare.

Cada actualización de `main` ejecuta las pruebas, aplica las migraciones pendientes de D1 y despliega el Worker. Una prueba o migración fallida detiene el despliegue. Las migraciones deben ser compatibles con la versión del Worker que sigue en servicio hasta que termine el despliegue. La importación inicial del diccionario se realiza una sola vez y queda fuera del proceso automático.

Para el lanzamiento de v3, sigue el [procedimiento de producción y recuperación](docs/migration/v3/PRODUCTION.md) y los permisos registrados en el [estado de la migración](docs/migration/v3/STATUS.md).

### Google en producción

En el cliente OAuth de Google Cloud Console, verifica que `https://kaugian.com/api/auth/callback` figure entre las URI de redirección autorizadas. Conserva las URI de desarrollo y pruebas que sigas usando.

En **Settings → Variables and Secrets** del Worker de producción, guarda `GOOGLE_CLIENT_SECRET` como secreto. El ID público del cliente y el origen están en `wrangler.jsonc`. Después del primer inicio de sesión, asigna el administrador siguiendo la sección siguiente.

### Despliegue manual

Los comandos remotos modifican recursos de tu cuenta de Cloudflare. Confirma la cuenta y la base seleccionadas por Wrangler antes de ejecutarlos.

```sh
npx wrangler login
npm run deploy
```

La importación inicial ya está preparada para la base de producción. Para inicializar otra base vacía, revisa el destino antes de ejecutar `npm run db:seed:remote`. El archivo `data/kogui-seed.json` fija los identificadores de las 26.010 entradas originales. No lo regeneres después del despliegue. Los cambios posteriores se guardan en D1 y se sincronizan por revisión.

### Asignar el primer administrador

La persona administradora inicia sesión una vez. Un operador con acceso a D1 identifica su UUID y comprueba que corresponde a la cuenta correcta.

```sh
npx --yes wrangler@4 d1 execute kogui-dictionary --remote --command "SELECT id,display_name,email FROM users ORDER BY created_at DESC LIMIT 20"
npm run --silent admin:sql -- UUID_DEL_USUARIO > /tmp/kogui-admin.sql
npx --yes wrangler@4 d1 execute kogui-dictionary --remote --file /tmp/kogui-admin.sql
```

El script solo asigna el administrador si aún no existe y el usuario ya pertenece al diccionario. Comprueba el resultado del `SELECT`. Para desarrollo sustituye `--remote` por `--local`. La interfaz permite al administrador conceder y revocar permisos de edición. El administrador de plataforma puede transferir un diccionario a una cuenta verificada. La asignación inicial del administrador de plataforma se realiza por separado y queda registrada en la auditoría.

## Funcionamiento sin conexión

El service worker guarda la interfaz. IndexedDB conserva por separado las entradas y la última revisión de cada diccionario descargado. Al recuperar la conexión, la aplicación descarga los cambios del diccionario activo en páginas y guarda cada página de forma atómica. Quitar una copia del catálogo conserva los borradores. Enviar propuestas, publicar cambios, revisar, importar vocabulario y administrar permisos requiere conexión. Consulta [Diccionarios sin conexión](docs/migration/v3/OFFLINE.md).

La búsqueda usa la copia local con un índice normalizado en memoria y muestra hasta 100 resultados. El archivo `dictionary.json` se sirve aparte del código de la interfaz. Si se publica una versión nueva, el service worker espera el cierre de las pestañas que usan la versión anterior antes de sustituir su caché.

Para probar la PWA, inicia `npm run qa` en un perfil de navegador de prueba. Abre el diccionario una vez con conexión, espera a que el service worker controle la página, activa el modo sin conexión y recarga. Usa `npm run test:e2e` para comprobar también la actualización desde una compilación de la interfaz original en un origen desechable.

El navegador puede borrar almacenamiento local según su política. La primera carga requiere conexión. Las copias de datos y los borradores locales no están cifrados por la aplicación, así que evita guardar borradores sensibles en dispositivos compartidos.

## Copias de seguridad

Exporta D1 periódicamente y guarda el archivo en una ubicación privada. La exportación puede incluir datos de usuarios y sesiones. No lo publiques en Git.

```sh
npx --yes wrangler@4 d1 export kogui-dictionary --remote --output ./kogui-backup.sql
```

## Pruebas y límites

`npm test` verifica los tipos, genera la interfaz y ejecuta las pruebas de búsqueda, persistencia, revisión, permisos, aislamiento, conflictos, autenticación y sincronización. Las pruebas de API usan un adaptador SQLite transaccional.

```sh
npx playwright install chromium webkit
npm run test:e2e
```

Playwright ejecuta los flujos de cuentas y la PWA en Chromium de escritorio y WebKit con pantalla de iPhone. Usa una base D1 local desechable y un puerto independiente de `npm run qa`. Las pruebas de actualización construyen la interfaz original desde el historial de Git. Si usas un clon superficial, trae primero el commit base documentado en [el plan de migración](docs/migration/frontend/PLAN.md). La instalación en teléfonos físicos y el inicio de sesión real con Google requieren pruebas manuales.

La verificación de tokens usa `jose` 6 con Web Crypto. Ejecuta `npm audit` para revisar los avisos de seguridad del árbol de dependencias de npm.

Workers y D1 tienen cuotas gratuitas. Si se supera una cuota diaria, las operaciones de API pueden fallar hasta que se restablezca. La búsqueda local y los recursos estáticos siguen disponibles cuando sus copias están almacenadas. Revisa el consumo en Cloudflare y prueba el tiempo de CPU de autenticación antes de abrir el servicio al público.

Documentación oficial

- [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/)
- [D1 y sus límites](https://developers.cloudflare.com/d1/platform/limits/)
- [Precios de D1](https://developers.cloudflare.com/d1/platform/pricing/)
- [Comandos de D1](https://developers.cloudflare.com/d1/cli-commands/)
- [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)

## Guías

Las guías de instalación y uso están en [guides](guides/).
