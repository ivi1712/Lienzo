# Lienzo · Visor OneNote

Aplicación web en React, TypeScript y Vite para abrir secciones y exportaciones de OneNote en un lienzo interactivo. El archivo se analiza en el navegador y los apuntes conservan su estructura HTML, de modo que el texto sigue siendo seleccionable, buscable y nítido al ampliar.

## Instalación y ejecución

Requiere Node.js 22.18 o posterior.

```sh
npm ci
npm run dev
```

Abre la dirección que muestra Vite. Selecciona o arrastra un archivo `.mht`, `.mhtml` o `.one`. También puedes pulsar **Abrir archivo de ejemplo** o importar [public/ejemplo.mht](public/ejemplo.mht). El ejemplo incluye CSS e imagen incrustados, una tabla, MathML, texto repetido para practicar la búsqueda y una tarjeta situada a la izquierda del origen.

- **Lienzo.** Arrastra con el ratón o con un dedo. Usa la rueda sobre el punto que quieras ampliar o separa dos dedos. Los botones inferiores permiten ajustar la vista, volver al encuadre inicial y activar pantalla completa.
- **Texto.** Pulsa **Seleccionar texto** para usar la selección nativa con el ratón. En el buscador, usa **Enter** para avanzar y **Mayús + Enter** para retroceder. **Ctrl + F** o **⌘ + F** abre el buscador del visor cuando la aplicación tiene el foco.
- **Minimapa.** Pulsa en su superficie para centrar la vista. Los botones junto al buscador permiten ocultarlo y alternar la cuadrícula.
- **Avisos.** Si la importación detecta elementos que no puede recuperar o elementos activos que ha retirado, la barra superior muestra el número de avisos.

## Abrir una sección de OneNote (.one)

Selecciona o arrastra el archivo `.one` del mismo modo que un `.mht`. El analizador integrado lee la sección directamente en un worker del navegador. La importación también funciona en una publicación estática del visor. Las páginas de la sección se eligen en la barra superior y **Exportar página web** descarga la página seleccionada.

El visor recupera las posiciones, el texto, las imágenes y las tablas de las secciones compatibles. Los trazos se reproducen como gráficos vectoriales con anchura constante por trazo. La presión, algunas fórmulas, los adjuntos y los formatos de imagen no compatibles pueden requerir OneNote. Las secciones protegidas con contraseña no se pueden importar.

## Abrir por enlace

Añade `?archivo=` a la URL de Lienzo para cargar automáticamente un archivo alojado. Por ejemplo, `/?archivo=ejemplo.mht` abre el archivo de ejemplo. Una ruta relativa se resuelve desde la carpeta donde está publicado Lienzo.

Para un sitio externo, usa la URL directa de descarga y codifícala como valor del parámetro. Puedes construir el enlace con `new URLSearchParams({ archivo: urlDelArchivo })`. El otro servidor debe permitir que el navegador de Lienzo lea la respuesta mediante CORS. Las rutas del disco se siguen abriendo desde el selector de archivos.

## Editar y guardar

Pulsa **Editar apuntes** en los controles del lienzo. Selecciona un texto para corregirlo o activa **Mover bloques** para arrastrar un elemento. Desde el mismo panel puedes añadir notas, eliminar el bloque seleccionado y deshacer los cambios de esa sesión de edición.

Lienzo guarda automáticamente los cambios aplicados en este navegador. También puedes pulsar **Guardar proyecto** y volver a abrirlo desde **Proyectos guardados**. Los proyectos locales pertenecen al perfil y la dirección del navegador donde los guardaste.

**Descargar proyecto editable** genera un archivo `.lienzo` con todas las páginas y los cambios. Puedes abrirlo de nuevo en Lienzo en otro equipo. **Exportar página web** descarga la página activa en un HTML autónomo para consultar y compartir. Las ediciones se aplican al proyecto de Lienzo. Las imágenes y la tinta se pueden mover o borrar como elementos gráficos.

## Exportación y publicación

Pulsa **Exportar página web**. El archivo HTML descargado contiene el documento y sus recursos recuperados, además del visor, el buscador y el minimapa. Puedes abrirlo directamente desde el disco con un navegador moderno o alojarlo como archivo estático.

Para publicar **solo los apuntes** con GitHub Pages, coloca el HTML exportado en la carpeta publicada del repositorio. Usa el nombre `index.html` para que se abra en la raíz o conserva su nombre y comparte la URL de ese archivo. Configura la rama y carpeta correspondientes en **Settings → Pages**. El HTML contiene los apuntes. Si el sitio es público, cualquier persona con acceso al sitio puede leerlos.

Para publicar **la aplicación de importación**, genera la compilación, compruébala localmente y publica el contenido de `dist/`. Las rutas de recursos son relativas y admiten un subdirectorio del sitio.

```sh
npm run build
npm run preview
```

## Estructura y pruebas

- `src/mhtml.ts` analiza MIME y las codificaciones de transferencia sin depender del DOM.
- `src/mime-worker.ts`, `src/import-file.ts` y `src/prepare.ts` ejecutan el análisis en un worker, recuperan recursos y preparan el documento aislado.
- `src/Viewer.tsx`, `src/geometry.ts` y `src/search.ts` implementan la navegación, el minimapa y la búsqueda sobre rangos de texto.
- `src/export-page.ts` y `src/standalone.tsx` generan la versión autónoma a partir de los mismos componentes del visor.
- `npm test` comprueba MIME anidado, parámetros plegados, Base64, Quoted-Printable, juegos de caracteres, archivos incompletos y el archivo de ejemplo.

## Compatibilidad y fidelidad

Solo se pueden recuperar los datos presentes en el MHTML. El visor conserva las posiciones CSS y usa HTML, SVG y MathML cuando la exportación los incluye en esos formatos. Las capturas, la tinta rasterizada y las fórmulas exportadas como imagen conservan la resolución del original. La búsqueda cubre el texto visible del DOM. Las imágenes y la tinta rasterizada no se someten a OCR.

Algunas exportaciones contienen VML, objetos incrustados o marcado condicional específico de Office. El visor utiliza las imágenes de respaldo disponibles y avisa cuando detecta contenido cuyo aspecto puede depender de Office. Las fuentes ausentes se sustituyen según el CSS y las fuentes instaladas. El encuadre inicial muestra el comienzo de los documentos extensos a un zoom legible. **Ajustar a la pantalla** muestra la página completa. Las secciones `.one` se dibujan directamente sobre el lienzo, en blanco hueso o negro oscuro según el tema. El ancho base de maquetación se conserva durante el zoom.

El documento importado se muestra en un iframe sin permisos de ejecución de scripts, formularios ni ventanas emergentes. Su política de seguridad impide la carga automática de recursos de red. El analizador decodifica el archivo en un worker y el visor aplica la transformación de cámara sin volver a generar los apuntes en cada movimiento. La pantalla completa depende de la API del navegador.
