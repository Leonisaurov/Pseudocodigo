const interpreter = async (program, io = {}) => {
    if (!Array.isArray(program)) throw new TypeError("El programa debe ser una lista de instrucciones");
    io = io ?? {};
    if (typeof io !== "object") {
        throw new TypeError("Las opciones del intérprete deben ser un objeto");
    }

    const variables = new Map();
    const labels = new Map();
    let returnStack = [];
    let executionStack = [{ statements: program, index: 0 }];
    const stopProgram = Symbol("stop");
    let executedStatements = 0;
    const maxExecutedStatements = 100000;
    const onStep = typeof io.onStep === "function" ? io.onStep : null;
    const requestedHistoryLimit = Number.isInteger(io.historyLimit) && io.historyLimit > 0 ? io.historyLimit : 0;
    const historyLimit = onStep ? Math.min(requestedHistoryLimit, 1000) : 0;
    const stepHistory = historyLimit ? new Array(historyLimit) : null;
    let historyHead = 0;
    let historyCount = 0;
    let currentStepSnapshot = null;

    const output = typeof io.output === "function" ? io.output : value => console.log(value);
    const input = typeof io.input === "function" ? io.input : null;
    const onRewind = typeof io.onRewind === "function" ? io.onRewind : null;
    const documentation = typeof io.documentation === "function" ? io.documentation : null;
    const signal = io.signal ?? null;
    const emitOutput = signal ? value => output(value, signal) : output;
    const yieldExecution = typeof io.yieldExecution === "function"
        ? io.yieldExecution
        : signal ? () => new Promise(resolve => setTimeout(resolve, 0)) : null;
    const instructionsPerYield = onStep ? 256 : 8192;
    let statementsUntilYield = instructionsPerYield;

    if (signal !== null && (typeof signal.aborted !== "boolean" ||
        typeof signal.addEventListener !== "function" || typeof signal.removeEventListener !== "function")) {
        throw new TypeError("io.signal debe ser un AbortSignal");
    }

    const runtimeError = (message, statement) => {
        const line = statement && statement.line ? statement.line : 1;
        const column = statement && statement.column ? statement.column : 1;
        const error = new Error(message + " (línea " + line + ", columna " + column + ")");
        error.line = line;
        error.column = column;
        throw error;
    };

    const createAbortError = statement => {
        const error = new Error("La ejecución fue cancelada");
        error.name = "AbortError";
        if (statement) {
            error.line = statement.line || 1;
            error.column = statement.column || 1;
        }
        return error;
    };

    const awaitWithAbort = (value, statement) => {
        if (signal.aborted) return Promise.reject(createAbortError(statement));
        return new Promise((resolve, reject) => {
            let settled = false;
            const cleanup = () => signal.removeEventListener("abort", onAbort);
            const onAbort = () => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(createAbortError(statement));
            };
            signal.addEventListener("abort", onAbort, { once: true });
            Promise.resolve(value).then(result => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(result);
            }, error => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(error);
            });
            if (signal.aborted) onAbort();
        });
    };

    const saveStepState = () => {
        if (!historyLimit) return;
        const snapshot = {
            variableChanges: new Map(),
            executionStack,
            returnStack,
            executedStatements,
            statementsUntilYield
        };
        currentStepSnapshot = snapshot;
        if (historyCount < historyLimit) {
            stepHistory[(historyHead + historyCount) % historyLimit] = snapshot;
            historyCount++;
        } else {
            stepHistory[historyHead] = snapshot;
            historyHead = (historyHead + 1) % historyLimit;
        }
    };
    const takeLastStepState = () => {
        if (historyCount === 0) return null;
        const index = (historyHead + historyCount - 1) % historyLimit;
        const snapshot = stepHistory[index];
        stepHistory[index] = undefined;
        historyCount--;
        return snapshot;
    };
    const restoreStepState = snapshot => {
        for (const [name, previous] of snapshot.variableChanges) {
            if (previous.hadValue) variables.set(name, previous.value);
            else variables.delete(name);
        }
        executionStack = snapshot.executionStack;
        returnStack = snapshot.returnStack;
        executedStatements = snapshot.executedStatements;
        statementsUntilYield = snapshot.statementsUntilYield;
        currentStepSnapshot = null;
    };
    const writeVariable = (name, value) => {
        if (currentStepSnapshot && !currentStepSnapshot.variableChanges.has(name)) {
            currentStepSnapshot.variableChanges.set(name, {
                hadValue: variables.has(name),
                value: variables.get(name)
            });
        }
        variables.set(name, value);
    };

    const readVariable = (name, statement) => {
        if (!variables.has(name)) runtimeError("La variable '" + name + "' no tiene un valor", statement);
        return variables.get(name);
    };

    const toNumber = (value, statement) => {
        if (typeof value === "string" && value.trim() === "") {
            runtimeError("Se esperaba un valor numérico", statement);
        }
        const number = Number(value);
        if (!Number.isFinite(number)) runtimeError("Se esperaba un valor numérico", statement);
        return number;
    };

    const requireBoolean = (value, statement) => {
        if (typeof value !== "boolean") runtimeError("La condición debe producir un booleano", statement);
        return value;
    };

    const requireFiniteResult = (value, expression, message = "La operación no produce un número válido") => {
        if (!Number.isFinite(value)) runtimeError(message, expression);
        return value;
    };

    for (let index = 0; index < program.length; index++) {
        const statement = program[index];
        if (!statement || typeof statement !== "object") {
            throw new TypeError("La instrucción " + (index + 1) + " debe ser un nodo sintáctico");
        }
        if (statement.type !== "Label") continue;
        if (labels.has(statement.name)) runtimeError("La etiqueta '" + statement.name + "' está repetida", statement);
        labels.set(statement.name, index);
    }

    const applyBinary = (operator, left, right, expression) => {
        switch (operator) {
            case "Suma": {
                const result = left + right;
                return typeof result === "number" ? requireFiniteResult(result, expression) : result;
            }
            case "Resta":
                return requireFiniteResult(toNumber(left, expression) - toNumber(right, expression), expression);
            case "Multi":
                return requireFiniteResult(toNumber(left, expression) * toNumber(right, expression), expression);
            case "Divi": {
                const divisor = toNumber(right, expression);
                if (divisor === 0) runtimeError("No se puede dividir por cero", expression);
                return requireFiniteResult(toNumber(left, expression) / divisor, expression);
            }
            case "Modul": {
                const divisor = toNumber(right, expression);
                if (divisor === 0) runtimeError("No se puede calcular el módulo entre cero", expression);
                return requireFiniteResult(toNumber(left, expression) % divisor, expression);
            }
            case "Pow": {
                const result = Math.pow(toNumber(left, expression), toNumber(right, expression));
                return requireFiniteResult(result, expression, "La potencia no produce un número válido");
            }
            case "IIGUAL":
                return left === right;
            case "BIGUAL":
                return left !== right;
            case "Mayor":
                return left > right;
            case "MayorI":
                return left >= right;
            case "Menor":
                return left < right;
            case "MenorI":
                return left <= right;
            default:
                runtimeError("Operador desconocido", expression);
        }
    };

    const evaluateBinaryChain = expression => {
        if (expression.left.type !== "Binary") {
            return applyBinary(expression.op, evaluate(expression.left), evaluate(expression.right), expression);
        }

        const chain = [];
        let first = expression;
        while (first.type === "Binary") {
            chain.push(first);
            first = first.left;
        }

        let value = evaluate(first);
        for (let index = chain.length - 1; index >= 0; index--) {
            const operation = chain[index];
            value = applyBinary(operation.op, value, evaluate(operation.right), operation);
        }
        return value;
    };

    const evaluateLogicChain = expression => {
        if (expression.left.type !== "Logic") {
            const left = requireBoolean(evaluate(expression.left), expression.left);
            if (expression.op === "Y") {
                return left && requireBoolean(evaluate(expression.right), expression.right);
            }
            if (expression.op === "O") {
                return left || requireBoolean(evaluate(expression.right), expression.right);
            }
            runtimeError("Operador lógico desconocido", expression);
        }

        const chain = [];
        let first = expression;
        while (first.type === "Logic") {
            chain.push(first);
            first = first.left;
        }

        let value = requireBoolean(evaluate(first), first);
        for (let index = chain.length - 1; index >= 0; index--) {
            const operation = chain[index];
            if (operation.op === "Y") {
                if (value) value = requireBoolean(evaluate(operation.right), operation.right);
            } else if (operation.op === "O") {
                if (!value) value = requireBoolean(evaluate(operation.right), operation.right);
            } else {
                runtimeError("Operador lógico desconocido", operation);
            }
        }
        return value;
    };

    const evaluate = expression => {
        switch (expression.type) {
            case "Literal":
                return expression.value;
            case "Template": {
                if (expression.parts.length === 1) {
                    const part = expression.parts[0];
                    return part.type === "Text" ? part.value : String(evaluate(part.expression));
                }
                let result = "";
                for (const part of expression.parts) {
                    result += part.type === "Text" ? part.value : String(evaluate(part.expression));
                }
                return result;
            }
            case "Variable":
                return readVariable(expression.name, expression);
            case "Unary": {
                const operand = evaluate(expression.operand);
                switch (expression.op) {
                    case "Resta":
                        return -toNumber(operand, expression);
                    case "Bang":
                        return !requireBoolean(operand, expression);
                    case "Sqrt": {
                        const result = Math.sqrt(toNumber(operand, expression));
                        if (!Number.isFinite(result)) runtimeError("La raíz cuadrada requiere un número no negativo", expression);
                        return result;
                    }
                    default:
                        runtimeError("Operador unario desconocido", expression);
                }
                break;
            }
            case "Logic":
                return evaluateLogicChain(expression);
            case "Binary":
                return evaluateBinaryChain(expression);
            default:
                runtimeError("Expresión desconocida", expression);
        }
    };

    const toBoolean = (value, statement) => {
        if (typeof value === "boolean") return value;
        if (typeof value === "number" && (value === 0 || value === 1)) return value === 1;
        if (typeof value === "string") {
            const normalized = value.trim().toLowerCase();
            if (["verdadero", "true", "si", "sí", "1"].includes(normalized)) return true;
            if (["falso", "false", "no", "0", ""].includes(normalized)) return false;
        }
        runtimeError("Booleano solo acepta verdadero/falso, sí/no o 1/0", statement);
    };

    const executeCommand = statement => {
        switch (statement.name) {
            case "Decir": {
                const value = evaluate(statement.expression);
                return emitOutput(value);
            }
            case "Numero": {
                const value = toNumber(readVariable(statement.target, statement), statement);
                writeVariable(statement.target, value);
                return;
            }
            case "Texto":
                writeVariable(statement.target, String(readVariable(statement.target, statement)));
                return;
            case "Booleano":
                writeVariable(statement.target, toBoolean(readVariable(statement.target, statement), statement));
                return;
            case "IR": {
                if (!labels.has(statement.target)) runtimeError("No existe la etiqueta '" + statement.target + "'", statement);
                if (returnStack.length >= 1000) runtimeError("Se alcanzó el límite de llamadas IR anidadas", statement);
                if (historyLimit) returnStack = [...returnStack, executionStack];
                else returnStack.push(executionStack);
                executionStack = [{ statements: program, index: labels.get(statement.target) + 1 }];
                return;
            }
            case "RE":
                if (returnStack.length === 0) runtimeError("RE no tiene una llamada IR pendiente", statement);
                if (historyLimit) {
                    executionStack = returnStack[returnStack.length - 1];
                    returnStack = returnStack.slice(0, -1);
                } else {
                    executionStack = returnStack.pop();
                }
                return;
            case "FIN":
                return stopProgram;
            case "DOC":
                if (!documentation) runtimeError("No se configuró una acción para abrir la documentación", statement);
                return documentation(statement, signal);
            default:
                runtimeError("Instrucción no implementada: " + statement.name, statement);
        }
    };

    const executeStatement = statement => {
        switch (statement.type) {
            case "Label":
                return;
            case "Assign":
                writeVariable(statement.name, evaluate(statement.value));
                return;
            case "Command":
                return executeCommand(statement);
            case "If": {
                for (const branch of statement.branches) {
                    if (requireBoolean(evaluate(branch.condition), branch.condition)) {
                        if (branch.body.length > 0) {
                            const frame = { statements: branch.body, index: 0 };
                            if (historyLimit) executionStack = [...executionStack, frame];
                            else executionStack.push(frame);
                        }
                        return;
                    }
                }
                if (statement.elseBody && statement.elseBody.length > 0) {
                    const frame = { statements: statement.elseBody, index: 0 };
                    if (historyLimit) executionStack = [...executionStack, frame];
                    else executionStack.push(frame);
                }
                return;
            }
            default:
                runtimeError("Instrucción desconocida", statement);
        }
    };

    const readInput = async statement => {
        if (!input) {
            runtimeError("No se configuró una función de entrada para '" + statement.target + "'", statement);
        }
        const value = signal
            ? await awaitWithAbort(input(statement.target, signal), statement)
            : await input(statement.target);
        if (value === null) runtimeError("Se canceló la entrada para '" + statement.target + "'", statement);
        if (typeof value !== "string") {
            runtimeError("La entrada debe devolver texto o null", statement);
        }
        writeVariable(statement.target, value);
    };

    if (signal && signal.aborted) throw createAbortError();

    while (executionStack.length > 0) {
        if (signal && signal.aborted) throw createAbortError();
        const frame = executionStack[executionStack.length - 1];
        if (frame.index >= frame.statements.length) {
            if (historyLimit) executionStack = executionStack.slice(0, -1);
            else executionStack.pop();
            continue;
        }

        if (historyLimit) saveStepState();
        const statement = frame.statements[frame.index];
        if (historyLimit) {
            const nextStack = executionStack.slice();
            nextStack[nextStack.length - 1] = { statements: frame.statements, index: frame.index + 1 };
            executionStack = nextStack;
        } else {
            frame.index++;
        }
        executedStatements++;
        if (executedStatements > maxExecutedStatements) {
            runtimeError("El programa superó el límite de 100000 instrucciones", statement);
        }
        if (onStep) {
            let stepResult = historyLimit
                ? onStep(statement, variables, signal, {
                    canStepBack: historyCount > 1,
                    stepIndex: executedStatements
                })
                : onStep(statement, variables, signal);
            if (stepResult && typeof stepResult.then === "function") {
                stepResult = signal ? await awaitWithAbort(stepResult, statement) : await stepResult;
            }
            if (historyLimit && stepResult && stepResult.action === "back" && historyCount > 1) {
                takeLastStepState();
                const previousState = takeLastStepState();
                restoreStepState(previousState);
                statementsUntilYield = instructionsPerYield;
                const nextFrame = executionStack[executionStack.length - 1];
                const nextStatement = nextFrame && nextFrame.statements[nextFrame.index];
                if (onRewind) onRewind({
                    statement: nextStatement || null,
                    stepIndex: executedStatements + 1
                });
                continue;
            }
        }
        if (statement.type === "Command" && (statement.name === "Pedir" || statement.name === "Leer")) {
            await readInput(statement);
            statementsUntilYield = instructionsPerYield;
            continue;
        }
        const result = executeStatement(statement);
        if (result === stopProgram) return;
        if (statement.type === "Command" && (statement.name === "Decir" || statement.name === "DOC") &&
            result && typeof result.then === "function") {
            if (signal) await awaitWithAbort(result, statement);
            else await result;
        }
        if (yieldExecution && --statementsUntilYield === 0) {
            const yieldResult = signal ? yieldExecution(signal) : yieldExecution();
            if (yieldResult && typeof yieldResult.then === "function") {
                if (signal) await awaitWithAbort(yieldResult, statement);
                else await yieldResult;
            } else if (signal) {
                await awaitWithAbort(new Promise(resolve => setTimeout(resolve, 0)), statement);
            }
            statementsUntilYield = instructionsPerYield;
        }
        if (signal && signal.aborted) throw createAbortError(statement);
    }
};

if (typeof module !== "undefined" && module.exports) module.exports = interpreter;
