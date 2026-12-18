# Diccionario Kogui/Español

Sitio estático y adaptable a móviles para buscar en ambas columnas de `dictionary/diccionario_kogui.csv`. La búsqueda se actualiza al escribir, encuentra coincidencias parciales en la palabra y su traducción, e ignora mayúsculas y tildes. Las entradas sin traducción se conservan.

## Estructura

- `src/` contiene la página web, sus estilos, scripts, manifiesto e iconos.
- `dictionary/` contiene el CSV y el script de extracción de palabras desde PDF.

## Tema y conexión

El botón de la esquina superior derecha cambia entre el modo claro y el oscuro. La elección se guarda en el dispositivo. Si no hay una elección guardada, se usa el tema del sistema.

Antes de abrir el formulario, el sitio comprueba la conexión con el CSV remoto de GitHub. Si no puede verificarla en cinco segundos, muestra un aviso y permite reintentar. La búsqueda sigue disponible sin conexión después de cargar el diccionario.

## Ejecutar en localhost

Desde la raíz del repositorio, inicia un servidor estático:

```sh
python3 -m http.server 8000
```

Abre <http://localhost:8000/src/>. El servidor debe servir la raíz del repositorio para que la página pueda acceder al CSV de `dictionary/`. Se necesita un servidor local porque los navegadores no permiten instalar un service worker desde una página abierta como archivo. La primera visita necesita conexión: el sitio descarga el CSV, guarda una copia en `localStorage` y el service worker almacena los recursos para visitas posteriores sin conexión.

## Actualizar el diccionario

Edita `dictionary/diccionario_kogui.csv` y conserva los encabezados `word,Español`. Al publicar los cambios en la rama `main` de este repositorio público, el sitio intentará leer la versión actual desde GitHub; si esa descarga no está disponible, usará el CSV incluido en el mismo sitio. Las sugerencias se revisan antes de editar el CSV.

## Configurar el formulario de sugerencias

El sitio abre el formulario de Google configurado en `src/suggestion-form-config.js`. Actualmente usa el enlace prellenado y conserva el enlace público como alternativa. El formulario pide una palabra obligatoria y permite añadir un significado y comentarios opcionales. No modifica el CSV automáticamente.

### Usar un formulario existente

Para prellenar los datos de cada sugerencia, abre el formulario en modo edición. En el menú de tres puntos, elige **Prellenar formulario** y escribe estos valores en las tres preguntas, en orden

1. `__KOGUI_WORD__`
2. `__KOGUI_MEANING__`
3. `__KOGUI_COMMENTS__`

Genera el enlace sin acortarlo y pégalo en `window.KOGUI_SUGGESTION_FORM_TEMPLATE` dentro de `src/suggestion-form-config.js`. Sin esa configuración, el sitio redirige al enlace público y la persona escribe los datos manualmente. Comprueba el acceso sin sesión en una ventana privada.

### Crear otro formulario

1. Abre [Google Apps Script](https://script.google.com/) y crea un proyecto nuevo.
2. Copia el contenido de `scripts/crear-formulario-sugerencias.gs` en el editor y guarda el proyecto.
3. Ejecuta `crearFormularioSugerencias` y autoriza el acceso a Google Forms. El registro muestra el enlace de edición y una línea de configuración. Si vuelves a ejecutar la función en el mismo proyecto, reutilizará el formulario.
4. Abre el enlace de edición. En la configuración de acceso de encuestados, selecciona **Cualquier persona con el enlace** y publica el formulario. Comprueba que no se recopilen correos ni se limite a una respuesta. Las cuentas de una organización pueden impedir el acceso anónimo.
5. Copia la línea `window.KOGUI_SUGGESTION_FORM_TEMPLATE = ...;` del registro y úsala para reemplazar la asignación en `src/suggestion-form-config.js`.
6. Recarga el sitio y prueba el enlace en una ventana privada sin iniciar sesión. Puedes activar las notificaciones desde **Respuestas** en el formulario.

Evita cambiar los títulos o tipos de las preguntas creadas por el script. Si creas otro formulario, genera y copia su propia configuración. Las sugerencias requieren conexión. El enlace prellenado contiene la palabra y la traducción seleccionadas, que se comparten con Google al abrir el formulario.

Para ejecutar las pruebas locales de la interfaz y los enlaces, usa `node --test tests/*.test.js` desde la raíz del repositorio.

## Instalar como PWA

- **Android:** abre el sitio en Chrome y elige «Instalar aplicación» o «Añadir a pantalla de inicio» en el menú del navegador.
- **iPhone/iPad:** abre el sitio en Safari, toca Compartir y elige «Añadir a pantalla de inicio».
- Para instalar en un teléfono desde un sitio publicado, debe servirse por HTTPS. `localhost` es una excepción segura para probar en el mismo dispositivo; una dirección local de red no siempre habilita la instalación ni el modo sin conexión.
- Abre el sitio al menos una vez con conexión antes de usarlo sin conexión. En iOS, la instalación y las opciones disponibles dependen de la versión del sistema y del navegador.
