const SCANNER_BACKTICK = String.fromCharCode(96);
const MAX_INTERPOLATION_NESTING_DEPTH = 128;
const SCANNER_INSTRUCTIONS = new Set([
    "Leer", "Decir", "Pedir", "Numero", "Texto", "Booleano",
    "IR", "RE", "SI", "SINO", "SINOT", "FIN", "DOC"
]);
const SCANNER_LETTER = /\p{L}/u;
const SCANNER_MARK_OR_NUMBER = /[\p{M}\p{N}]/u;
const SCANNER_DOUBLE_TOKENS = {
    "!=": "BIGUAL",
    "==": "IIGUAL",
    "<=": "MenorI",
    ">=": "MayorI"
};
const SCANNER_SINGLE_TOKENS = {
    "+": "Suma",
    "-": "Resta",
    "*": "Multi",
    "/": "Divi",
    "%": "Modul",
    "^": "Pow",
    "√": "Sqrt",
    "!": "Bang",
    "=": "IGUAL",
    "<": "Menor",
    ">": "Mayor",
    ":": "PP",
    "(": "LParen",
    ")": "RParen"
};
const SCANNER_ESCAPES = {
    n: "\n",
    r: "\r",
    t: "\t",
    "\\": "\\",
    "\"": "\"",
    "'": "'",
    "$": "$"
};

