const IF_BRANCH_STOP_INSTRUCTIONS = new Set(["SINOT", "SINO", "FIN"]);
const ELSE_STOP_INSTRUCTIONS = new Set(["FIN"]);
const MAX_PARSE_NESTING_DEPTH = 128;

const parser = tokens => {
    let current = 0;
    let expressionDepth = 0;
    let blockDepth = 0;
    const statements = [];

    const isAtEnd = () => current >= tokens.length;
    const peek = () => isAtEnd() ? null : tokens[current];
    const previous = () => current === 0 ? null : tokens[current - 1];
    const check = type => current < tokens.length && tokens[current].type === type;
    const checkInstruction = name => current < tokens.length && tokens[current].type === "INST" && tokens[current].content === name;

    const advance = () => {
        if (!isAtEnd()) current++;
        return previous();
    };

    const match = (first, second, third, fourth) => {
        if (check(first) || (second !== undefined && check(second)) ||
            (third !== undefined && check(third)) || (fourth !== undefined && check(fourth))) {
            advance();
            return true;
        }
        return false;
    };

    const fail = (message, token = peek() || previous() || { line: 1, column: 1 }) => {
        const error = new SyntaxError(message + " (línea " + token.line + ", columna " + token.column + ")");
        error.line = token.line;
        error.column = token.column;
        throw error;
    };

    const withExpressionNesting = parse => {
        if (expressionDepth >= MAX_PARSE_NESTING_DEPTH) {
            fail("La expresión supera el límite de anidamiento de " + MAX_PARSE_NESTING_DEPTH);
        }
        expressionDepth++;
        try {
            return parse();
        } finally {
            expressionDepth--;
        }
    };

    const consume = (type, message) => {
        if (check(type)) return advance();
        fail(message);
    };

    const skipNewlines = () => {
        while (match("NL")) { /* Consume blank lines and expression continuations. */ }
    };

    const consumeLineEnd = () => {
        if (match("NL")) {
            skipNewlines();
            return;
        }
        if (!isAtEnd()) fail("Se esperaba el final de la línea");
    };

    const parsePrimary = () => {
        if (match("Number")) {
            const token = previous();
            return { type: "Literal", value: Number(token.content), line: token.line, column: token.column };
        }
        if (match("String")) {
            const token = previous();
            return { type: "Literal", value: token.content, line: token.line, column: token.column };
        }
        if (match("TemplateStart")) {
            const start = previous();
            const parts = [];
            while (!isAtEnd() && !check("TemplateEnd")) {
                if (match("TemplateText")) {
                    parts.push({ type: "Text", value: previous().content });
                    continue;
                }
                if (match("TemplateExprStart")) {
                    const expression = withExpressionNesting(parseOr);
                    consume("TemplateExprEnd", "Falta cerrar la interpolación");
                    parts.push({ type: "Expression", expression });
                    continue;
                }
                fail("Contenido inesperado en la cadena con interpolación");
            }
            consume("TemplateEnd", "Cadena con interpolación sin cerrar");
            if (parts.length === 1 && parts[0].type === "Text") {
                return { type: "Literal", value: parts[0].value, line: start.line, column: start.column };
            }
            return { type: "Template", parts, line: start.line, column: start.column };
        }
        if (match("Bool")) {
            const token = previous();
            return { type: "Literal", value: token.content === "verdadero", line: token.line, column: token.column };
        }
        if (match("IDENT")) {
            const token = previous();
            return { type: "Variable", name: token.content, line: token.line, column: token.column };
        }
        if (match("LParen")) {
            const open = previous();
            skipNewlines();
            const expression = withExpressionNesting(parseOr);
            skipNewlines();
            consume("RParen", "Falta cerrar el paréntesis");
            return expression || fail("La expresión entre paréntesis está vacía", open);
        }
        fail("Se esperaba un número, texto, booleano, variable o paréntesis");
    };

    const parsePower = () => {
        const left = parsePrimary();
        if (!match("Pow")) return left;
        const operator = previous();
        const right = withExpressionNesting(parseUnary);
        return { type: "Binary", op: operator.type, left, right, line: operator.line, column: operator.column };
    };

    const parseUnary = () => {
        if (match("Resta", "Bang", "Sqrt")) {
            const operator = previous();
            const operand = withExpressionNesting(parseUnary);
            return { type: "Unary", op: operator.type, operand, line: operator.line, column: operator.column };
        }
        return parsePower();
    };

    const parseFactor = () => {
        let expression = parseUnary();
        while (match("Multi", "Divi", "Modul")) {
            const operator = previous();
            const right = parseUnary();
            expression = { type: "Binary", op: operator.type, left: expression, right, line: operator.line, column: operator.column };
        }
        return expression;
    };

    const parseTerm = () => {
        let expression = parseFactor();
        while (match("Suma", "Resta")) {
            const operator = previous();
            const right = parseFactor();
            expression = { type: "Binary", op: operator.type, left: expression, right, line: operator.line, column: operator.column };
        }
        return expression;
    };

    const parseComparison = () => {
        let expression = parseTerm();
        while (match("Mayor", "MayorI", "Menor", "MenorI")) {
            const operator = previous();
            const right = parseTerm();
            expression = { type: "Binary", op: operator.type, left: expression, right, line: operator.line, column: operator.column };
        }
        return expression;
    };

    const parseEquality = () => {
        let expression = parseComparison();
        while (match("IIGUAL", "BIGUAL")) {
            const operator = previous();
            const right = parseComparison();
            expression = { type: "Binary", op: operator.type, left: expression, right, line: operator.line, column: operator.column };
        }
        return expression;
    };

    const parseAnd = () => {
        let expression = parseEquality();
        while (match("Y")) {
            const operator = previous();
            const right = parseEquality();
            expression = { type: "Logic", op: operator.type, left: expression, right, line: operator.line, column: operator.column };
        }
        return expression;
    };

    const parseOr = () => {
        let expression = parseAnd();
        while (match("O")) {
            const operator = previous();
            const right = parseAnd();
            expression = { type: "Logic", op: operator.type, left: expression, right, line: operator.line, column: operator.column };
        }
        return expression;
    };

    const parseExpression = () => parseOr();

    const parseBlock = stopInstructions => {
        if (blockDepth >= MAX_PARSE_NESTING_DEPTH) {
            fail("Los bloques SI superan el límite de anidamiento de " + MAX_PARSE_NESTING_DEPTH);
        }
        blockDepth++;
        try {
            const body = [];
            skipNewlines();
            while (!isAtEnd() && !(check("INST") && stopInstructions.has(peek().content))) {
                body.push(parseStatement(true));
                skipNewlines();
            }
            return body;
        } finally {
            blockDepth--;
        }
    };

    const parseIf = start => {
        const branches = [];

        const condition = parseExpression();
        consumeLineEnd();
        branches.push({
            condition,
            body: parseBlock(IF_BRANCH_STOP_INSTRUCTIONS)
        });

        while (checkInstruction("SINOT")) {
            advance();
            const branchCondition = parseExpression();
            consumeLineEnd();
            branches.push({
                condition: branchCondition,
                body: parseBlock(IF_BRANCH_STOP_INSTRUCTIONS)
            });
        }

        let elseBody = null;
        if (checkInstruction("SINO")) {
            advance();
            consumeLineEnd();
            elseBody = parseBlock(ELSE_STOP_INSTRUCTIONS);
        }

        if (!checkInstruction("FIN")) fail("Falta FIN para cerrar el bloque SI", start);
        advance();
        consumeLineEnd();
        return { type: "If", branches, elseBody, line: start.line, column: start.column };
    };

    const parseCommand = () => {
        const instruction = advance();
        const name = instruction.content;

        if (name === "SI") return parseIf(instruction);
        if (name === "SINO" || name === "SINOT") {
            fail(name + " solo se permite dentro de un bloque SI", instruction);
        }

        if (name === "FIN" || name === "RE" || name === "DOC") {
            consumeLineEnd();
            return { type: "Command", name, line: instruction.line, column: instruction.column };
        }

        if (name === "Pedir" || name === "Leer" || name === "Numero" || name === "Texto" || name === "Booleano" || name === "IR") {
            const target = consume("IDENT", "La instrucción " + name + " requiere un nombre");
            consumeLineEnd();
            return {
                type: "Command",
                name,
                target: target.content,
                line: instruction.line,
                column: instruction.column
            };
        }

        if (name === "Decir") {
            const expression = parseExpression();
            consumeLineEnd();
            return { type: "Command", name, expression, line: instruction.line, column: instruction.column };
        }

        fail("Instrucción no implementada: " + name, instruction);
    };

    const parseStatement = insideBlock => {
        if (check("INST")) return parseCommand();

        if (match("IDENT")) {
            const name = previous();
            if (match("PP")) {
                if (insideBlock) fail("Las etiquetas solo se permiten fuera de bloques SI", name);
                consumeLineEnd();
                return { type: "Label", name: name.content, line: name.line, column: name.column };
            }
            if (match("IGUAL")) {
                const value = parseExpression();
                consumeLineEnd();
                return { type: "Assign", name: name.content, value, line: name.line, column: name.column };
            }
            fail("Se esperaba '=' para asignar o ':' para declarar una etiqueta", name);
        }

        fail("Token inesperado al inicio de una instrucción");
    };

    skipNewlines();
    while (!isAtEnd()) {
        statements.push(parseStatement(false));
        skipNewlines();
    }
    return statements;
};

if (typeof module !== "undefined" && module.exports) module.exports = parser;
