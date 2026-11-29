# Intérprete de pseudocódigo

Editor e intérprete de un lenguaje sencillo de pseudocódigo en español. La aplicación funciona en el navegador y no necesita un proceso de compilación.

## Ejecutar localmente

Clona el repositorio y sirve la carpeta con cualquier servidor estático. Por ejemplo:

    python3 -m http.server 8000

Abre http://localhost:8000 en el navegador.

## Autocompletado

Al escribir dos letras aparecen sugerencias de instrucciones, etiquetas y variables conocidas. Usa las flechas para elegir, Tab para completar y Esc para cerrar. Ctrl+Espacio abre las sugerencias del contexto actual. Completar `SI` inserta un bloque con su `FIN`.

## Apariencia

El control de sol abre un selector compacto con los temas Grafito, Catppuccin Mocha, Catppuccin Latte, Dracula y Nord. La selección se guarda localmente sin afectar al código del editor.

## Consola y depurador

El editor ocupa la ventana completa, con Ejecutar al pie y los accesos a Proyectos, Consola y Depurar junto al selector de tema. Ejecutar abre la consola flotante; puedes ocultarla con × o Esc y volver a abrirla desde el icono de Consola. Depurar inicia el programa pausado en la primera instrucción. Paso ejecuta una instrucción, Paso atrás restaura el estado anterior, Continuar reanuda hasta el siguiente breakpoint y Pausar detiene en la próxima instrucción. Pulsa el margen izquierdo para alternar breakpoints o añádelos por número de línea. Inspecciona las variables mientras avanzas y pulsa un error para volver a su ubicación en el código. Detener cancela la ejecución actual.

El diagnóstico continuo detecta errores de sintaxis, etiquetas repetidas y posibles referencias ausentes. Los errores bloqueantes se muestran antes de iniciar; los avisos se pueden pulsar para saltar a su línea y columna. El análisis corre en segundo plano y se pausa automáticamente en archivos mayores de 100000 caracteres; al ejecutar se revisa el código completo.

Proyectos crea, cambia de nombre, elimina y guarda programas en el navegador. Puedes importar archivos `.pseudo` o `.txt`, exportar el actual, cargar ejemplos o respaldar/restaurar todos tus proyectos con un archivo JSON. La aplicación conserva un borrador de recuperación local para recuperar ediciones recientes si falla el guardado principal. Los proyectos son locales a cada navegador.

`DOC` abre la documentación integrada y pausa el programa hasta que cierres el panel. También puedes abrir la guía completa desde el menú de Proyectos.

## Ejemplos

La carpeta `examples` contiene programas ejecutables para distintos recorridos:

- `calculadora.pseudo`: entrada, conversiones, condiciones y una calculadora que se repite.
- `fizzbuzz.pseudo`: módulo, condiciones y una subrutina recursiva acotada.
- `presupuesto.pseudo`: varias entradas, operaciones e interpolación de resultados.
- `temperatura.pseudo`: conversiones Celsius, Fahrenheit y Kelvin.
- `condiciones.pseudo`, `nota.pseudo`, `saludo.pseudo` y `subrutinas.pseudo`: ejemplos pequeños de decisiones, entrada y llamadas.

## Pruebas

Las pruebas del lenguaje usan el ejecutor integrado de Node.js:

    npm test

Las pruebas de interfaz usan Playwright. Instala las dependencias y su navegador una vez con `npm install` y `npx playwright install chromium`, y ejecútalas con:

    npm run test:ui

## API JavaScript

El flujo básico es `scanner(código)`, `parser(tokens)` y `await interpreter(programa, opciones)`. `opciones.input(nombre, signal)` puede devolver texto o `null`; `null` cancela la entrada y `""` es una respuesta vacía válida. `output(valor, signal)` y `yieldExecution(signal)` aceptan callbacks síncronos o asíncronos. `documentation(instrucción, signal)` conecta `DOC` con una vista de ayuda. `onStep(instrucción, variables, signal)` se ejecuta antes de cada instrucción y puede devolver una promesa para pausar. Con `historyLimit` activo recibe también un cuarto argumento con `canStepBack` y `stepIndex`; devolver `{ action: "back" }` retrocede. `onRewind({ statement, stepIndex })` permite a la interfaz restaurar efectos visibles. Sin `historyLimit`, el intérprete no crea snapshots. `variables` es el `Map` vivo del estado actual. Un `AbortSignal` opcional en `opciones.signal` permite cancelar la ejecución, incluso mientras espera esos callbacks; la promesa termina con un error llamado `AbortError`. Los errores lanzados o rechazados por los callbacks se propagan. Si el programa pide entrada y no se configuró `input`, el intérprete devuelve un error claro.

## Sintaxis

Escribe una instrucción por línea. Los nombres distinguen mayúsculas de minúsculas. Se permiten letras Unicode y guiones bajos en los nombres de variables y etiquetas. Los comentarios empiezan con dos barras.

### Variables, entrada y salida

    nombre = "Ada"
    Decir "Hola, " + nombre
    Pedir respuesta
    Leer otraRespuesta

Pedir y Leer solicitan texto al usuario. Decir escribe un valor en la consola.

### Conversiones

- Numero variable convierte el valor a número y muestra un error si no es válido.
- Texto variable convierte el valor a texto.
- Booleano variable acepta verdadero/falso, sí/no o 1/0.

### Condiciones

Cada bloque SI termina con FIN. SINOT añade condiciones alternativas y SINO añade el caso restante. Los bloques se pueden anidar.

    SI nota >= 60
        Decir "Aprobado"
    SINOT nota >= 50
        Decir "Recuperación"
    SINO
        Decir "No aprobado"
    FIN

FIN fuera de un bloque SI termina el programa.

### Expresiones

Se admiten paréntesis y los operadores:

- Aritmética: +, -, *, /, %, ^ y raíz cuadrada con √.
- Comparación: ==, !=, <, <=, > y >=.
- Lógica: y, o y negación con !.

Las condiciones y los operandos lógicos deben producir verdadero o falso. Las cadenas entre comillas dobles o simples admiten escapes como barra invertida, comillas, salto de línea y tabulación. Las cadenas con acento grave permiten interpolar expresiones entre llaves precedidas por el signo dólar; cada interpolación se convierte a texto, también cuando se concatenan varias sin texto intermedio.

### Etiquetas y subrutinas

Declara etiquetas en el nivel principal y llama a ellas con IR. RE regresa a la instrucción posterior a la llamada.

    Inicio:
        IR Saludo
        FIN

    Saludo:
        Decir "Hola"
        RE

Las etiquetas no pueden declararse dentro de un bloque SI. Las referencias a etiquetas inexistentes producen un error con ubicación.

## Limitaciones

Pedir y Leer solicitan la entrada en el panel del intérprete. La ejecución se detiene con un error tras 100000 instrucciones para evitar bucles infinitos. Los cálculos que no producen un número finito generan un error; el anidamiento de expresiones, bloques SI e interpolaciones se limita a 128 niveles para evitar desbordamientos de pila.

Para mantener el editor fluido, el resaltado detallado se desactiva en documentos de más de 50000 caracteres. La consola conserva las últimas 10000 líneas y avisa cuando omite las anteriores.