const scanner = (code, options = {}) => {
    options = options || {};
    const source = String(code ?? "");
    const tokens = [];
    let current = 0;
    let line = options.line || 1;
    let column = options.column || 1;
    const interpolationDepth = options.interpolationDepth || 0;
    const suppressNewlines = options.suppressNewlines === true;

    const isAtEnd = () => current >= source.length;
    const charAt = index => {
        if (index >= source.length) return "\0";
        const first = source.charCodeAt(index);
        return first >= 0xD800 && first <= 0xDBFF && index + 1 < source.length
            ? source.slice(index, index + 2)
            : source[index];
    };
    const peek = () => charAt(current);
    const peekNext = () => charAt(current + peek().length);

    const advance = () => {
        if (isAtEnd()) return "\0";
        const character = charAt(current);
        const start = current;
        current += character.length;
        if (character === "\r") {
            line++;
            column = 1;
        } else if (character === "\n") {
            if (source.charCodeAt(start - 1) !== 13) line++;
            column = 1;
        } else {
            column++;
        }
        return character;
    };

    const fail = (message, errorLine = line, errorColumn = column) => {
        const error = new SyntaxError(message + " (línea " + errorLine + ", columna " + errorColumn + ")");
        error.line = errorLine;
        error.column = errorColumn;
        throw error;
    };

    const addToken = (type, content = null, tokenLine = line, tokenColumn = column) => {
        tokens.push({ type, content, line: tokenLine, column: tokenColumn });
    };

    const isDigit = character => {
        const code = character.charCodeAt(0);
        return code >= 48 && code <= 57;
    };
    const isLetter = character => {
        const code = character.charCodeAt(0);
        return character === "_" || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) ||
            (code > 127 && SCANNER_LETTER.test(character));
    };
    const isIdentifierPart = character => {
        const code = character.charCodeAt(0);
        if (character === "_" || (code >= 48 && code <= 57) || (code >= 65 && code <= 90) ||
            (code >= 97 && code <= 122)) return true;
        return code > 127 && (SCANNER_LETTER.test(character) || SCANNER_MARK_OR_NUMBER.test(character));
    };

    const findInterpolationEnd = start => {
        let depth = 1;
        let quote = null;
        let escaped = false;

        for (let index = start; index < source.length; index++) {
            const character = source[index];
            const next = source[index + 1];

            if (quote !== null) {
                if (escaped) {
                    escaped = false;
                } else if (character === "\\") {
                    escaped = true;
                } else if (character === quote) {
                    quote = null;
                }
                continue;
            }

            if (character === "/" && next === "/") {
                while (index < source.length && source[index] !== "\n" && source[index] !== "\r") index++;
                continue;
            }
            if (character === "\"" || character === "'" || character === SCANNER_BACKTICK) {
                quote = character;
            } else if (character === "{") {
                depth++;
            } else if (character === "}") {
                depth--;
                if (depth === 0) return index;
            }
        }
        return -1;
    };

    const readString = (quote, startLine, startColumn) => {
        advance();
        const isTemplate = quote === SCANNER_BACKTICK;
        if (isTemplate) addToken("TemplateStart", null, startLine, startColumn);
        let text = "";
        let textStartLine = line;
        let textStartColumn = column;
        let componentCount = 0;

        const emitText = value => {
            addToken(isTemplate ? "TemplateText" : "String", value, textStartLine, textStartColumn);
            componentCount++;
        };

        const emitInterpolation = (expression, expressionLine, expressionColumn) => {
            const expressionTokens = scanner(expression, {
                line: expressionLine,
                column: expressionColumn,
                suppressFinalNewline: true,
                suppressNewlines: true,
                interpolationDepth: interpolationDepth + 1
            });
            if (expressionTokens.length === 0) {
                fail("La interpolación no puede estar vacía", expressionLine, expressionColumn);
            }
            addToken("TemplateExprStart", null, expressionLine, expressionColumn);
            for (const token of expressionTokens) tokens.push(token);
        };

        while (!isAtEnd()) {
            const character = peek();

            if (character === quote) {
                advance();
                if (text !== "" || componentCount === 0) emitText(text);
                if (isTemplate) addToken("TemplateEnd", null, line, column);
                return;
            }

            if (character === "\n" && !isTemplate) {
                fail("Las cadenas entre comillas no pueden ocupar varias líneas");
            }

            if (isTemplate && character === "$" && peekNext() === "{") {
                if (text !== "") emitText(text);
                text = "";
                advance();
                advance();
                const expressionLine = line;
                const expressionColumn = column;
                if (interpolationDepth >= MAX_INTERPOLATION_NESTING_DEPTH) {
                    fail("La interpolación supera el límite de anidamiento de " + MAX_INTERPOLATION_NESTING_DEPTH,
                        expressionLine, expressionColumn);
                }
                const expressionEnd = findInterpolationEnd(current);
                if (expressionEnd < 0) {
                    fail("Falta cerrar la interpolación", expressionLine, expressionColumn);
                }

                const expression = source.slice(current, expressionEnd);
                emitInterpolation(expression, expressionLine, expressionColumn);
                while (current <= expressionEnd) advance();
                addToken("TemplateExprEnd", null, line, column);
                componentCount++;
                textStartLine = line;
                textStartColumn = column;
                continue;
            }

            if (character === "\\") {
                advance();
                if (isAtEnd()) fail("Falta un carácter después de la barra de escape");
                const escaped = advance();
                text += Object.prototype.hasOwnProperty.call(SCANNER_ESCAPES, escaped)
                    ? SCANNER_ESCAPES[escaped]
                    : escaped;
                continue;
            }

            text += advance();
        }

        fail("Cadena sin cerrar", startLine, startColumn);
    };

    const readNumber = (startLine, startColumn) => {
        const start = current;
        while (isDigit(peek())) advance();

        if (peek() === "." && isDigit(peekNext())) {
            advance();
            while (isDigit(peek())) advance();
        }

        addToken("Number", source.slice(start, current), startLine, startColumn);
    };

    const readIdentifier = (startLine, startColumn) => {
        const start = current;
        advance();
        while (isIdentifierPart(peek())) advance();
        const value = source.slice(start, current);

        if (SCANNER_INSTRUCTIONS.has(value)) {
            addToken("INST", value, startLine, startColumn);
        } else if (value === "verdadero" || value === "falso") {
            addToken("Bool", value, startLine, startColumn);
        } else if (value === "y" || value === "o") {
            addToken(value.toUpperCase(), value, startLine, startColumn);
        } else {
            addToken("IDENT", value, startLine, startColumn);
        }
    };

    while (!isAtEnd()) {
        const startLine = line;
        const startColumn = column;
        const character = peek();

        if (character === " " || character === "\t") {
            advance();
            continue;
        }
        if (character === "\n" || character === "\r") {
            advance();
            if (!suppressNewlines && tokens.length > 0 && tokens[tokens.length - 1].type !== "NL") {
                addToken("NL", null, startLine, startColumn);
            }
            continue;
        }
        if (character === "/" && peekNext() === "/") {
            advance();
            advance();
            while (!isAtEnd() && peek() !== "\n" && peek() !== "\r") advance();
            continue;
        }
        if (isDigit(character)) {
            readNumber(startLine, startColumn);
            continue;
        }
        if (isLetter(character)) {
            readIdentifier(startLine, startColumn);
            continue;
        }
        if (character === "\"" || character === "'" || character === SCANNER_BACKTICK) {
            readString(character, startLine, startColumn);
            continue;
        }

        const pair = character + peekNext();
        const doubleToken = SCANNER_DOUBLE_TOKENS[pair];
        if (doubleToken) {
            advance();
            advance();
            addToken(doubleToken, null, startLine, startColumn);
            continue;
        }

        const singleToken = SCANNER_SINGLE_TOKENS[character];
        if (singleToken) {
            advance();
            addToken(singleToken, null, startLine, startColumn);
            continue;
        }

        fail("Carácter no reconocido: " + JSON.stringify(character), startLine, startColumn);
    }

    if (!options.suppressFinalNewline && tokens.length > 0 && tokens[tokens.length - 1].type !== "NL") {
        addToken("NL", null);
    }
    return tokens;
};

if (typeof module !== "undefined" && module.exports) module.exports = scanner;
