const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const scanner = require("../scanner.js");
const parser = require("../parser.js");
const interpreter = require("../interpreter.js");
const analyzeProgram = require("../diagnostics.js");

const example = name => fs.readFileSync(path.join(__dirname, "..", "examples", name), "utf8");

const run = async (source, inputs = []) => {
    const output = [];
    let inputIndex = 0;
    const program = parser(scanner(source));
    await interpreter(program, {
        output: value => output.push(value),
        input: async () => inputs[inputIndex++] ?? null
    });
    return output;
};

test("asignar una variable copia su valor y conserva falso", async () => {
    assert.deepEqual(
        await run("original = 42\ncopia = original\nactivo = falso\nDecir copia\nDecir activo\n"),
        [42, false]
    );
});

test("respeta los paréntesis, la precedencia y las potencias asociativas a la derecha", async () => {
    assert.deepEqual(
        await run("a = 2 ^ 3 ^ 2\nb = -2 ^ 2\nc = (2 + 3) * 4\nDecir a\nDecir b\nDecir c\n"),
        [512, -4, 20]
    );
});

test("conserva la asociación izquierda en operaciones mixtas", async () => {
    const source = [
        "resultado = 20 - 5 * 3 + 4",
        "division = 20 / 5 / 2",
        'texto = "x" + 1 + 2',
        "Decir resultado",
        "Decir division",
        "Decir texto"
    ].join("\n");
    assert.deepEqual(await run(source), [9, 2, "x12"]);
});

test("acepta variables con tildes y guion bajo", async () => {
    assert.deepEqual(
        await run("número_final = 8\nDecir número_final\n"),
        [8]
    );
});

test("reconoce finales de línea LF, CRLF y CR", async () => {
    for (const newline of ["\n", "\r\n", "\r"]) {
        assert.deepEqual(await run(["a = 1", "b = 2", "Decir a + b"].join(newline)), [3]);
    }

    const delimiter = String.fromCharCode(96);
    const template = "Decir " + delimiter + "suma ${1 // comentario\r+ 2}" + delimiter;
    assert.deepEqual(await run(template), ["suma 3"]);
});

test("evalúa una cadena con interpolación", async () => {
    const interpolation = "$" + "{nombre}";
    const delimiter = String.fromCharCode(96);
    const source = 'nombre = "Ada"\nDecir ' + delimiter + 'Hola ' + interpolation + '!' + delimiter + '\n';
    assert.deepEqual(await run(source), ["Hola Ada!"]);
});

test("permite expresiones con saltos de línea en interpolaciones", async () => {
    const delimiter = String.fromCharCode(96);
    const source = "Decir " + delimiter + "suma " + "${1 +\n2}" + delimiter + "\n";
    assert.deepEqual(await run(source), ["suma 3"]);
});

test("las interpolaciones siempre producen texto, también cuando se concatenan", async () => {
    const delimiter = String.fromCharCode(96);
    const source = [
        "Decir " + delimiter + "${1}${2}" + delimiter,
        "Decir " + delimiter + "${1 + 2}" + delimiter,
        "Decir " + delimiter + "inicio ${2} fin" + delimiter,
        "Decir " + delimiter + "${1}" + delimiter + " * 2 == 2"
    ].join("\n");
    assert.deepEqual(await run(source), ["12", "3", "inicio 2 fin", true]);
});

test("permite interpolaciones anidadas y limita su profundidad", async () => {
    const delimiter = String.fromCharCode(96);
    const inner = delimiter + "interior ${nombre}" + delimiter;
    const outer = delimiter + "exterior ${" + inner + "}" + delimiter;
    assert.deepEqual(await run('nombre = "Ada"\nDecir ' + outer + "\n"), ["exterior interior Ada"]);

    let nested = "1";
    for (let index = 0; index < 130; index++) nested = delimiter + "valor ${" + nested + "}" + delimiter;
    assert.throws(() => scanner("Decir " + nested), /interpolación supera el límite de anidamiento/);
});

test("permite ramas SINOT y bloques SI anidados", async () => {
    const source = [
        "nota = 75",
        "SI nota >= 60",
        "    SI nota == 75",
        '        Decir "Aprobado con 75"',
        "    SINO",
        '        Decir "Aprobado"',
        "    FIN",
        "SINOT nota >= 50",
        '    Decir "Recuperación"',
        "SINO",
        '    Decir "No aprobado"',
        "FIN"
    ].join("\n");
    assert.deepEqual(await run(source), ["Aprobado con 75"]);
});

