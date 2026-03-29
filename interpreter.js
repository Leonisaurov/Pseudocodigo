const interpreter = (program) => {

    const vars = {};
    const pointer = {};
    const dotter = [];
    let IFE = true;
    let ELSA = 0;
    let statement;

    const endStatement = Symbol("Termina el programa");

    const execute = (statement) => {
        return eval(`${statement.type}Act(statement)`);
    };

    const solve = (statement) => {
        return eval(`${statement.type}Act(statement)`);
    }

    const getV = (statement) => {
        return eval(`${statement.type}Get(statement)`);
    };

    const OrderAct = (stmt) => {
        switch (stmt.instruc.content) {
            case "Decir":
                alert(getV(stmt.expr));
                break;
            case "Pedir":
                vars[solve(stmt.expr)] = prompt();
                break;
            case "FIN":
                return endStatement;
            case "Numero":
                vars[solve(stmt.expr)] = Number(vars[solve(stmt.expr)]);
                break;
            case "Texto":
                vars[solve(stmt.expr)] = String(getV(stmt.expr));
                break;
            case "Booleano":
                vars[solve(stmt.expr)] = (["verdadero", 1].indexOf(getV(stmt.expr)) == -1 ? false : true);
                break;
            case "IR":
                dotter.push(statement);
                statement = pointer[solve(stmt.expr)] - 1;
                break;
            case "RE":
                if(dotter.length == 0) break;
                statement = dotter.pop();
                break;
            case "SI":
                if (!getV(stmt.expr)) {
                    IFE = false;
                    ELSA = 1;
                } else {
                    ELSA = -1;
                }
                break;
            case "SINOT":
                if (ELSA == -1 || ELSA == 0) {
                    IFE = false;
                    ELSA = 0;
                } else if (ELSA == 1) {
                    if (!getV(stmt.expr)) {
                        IFE = false;
                        ELSA = 1;
                    } else {
                        ELSA = -1;
                    }
                }
                break;
            case "SINO":
                if (ELSA == -1 || ELSA == 0) {
                    IFE = false;
                    ELSA = 0;
                }
                break;
            case "DOC":
                document.location.assign("./menu.html");
                break;
        }
    }

    const pointerAct = stmt => {
        pointer[stmt.name] = stmt.line;
    };

    const unaryGet = stmt => {
        let oper = stmt.op.type;

        switch (oper) {
            case "Resta":
                return -getV(stmt.unary);
            case "Bang":
                return !getV(stmt.unary);
            case "Sqrt":
                return Math.sqrt(getV(stmt.unary));
        }
    };

    const unaryAct = stmt => {
        return unaryGet(stmt)
    }

    const BinaryGet = (stmt) => {
        let oper = stmt.op.type;

        switch (oper) {
            case "Suma":
                return getV(stmt.left) + getV(stmt.right);
            case "Resta":
                return getV(stmt.left) - getV(stmt.right);
            case "Multi":
                return getV(stmt.left) * getV(stmt.right);
            case "Divi":
                return getV(stmt.left) / getV(stmt.right);
            case "Modul":
                return getV(stmt.left) % getV(stmt.right);
            case "IIGUAL":
                return getV(stmt.left) == getV(stmt.right);
            case "BIGUAL":
                return getV(stmt.left) != getV(stmt.right);
            case "Mayor":
                return getV(stmt.left) > getV(stmt.right);
            case "MayorI":
                return getV(stmt.left) >= getV(stmt.right);
            case "Menor":
                return getV(stmt.left) < getV(stmt.right);
            case "MenorI":
                return getV(stmt.left) <= getV(stmt.right);
            case "Pow":
                return Math.pow(getV(stmt.left), getV(stmt.right));
        }
    }

    const BinaryAct = (stmt) => {
        return BinaryGet(stmt);
    }

    const LogicGet = (stmt) => {
        switch (stmt.op.type) {
            case "O":
                return getV(stmt.left) || getV(stmt.right);
            case "Y":
                return getV(stmt.left) && getV(stmt.right);
        }
    };

    const LogicAct = stmt => {
        return LogicGet(stmt);
    }

    const assignAct = (stmt) => {
        //console.log(stmt)
        vars[stmt.name] = solve(stmt.value);
    }

    const primaryAct = (stmt) => {
        //console.log(stmt.primary)
        switch (stmt.primary.type) {
            case "String":
                return String(stmt.primary.content);
            case "Number":
                return Number(stmt.primary.content);
            case "IDENT":
                return stmt.primary.content;
            case "Bool":
                return Boolean(stmt.primary.content);
        }

        return null;
    }

    const primaryGet = (stmt) => {
        //console.log(stmt.primary)
        switch (stmt.primary.type) {
            case "String":
                return stmt.primary.content;
            case "Number":
                return Number(stmt.primary.content);
            case "IDENT":
                return vars[stmt.primary.content];
            case "Bool":
                return stmt.primary.content == "verdadero" ? true : false;
        }

        return null;
    }

    for (let statement = 0; statement < program.length; statement++) {
        const declar = program[statement];

        console.log("AQUI", program, statement, declar)
        if (declar.type == "pointer") {
            pointer[declar.name] = statement;
        }
    }

    let h = false;

    for (statement = 0; statement < program.length; statement++) {
        if(h) console.log(statement);
        if (!IFE) {
            IFE = true;
            continue;
        }
        const declar = program[statement];

        if(h) console.log(declar);

        if (declar.type == "pointer") continue;

        const result = execute(declar);
        if(h)console.log(result);
        if (result == endStatement) return "Exit in the statement " + statement;
    }

    console.log(pointer)
};
