import type { ToolRulesLocale } from './types';

const es: ToolRulesLocale = {
  ui: {
    title: 'Normas y modo de uso',
    accepts: 'Qué funciona',
    limits: 'Límites',
    wontWork: 'Qué no funciona',
    showRules: 'Qué funciona y qué no',
    hideRules: 'Ocultar normas',
    watchVideo: 'Ver vídeo de instrucciones',
    closeVideo: 'Cerrar vídeo',
    trialLine: (days, amount) => (amount ? `Prueba gratuita: ${days} días, hasta ${amount}` : `Prueba gratuita: ${days} días`),
  },
  tools: {
    'childrens-book': {
      accepts: ['Nombre, edad y una breve descripción del aspecto y los intereses de tu hijo', 'Una foto opcional: JPG, PNG o WebP, hasta 8 MB', 'Idioma del libro: georgiano o inglés', 'Extensión: de 5 a 20 páginas'],
      limits: ['Precio: 1 ₾ por página, se paga tras aprobar la vista previa', 'Extras: narración +5 ₾, vídeo animado +10 ₾', 'Una revisión gratuita después de la vista previa'],
      wontWork: ['HEIC, RAW o archivos de más de 8 MB: conviértelos antes a JPG', 'Fotos de grupo o caras tapadas por gafas de sol, mascarilla o filtros fuertes', 'Famosos o personajes de marcas y dibujos animados como protagonistas', 'Otros idiomas o más de 20 páginas'],
    },
    'english-tutor': {
      accepts: ['Tu lengua materna y tu nivel actual (A1–C2)', 'Un tema de lección opcional, hasta 200 caracteres', 'Respuestas en el diálogo, hasta 2.000 caracteres cada una'],
      limits: ['Un diálogo guarda los últimos 40 turnos', 'Cada lección, corrección y respuesta del diálogo es una consulta de IA'],
      wontWork: ['Aprender idiomas distintos del inglés', 'Un certificado oficial: los niveles son solo de práctica', 'Subir audios o documentos para corregir'],
    },
    'smart-reader': {
      accepts: ['Texto que pegues o escribas', '11 idiomas: inglés, georgiano, alemán, español, francés, ucraniano, turco, armenio, azerí, ruso e italiano', 'Comprobación de pronunciación con micrófono en Chrome o Edge'],
      limits: ['Gratis para todos, sin registro', 'Hasta 30 consultas cada 10 minutos y 200 al día por dispositivo', 'Texto de hasta 6.000 caracteres, frases de hasta 200'],
      wontWork: ['Archivos, PDF, libros electrónicos o enlaces: pega el texto', 'Libros con DRM o páginas protegidas contra copia', 'Comprobar la pronunciación en navegadores sin reconocimiento de voz (Firefox, algunos de iPhone)'],
    },
    'educator-hub': {
      accepts: ['Fuente del examen: JPG, PNG, WebP o PDF hasta 15 MB, o texto pegado hasta 12.000 caracteres', 'Foto de deberes: JPG, PNG o WebP hasta 10 MB, o texto hasta 20.000 caracteres', 'Hasta 30 preguntas por examen, clases de 5–180 minutos', 'Resultado en georgiano o inglés'],
      limits: ['Plan de pago: hasta 300 generaciones y 50 correcciones al mes', '20 generaciones cada 10 minutos'],
      wontWork: ['Archivos Word, PowerPoint o HEIC: guárdalos antes como PDF o JPG', 'Letra ilegible en la foto', 'Notas finales sin tu revisión: la corrección de la IA es un borrador para el docente'],
    },
    'ai-agents': {
      accepts: ['Una descripción de la tarea de 3 a 2.000 caracteres', 'Tres agentes: redactor, analista y asistente de negocio', 'Respuestas en georgiano o inglés'],
      limits: ['20 consultas cada 5 minutos'],
      wontWork: ['Subir archivos u hojas de cálculo: pega las cifras en la tarea', 'Datos en tiempo real de internet o del mercado: los agentes no navegan', 'Decisiones legales o financieras sin revisión de un especialista'],
    },
    'cnc-dxf': {
      accepts: ['Una foto JPG, PNG o WebP de hasta 8 MB', 'Ancho 20–600 mm; el alto sigue la foto', 'Plantilla para madera / contrachapado, o grabado + corte para cuero / acrílico'],
      limits: ['Demo gratis: una vista previa con marca de agua, sin archivo', 'Archivo estándar 1 crédito, retrato con IA 5 créditos', '16 créditos al día con el pase de 29 ₾; recargas de 5 / 10 / 15 ₾'],
      wontWork: ['Fotos de grupo, gafas de sol o filtros fuertes: los contornos de la cara salen ruidosos', 'Imágenes muy oscuras o borrosas', 'Sombreado y color: el resultado es un dibujo de líneas en blanco y negro', 'Máquinas que no leen DXF: usa el archivo SVG'],
    },
    'chatbot-builder': {
      accepts: ['Archivos de conocimiento: PDF, DOCX, MD o TXT, hasta 20 MB cada uno', 'Preguntas y respuestas e instrucciones de 10–4.000 caracteres', 'Hasta 20 dominios web donde puede aparecer el chat'],
      limits: ['1 chatbot activo por cuenta', 'Hasta 2.000 respuestas al mes', 'Cada visitante puede enviar 30 mensajes cada 5 minutos'],
      wontWork: ['PDF escaneados sin texto seleccionable', 'Archivos de Excel o PowerPoint', 'Leer tu web automáticamente: añade el contenido como archivos o preguntas', 'Webs que no están en tu lista de dominios'],
    },
    'media-studio': {
      accepts: ['Audio o vídeo: MP4, MOV, WEBM, MP3, WAV, M4A hasta 300 MB', 'Enlaces públicos de YouTube (youtube.com/watch, /shorts, youtu.be)', 'Texto a traducir hasta 2.000 caracteres; texto para locución hasta 8.000'],
      limits: ['Cada transcripción, traducción o locución es una generación'],
      wontWork: ['Vídeos de YouTube privados, solo para miembros o con restricción de edad', 'Enlaces de otras webs (Facebook, Instagram, TikTok, Google Drive): descarga y sube el archivo', 'Contenido con DRM como Netflix o cursos de pago'],
    },
    'design-studio': {
      accepts: ['Imágenes de tu ordenador, editadas en el navegador', 'Dibujo vectorial con exportación', 'Preguntas al mentor de hasta 2.000 caracteres, en 9 idiomas'],
      limits: ['Cada respuesta del mentor de IA es una consulta', 'Los archivos se quedan en tu navegador: guarda antes de cerrar la pestaña'],
      wontWork: ['Pedir al mentor que edite la imagen: él explica, tú editas', 'Archivos de impresión muy grandes pueden ir lentos', 'Fuentes que no están instaladas en tu ordenador'],
    },
    'code-studio': {
      accepts: ['HTML, CSS y JavaScript con vista previa en vivo', 'SQL sobre las tablas de ejemplo students, courses y orders: SELECT con WHERE, ORDER BY y LIMIT, e INSERT'],
      limits: ['Todo se ejecuta en tu navegador; no se guarda nada en el servidor'],
      wontWork: ['JOIN, CREATE TABLE o conectar una base de datos real', 'Código de servidor (Node.js, PHP, Python) o paquetes npm', 'Llamadas a API externas que bloquea el navegador'],
    },
    proctoring: {
      accepts: ['Tema del examen (3–500 caracteres) y 1–50 preguntas de opción múltiple', 'Material: PDF, DOCX, MD o TXT hasta 20 MB; fotos de páginas hasta 15 MB', 'Vídeo o audio hasta 300 MB, o un enlace público de YouTube'],
      limits: ['Cada examen nuevo o repetición cuenta como un examen', 'Los candidatos necesitan un ordenador con cámara, micrófono y navegador actual'],
      wontWork: ['Vídeos de YouTube privados o con restricción de edad', 'PDF escaneados sin texto seleccionable: sube fotos de las páginas', 'Candidatos que bloquean la cámara: la sesión queda marcada'],
    },
    'coloring-pages': {
      accepts: ['Un tema de 2–200 caracteres, en cualquier idioma', 'Páginas en blanco y negro listas para imprimir en A4'],
      limits: ['1 página gratis y después paquetes de créditos; los créditos no caducan', 'Hasta 20 páginas por hora, un dibujo a la vez'],
      wontWork: ['Contenido +18, odio, violencia, armas o drogas', 'Personas reales o personajes de marcas y dibujos animados', 'Imágenes en color: la herramienta solo dibuja contornos'],
    },
    'trainer-live-training': {
      accepts: ["Título de 3 a 200 caracteres, descripción de 20 a 2.000", "Imagen de portada: JPG, PNG o WebP, hasta 10 MB", "Enlace de reunión (Zoom, Google Meet, Teams), solo https", "Vídeo promocional como enlace: YouTube, Vimeo o .mp4", "Plazas de 1 a 10.000, precio en GEL (0 = gratis)"],
      limits: ["Aparece en el sitio solo después de que un administrador lo apruebe", "Tras la aprobación solo puedes cambiar fecha, hora, horario, enlace y plazas", "Se añade automáticamente un mentor de IA que responde a cada alumno en el idioma de su sitio"],
      wontWork: ["Subir un archivo de vídeo como promo: pega un enlace de YouTube o Vimeo", "Enlaces de reunión privados o caducados que los alumnos no pueden abrir", "Cambiar título, descripción o precio tras la aprobación: contacta con un administrador"],
    },
    'trainer-course-video': {
      accepts: ["Vídeo de lección: se recomienda MP4 (H.264); MOV y WebM también sirven", "Hasta 2 GB por vídeo", "Imagen de portada y banner: JPG, PNG o WebP, hasta 10 MB"],
      limits: ["El curso aparece cuando un administrador lo revisa y aprueba", "Cada curso tiene un asistente de IA que ayuda a los alumnos en su idioma", "Los vídeos grandes tardan unos minutos en subirse y procesarse"],
      wontWork: ["Archivos de más de 2 GB: divídelos en varias lecciones", "Vídeos con DRM o sin derechos propios", "Un enlace privado de YouTube como vídeo de la lección"],
    },
    'course-mentor': {
      accepts: ["PDF, Word, PowerPoint, Excel, OpenDocument, EPUB, RTF, archivos de texto y código, ZIP, imágenes (PNG, JPG, WEBP)", "Respuestas escritas de hasta 20.000 caracteres", "Fotos y capturas de tu trabajo: el mentor las mira directamente"],
      limits: ["Un archivo por respuesta, hasta 20 MB", "Los PDF escaneados se leen con OCR y pueden tardar más", "ZIP: solo se leen los archivos de texto, código, Office y PDF que contiene, hasta 30 archivos", "El mentor lee hasta unos 16.000 caracteres de un archivo adjunto"],
      wontWork: ["Los archivos protegidos con contraseña o DRM no se pueden leer", "Archivos de vídeo y audio", "Imágenes dentro de un ZIP: sube la imagen por separado", "Carpetas node_modules, .git y de compilación dentro de un ZIP: se omiten"],
    },
    'trainer-final-exam': {
      accepts: ["Título del examen de 3 a 200 caracteres, tema de 3 a 500", "Material opcional: apuntes o texto de la lección pegados, hasta 120 000 caracteres", "De 1 a 50 preguntas de opción múltiple, tiempo de 5 a 180 minutos"],
      limits: ["Hasta 10 exámenes por formación", "Los estudiantes ven el examen en su página mientras está abierto; los resultados se asocian por el correo que escriben", "La generación tarda alrededor de un minuto"],
      wontWork: ["Eliminar un examen que alguien ya hizo: ciérralo en su lugar", "Subir un archivo aquí: pega el texto", "Editar preguntas tras generarlas: crea un examen nuevo"],
    },
    'trainer-live-classroom': {
      accepts: ["Compartir pantalla en Chrome, Edge o Firefox de escritorio", "Mensajes de chat de hasta 1000 caracteres", "Grabación de la sesión (formador): WebM, hasta 100 MB"],
      limits: ["Las pantallas compartidas se actualizan cada 3 segundos; no es vídeo en directo", "La asistencia solo cuenta mientras esta página está abierta", "El enlace de la llamada se abre para los estudiantes 2 horas antes del inicio"],
      wontWork: ["Compartir pantalla en la mayoría de móviles y tabletas", "Grabaciones de más de 1 hora aprox. (más de 100 MB)", "Enviar archivos por el chat: comparte un enlace"],
    },
  },
};

export default es;