test("Pedir y Booleano convierten una respuesta afirmativa", async () => {
    const source = [
        "Pedir continuar",
        "Booleano continuar",
        "SI continuar",
        '    Decir "Continuando"',
        "SINO",
        '    Decir "Detenido"',
        "FIN"
    ].join("\n");
    assert.deepEqual(await run(source, ["sí"]), ["Continuando"]);
});

test("IR y RE regresan a la instrucción siguiente, incluso dentro de un SI", async () => {
    const source = [
        "Inicio:",
        "SI verdadero",
        "    IR Saludo",
        '    Decir "continúa dentro del bloque"',
        "FIN",
        'Decir "fin"',
        "FIN",
        "Saludo:",
        'Decir "hola"',
        "RE"
    ].join("\n");
    assert.deepEqual(await run(source), ["hola", "continúa dentro del bloque", "fin"]);
});

test("informa de un carácter no válido con línea y columna", () => {
    assert.throws(
        () => scanner("Decir 1\n@\n"),
        error => error.line === 2 && error.column === 1 && /Carácter no reconocido/.test(error.message)
    );
});

test("detecta bloques SI sin cerrar", () => {
    assert.throws(
        () => parser(scanner('SI verdadero\n    Decir "falta FIN"\n')),
        /Falta FIN para cerrar el bloque SI.*línea 1/
    );
});

test("señala etiquetas inexistentes y divisiones por cero", async () => {
    await assert.rejects(run("IR Inexistente\n"), /No existe la etiqueta 'Inexistente'/);
    await assert.rejects(run("resultado = 4 / 0\n"), /No se puede dividir por cero/);
});

test("rechaza desbordamientos en las operaciones aritméticas", async () => {
    await assert.rejects(run("Decir (10 ^ 308) + (10 ^ 308)\n"), /La operación no produce un número válido/);
    await assert.rejects(run("Decir (10 ^ 308) - -(10 ^ 308)\n"), /La operación no produce un número válido/);
    await assert.rejects(run("Decir (10 ^ 308) * (10 ^ 308)\n"), /La operación no produce un número válido/);
    await assert.rejects(run("Decir (10 ^ 308) / (10 ^ -308)\n"), /La operación no produce un número válido/);
});

test("un RE sin llamada pendiente y una entrada cancelada dan errores", async () => {
    await assert.rejects(run("RE\n"), /RE no tiene una llamada IR pendiente/);
    await assert.rejects(run("Pedir respuesta\n"), /Se canceló la entrada/);
    await assert.rejects(
        interpreter(parser(scanner("Leer respuesta\n"))),
        /No se configuró una función de entrada/
    );
});

test("valida el contrato de entrada y conserva las entradas vacías", async () => {
    assert.deepEqual(await run("Pedir respuesta\nDecir respuesta\n", [""]), [""]);
    await assert.rejects(run("Pedir respuesta\n", [42]), /La entrada debe devolver texto o null/);
    await assert.rejects(
        interpreter(parser(scanner("Pedir respuesta\n")), { input: async () => undefined }),
        /La entrada debe devolver texto o null/
    );
});

test("valida argumentos de la API y admite opciones nulas", async () => {
    await interpreter([], null);
    await assert.rejects(interpreter(null), /El programa debe ser una lista de instrucciones/);
    await assert.rejects(interpreter([null]), /debe ser un nodo sintáctico/);
    await assert.rejects(interpreter([], "opciones"), /Las opciones del intérprete deben ser un objeto/);
    await assert.rejects(interpreter([], () => {}), /Las opciones del intérprete deben ser un objeto/);
    await assert.rejects(interpreter([], { signal: { aborted: false } }), /io.signal debe ser un AbortSignal/);

    const controller = new AbortController();
    controller.abort();
    await assert.rejects(interpreter([], { signal: controller.signal }), error => error.name === "AbortError");
});

