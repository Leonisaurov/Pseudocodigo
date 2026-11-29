const codeText = document.getElementById("code");
const editorElement = document.querySelector("code-input");
const executeButton = document.getElementById("execute");
const debugButton = document.getElementById("debug");
const openConsoleButton = document.getElementById("open-console");
const closeConsoleButton = document.getElementById("close-console");
const stopExecutionButton = document.getElementById("stop-execution");
const clearOutputButton = document.getElementById("clear-output");
const consolePanel = document.getElementById("console");
const outputPanel = document.getElementById("output");
const inputForm = document.getElementById("input-form");
const inputLabel = document.getElementById("input-label");
const inputValue = document.getElementById("input-value");
const cancelInputButton = document.getElementById("cancel-input");
const debuggerPanel = document.getElementById("debugger-panel");
const debugStatus = document.getElementById("debug-status");
const debugSource = document.getElementById("debug-source");
const variableList = document.getElementById("variable-list");
const breakpointForm = document.getElementById("breakpoint-form");
const breakpointInput = document.getElementById("breakpoint-line");
const breakpointList = document.getElementById("breakpoint-list");
const continueButton = document.getElementById("debug-continue");
const stepButton = document.getElementById("debug-step");
const pauseButton = document.getElementById("debug-pause");

const MAX_OUTPUT_LINES = 10000;
let resolvePendingInput = null;
let pendingOutput = document.createDocumentFragment();
let outputLineCount = 0;
let omittedOutputLines = 0;
let lastExecutionYieldAt = 0;
let executionController = null;
let debuggerSession = null;

const openConsole = () => {
    consolePanel.hidden = false;
    openConsoleButton.setAttribute("aria-expanded", "true");
};

const closeConsole = () => {
    consolePanel.hidden = true;
    openConsoleButton.setAttribute("aria-expanded", "false");
    openConsoleButton.focus();
};

const flushOutput = () => {
    if (!pendingOutput.firstChild) return;
    outputLineCount += pendingOutput.childElementCount;
    outputPanel.append(pendingOutput);
    pendingOutput = document.createDocumentFragment();
    if (outputLineCount > MAX_OUTPUT_LINES) {
        const previousNotice = outputPanel.firstElementChild;
        if (previousNotice && previousNotice.classList.contains("output-notice")) previousNotice.remove();
        const removeCount = outputLineCount - MAX_OUTPUT_LINES;
        for (let index = 0; index < removeCount; index++) outputPanel.firstElementChild.remove();
        outputLineCount -= removeCount;
        omittedOutputLines += removeCount;
        const notice = document.createElement("div");
        notice.className = "output-notice";
        notice.textContent = "Se omitieron " + omittedOutputLines + " líneas anteriores.";
        outputPanel.prepend(notice);
    }
    outputPanel.scrollTop = outputPanel.scrollHeight;
};

const showOutput = (value, kind = "normal") => {
    const line = document.createElement("div");
    line.className = kind === "error" ? "output-line output-line--error" : "output-line";
    line.textContent = String(value);
    pendingOutput.append(line);
};

const yieldExecution = () => {
    const now = performance.now();
    if (now - lastExecutionYieldAt < 16) return;
    lastExecutionYieldAt = now;
    flushOutput();
    return new Promise(resolve => {
        if (document.visibilityState === "visible" && typeof window.requestAnimationFrame === "function") {
            window.requestAnimationFrame(resolve);
        } else {
            window.setTimeout(resolve, 0);
        }
    });
};

const requestInput = name => new Promise(resolve => {
    openConsole();
    resolvePendingInput = resolve;
    inputLabel.textContent = "Escribe un valor para " + name;
    inputValue.value = "";
    inputForm.hidden = false;
    inputValue.focus();
});

const finishInput = value => {
    if (!resolvePendingInput) return;
    const resolve = resolvePendingInput;
    resolvePendingInput = null;
    inputForm.hidden = true;
    resolve(value);
};

