const scanner = code => {
    let count = 0;
    let tokens = [];
    let line = 0;

    const instructions = ["Leer", "Decir", "Pedir", "Numero", "Texto", "Booleano", "IR", "RE", "SI", "SINO", "SINOT", "FIN", "DOC"];

    const isEnd = () => {
        return count + 1 > code.length;
    }

    const advance = () => {
        count++;
    }

    const previus = () => {
        count--;
    }

    const peek = () => {
        if (count + 1 > code.length) return "\0";
        return code.charAt(count);
    }

    const peekNext = () => {
        if (count + 2 > code.length) return "\0";
        return code.charAt(count + 1);
    }

    const match = (type) => {
        if (peekNext() == type) {
            advance();
            return true;
        }

        return false;
    }

    const isNumeric = n => {
        return n >= '0' && n <= '9';
    };

    const isAlpha = a => {
        return (a >= "a" && a <= "z") ||
            (a >= "A" && a <= "Z");
    }

    const isAlphaNumeric = an => {
        return isAlpha(an) || isNumeric(an);
    }

    const addToken = (type, lexeme, content) => {
        tokens.push({
            type,
            lexeme,
            content,
            line
        });
    };

    const decompressString = content => {
        let count = 0;
        let i = 0;
        let open = false;
        let f = true;

        const peek = () => {
            return content[i];
        };

        const match = exp => {
            if (i + 1 > content.length) return false;
            if (content[i + 1] == exp) {
                i++;
                return true;
            }
            return false;
        }

        for (i = 0; i < content.length; i++) {
            if (!open && peek() == "$" && match("{")) {
                if(content.substring(count, i - 1) == "") {
                    count = i + 1;
                    open = true;
                    continue;
                }
                if (!f) addToken("Suma", null, null);
                    else f = false;

                addToken("String", null, content.substring(count, i - 1));
                count = i + 1;
                open = true;
                continue;
            }
            else if (open && match("}")) {
                let tikis = scanner(content.substring(count, i));
                tikis.pop();

                if (!f) addToken("Suma", null, null);
                    else f = false;
                tokens = [...tokens, ...tikis];

                count = i + 1;
                open = false;
            }
        }

        if (!open && content.substring(count, i) != "") {
            if(!f) addToken("Suma", null, null);
                else f = false;
            addToken("String", null, content.substring(count, i));
        }
        count = i;
    };

    const string = (p, v) => {
        let start = count;
        while (!isEnd() && peekNext() != p) advance();
        advance();
        let content = code.substring(start + 1, count);
        if (v) decompressString(content);
            else addToken("String", null, content);
    };

    const number = () => {
        let start = count;
        while (!isEnd() && isNumeric(peek())) advance();
        if (peek() != ".") {
            addToken("Number", null, code.substring(start, count));
            previus();
            return;
        }
        advance();
        while (!isEnd() && isNumeric(peek())) advance();
        addToken("Number", null, code.substring(start, count));
        previus();
    }

    const identifier = () => {
        const start = count;
        while (!isEnd() && isAlphaNumeric(peek())) advance();
        if (instructions.indexOf(code.substring(start, count)) != -1) {
            addToken("INST", null, code.substring(start, count));
            previus();
            return;
        }

        if (["verdadero", "falso"].indexOf(code.substring(start, count)) != -1) {
            addToken("Bool", null, code.substring(start, count));
            previus();
            return;
        }

        if (["o", "y"].indexOf(code.substring(start, count)) != -1) {
            addToken(code.substring(start, count).toUpperCase(), null, null);
            previus();
            return;
        }

        addToken("IDENT", null, code.substring(start, count));

        previus();
    }

    while (!isEnd()) {
        const letter = peek();

        switch (letter) {
            case "+":
                addToken("Suma", null, null);
                break;
            case "-":
                addToken("Resta", null, null);
                break;
            case "*":
                addToken("Multi", null, null);
                break;
            case "/":
                if (match("/")) {
                    while (!isEnd() && peekNext() != "\n") advance();
                } else {
                    addToken("Divi", null, null);
                }
                break;
            case "%":
                addToken("Modul", null, null);
                break;
            case "^":
                addToken("Pow", null, null);
                break;
            case "√":
                addToken("Sqrt", null, null);
                break;
            case "!":
                if (match("=")) addToken("BIGUAL", null, null);
                    else addToken("Bang", null, null);
                break;
            case "=":
                if (match("=")) {
                    addToken("IIGUAL", null, null);
                } else {
                    addToken("IGUAL", null, null);
                }
                break;
            case "<":
                if (match("=")) {
                    addToken("MenorI", null, null);
                } else {
                    addToken("Menor", null, null);
                }
                break;
            case ">":
                if (match("=")) {
                    addToken("MayorI", null, null);
                } else {
                    addToken("Mayor", null, null);
                }
                break;
            case ":":
                addToken("PP", null, null);
                break;
            case "\n":
                line++;
                if (tokens.length == 0) break;
                if (tokens[tokens.length - 1].type != "NL")
                    addToken("NL", null, null);

            case " ":
            case "\t":
                break;
            case "`":
                string("`", true);
                break;
            case "'":
            case '"':
                string(letter);
                break;
            default:
                if (isNumeric(letter)) number();
                    else if (isAlpha(letter)) identifier();
        }

        advance();
    }

    if (tokens.length != 0 && tokens[tokens.length - 1].type != "NL") addToken("NL", null, null);

    return tokens;
};
