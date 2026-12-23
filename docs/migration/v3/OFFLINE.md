# Diccionarios sin conexión

Los diccionarios descargados se pueden abrir desde el catálogo o el selector del diccionario. El navegador guarda cada copia por separado. La primera descarga fija una revisión de destino y aplica páginas validadas en transacciones locales. Una descarga pausada se muestra como pendiente hasta que alcanza una revisión completa. Quitar una copia elimina sus entradas y conserva los borradores. Los cambios de otra pestaña se detectan por la revisión y la generación de la copia.

El manifiesto sigue en `/manifest.webmanifest`, con `id`, `scope` y `start_url` en `./`. El service worker conserva `/sw.js` y el alcance raíz. La versión del shell incluye HTML y recursos de la misma compilación. IndexedDB sigue usando la base `kogui-dictionaries` en su versión 1 con los mismos almacenes. El service worker conserva una semilla de Kogui que aún exista en una caché anterior. Las instalaciones antiguas con datos locales reconocibles abren `/kogui-es` en su primer arranque actualizado. Una instalación nueva abre `/list`, y la aplicación recuerda el último diccionario disponible que se usó en modo instalado. Las visitas normales al navegador abren la portada y las rutas directas mantienen su destino.

Algunas versiones de Safari y lanzadores del sistema conservan el nombre o el icono que tenían al crear el acceso. La plataforma no ofrece una señal uniforme para distinguir una instalación antigua cuyo almacenamiento se borró de una instalación nueva. En ese caso se abre el catálogo. Otros orígenes tienen almacenamiento independiente.

## Política de cuotas

La implementación utiliza D1 para consultar el estado y la revisión efectiva de cada diccionario y obtener cambios ordenados. Una copia al día requiere únicamente la lectura del registro del diccionario. Las páginas acotan el número de cambios y los bytes acumulados de sus entradas. La primera entrada de una página se entrega completa para mantener la compatibilidad con entradas grandes publicadas antes del límite. El cliente reintenta los fallos temporales con espera creciente y variación, y conserva la búsqueda local si el servicio se agota. Las descargas iniciadas desde el catálogo tienen pausa y reintento explícito.

Los recursos estáticos se sirven directamente. El service worker guarda el shell coherente y conserva la semilla estática antigua para la migración. IndexedDB guarda las copias publicadas y sus metadatos. El service worker y IndexedDB mantienen fuera de estas copias las respuestas de cuentas, sesiones, solicitudes y administración.

Antes del hito, la cuenta mostraba 1.424 solicitudes Workers de 100.000 y D1 mostraba 958.160 filas leídas de 5.000.000, 78.250 escritas de 100.000 y 11,59 MB de almacenamiento de 5 GB. La cuota es de la cuenta y el uso observado incluye la verificación de migraciones. La zona de producción mostraba el plan Free Website, con el subdominio alternativo del Worker desactivado, y sin reglas desplegadas en la fase de límites HTTP. La protección estándar de Cloudflare y los límites de aplicación son las primeras defensas. Los cambios de seguridad o configuración en producción siguen sujetos al permiso de despliegue. Un pico de tráfico, el uso combinado de la cuenta o una limpieza de almacenamiento del navegador todavía pueden reducir la disponibilidad.

- [Precios de Workers](https://developers.cloudflare.com/workers/platform/pricing/)
- [Precios de D1](https://developers.cloudflare.com/d1/platform/pricing/)
- [Límites de KV](https://developers.cloudflare.com/kv/platform/limits/)
- [Coherencia y caché de KV](https://developers.cloudflare.com/kv/concepts/how-kv-works/)

### Comparación D1 y KV

Después de compilar, `node scripts/benchmark-offline-cache.cjs` ejecuta 25 repeticiones por caso con D1 y KV locales de Miniflare, usando entradas de la semilla vigente. El candidato lee primero el estado y la revisión en D1 y busca en KV un artefacto por diccionario, intervalo y revisión. La prueba precarga los artefactos para medir el mejor caso de aciertos. Un fallo, ausencia, intervalo obsoleto o contenido inválido recurre a D1. Una suspensión bloquea el acceso antes de consultar KV.

| Carga | Filas D1 con el método directo | Filas D1 con acierto de KV | Lecturas de KV | Mediana local directa / KV |
|---|---:|---:|---:|---:|
| Revisión al día | 1 | 1 | 0 | 2,32 / 2,27 ms |
| Diccionario vacío | 1 | 1 | 0 | 2,21 / 2,16 ms |
| Un cambio | 6 | 1 | 1 | 4,70 / 3,16 ms |
| Semilla de Kogui y siete cambios | 30 | 1 | 1 | 8,55 / 6,81 ms |
| Una página de historial masivo | 802 | 1 | 1 | 5,59 / 4,75 ms |

Estos tiempos describen el emulador local. La latencia de red en producción queda fuera de la medición. La cifra de filas incluye el cálculo del límite de bytes. Una consulta de actualización común y un diccionario vacío ya completan su verificación con una sola fila. La semilla inicial de 26.010 entradas se sirve como recurso estático y la búsqueda normal se ejecuta en el dispositivo. Acorde con la demanda actual, se mantiene D1 sin un servicio adicional de distribución. Los máximos ahorros de KV se dan en páginas masivas calientes. Mantenerlas precalculadas requeriría un proceso de publicación, reintentos y limpieza, margen para las 1.000 escrituras diarias del nivel gratuito, y cobertura de variantes de intervalo. Un historial masivo de 26.000 cambios tendría un coste aproximado de 104.000 filas D1 por descarga fría si todo el historial se comportara como la página masiva simulada. Esa carga merece una medición específica cuando se prueben las importaciones del siguiente hito.

### Instalación

La guía de pantalla de inicio sigue el flujo de Safari y la instalación compatible del navegador. La confirmación proviene del navegador y la aplicación detecta el modo instalado cuando el sistema expone la señal. [Guía de Safari en iPhone](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27) · [Instalación desde la interfaz](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Trigger_install_prompt)