const formatVariableValue = value => typeof value === "string" ? JSON.stringify(value) : String(value);

const renderVariables = variables => {
    variableList.replaceChildren();
    if (!variables || variables.size === 0) {
        const empty = document.createElement("div");
        empty.className = "debugger-empty";
        empty.textContent = "Todavía no hay variables.";
        variableList.append(empty);
        return;
    }
    for (const [name, value] of variables) {
        const term = document.createElement("dt");
        const description = document.createElement("dd");
        term.textContent = name;
        description.textContent = formatVariableValue(value);
        variableList.append(term, description);
    }
};

const renderDebuggerPosition = (status, statement, variables) => {
    const line = statement && Number.isInteger(statement.line) ? statement.line : null;
    debugCurrentLine = line;
    debugStatus.textContent = line ? status + " · línea " + line : status;
    const sourceLines = codeText.value.split(/\r\n?|\n/);
    debugSource.textContent = line ? sourceLines[line - 1] || "(línea vacía)" : "";
    renderVariables(variables);
    if (typeof editorElement.scheduleHighlight === "function") editorElement.scheduleHighlight();
};

const renderBreakpoints = () => {
    breakpointList.replaceChildren();
    if (debugBreakpointLines.size === 0) {
        const empty = document.createElement("span");
        empty.className = "debugger-empty";
        empty.textContent = "Sin puntos";
        breakpointList.append(empty);
    } else {
        for (const line of [...debugBreakpointLines].sort((a, b) => a - b)) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "breakpoint-chip";
            button.textContent = "Línea " + line + " ×";
            button.setAttribute("aria-label", "Quitar punto de interrupción de la línea " + line);
            button.addEventListener("click", () => {
                debugBreakpointLines.delete(line);
                renderBreakpoints();
                if (typeof editorElement.scheduleHighlight === "function") editorElement.scheduleHighlight();
            });
            breakpointList.append(button);
        }
    }
    if (typeof editorElement.scheduleHighlight === "function") editorElement.scheduleHighlight();
};

const updateDebuggerControls = () => {
    const running = Boolean(executionController && debuggerSession);
    const paused = Boolean(debuggerSession && debuggerSession.paused);
    continueButton.disabled = !running || !paused;
    stepButton.disabled = !running || !paused;
    pauseButton.disabled = !running || paused || debuggerSession.pauseBeforeNext;
    stopExecutionButton.disabled = !executionController;
};

const createDebuggerHook = session => (statement, variables, signal) => {
    session.lastStatement = statement;
    session.variables = variables;
    const line = Number.isInteger(statement.line) ? statement.line : 1;
    const shouldPause = session.pauseBeforeNext || debugBreakpointLines.has(line);
    if (!shouldPause) return;

    session.pauseBeforeNext = false;
    session.paused = true;
    flushOutput();
    renderDebuggerPosition("Pausado", statement, variables);
    updateDebuggerControls();

    return new Promise(resolve => {
        const release = () => {
            signal?.removeEventListener("abort", release);
            session.resume = null;
            session.paused = false;
            resolve();
        };
        session.resume = release;
        signal?.addEventListener("abort", release, { once: true });
    });
};

const resumeDebugger = step => {
    const session = debuggerSession;
    if (!session || !session.paused || !session.resume) return;
    session.pauseBeforeNext = step;
    debugStatus.textContent = step ? "Ejecutando un paso…" : "Ejecutando…";
    session.resume();
    updateDebuggerControls();
};

