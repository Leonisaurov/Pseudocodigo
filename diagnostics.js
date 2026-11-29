const DIAGNOSTIC_AUTO_LIMIT = 100000;
const DIAGNOSTIC_RESULT_LIMIT = 100;
const diagnosticsScanner = typeof module !== "undefined" && module.exports ? require("./scanner.js") : scanner;
const diagnosticsParser = typeof module !== "undefined" && module.exports ? require("./parser.js") : parser;

const analyzeProgram = (source, options = {}) => {
    options = options || {};
    const code = String(source ?? "");
    const force = options.force === true;
    if (!force && code.length > DIAGNOSTIC_AUTO_LIMIT) {
        return {
            program: null,
            skipped: true,
            diagnostics: [{
                severity: "info",
                code: "analysis-skipped",
                message: "El análisis continuo se pausó para mantener fluido el editor. Ejecutar hará la comprobación completa.",
                line: 1,
                column: 1
            }]
        };
    }

    let program;
    try {
        program = diagnosticsParser(diagnosticsScanner(code));
    } catch (error) {
        return {
            program: null,
            skipped: false,
            diagnostics: [{
                severity: "error",
                code: "syntax",
                message: error.message || "No se pudo analizar el programa.",
                line: Number.isInteger(error.line) ? error.line : 1,
                column: Number.isInteger(error.column) ? error.column : 1
            }]
        };
    }

    const diagnostics = [];
    const labels = new Map();
    const definitions = new Set();
    const variableReferences = [];
    const labelReferences = [];
    let omitted = 0;

    const addDiagnostic = diagnostic => {
        if (diagnostics.length < DIAGNOSTIC_RESULT_LIMIT - 1) diagnostics.push(diagnostic);
        else omitted++;
    };

    const constantNumber = expression => {
        if (!expression) return null;
        if (expression.type === "Literal") {
            return typeof expression.value === "number" && Number.isFinite(expression.value) ? expression.value : null;
        }
        if (expression.type === "Unary" && (expression.op === "Resta" || expression.op === "Sqrt")) {
            const operand = constantNumber(expression.operand);
            if (operand === null) return null;
            const value = expression.op === "Resta" ? -operand : Math.sqrt(operand);
            return Number.isFinite(value) ? value : null;
        }
        if (expression.type !== "Binary") return null;
        const left = constantNumber(expression.left);
        const right = constantNumber(expression.right);
        if (left === null || right === null) return null;
        let value;
        switch (expression.op) {
            case "Suma": value = left + right; break;
            case "Resta": value = left - right; break;
            case "Multi": value = left * right; break;
            case "Divi":
                if (right === 0) return null;
                value = left / right;
                break;
            case "Modul":
                if (right === 0) return null;
                value = left % right;
                break;
            case "Pow": value = Math.pow(left, right); break;
            default: return null;
        }
        return Number.isFinite(value) ? value : null;
    };

    const visitExpression = expression => {
        if (!expression) return;
        if (expression.type === "Binary" && (expression.op === "Divi" || expression.op === "Modul") &&
            constantNumber(expression.right) === 0) {
            addDiagnostic({
                severity: "warning",
                code: "constant-zero-divisor",
                message: expression.op === "Divi"
                    ? "Esta división siempre usa cero como divisor."
                    : "Este módulo siempre usa cero como divisor.",
                line: expression.line,
                column: expression.column
            });
        }
        if (expression.type === "Unary" && expression.op === "Sqrt" && constantNumber(expression.operand) !== null &&
            constantNumber(expression.operand) < 0) {
            addDiagnostic({
                severity: "warning",
                code: "negative-square-root",
                message: "La raíz cuadrada de este valor negativo siempre produce un error.",
                line: expression.line,
                column: expression.column
            });
        }
        switch (expression.type) {
            case "Variable":
                variableReferences.push({ name: expression.name, line: expression.line, column: expression.column });
                return;
            case "Unary":
                visitExpression(expression.operand);
                return;
            case "Binary":
            case "Logic":
                visitExpression(expression.left);
                visitExpression(expression.right);
                return;
            case "Template":
                for (const part of expression.parts) {
                    if (part.type === "Expression") visitExpression(part.expression);
                }
                return;
            default:
                return;
        }
    };

    const visitStatements = statements => {
        for (const statement of statements) {
            if (statement.type === "Label") {
                if (labels.has(statement.name)) {
                    addDiagnostic({
                        severity: "error",
                        code: "duplicate-label",
                        message: "La etiqueta «" + statement.name + "» está repetida.",
                        line: statement.line,
                        column: statement.column
                    });
                } else {
                    labels.set(statement.name, statement);
                }
                continue;
            }

            if (statement.type === "Assign") {
                visitExpression(statement.value);
                definitions.add(statement.name);
                continue;
            }

            if (statement.type === "If") {
                for (const branch of statement.branches) {
                    if (branch.condition.type === "Literal" && typeof branch.condition.value !== "boolean") {
                        addDiagnostic({
                            severity: "warning",
                            code: "non-boolean-condition",
                            message: "La condición constante no es verdadera ni falsa.",
                            line: branch.condition.line,
                            column: branch.condition.column
                        });
                    }
                    visitExpression(branch.condition);
                    visitStatements(branch.body);
                }
                if (statement.elseBody) visitStatements(statement.elseBody);
                continue;
            }

            if (statement.type !== "Command") continue;
            if (statement.name === "Decir") visitExpression(statement.expression);
            if (statement.name === "Pedir" || statement.name === "Leer") definitions.add(statement.target);
            if (statement.name === "IR") labelReferences.push(statement);
            if (statement.name === "Numero" || statement.name === "Texto" || statement.name === "Booleano") {
                variableReferences.push({ name: statement.target, line: statement.line, column: statement.column });
            }
        }
    };

    visitStatements(program);

    for (const reference of variableReferences) {
        if (definitions.has(reference.name)) continue;
        addDiagnostic({
            severity: "warning",
            code: "unknown-variable",
            message: "«" + reference.name + "» no se asigna ni se lee con Pedir/Leer en este programa.",
            line: reference.line,
            column: reference.column
        });
    }

    for (const reference of labelReferences) {
        if (labels.has(reference.target)) continue;
        addDiagnostic({
            severity: "warning",
            code: "unknown-label",
            message: "IR apunta a la etiqueta inexistente «" + reference.target + "».",
            line: reference.line,
            column: reference.column
        });
    }

    if (omitted > 0) {
        diagnostics.push({
            severity: "info",
            code: "diagnostic-limit",
            message: "Se omitieron " + omitted.toLocaleString("es") + " avisos para mantener ligero el panel.",
            line: 1,
            column: 1
        });
    }

    diagnostics.sort((left, right) => left.line - right.line || left.column - right.column);
    return { program, skipped: false, diagnostics };
};

if (typeof module !== "undefined" && module.exports) module.exports = analyzeProgram;
