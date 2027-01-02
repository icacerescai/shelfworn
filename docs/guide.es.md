# Guía de Shelfworn

## Cómo conseguirlo

Para Android, mira [más abajo](#en-android). En una PC necesitas Windows 10 u 11, de 64 bits. No hace falta ser administrador.

1. [Descarga el instalador](https://github.com/icacerescai/shelfworn/releases/latest/download/Shelfworn-Setup.exe) y ábrelo.
2. **El instalador no tiene firma**, así que Windows puede decir *«Windows protegió su PC»*. Elige **Más información** y después **Ejecutar de todas formas** si confías en la descarga.
3. Se instala solo, deja un ícono en el escritorio y en el menú Inicio, y se abre.
4. Pregunta dónde está tu colección. Toca *Elegir una carpeta…*: con una alcanza. Shelfworn encuentra la música, los cómics y los libros que hay ahí, y dice cuánto hay de cada cosa. Después toca *Ver la colección*, o agrega otra carpeta. Con un gamepad, el botón muestra una lista de unidades y carpetas. *Elegir una por una* deja una carpeta solo para música, para cómics o para libros, y ahí también puedes escribir un lugar como `\\nas\music`. También sirve un disco externo o una carpeta de red. En una instalación nueva, buscar cosas en internet viene apagado salvo que lo marques ahí. Al actualizar desde la 0.1.0, Shelfworn pregunta antes de hacer cualquier búsqueda en internet.

**Sin instalarlo:** [Shelfworn-Portable.exe](https://github.com/icacerescai/shelfworn/releases/latest/download/Shelfworn-Portable.exe) es el mismo Shelfworn en un solo archivo. Ponlo en una carpeta propia, o en una memoria USB, y ábrelo. La primera vez tarda unos segundos más, y desde una memoria USB lenta unos minutos. Lo que sabe queda en `Shelfworn-data`, al lado.

El código está todo aquí, por si prefieres leerlo antes.

Para quitarlo: Configuración de Windows, Aplicaciones, Shelfworn, Desinstalar. Pregunta si también quieres borrar lo que sabe de tus discos, cómics y libros. Tus archivos quedan como están en los dos casos.

### En Android

Necesitas Android 8 o posterior. Por ahora se probó en pocos teléfonos reales.

1. En el teléfono, [descarga Shelfworn-Android.apk](https://github.com/icacerescai/shelfworn/releases/latest/download/Shelfworn-Android.apk) y ábrelo.
2. Si Android pregunta, permite que tu navegador instale apps, y vuelve.
3. Abre Shelfworn y elige una carpeta. Con una para tu música, cómics y libros alcanza. Desde Android 11, Android no permite elegir *Download*, pero sí una carpeta que esté dentro, u otra. Lee solo las carpetas que eliges. Buscar cosas en internet viene apagado salvo que lo actives. Si lo activas, también usa datos móviles.

Toca una caja o tomo para sacarlo, y otra vez para abrirlo o leerlo. Toca el borde de abajo de la pantalla para traer los botones. Arrastra con un dedo para recorrer el estante. Dos dedos acercan una caja o un tomo cerrado que tengas en la mano, y lo mueven: los botones que entonces alcanza se van, y un toque en el borde de abajo lo devuelve a su tamaño con todos ellos. Arrastra la letra de la canción para seguir leyendo: cuatro segundos después, o con dos toques, vuelve a la línea que se está cantando. Todos los gestos están en *Ajustes*, en *Controles*. Desde la 0.5.2, Shelfworn te ofrece cada versión nueva y Android te pide que confirmes. Desde una anterior, abre el archivo nuevo una vez. En los dos casos, tus carpetas y tus ajustes quedan. Lo que todavía no puede hacer está en [su propia página](android.md#what-it-does-not-do-yet), en inglés.

**En una TV con Android** alcanza con el control remoto. Las flechas recorren el estante, OK saca un elemento, lo abre y reproduce o lee, y Atrás vuelve un paso. Con OK presionado, o con la tecla de menú, se abre el menú. Muchas TV no tienen cómo elegir una carpeta, y ahí Shelfworn todavía no puede llegar a tu colección.

El resto de esta guía es sobre la PC.

## El menú

Presiona `O`, u Options en un gamepad (o toca el botón del menú en la pantalla: arriba en el estante, a la derecha de la barra con algo en la mano y mientras lees). El menú tiene lo que tocas mientras miras el estante: Música, Cómics, Libros o Todo, los controles de reproducción, la letra, el aleatorio, el volumen, algo al azar, pasar un tomo entre Cómics y Libros, la vista, el orden y el modo oscuro o claro. Ordena la música por artista, álbum, año, último escuchado o más escuchado, y los cómics y libros por serie, autor, título, último leído o más leído. *Salir de Shelfworn* aparece en la app de escritorio.

Shelfworn abre en la última vista que elegiste. La primera vez abre en Cascada.

**El Estante** pone todo de pie, con el lomo hacia ti y lo bastante cerca para leerlo, uno tocando al otro y cada cosa con su grosor real. Izquierda y derecha recorren la fila. Tiene una fila; *Filas del estante*, en *Ajustes*, en *Apariencia*, lo deja en dos, vistas desde más lejos, y entonces arriba y abajo pasan de una a otra.

<picture><source media="(prefers-color-scheme: dark)" srcset="readme/rows-dark.webp"><img src="readme/rows-light.webp" width="100%" alt="El Estante: lomos de CD, mangas y cómics, todos inventados, uno al lado del otro. El que está al frente subió un poco y tiene su nombre debajo."></picture>

### Ajustes

*Ajustes*, en el menú, tiene lo demás. En la PC es una ventana sobre el estante, y `Esc` vuelve un paso, como la flecha de arriba. En un teléfono ocupa toda la pantalla, y Atrás vuelve un paso. Recorre sus secciones con las flechas, o con L1/R1 (LB/RB) en un gamepad. *Controles*, en el menú, lo abre en las teclas. También se abre sobre la página que estás leyendo: lo que cambias se ve en esa página, y al cerrarlo sigues ahí.

| Sección | Qué tiene |
| --- | --- |
| **General** | El idioma: English, Español o 日本語 (japonés). *¿Dónde está tu colección?*, con tus carpetas y las búsquedas en internet. *Actualizar*, ahí, vuelve a leer las carpetas. Cuando algunos archivos no se pudieron abrir, una fila dice cuántos, y muestra cuáles y por qué. |
| **Apariencia** | *Tema*: *Según el sistema*, *Claro* u *Oscuro*. Una instalación nueva empieza en *Claro*, y su primera pantalla también tiene los tres. *Estilo de caja*: *Translúcida* o *Clásica*. *Marcas de uso*, y cuánto. *Filas del estante*: 1 o 2. *Pantalla completa*: en el teléfono saca las barras de Android, también la próxima vez que la abras, y un dedo desde el borde las muestra un momento. En Android la pantalla queda encendida sola mientras lees, hasta que nadie toca nada por diez minutos; *Mantener la pantalla encendida mientras suena un disco*, apagado de entrada, lo hace también con el disco en la mano, mientras suene. *Letras y años*. *Calidad de video* y *Ajuste fino de video*, abajo. |
| **Sonido** | *Efectos de sonido*, todos, sí o no. *Sonido de la apertura*, ese solo. Y su volumen, de 0 (silencio) a 100% (lo más fuerte que suenan). |
| **Lectura** | *Lado de lectura*, para lo que todavía no empezaste. La luz cálida y el sonido del papel. Para los libros, el tamaño, la fuente, los márgenes y el papel. Aparece cuando tienes cómics o libros. |
| **Controles** | *Guía interactiva* y la lista de teclas. En un teléfono, los gestos. |
| **Actualizaciones** | *Buscar una versión nueva*, y *Buscar versiones nuevas una vez al día*, sí o no. |
| **Apoyar** | Un enlace para apoyar Shelfworn. |
| **Acerca de** | La versión (un instalador de prueba dice además *compilación de prueba* y su código). El crédito a [yi.xiang](https://x.com/yixiang6688/status/2127591909258584370). *Telemetría*, activada o apagada, y *Ver lo que se envía*. GitHub, *Privacidad* e *Informar un problema*. |

**La guía** tiene cuatro pasos: recorrer, abrir una caja, reproducir un tema, abrir el menú. Aparece sola la primera vez que ves tus discos, y avanza a medida que haces cada cosa. *Omitir* o `Esc` la cierran. *Guía interactiva*, en *Ajustes*, en *Controles*, la empieza de nuevo.

**Algo al azar.** El dado en la pantalla, `R`, o la opción al azar en el menú sacan un disco, un cómic o un libro del estante sin mirar. Un disco se pone a sonar; un cómic o un libro llega a tu mano y queda cerrado. Lo que estaba afuera vuelve primero, y nada dice cuál es hasta que sale. El dado está al lado de las vistas, mientras está el estante: con algo afuera, `R` saca otro. `Esc` lo frena mientras el estante todavía está pasando.

**Aleatorio.** En el menú, debajo de los controles de reproducción, o con `X`: *No*, *Este disco* o *Toda la música*. Ningún tema se repite hasta que sonaron todos, contando los que ya habías escuchado, y ahí para. Atrás recorre lo que sonó de verdad. Cuando el tema siguiente es de otro disco, la caja que sacaste cambia con él. Shelfworn recuerda la elección. Con el sonido saliendo por AIMP aquí no hay aleatorio: usa el de AIMP.

**Cuando algo falla**, un aviso dice qué pasó. Queda hasta que lo cierras, con su ✕ o con `Esc`, o hasta que el problema se va.

### Video

Elige *Automático*, *Bajo*, *Medio*, *Alto* o *Ultra*; si cambias cualquiera de los siete ajustes de *Ajuste fino de video*, el preajuste dice *Personalizado*. *Automático* mide tu PC la primera vez y dice qué eligió. Una línea bajo cada ajuste explica qué hace.

| Ajuste | Valores |
| --- | --- |
| Resolución | de 50% a 150% |
| Bordes suaves | no, 2×, 4×, 8× |
| Vidrio y reflejos | simple, completo |
| Brillo del disco | no, suave, completo |
| Sombras y bruma | no, sí |
| Cajas con todo el detalle | 3, 6, 12, todas |
| Límite de cuadros | 30, 60, 120, pantalla |

## Las cajas

**Dos estilos de caja**, en *Ajustes*, en *Apariencia*. *Translúcida* es la caja transparente, con la tapa impresa en el disco. *Clásica* es una caja de CD: la tapa es el librillo del frente y sus temas están impresos adentro; el disco lleva su propio arte oficial de CD si Cover Art Archive lo tiene — buscando también en otras ediciones en CD del mismo álbum cuando la edición encontrada no lo tiene, nunca vinilos, casetes ni DVD —, y si no es plateado liso (también en un álbum doble cuando no es seguro a qué disco pertenece una imagen). [Más sobre los aspectos](skins.md) (en inglés).

**Los álbumes de dos discos** (un `CD1` y un `CD2`) son una sola caja. Al abrirla, el CD 1 está adelante, en una bandeja que se da vuelta como una página. Toca su plástico, o su borde del medio, y cae sobre la tapa: ahí está el CD 2, y su lista en el dorso de la bandeja. Tócala otra vez y vuelve. Con el teclado son `1` y `2`, y con un gamepad L1 y R1. La música sigue como estaba y la barra dice qué CD suena; toca un tema o un disco para escucharlo. Cuando el CD 1 termina, sigue el CD 2 y la bandeja se da vuelta sola. Las esquinas de la caja la cierran, como en las demás.

**La barra.** Con un disco en la mano, la barra de abajo tiene la canción, el tipo de archivo, anterior, reproducir, siguiente, el punto de la canción, que puedes arrastrar, *Letra* y, en PC, el volumen. En una ventana angosta el volumen está solo en el menú, y en un teléfono también en los botones del teléfono. Con un cómic o un libro tiene cuánto leíste, *Leer*, reproducir o pausar mientras hay música puesta, y los tomos anterior y siguiente, y se queda en el mismo lugar mientras lees. Ahí, mover el ratón muestra la barra, y con el ratón quieto se va. En un teléfono, un toque en el tercio izquierdo o derecho de la pantalla pasa la página, y uno en el del medio muestra la barra o la esconde.

**La letra.** Presiona `L` mientras suena un disco, o *Letra* en la barra, y la letra aparece junto a su caja cerrada, con el verso que se canta encendido. Con la tapa abierta, espera hasta que la cierres. Sale primero de tus propios archivos: escrita dentro de la canción, o en un archivo `.lrc` con el mismo nombre al lado.

## Controles

Todo se puede hacer con el teclado, el mouse o un gamepad. La misma lista está en *Ajustes*, en *Controles*, y `?` la muestra.
Cuando la lista es más alta que la ventana, recórrela con la rueda del mouse, Re Pág y Av Pág, o la cruceta del gamepad.

### Teclado

| Tecla | Qué hace |
| --- | --- |
| `←` `→` | Recorrer los discos; con la tapa abierta, 5 segundos atrás o adelante |
| `Home` `End` | Primer disco o último |
| `PgUp` `PgDn` | Otra letra, u otros años |
| `Enter` | Sacar el disco, después abrirlo, y después reproducir el tema en que está el teclado |
| `Tab` | Con la tapa abierta, elegir un tema |
| `Esc` | Cerrar un aviso, o volver |
| `Espacio` | Reproducir o pausar |
| `,` `.` | Tema anterior o siguiente |
| `R` | Un disco, cómic o libro al azar |
| `X` | Aleatorio: no, este disco, toda la música |
| `↑` `↓` | Volumen, que se ve en la barra o un momento sobre la imagen; en Suelto, otra fila; en una lista larga, otro tema |
| `M` | Silenciar |
| `L` | Mostrar u ocultar la letra |
| `G` | Elegir un verso: `↑` `↓` mueven, `Enter` salta ahí, `Esc` suelta |
| `N` | Ir al disco que suena |
| `Shift` + flechas | Girar la caja, mientras está cerrada |
| `1` a `5` | Cambiar la vista; con una caja de dos discos abierta, `1` y `2` son sus CD |
| `S` | Orden siguiente |
| `H` | Mostrar letras y años |
| `+` `−` `0` | Acercar, alejar, tamaño normal: una caja o un tomo cerrado en la mano |
| `Ctrl` + flechas | Mover la imagen, con una caja acercada |
| `F` | Pantalla completa |
| `O` | Abrir el menú |
| `?` | Mostrar estas teclas |

### Mouse

Haz clic en una caja para sacarla, otra vez para abrirla, y en su tapa para cerrarla. Haz clic en un tema, o en el disco, para reproducirlo. Arrastra una caja cerrada para mirarla desde todos lados. Abierta, queda de frente y no se mueve: con la mano gira solo el disco que suena. Para ir a otro momento de la canción, arrastra su línea en la barra. Mantén presionado el disco que suena y gíralo para hacer scratch como un DJ; al soltarlo, la música sigue desde ahí (con AIMP no). La rueda recorre el estante, y la lista de temas cuando es más larga que la tapa. Con algo en la mano no hace nada más: cambia el volumen solo con el puntero sobre el volumen de la barra o el del menú. En Suelto puedes ir en las dos direcciones: arrastra en cualquier dirección, gira la rueda para subir o bajar, y mantén `Shift` mientras la giras para ir a los costados. Dos dedos en un touchpad también lo hacen. `Ctrl` y la rueda (o dos dedos en un touchpad) hacen zoom en una caja o un tomo cerrado que tengas en la mano.

Con la letra de un tema junto a su caja, la rueda o arrastrar sobre ella la recorre, y un clic en un verso reproduce desde ahí. A los pocos segundos vuelve al verso que se canta; un doble clic la lleva en el momento. Arrastra la caja y gira, y la letra queda en su lugar.

### Tamaño

Cada vista se acomoda sola a tu ventana, y no hay nada que ajustar. Lo que quieras mirar de cerca lo tomas en la mano: ahí una caja o un tomo cerrado se puede acercar, y la página que estás leyendo también. Con una caja acercada, mantén `Ctrl` y arrastra para mover la imagen.

### Gamepad

Los botones se nombran como en tu control: Sony (✕ ○ □ △, L1 R1 L2 R2) o Xbox (A B X Y, LB RB LT RT).

| Botón | Qué hace |
| --- | --- |
| Cruceta o palanca izquierda | Moverse: por los discos (en Suelto en las dos direcciones), los temas de una caja abierta, los versos al lado de una caja y el menú |
| ✕ / A | Elegir |
| ○ / B | Cancelar o volver |
| □ / X | Reproducir o pausar |
| Options / ≡ | Abrir el menú; en el lector, su barra, y otra vez para el menú |
| L1 R1 / LB RB | Cambiar la vista; en *Ajustes*, la sección; al leer, la página; con una caja de dos discos abierta, su CD |
| L2 R2 / LT RT | Cambiar entre Todo, Música, Cómics y Libros; al leer, pasar páginas de corrido |
| Palanca derecha, arriba y abajo | Volumen, sin nada afuera, y en el menú y los lectores |
| Palanca derecha, con una caja o un tomo cerrado en la mano | Mirarlo desde todos lados: arriba, abajo y a los costados |

Todo lo demás está en el menú: tema anterior y siguiente, la letra, el aleatorio y el resto. En un lector *Acercar* es un botón de su barra. Con algo cerrado en la mano, la palanca derecha va en las dos direcciones a la vez, más rápido cuanto más la empujas, y hacia arriba se mira desde arriba. En el estante, un empujón que empezó de costado no hace nada. Con una caja abierta no hace nada. Si sacas o guardas algo con la palanca todavía empujada, espera a que vuelva al centro. △ / Y, Create / View y los botones de las palancas no hacen nada.

## Tus archivos y tu conexión

- Lee tu música sin cambiarla, moverla ni renombrarla.
- Lo que sabe de tus discos se guarda en `%LOCALAPPDATA%\Shelfworn`. Con el portable, `Shelfworn-Portable.exe`, está en `Shelfworn-data`, al lado de ese archivo, y se va si borras esa carpeta. La próxima vez abre enseguida, y lee solo lo que cambió.

**Qué busca en internet, si quieres.** En una instalación nueva viene apagado hasta que lo actives en *Ajustes*, en *General*, en *¿Dónde está tu colección?*; al actualizar desde la 0.1.0, Shelfworn pregunta antes de hacer cualquier búsqueda en internet. Entonces recorre toda la colección por su cuenta, y cada disco que agregues después: primero lo que estás mirando o escuchando, después los nombres y las tapas, después el arte de los discos y al final las letras. Les pregunta a [MusicBrainz](https://musicbrainz.org) y a [Cover Art Archive](https://coverartarchive.org) por los nombres de los temas, el año y la tapa que le falten a un disco, y por el arte impreso en cada CD, que se ve con el aspecto *Clásica* (consultando otras ediciones en CD del mismo grupo de lanzamientos de MusicBrainz si la edición encontrada no tiene uno). Va al ritmo que piden esos servicios, así que una colección de 45 álbumes lleva entre 10 y 25 minutos. Si no hay conexión, espera y sigue cuando la haya; si cierras Shelfworn a la mitad, no se pierde nada. *Carpetas de música* dice cuánto falta. La política de privacidad describe lo que puede contener cada consulta. Usa la respuesta solo cuando está seguro de qué disco es. El mismo interruptor busca también letras, en [LRCLIB](https://lrclib.net), pero solo para un tema que no las tiene en su archivo ni en un .lrc al lado: dice el artista, el título, el álbum y la duración de ese tema. Las letras con tiempos andan como un .lrc. Nunca reemplaza lo que tienes, y no lo escribe en tus archivos. Puedes apagarlo ahí mismo. [Privacidad](privacy.md). Una vez al día como máximo, Shelfworn le pregunta a GitHub si hay una versión nueva, salvo que lo apagues en *Ajustes*, en *Actualizaciones*.

**Telemetría.** Shelfworn envía qué partes usas y qué falla, sin títulos, archivos ni carpetas, salvo que la apagues en *Ajustes*, en *Acerca de*. En [algunos lugares](privacy.md#telemetry) (en inglés) viene apagada.

## Qué reproduce

| Tus archivos | En el estante | Sonido |
| --- | :-: | --- |
| FLAC (hasta 24 bits y 192 kHz), WAV, AIFF | ✓ | ✓ sin pausa entre temas |
| MP3, M4A/AAC, Ogg Vorbis, Opus | ✓ | ✓ sin pausa, si el archivo dice cuánto agregó su codificador |
| Apple Lossless (ALAC, en .m4a) | ✓ | ✓ sin pérdida |
| Un disco entero en un archivo, con su CUE | ✓ con sus temas | ✓ si el formato se reproduce |
| DSD (DSF, DFF), APE, WavPack, TAK, TTA, WMA, Musepack | ✓ | todavía no |
| Un archivo dañado, vacío o protegido | ✓ por su nombre | no |

El tema que no puede sonar aparece tachado, y la caja abierta dice por qué.

**Cómics, manga y libros.** Abre CBZ, CBR, CB7, CBT, ZIP, carpetas de imágenes, PDF y EPUB. Las fotos de un teléfono no son cómics: la cámara, las capturas de pantalla y las imágenes que guardan WhatsApp, Instagram y Telegram quedan fuera, a menos que elijas una de esas mismas carpetas. Un EPUB sin tapa recibe una hecha para él. Los EPUB de texto se abren en un lector con tamaño de letra, márgenes y papel noche; los EPUB de imágenes y páginas fijas, los PDF y los cómics se abren página por página con zoom, luz cálida y sonido del papel. Con un tomo en la mano, el menú permite decir si su serie tiene tapa blanda o dura. Los archivos protegidos (DRM o contraseña) y los de Kindle (MOBI, AZW, AZW3, KFX) no se abren.

**De qué lado se lee.** *Lado de lectura*, en *Ajustes*, en *Lectura*, lo dice para lo que todavía no empezaste: *Automático* (lo que dice el archivo o su carpeta, y cuando ninguno lo dice, Shelfworn pregunta), *De izquierda a derecha* o *De derecha a izquierda*. Para cambiar lo que estás leyendo, usa *Lado de lectura* en las opciones de lectura, el sol en la barra de un cómic o **Aa** en la de un libro de texto. Shelfworn lo recuerda para toda la serie. Los toques, las flechas, los deslizamientos, el gamepad y el giro de la página lo siguen.

<details>
<summary><b>Cómo sabe qué disco es cada uno</b></summary>

<br>

Lo dicen las etiquetas de cada archivo. Donde faltan, lo dicen las carpetas: `Artista/Álbum`, `Artista/1999 - Álbum`, `Artista - Álbum`, y `CD1` y `CD2` como un solo disco.

Los tonos, las notificaciones, las alarmas, las notas de voz y las grabaciones de un teléfono quedan fuera, y también lo que una aplicación de Android esconde con un archivo `.nomedia`. Para ver una de esas carpetas, elige esa misma carpeta, y no una más grande que la tenga dentro.

La tapa es la imagen que se llama `cover`, `folder`, `front` o `album`; si no está, la que viene dentro de la música; y si tampoco, otra imagen de la carpeta.

</details>

## Si algo sale mal

- **Un disco externo o de red no está conectado.** Sus CD siguen en el estante y dicen por qué no suenan.
- **La música está solo en la nube.** Esos archivos nunca se abren, porque eso los descargaría.
- **La laptop no tiene tarjeta gráfica propia.** Recibe un plástico más simple, para que se mueva bien.
- **Cualquier otra cosa:** elige *Informar un problema* en *Ajustes*, en *Acerca de*. Tu navegador abre una página de GitHub con la versión, tu Windows, tu tarjeta gráfica y cuántos discos tienes ya escritos, para que los leas y los cambies. Si un tema falló, también dice su formato y el motivo. No se manda nada hasta que lo mandes tú.
