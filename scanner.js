const scanner = (code, options = {}) => {
    const source = Array.from(String(code ?? ""));
    const tokens = [];
    const instructions = new Set([
        "Leer", "Decir", "Pedir", "Numero", "Texto", "Booleano",
        "IR", "RE", "SI", "SINO", "SINOT", "FIN", "DOC"
    ]);
    let current = 0;
    let line = options.line || 1;
    let column = options.column || 1;

    const isAtEnd = () => current >= source.length;
    const peek = () => isAtEnd() ? "\0" : source[current];
    const peekNext = () => current + 1 >= source.length ? "\0" : source[current + 1];
    const location = () => ({ line, column });

    const advance = () => {
        if (isAtEnd()) return "\0";
        const character = source[current++];
        if (character === "\n") {
            line++;
            column = 1;
        } else {
            column++;
        }
        return character;
    };

    const fail = (message, where = location()) => {
        const error = new SyntaxError(message + " (línea " + where.line + ", columna " + where.column + ")");
        error.line = where.line;
        error.column = where.column;
        throw error;
    };

    const addToken = (type, content = null, where = location(), lexeme = null) => {
        tokens.push({ type, content, line: where.line, column: where.column, lexeme });
    };

    const isDigit = character => character >= "0" && character <= "9";
    const isLetter = character => character === "_" || /\p{L}/u.test(character);
    const isIdentifierPart = character => isLetter(character) || /\p{M}|\p{N}/u.test(character);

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

            if ((character === "/" && next === "/")) {
                while (index < source.length && source[index] !== "\n") index++;
                continue;
            }
            if (character === '"' || character === "'" || character === String.fromCharCode(96)) {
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

    const readString = (quote, start) => {
        advance();
        const isTemplate = quote === String.fromCharCode(96);
        let text = "";
        let textStart = location();
        let componentCount = 0;

        const emitText = value => {
            if (componentCount > 0) addToken("Suma", null, textStart);
            addToken("String", value, textStart);
            componentCount++;
        };

        const emitInterpolation = (expression, expressionStart) => {
            const expressionTokens = scanner(expression, {
                line: expressionStart.line,
                column: expressionStart.column,
                suppressFinalNewline: true
            }).filter(token => token.type !== "NL");

            if (expressionTokens.length === 0) {
                fail("La interpolación no puede estar vacía", expressionStart);
            }
            if (componentCount > 0) addToken("Suma", null, expressionStart);
            tokens.push(...expressionTokens);
            componentCount++;
        };

        while (!isAtEnd()) {
            const character = peek();

            if (character === quote) {
                advance();
                if (text !== "" || componentCount === 0) emitText(text);
                return;
            }

            if (character === "\n" && !isTemplate) {
                fail("Las cadenas entre comillas no pueden ocupar varias líneas", location());
            }

            if (isTemplate && character === "$" && peekNext() === "{") {
                if (text !== "") emitText(text);
                text = "";
                advance();
                advance();
                const expressionStart = location();
                const expressionEnd = findInterpolationEnd(current);
                if (expressionEnd < 0) {
                    fail("Falta cerrar la interpolación", expressionStart);
                }

                const expression = source.slice(current, expressionEnd).join("");
                emitInterpolation(expression, expressionStart);
                while (current <= expressionEnd) advance();
                textStart = location();
                continue;
            }

            if (character === "\\") {
                advance();
                if (isAtEnd()) fail("Falta un carácter después de la barra de escape", location());
                const escaped = advance();
                const escapes = {
                    n: "\n",
                    r: "\r",
                    t: "\t",
                    "\\": "\\",
                    "\"": "\"",
                    "'": "'",
                    "$": "$"
                };
                text += Object.prototype.hasOwnProperty.call(escapes, escaped) ? escapes[escaped] : escaped;
                continue;
            }

            text += advance();
        }

        fail("Cadena sin cerrar", start);
    };

    const readNumber = start => {
        let value = "";
        while (isDigit(peek())) value += advance();

        if (peek() === "." && isDigit(peekNext())) {
            value += advance();
            while (isDigit(peek())) value += advance();
        }

        addToken("Number", value, start, value);
    };

    const readIdentifier = start => {
        let value = advance();
        while (isIdentifierPart(peek())) value += advance();

        if (instructions.has(value)) {
            addToken("INST", value, start, value);
        } else if (value === "verdadero" || value === "falso") {
            addToken("Bool", value, start, value);
        } else if (value === "y" || value === "o") {
            addToken(value.toUpperCase(), value, start, value);
        } else {
            addToken("IDENT", value, start, value);
        }
    };

    while (!isAtEnd()) {
        const start = location();
        const character = peek();

        if (character === " " || character === "\t" || character === "\r") {
            advance();
            continue;
        }
        if (character === "\n") {
            advance();
            if (tokens.length > 0 && tokens[tokens.length - 1].type !== "NL") {
                addToken("NL", null, start, "\n");
            }
            continue;
        }
        if (character === "/" && peekNext() === "/") {
            advance();
            advance();
            while (!isAtEnd() && peek() !== "\n") advance();
            continue;
        }
        if (isDigit(character)) {
            readNumber(start);
            continue;
        }
        if (isLetter(character)) {
            readIdentifier(start);
            continue;
        }
        if (character === "\"" || character === "'" || character === String.fromCharCode(96)) {
            readString(character, start);
            continue;
        }

        const doubleCharacterTokens = {
            "!=": "BIGUAL",
            "==": "IIGUAL",
            "<=": "MenorI",
            ">=": "MayorI"
        };
        const pair = character + peekNext();
        if (doubleCharacterTokens[pair]) {
            advance();
            advance();
            addToken(doubleCharacterTokens[pair], null, start, pair);
            continue;
        }

        const singleCharacterTokens = {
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
        const type = singleCharacterTokens[character];
        if (type) {
            advance();
            addToken(type, null, start, character);
            continue;
        }

        fail("Carácter no reconocido: " + JSON.stringify(character), start);
    }

    if (!options.suppressFinalNewline && tokens.length > 0 && tokens[tokens.length - 1].type !== "NL") {
        addToken("NL", null, location(), "\n");
    }
    return tokens;
};

if (typeof module !== "undefined" && module.exports) module.exports = scanner;