test("AbortSignal cancela la ejecución mientras espera entrada o salida", async () => {
    const inputController = new AbortController();
    let receivedSignal;
    const inputExecution = interpreter(parser(scanner("Pedir respuesta\n")), {
        signal: inputController.signal,
        input: (name, signal) => {
            receivedSignal = signal;
            return new Promise(() => {});
        }
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(receivedSignal, inputController.signal);
    inputController.abort();
    await assert.rejects(inputExecution, error => error.name === "AbortError" && error.line === 1);

    const outputController = new AbortController();
    let outputSignal;
    const outputExecution = interpreter(parser(scanner("Decir 1\n")), {
        signal: outputController.signal,
        output: (value, signal) => {
            outputSignal = signal;
            return new Promise(() => {});
        }
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(outputSignal, outputController.signal);
    outputController.abort();
    await assert.rejects(outputExecution, error => error.name === "AbortError");

    const syncController = new AbortController();
    const values = [];
    const syncExecution = interpreter(parser(scanner("Decir 1\nDecir 2\n")), {
        signal: syncController.signal,
        output: value => {
            values.push(value);
            syncController.abort();
        }
    });
    await assert.rejects(syncExecution, error => error.name === "AbortError");
    assert.deepEqual(values, [1]);

    const loopController = new AbortController();
    const loopProgram = parser(scanner(
        Array.from({ length: 8193 }, (_, index) => "valor_" + index + " = " + index).join("\n")
    ));
    const abortTimer = setTimeout(() => loopController.abort(), 0);
    await assert.rejects(
        interpreter(loopProgram, {
            signal: loopController.signal,
            yieldExecution(signal) { assert.equal(signal, loopController.signal); }
        }),
        error => error.name === "AbortError"
    );
    clearTimeout(abortTimer);
});

test("propaga los errores de los callbacks de salida", async () => {
    await assert.rejects(
        interpreter(parser(scanner("Decir 1\n")), { output: () => { throw new Error("falló salida"); } }),
        /falló salida/
    );
});

test("mantiene la aridad existente de callbacks cuando no hay señal", async () => {
    let inputArguments;
    let outputArguments;
    await interpreter(parser(scanner("Pedir valor\nDecir valor\n")), {
        input: (...args) => {
            inputArguments = args.length;
            return "listo";
        },
        output: (...args) => { outputArguments = args.length; }
    });
    assert.equal(inputArguments, 1);
    assert.equal(outputArguments, 1);
});

test("detiene una cadena de llamadas IR excesivamente anidada", async () => {
    await assert.rejects(run("Inicio:\nIR Inicio\n"), /límite de llamadas IR anidadas/);
});

test("los ejemplos de saludo, nota, condiciones y subrutinas se pueden ejecutar", async () => {
    assert.deepEqual(
        await run(example("saludo.pseudo"), ["Ada"]),
        ["¿Cómo te llamas?", "Hola, Ada!"]
    );
    assert.deepEqual(
        await run(example("nota.pseudo"), ["55"]),
        ["Escribe tu nota", "Recuperación"]
    );
    assert.deepEqual(
        await run(example("condiciones.pseudo"), ["40"]),
        ["Adulto"]
    );
    assert.deepEqual(
        await run(example("subrutinas.pseudo")),
        ["El subprograma empezó.", "Programa terminado."]
    );
});

test("los proyectos nuevos de ejemplos producen resultados esperados", async () => {
    const fizzbuzz = await run(example("fizzbuzz.pseudo"));
    assert.equal(fizzbuzz.length, 32);
    assert.deepEqual(fizzbuzz.slice(0, 7), ["FizzBuzz del 1 al 30", 1, 2, "Fizz", 4, "Buzz", "Fizz"]);
    assert.equal(fizzbuzz[15], "FizzBuzz");
    assert.equal(fizzbuzz[30], "FizzBuzz");
    assert.equal(fizzbuzz[31], "Secuencia terminada.");

    assert.deepEqual(await run(example("temperatura.pseudo"), ["25"]), [
        "Conversor de temperatura",
        "Escribe grados Celsius",
        "Celsius: 25 °C",
        "Fahrenheit: 77 °F",
        "Kelvin: 298.15 K",
        "La temperatura está dentro del rango físico conocido."
    ]);

    assert.deepEqual(await run(example("presupuesto.pseudo"), ["2500", "1600", "500"]), [
        "Planificador de presupuesto mensual",
        "Ingresa tus ingresos del mes",
        "Ingresa tus gastos previstos",
        "Ingresa tu objetivo de ahorro",
        "Disponible después del ahorro: 400",
        "El presupuesto conserva un margen."
    ]);
});

test("el ejemplo de calculadora resuelve una operación y vuelve de la subrutina", async () => {
    const output = await run(example("calculadora.pseudo"), ["2", "3", "+", "n"]);
    assert.deepEqual(output, [
        "Dame un número",
        "Dame otro número",
        "Elige +, -, x o /",
        "Resultado: 5",
        "¿Quieres repetir? (y/n)",
        "Adiós"
    ]);
});

test("valida tipos en condiciones, lógica y conversiones numéricas", async () => {
    await assert.rejects(run('SI "falso"\n    Decir "no"\nFIN\n'), /debe producir un booleano/);
    await assert.rejects(run("Pedir cantidad\nNumero cantidad\n", [""]), /valor numérico/);
    await assert.rejects(run('Decir "texto" y verdadero\n'), /debe producir un booleano/);
});

test("reporta cadenas sin cerrar y errores de expresión", () => {
    assert.throws(() => scanner('Decir "sin cerrar'), /Cadena sin cerrar.*línea 1/);
    assert.throws(
        () => parser(scanner("Decir 1 +\n")),
        /Se esperaba un número, texto, booleano, variable o paréntesis/
    );
});

test("rechaza bloques y expresiones demasiado anidados sin desbordar la pila", () => {
    const nestedBlocks = "SI verdadero\n".repeat(130) + "Decir verdadero\n" + "FIN\n".repeat(130);
    assert.throws(() => parser(scanner(nestedBlocks)), /Los bloques SI superan el límite de anidamiento/);

    const nestedExpression = "Decir " + "(".repeat(130) + "1" + ")".repeat(130);
    assert.throws(() => parser(scanner(nestedExpression)), /La expresión supera el límite de anidamiento/);
});

test("FIN termina el programa sin ejecutar las líneas siguientes", async () => {
    assert.deepEqual(await run('Decir "antes"\nFIN\nDecir "después"\n'), ["antes"]);
});

test("Pedir suspende la ejecución hasta recibir una respuesta", async () => {
    let provideInput;
    const output = [];
    const program = parser(scanner("Pedir respuesta\nDecir respuesta\n"));
    const execution = interpreter(program, {
        output: value => output.push(value),
        input: () => new Promise(resolve => {
            provideInput = resolve;
        })
    });

    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(output, []);
    provideInput("recibida");
    await execution;
    assert.deepEqual(output, ["recibida"]);
});

test("onStep observa cada instrucción y su estado previo", async () => {
    const output = [];
    const steps = [];
    const program = parser(scanner("total = 2\ntotal = total + 3\nDecir total\nFIN\n"));
    await interpreter(program, {
        output: value => output.push(value),
        onStep: (statement, variables) => steps.push({
            line: statement.line,
            variables: new Map(variables)
        })
    });

    assert.deepEqual(steps.map(step => step.line), [1, 2, 3, 4]);
    assert.equal(steps[0].variables.size, 0);
    assert.equal(steps[1].variables.get("total"), 2);
    assert.equal(steps[2].variables.get("total"), 5);
    assert.deepEqual(output, [5]);
});

test("AbortSignal cancela una pausa solicitada por onStep", async () => {
    const controller = new AbortController();
    let releaseStep;
    const execution = interpreter(parser(scanner("Decir 1\n")), {
        signal: controller.signal,
        onStep: () => new Promise(resolve => {
            releaseStep = resolve;
        })
    });

    assert.equal(typeof releaseStep, "function");
    controller.abort();
    await assert.rejects(execution, { name: "AbortError" });
});

test("espera salidas asíncronas para conservar su orden", async () => {
    const output = [];
    await interpreter(parser(scanner("Decir 1\nDecir 2\n")), {
        output: value => new Promise(resolve => {
            setImmediate(() => {
                output.push(value);
                resolve();
            });
        })
    });
    assert.deepEqual(output, [1, 2]);
});

test("DOC delega la apertura de documentación y espera a que se cierre", async () => {
    const output = [];
    let closeDocumentation;
    const program = parser(scanner('DOC\nDecir "después"\n'));
    const execution = interpreter(program, {
        output: value => output.push(value),
        documentation: () => new Promise(resolve => {
            closeDocumentation = resolve;
        })
    });

    await new Promise(resolve => setImmediate(resolve));
    assert.equal(typeof closeDocumentation, "function");
    assert.deepEqual(output, []);
    closeDocumentation();
    await execution;
    assert.deepEqual(output, ["después"]);
});

test("DOC sin adaptador produce un error claro", async () => {
    await assert.rejects(
        interpreter(parser(scanner("DOC\n"))),
        /No se configuró una acción para abrir la documentación/
    );
});

test("el historial del depurador revierte estado, pila y contador de paso", async () => {
    const steps = [];
    const rewinds = [];
    let requestedBack = false;
    const result = await interpreter(parser(scanner("total = 1\ntotal = total + 1\nDecir total\nFIN")), {
        output: () => {},
        historyLimit: 16,
        onStep: (statement, variables, signal, context) => {
            steps.push({ line: statement.line, total: variables.get("total"), stepIndex: context.stepIndex });
            if (statement.line === 3 && !requestedBack) {
                requestedBack = true;
                return { action: "back" };
            }
        },
        onRewind: context => rewinds.push({ line: context.statement.line, stepIndex: context.stepIndex })
    });

    assert.equal(result, undefined);
    assert.deepEqual(rewinds, [{ line: 2, stepIndex: 2 }]);
    assert.deepEqual(steps.map(step => step.line), [1, 2, 3, 2, 3, 4]);
    assert.equal(steps[3].total, 1);
    assert.equal(steps[3].stepIndex, 2);
});

test("el paso atrás recupera la pila de llamadas IR/RE", async () => {
    const source = [
        "Inicio:",
        "    total = 1",
        "    IR Subrutina",
        "    Decir total",
        "    FIN",
        "Subrutina:",
        "    total = total + 1",
        "    RE"
    ].join("\n");
    const output = [];
    const rewinds = [];
    let rewound = false;
    await interpreter(parser(scanner(source)), {
        output: value => output.push(value),
        historyLimit: 16,
        onStep: statement => {
            if (statement.name === "RE" && !rewound) {
                rewound = true;
                return { action: "back" };
            }
        },
        onRewind: context => rewinds.push(context.statement.line)
    });

    assert.deepEqual(rewinds, [7]);
    assert.deepEqual(output, [2]);
});

test("el diagnóstico separa errores de sintaxis, etiquetas repetidas y posibles referencias ausentes", () => {
    const syntax = analyzeProgram("Decir 1 +\n");
    assert.equal(syntax.program, null);
    assert.equal(syntax.diagnostics[0].severity, "error");
    assert.equal(syntax.diagnostics[0].line, 1);

    const duplicate = analyzeProgram("Inicio:\nInicio:\nFIN");
    assert.ok(duplicate.diagnostics.some(item => item.code === "duplicate-label" && item.severity === "error"));

    const warnings = analyzeProgram("IR Falta\nDecir desconocida\n");
    assert.equal(warnings.program.length, 2);
    assert.deepEqual(warnings.diagnostics.map(item => item.code), ["unknown-label", "unknown-variable"]);
    assert.ok(warnings.diagnostics.every(item => item.severity === "warning"));
});

test("el diagnóstico encuentra variables interpoladas y limita el análisis automático de fuentes grandes", () => {
    const delimiter = String.fromCharCode(96);
    const template = analyzeProgram("Decir " + delimiter + "${ausente}" + delimiter);
    assert.equal(template.diagnostics[0].code, "unknown-variable");

    const oversized = analyzeProgram("x = 1\n".repeat(16667));
    assert.equal(oversized.skipped, true);
    assert.equal(oversized.diagnostics[0].code, "analysis-skipped");
    assert.ok(analyzeProgram("x = 1\n".repeat(16667), { force: true }).program);
});

test("el diagnóstico detecta divisores constantes en cero y condiciones numéricas", () => {
    const result = analyzeProgram([
        "Decir 12 / (3 - 3)",
        "Decir √(-4)",
        "SI 4",
        "    Decir 1",
        "FIN"
    ].join("\n"));
    assert.ok(result.diagnostics.some(item => item.code === "constant-zero-divisor" && item.line === 1));
    assert.ok(result.diagnostics.some(item => item.code === "negative-square-root" && item.line === 2));
    assert.ok(result.diagnostics.some(item => item.code === "non-boolean-condition" && item.line === 3));
});

test("los ejemplos incluidos no reciben avisos de referencias ausentes", () => {
    const files = fs.readdirSync(path.join(__dirname, "..", "examples"))
        .filter(file => file.endsWith(".pseudo"));
    for (const file of files) {
        const result = analyzeProgram(example(file));
        assert.deepEqual(result.diagnostics, [], file + " debe estar limpio en el diagnóstico");
    }
});

test("cede el control en programas largos cuando se solicita", async () => {
    const source = Array.from({ length: 8193 }, (_, index) => "valor_" + index + " = " + index).join("\n");
    let yields = 0;
    let yieldArgumentCount;
    await interpreter(parser(scanner(source)), {
        yieldExecution: async (...args) => { yields++; yieldArgumentCount = args.length; }
    });
    assert.equal(yields, 1);
    assert.equal(yieldArgumentCount, 0);
});

test("evalúa cadenas largas de operadores sin desbordar la pila", async () => {
    const sum = "Decir " + Array(30000).fill("1").join(" + ") + "\n";
    assert.deepEqual(await run(sum), [30000]);

    const shortCircuit = "Decir falso y " + Array(30000).fill("inexistente").join(" y ") + " o verdadero\n";
    assert.deepEqual(await run(shortCircuit), [true]);
});