const startExecution = async debug => {
    if (executionController) return;
    pendingOutput.replaceChildren();
    outputPanel.replaceChildren();
    outputLineCount = 0;
    omittedOutputLines = 0;
    lastExecutionYieldAt = performance.now();
    guardarTextoEnAlmacenamiento();
    openConsole();

    const controller = new AbortController();
    controller.signal.addEventListener("abort", () => finishInput(null), { once: true });
    executionController = controller;
    debuggerSession = debug ? {
        paused: false,
        pauseBeforeNext: true,
        resume: null,
        lastStatement: null,
        variables: new Map()
    } : null;
    debuggerPanel.hidden = !debug;
    consolePanel.classList.toggle("console--debugging", debug);
    debugButton.disabled = true;
    executeButton.disabled = true;
    stopExecutionButton.disabled = false;
    stopExecutionButton.hidden = false;
    if (debug) {
        editorElement.textareaElement.readOnly = true;
        renderVariables(new Map());
        renderBreakpoints();
        renderDebuggerPosition("Iniciando", null, new Map());
    } else {
        debugCurrentLine = null;
        editorElement.scheduleHighlight?.();
    }

    try {
        const program = parser(scanner(codeText.value));
        const options = {
            output: value => showOutput(value),
            input: async name => {
                flushOutput();
                return requestInput(name);
            },
            yieldExecution,
            signal: controller.signal
        };
        if (debuggerSession) options.onStep = createDebuggerHook(debuggerSession);
        await interpreter(program, options);
        if (debuggerSession) {
            debuggerSession.paused = false;
            debugStatus.textContent = "Programa terminado";
        }
    } catch (error) {
        if (error.name === "AbortError") {
            showOutput("Ejecución detenida.");
            if (debuggerSession) debugStatus.textContent = "Ejecución detenida";
        } else {
            showOutput(error.message || "Error inesperado al ejecutar el programa", "error");
            if (debuggerSession) {
                const statement = Number.isInteger(error.line)
                    ? { line: error.line }
                    : debuggerSession.lastStatement;
                renderDebuggerPosition("Error", statement, debuggerSession.variables);
            }
        }
    } finally {
        flushOutput();
        executionController = null;
        if (debuggerSession) {
            debuggerSession.paused = false;
            renderVariables(debuggerSession.variables);
        }
        if (debug) editorElement.textareaElement.readOnly = false;
        debugButton.disabled = false;
        executeButton.disabled = false;
        stopExecutionButton.hidden = true;
        updateDebuggerControls();
    }
};

inputForm.addEventListener("submit", event => {
    event.preventDefault();
    finishInput(inputValue.value);
});

cancelInputButton.addEventListener("click", () => finishInput(null));
executeButton.addEventListener("click", () => startExecution(false));
debugButton.addEventListener("click", () => startExecution(true));
openConsoleButton.addEventListener("click", () => {
    if (consolePanel.hidden) openConsole();
    else closeConsole();
});
closeConsoleButton.addEventListener("click", closeConsole);
stopExecutionButton.addEventListener("click", () => executionController?.abort());

continueButton.addEventListener("click", () => resumeDebugger(false));
stepButton.addEventListener("click", () => resumeDebugger(true));
pauseButton.addEventListener("click", () => {
    if (!debuggerSession || debuggerSession.paused) return;
    debuggerSession.pauseBeforeNext = true;
    debugStatus.textContent = "Pausa solicitada…";
    updateDebuggerControls();
});

breakpointForm.addEventListener("submit", event => {
    event.preventDefault();
    const line = Number(breakpointInput.value);
    const lineCount = codeText.value.split(/\r\n?|\n/).length;
    if (!Number.isInteger(line) || line < 1 || line > lineCount) {
        breakpointInput.setCustomValidity("Indica una línea entre 1 y " + lineCount + ".");
        breakpointInput.reportValidity();
        breakpointInput.setCustomValidity("");
        return;
    }
    debugBreakpointLines.add(line);
    breakpointInput.value = "";
    renderBreakpoints();
});

clearOutputButton.addEventListener("click", () => {
    pendingOutput.replaceChildren();
    outputPanel.replaceChildren();
    outputLineCount = 0;
    omittedOutputLines = 0;
});

editorElement.addEventListener("input", () => {
    if (executionController && debuggerSession) return;
    debugCurrentLine = null;
    debugBreakpointLines.clear();
    renderBreakpoints();
});

renderBreakpoints();

document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !consolePanel.hidden) closeConsole();
});
