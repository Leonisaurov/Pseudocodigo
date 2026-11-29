const interpreter = async (program, io = {}) => {
    const variables = new Map();
    const labels = new Map();
    const returnStack = [];
    const executionStack = [{ statements: program, index: 0 }];
    let executedStatements = 0;
    const maxExecutedStatements = 100000;

    const output = typeof io.output === "function" ? io.output : value => console.log(value);
    const input = typeof io.input === "function" ? io.input : async () => null;

    const runtimeError = (message, statement) => {
        const line = statement && statement.line ? statement.line : 1;
        const column = statement && statement.column ? statement.column : 1;
        const error = new Error(message + " (línea " + line + ", columna " + column + ")");
        error.line = line;
        error.column = column;
        throw error;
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

    for (let index = 0; index < program.length; index++) {
        const statement = program[index];
        if (statement.type !== "Label") continue;
        if (labels.has(statement.name)) runtimeError("La etiqueta '" + statement.name + "' está repetida", statement);
        labels.set(statement.name, index);
    }

    const evaluate = async expression => {
        switch (expression.type) {
            case "Literal":
                return expression.value;
            case "Variable":
                return readVariable(expression.name, expression);
            case "Unary": {
                const operand = await evaluate(expression.operand);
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
            case "Logic": {
                const left = requireBoolean(await evaluate(expression.left), expression.left);
                if (expression.op === "Y") {
                    return left && requireBoolean(await evaluate(expression.right), expression.right);
                }
                if (expression.op === "O") {
                    return left || requireBoolean(await evaluate(expression.right), expression.right);
                }
                runtimeError("Operador lógico desconocido", expression);
                break;
            }
            case "Binary": {
                const left = await evaluate(expression.left);
                const right = await evaluate(expression.right);
                switch (expression.op) {
                    case "Suma":
                        return left + right;
                    case "Resta":
                        return toNumber(left, expression) - toNumber(right, expression);
                    case "Multi":
                        return toNumber(left, expression) * toNumber(right, expression);
                    case "Divi":
                        if (toNumber(right, expression) === 0) runtimeError("No se puede dividir por cero", expression);
                        return toNumber(left, expression) / toNumber(right, expression);
                    case "Modul":
                        if (toNumber(right, expression) === 0) runtimeError("No se puede calcular el módulo entre cero", expression);
                        return toNumber(left, expression) % toNumber(right, expression);
                    case "Pow": {
                        const result = Math.pow(toNumber(left, expression), toNumber(right, expression));
                        if (!Number.isFinite(result)) runtimeError("La potencia no produce un número válido", expression);
                        return result;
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
                break;
            }
            default:
                runtimeError("Expresión desconocida", expression);
        }
    };

    const toBoolean = (value, statement) => {
        if (typeof value === "boolean") return value;
        if (typeof value === "number" && (value === 0 || value === 1)) return value === 1;
        if (typeof value === "string") {
            const normalized = value.trim().toLocaleLowerCase();
            if (["verdadero", "true", "si", "sí", "1"].includes(normalized)) return true;
            if (["falso", "false", "no", "0", ""].includes(normalized)) return false;
        }
        runtimeError("Booleano solo acepta verdadero/falso, sí/no o 1/0", statement);
    };

    const executeCommand = async statement => {
        switch (statement.name) {
            case "Decir":
                await output(await evaluate(statement.expression));
                return null;
            case "Pedir":
            case "Leer": {
                const value = await input(statement.target);
                if (value === null) runtimeError("Se canceló la entrada para '" + statement.target + "'", statement);
                variables.set(statement.target, value);
                return null;
            }
            case "Numero": {
                const value = toNumber(readVariable(statement.target, statement), statement);
                variables.set(statement.target, value);
                return null;
            }
            case "Texto":
                variables.set(statement.target, String(readVariable(statement.target, statement)));
                return null;
            case "Booleano":
                variables.set(statement.target, toBoolean(readVariable(statement.target, statement), statement));
                return null;
            case "IR": {
                if (!labels.has(statement.target)) runtimeError("No existe la etiqueta '" + statement.target + "'", statement);
                if (returnStack.length >= 1000) runtimeError("Se alcanzó el límite de llamadas IR anidadas", statement);
                returnStack.push(executionStack.map(frame => ({ ...frame })));
                executionStack.length = 0;
                executionStack.push({ statements: program, index: labels.get(statement.target) + 1 });
                return "jump";
            }
            case "RE":
                if (returnStack.length === 0) runtimeError("RE no tiene una llamada IR pendiente", statement);
                executionStack.length = 0;
                executionStack.push(...returnStack.pop());
                return "jump";
            case "FIN":
                return "stop";
            case "DOC":
                runtimeError("La instrucción DOC aún no tiene una página de documentación", statement);
                break;
            default:
                runtimeError("Instrucción no implementada: " + statement.name, statement);
        }
    };

    const executeStatement = async statement => {
        switch (statement.type) {
            case "Label":
                return null;
            case "Assign":
                variables.set(statement.name, await evaluate(statement.value));
                return null;
            case "Command":
                return executeCommand(statement);
            case "If": {
                for (const branch of statement.branches) {
                    if (requireBoolean(await evaluate(branch.condition), branch.condition)) {
                        if (branch.body.length > 0) executionStack.push({ statements: branch.body, index: 0 });
                        return null;
                    }
                }
                if (statement.elseBody && statement.elseBody.length > 0) {
                    executionStack.push({ statements: statement.elseBody, index: 0 });
                }
                return null;
            }
            default:
                runtimeError("Instrucción desconocida", statement);
        }
    };

    while (executionStack.length > 0) {
        const frame = executionStack[executionStack.length - 1];
        if (frame.index >= frame.statements.length) {
            executionStack.pop();
            continue;
        }

        const statement = frame.statements[frame.index++];
        executedStatements++;
        if (executedStatements > maxExecutedStatements) {
            runtimeError("El programa superó el límite de 100000 instrucciones", statement);
        }
        const signal = await executeStatement(statement);
        if (signal === "stop") return;
    }
};

if (typeof module !== "undefined" && module.exports) module.exports = interpreter;
