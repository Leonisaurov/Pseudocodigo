const parser = tokens => {
    let count = 0;
    let statements = [];

    const isEnd = () => {
        return count + 1 > tokens.length;
    }

    const advance = () => {
        if (!isEnd()) count++;
        return previus();
    };

    const peek = () => {
        return tokens[count];
    }

    const previus = () => {
        return tokens[count - 1];
    }

    const check = type => {
        if (isEnd()) return false;
        return peek().type == type;
    };

    const match = (...types) => {
        for (let type of types) {
            if (check(type)) {
                advance();
                return true;
            }
        }

        return false;
    };

    const consume = (type, eMsg) => {
        if (check(type)) return advance();
        console.error(eMsg);
    };

    const primary = () => {
        if (match("Number")) return previus();
        if (match("String")) return previus();
        if (match("IDENT")) return previus();
        if (match("Bool")) return previus();
    }

    const unary = () => {
        if (match("Resta", "Bang", "Sqrt")) {
            return {
                type: "unary",
                op: previus(),
                unary: unary()
            };
        }

        return {
            type: "primary",
            primary: primary()
        };
    }

    const powers = () => {
        let expr = unary();

        while (match("Pow")) {
            let op = previus();
            let right = unary();
            expr = {
                type: "Binary",
                op,
                left: expr,
                right
            };
        }

        return expr;
    }

    const factor = () => {
        let expr = powers();

        while (match("Multi", "Divi", "Modul")) {
            let op = previus();
            let right = powers();
            expr = {
                type: "Binary",
                op,
                left: expr,
                right
            };
        }

        return expr;
    }

    const term = () => {
        let expr = factor();

        while (match("Suma", "Resta")) {
            let op = previus();
            let right = factor();
            expr = {
                type: "Binary",
                op,
                left: expr,
                right
            }
        }

        return expr;
    };

    const comparison = () => {
        let expr = term();

        while (match("Mayor", "MayorI", "Menor", "MenorI")) {
            let op = previus();
            let right = term();
            expr = {
                type: "Binary",
                op,
                left: expr,
                right
            };
        }

        return expr;
    }

    const equality = () => {
        let expr = comparison();

        while (match("IIGUAL", "BIGUAL")) {
            let op = previus();
            let right = comparison();
            expr = {
                type: "Binary",
                op,
                left: expr,
                right
            };
        }

        return expr;
    };

    const and = () => {
        let expr = equality();

        while (match("Y")) {
            let op = previus();
            let right = equality();
            expr = {
                type: "Logic",
                op,
                left: expr,
                right
            };
        }

        return expr;
    };

    const or = () => {
        let expr = and();

        while (match("O")) {
            let op = previus();
            let right = and();
            expr = {
                type: "Logic",
                op,
                left: expr,
                right
            };
            //console.log(expr)
        }

        return expr;
    };

    const expression = (name) => {
        const expr = or();

        if (match("IGUAL")) {
            let op = previus();
            let value = expression();

            if (name.type == "IDENT") {
                consume("NL", "Falta un salto de linea");
                return {
                    type: "assign",
                    name: name.content,
                    value
                };
            }
            console.error("No se puede");
        }

        if (match("PP")) {
            consume("NL", "Se esperaba un salto de linea");
            return {
                type: "pointer",
                name: name.content,
                line: name.line
            };
        }

        return expr;
    };

    const assign = () => {
        const name = previus();
        //console.log(name);

        return expression(name);
    };

    const order = () => {
        let instruc = previus();

        let expr = expression();
        console.log("Peek: ", peek());
        consume("NL", "Todo bien?");
        console.log("POST Peek: ", peek());

        return {
            type: "Order",
            instruc,
            expr
        };
    };

    const declaration = () => {
        if (match("INST")) return order();
        if (match("IDENT")) return assign();
        console.log(advance());
        console.log(statements)
        console.error("Systaxis Error")
    }

    while (!isEnd()) {
        statements.push(declaration());
    }

    //console.log(statements);

    return statements;
};
