const codeText = document.getElementById("code");
const editorElement = document.querySelector("code-input");
const executeButton = document.getElementById("execute");
const debugButton = document.getElementById("debug");
const executionStatus = document.getElementById("execution-status");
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
const openDiagnosticsButton = document.getElementById("open-diagnostics");
const closeDiagnosticsButton = document.getElementById("close-diagnostics");
const diagnosticsPanel = document.getElementById("diagnostics-panel");
const diagnosticsList = document.getElementById("diagnostics-list");
const documentationDialog = document.getElementById("documentation-dialog");
const documentationFrame = document.getElementById("documentation-frame");
const closeDocumentationButton = document.getElementById("close-documentation");
const continueButton = document.getElementById("debug-continue");
const stepButton = document.getElementById("debug-step");
const stepBackButton = document.getElementById("debug-back");
const pauseButton = document.getElementById("debug-pause");

const MAX_OUTPUT_LINES = 10000;
const DIAGNOSTIC_DEBOUNCE_MS = 400;
let resolvePendingInput = null;
let pendingOutput = document.createDocumentFragment();
let outputLineCount = 0;
let omittedOutputLines = 0;
let lastExecutionYieldAt = 0;
let executionController = null;
let debuggerSession = null;
let debuggerGutter = null;
let diagnosticsTimeout = null;
let currentDiagnostics = [];
let diagnosticsRevision = 0;
let diagnosticsWorker = null;
let diagnosticsWorkerRequestId = 0;
const diagnosticsWorkerRequests = new Map();
let analysisInProgress = false;
let sourceLineIndex = null;

const getSourceLineIndex = () => {
    const source = codeText.value;
    if (sourceLineIndex && sourceLineIndex.source === source) return sourceLineIndex;

    const starts = [0];
    const ends = [];
    for (let index = 0; index < source.length; index++) {
        const character = source.charCodeAt(index);
        if (character === 10 || character === 13) {
            ends.push(index);
            if (character === 13 && source.charCodeAt(index + 1) === 10) index++;
            starts.push(index + 1);
        }
    }
    ends.push(source.length);
    sourceLineIndex = { source, starts, ends };
    return sourceLineIndex;
};

const stopDiagnosticsWorker = worker => {
    worker.terminate();
    if (diagnosticsWorker === worker) diagnosticsWorker = null;
    for (const [id, request] of diagnosticsWorkerRequests) {
        diagnosticsWorkerRequests.delete(id);
        request.reject(new Error("El análisis en segundo plano se interrumpió."));
    }
};

const getDiagnosticsWorker = () => {
    if (diagnosticsWorker || typeof Worker === "undefined") return diagnosticsWorker;
    const worker = new Worker("diagnostics-worker.js");
    diagnosticsWorker = worker;
    worker.addEventListener("message", event => {
        const response = event.data || {};
        const request = diagnosticsWorkerRequests.get(response.id);
        if (!request) return;
        diagnosticsWorkerRequests.delete(response.id);
        if (response.error) request.reject(new Error(response.error));
        else request.resolve(response.result);
    });
    worker.addEventListener("error", () => stopDiagnosticsWorker(worker));
    worker.addEventListener("messageerror", () => stopDiagnosticsWorker(worker));
    return worker;
};

const requestDiagnosticsWorker = (worker, source, options = {}) => {
    const id = ++diagnosticsWorkerRequestId;
    return new Promise((resolve, reject) => {
        diagnosticsWorkerRequests.set(id, { resolve, reject });
        try {
            worker.postMessage({ id, source, options });
        } catch (error) {
            diagnosticsWorkerRequests.delete(id);
            reject(error);
        }
    });
};

const analyzeProgramAsync = async (source, options = {}) => {
    try {
        const worker = getDiagnosticsWorker();
        if (!worker) return analyzeProgram(source, options);
        return await requestDiagnosticsWorker(worker, source, {
            ...options,
            includeProgram: options.includeProgram === true
        });
    } catch (error) {
        // Mantiene el editor funcional en navegadores que bloqueen workers.
        return analyzeProgram(source, options);
    }
};

window.programarIndiceAutocompletado = (source, revision) => {
    try {
        const worker = getDiagnosticsWorker();
        if (!worker) throw new Error("Web Worker no disponible");
        requestDiagnosticsWorker(worker, source, { task: "autocomplete-index" }).then(result => {
            if (!result || result.task !== "autocomplete-index") throw new Error("Respuesta de índice inválida");
            window.dispatchEvent(new CustomEvent("indice-autocompletado-listo", {
                detail: { revision, ...result }
            }));
        }).catch(() => window.dispatchEvent(new CustomEvent("indice-autocompletado-fallback", {
            detail: { revision, source }
        })));
    } catch (error) {
        window.dispatchEvent(new CustomEvent("indice-autocompletado-fallback", {
            detail: { revision, source }
        }));
    }
};

const openConsole = () => {
    consolePanel.hidden = false;
    openConsoleButton.setAttribute("aria-expanded", "true");
    if (!diagnosticsPanel.hidden) openDiagnosticsButton.setAttribute("aria-expanded", "true");
};

const closeConsole = () => {
    consolePanel.hidden = true;
    openConsoleButton.setAttribute("aria-expanded", "false");
    openDiagnosticsButton.setAttribute("aria-expanded", "false");
    openConsoleButton.focus();
};

const openDocumentation = (statement, signal) => new Promise(resolve => {
    if (signal && signal.aborted) {
        resolve();
        return;
    }
    let finished = false;
    const finish = () => {
        if (finished) return;
        finished = true;
        signal?.removeEventListener("abort", onAbort);
        resolve();
    };
    const onAbort = () => {
        if (documentationDialog.open) documentationDialog.close();
        finish();
    };
    const documentationUrl = new URL(documentationFrame.dataset.src, document.baseURI);
    documentationUrl.searchParams.set("theme", document.documentElement.dataset.theme || "graphite");
    if (documentationFrame.src !== documentationUrl.href) documentationFrame.src = documentationUrl.href;
    documentationDialog.addEventListener("close", finish, { once: true });
    signal?.addEventListener("abort", onAbort, { once: true });
    if (!documentationDialog.open) documentationDialog.showModal();
});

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

const showOutput = (value, kind = "normal", location = null) => {
    const hasLocation = kind === "error" && location && Number.isInteger(location.line);
    const line = document.createElement(hasLocation ? "button" : "div");
    line.className = kind === "error" ? "output-line output-line--error" : "output-line";
    if (hasLocation) {
        line.type = "button";
        line.dataset.line = String(location.line);
        if (Number.isInteger(location.column)) line.dataset.column = String(location.column);
        line.title = "Línea " + location.line + ", columna " + (location.column || 1);
        line.setAttribute("aria-label", "Ir a línea " + location.line +
            (Number.isInteger(location.column) ? ", columna " + location.column : "") + ". " + value);
        line.addEventListener("click", () => goToSourceLocation(location));
    }
    if (debuggerSession && Number.isInteger(debuggerSession.currentStepIndex)) {
        line.dataset.stepIndex = String(debuggerSession.currentStepIndex);
    }
    line.textContent = String(value);
    pendingOutput.append(line);
};

const renderDiagnostics = diagnostics => {
    currentDiagnostics = diagnostics;
    diagnosticsList.replaceChildren();
    const counts = diagnostics.reduce((summary, diagnostic) => {
        summary[diagnostic.severity] = (summary[diagnostic.severity] || 0) + 1;
        return summary;
    }, {});

    for (const diagnostic of diagnostics) {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "diagnostic-entry diagnostic-entry--" + diagnostic.severity;
        item.setAttribute("aria-label", (diagnostic.severity === "error" ? "Error" :
            diagnostic.severity === "warning" ? "Aviso" : "Información") +
            ", línea " + diagnostic.line + ", columna " + diagnostic.column + ". " + diagnostic.message);
        const location = document.createElement("span");
        location.className = "diagnostic-location";
        location.textContent = "L" + diagnostic.line + ":" + diagnostic.column;
        const message = document.createElement("span");
        message.textContent = diagnostic.message;
        item.append(location, message);
        item.addEventListener("click", () => goToSourceLocation(diagnostic));
        diagnosticsList.append(item);
    }

    if (!diagnostics.length) {
        openDiagnosticsButton.hidden = true;
        openDiagnosticsButton.setAttribute("aria-expanded", "false");
        diagnosticsPanel.hidden = true;
        return;
    }

    openDiagnosticsButton.hidden = false;
    const errors = counts.error || 0;
    const warnings = counts.warning || 0;
    const info = counts.info || 0;
    const summary = errors ? errors + (errors === 1 ? " error" : " errores")
        : warnings ? warnings + (warnings === 1 ? " aviso" : " avisos")
            : info + (info === 1 ? " nota" : " notas");
    openDiagnosticsButton.textContent = "Revisar · " + summary;
    openDiagnosticsButton.setAttribute("aria-label", "Abrir diagnóstico: " + summary);
    openDiagnosticsButton.classList.toggle("diagnostics-trigger--error", errors > 0);
};

const scheduleDiagnostics = () => {
    if (diagnosticsTimeout !== null) window.clearTimeout(diagnosticsTimeout);
    const revision = ++diagnosticsRevision;
    diagnosticsTimeout = window.setTimeout(() => {
        diagnosticsTimeout = null;
        const source = codeText.value;
        analyzeProgramAsync(source).then(result => {
            if (revision !== diagnosticsRevision || source !== codeText.value) return;
            renderDiagnostics(result.diagnostics);
        }).catch(error => {
            if (revision !== diagnosticsRevision || source !== codeText.value) return;
            renderDiagnostics([{
                severity: "error",
                code: "analysis-failed",
                message: error.message || "No se pudo analizar el programa.",
                line: Number.isInteger(error.line) ? error.line : 1,
                column: Number.isInteger(error.column) ? error.column : 1
            }]);
        });
    }, DIAGNOSTIC_DEBOUNCE_MS);
};

const openDiagnostics = () => {
    openConsole();
    diagnosticsPanel.hidden = false;
    openDiagnosticsButton.setAttribute("aria-expanded", "true");
    diagnosticsPanel.scrollTop = 0;
};

const removeOutputFromStep = stepIndex => {
    const selector = "[data-step-index]";
    for (const line of pendingOutput.querySelectorAll(selector)) {
        if (Number(line.dataset.stepIndex) >= stepIndex) line.remove();
    }
    for (const line of outputPanel.querySelectorAll(selector)) {
        if (Number(line.dataset.stepIndex) >= stepIndex) line.remove();
    }
    outputLineCount = outputPanel.querySelectorAll(".output-line").length +
        pendingOutput.querySelectorAll(".output-line").length;
    outputPanel.scrollTop = outputPanel.scrollHeight;
};

const goToSourceLocation = location => {
    const textarea = editorElement.textareaElement;
    const lineIndex = getSourceLineIndex();
    const targetLine = Math.min(lineIndex.starts.length, Math.max(1, location.line));
    const start = lineIndex.starts[targetLine - 1];
    const end = lineIndex.ends[targetLine - 1];
    const position = Math.min(end, start + Math.max(0, (location.column || 1) - 1));
    const style = getComputedStyle(editorElement);
    const lineHeight = Number.parseFloat(style.lineHeight) || 24;
    debugCurrentLine = targetLine;
    consolePanel.hidden = true;
    openConsoleButton.setAttribute("aria-expanded", "false");
    openDiagnosticsButton.setAttribute("aria-expanded", "false");
    editorElement.scrollTop = Math.max(0, (targetLine - 1) * lineHeight - editorElement.clientHeight / 3);
    editorElement.scheduleHighlight?.();
    textarea.focus();
    textarea.setSelectionRange(position, position);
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

const renderDebuggerGutter = () => {
    if (!debuggerGutter || !editorElement.classList.contains("debug-gutter-active")) return;
    const style = getComputedStyle(editorElement);
    const lineHeight = Number.parseFloat(style.lineHeight) || 24;
    const paddingTop = Number.parseFloat(style.getPropertyValue("--padding-top")) || 16;
    const borderTop = Number.parseFloat(style.borderTopWidth) || 0;
    const lineCount = getSourceLineIndex().starts.length;
    const firstLine = Math.max(1, Math.floor((editorElement.scrollTop - paddingTop) / lineHeight) + 1);
    const lastLine = Math.min(lineCount, Math.ceil((editorElement.scrollTop + editorElement.clientHeight - paddingTop) / lineHeight) + 1);
    const rows = document.createDocumentFragment();

    for (let line = firstLine; line <= lastLine; line++) {
        const row = document.createElement("button");
        row.type = "button";
        row.tabIndex = -1;
        row.className = "debug-gutter-line";
        if (debugBreakpointLines.has(line)) row.classList.add("is-breakpoint");
        if (debugCurrentLine === line) row.classList.add("is-current");
        row.dataset.line = String(line);
        row.textContent = String(line);
        row.style.height = lineHeight + "px";
        row.style.top = (borderTop + paddingTop + (line - 1) * lineHeight - editorElement.scrollTop) + "px";
        rows.append(row);
    }
    debuggerGutter.replaceChildren(rows);
};

const toggleBreakpoint = line => {
    if (debugBreakpointLines.has(line)) debugBreakpointLines.delete(line);
    else debugBreakpointLines.add(line);
    renderBreakpoints();
};

const initializeDebuggerGutter = () => {
    if (debuggerGutter) return;
    debuggerGutter = document.createElement("div");
    debuggerGutter.className = "debug-gutter";
    debuggerGutter.setAttribute("aria-hidden", "true");
    debuggerGutter.addEventListener("click", event => {
        const row = event.target.closest("[data-line]");
        if (row) toggleBreakpoint(Number(row.dataset.line));
    });
    editorElement.append(debuggerGutter);
};

const renderDebuggerPosition = (status, statement, variables) => {
    const line = statement && Number.isInteger(statement.line) ? statement.line : null;
    debugCurrentLine = line;
    debugStatus.textContent = line ? status + " · línea " + line : status;
    const lineIndex = getSourceLineIndex();
    debugSource.textContent = line
        ? lineIndex.source.slice(lineIndex.starts[line - 1], lineIndex.ends[line - 1]) || "(línea vacía)"
        : "";
    renderVariables(variables);
    if (typeof editorElement.scheduleHighlight === "function") editorElement.scheduleHighlight();
    renderDebuggerGutter();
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
            button.addEventListener("click", () => toggleBreakpoint(line));
            breakpointList.append(button);
        }
    }
    if (typeof editorElement.scheduleHighlight === "function") editorElement.scheduleHighlight();
    renderDebuggerGutter();
};

const updateDebuggerControls = () => {
    const running = Boolean(executionController && debuggerSession);
    const paused = Boolean(debuggerSession && debuggerSession.paused);
    continueButton.disabled = !running || !paused;
    stepButton.disabled = !running || !paused;
    pauseButton.disabled = !running || paused || debuggerSession.pauseBeforeNext;
    stepBackButton.disabled = !running || !paused || !debuggerSession.canStepBack;
    stopExecutionButton.disabled = !executionController;
};

const createDebuggerHook = session => (statement, variables, signal, context) => {
    session.lastStatement = statement;
    session.variables = variables;
    session.currentStepIndex = context.stepIndex;
    session.canStepBack = context.canStepBack;
    const line = Number.isInteger(statement.line) ? statement.line : 1;
    const shouldPause = session.pauseBeforeNext || debugBreakpointLines.has(line);
    if (!shouldPause) return;

    session.pauseBeforeNext = false;
    session.paused = true;
    flushOutput();
    renderDebuggerPosition("Pausado", statement, variables);
    updateDebuggerControls();

    return new Promise(resolve => {
        const release = result => {
            signal?.removeEventListener("abort", release);
            session.resume = null;
            session.paused = false;
            resolve(result);
        };
        session.resume = release;
        signal?.addEventListener("abort", release, { once: true });
    });
};

const resumeDebugger = action => {
    const session = debuggerSession;
    if (!session || !session.paused || !session.resume) return;
    session.pauseBeforeNext = action !== "continue";
    debugStatus.textContent = action === "back" ? "Retrocediendo…"
        : action === "step" ? "Ejecutando un paso…" : "Ejecutando…";
    session.resume(action === "back" ? { action: "back" } : undefined);
    updateDebuggerControls();
};

const startExecution = async debug => {
    if (executionController || analysisInProgress) return;
    analysisInProgress = true;
    executionStatus.textContent = "Analizando…";
    guardarTextoEnAlmacenamiento(false);
    const source = codeText.value;
    executeButton.disabled = true;
    debugButton.disabled = true;
    let analysis;
    try {
        analysis = await analyzeProgramAsync(source, { force: true, includeProgram: true });
    } catch (error) {
        analysis = {
            program: null,
            diagnostics: [{
                severity: "error",
                code: "analysis-failed",
                message: error.message || "No se pudo analizar el programa.",
                line: Number.isInteger(error.line) ? error.line : 1,
                column: Number.isInteger(error.column) ? error.column : 1
            }]
        };
    } finally {
        analysisInProgress = false;
        executionStatus.textContent = "";
        executeButton.disabled = false;
        debugButton.disabled = false;
    }
    if (source !== codeText.value) {
        scheduleDiagnostics();
        executionStatus.textContent = "El código cambió durante el análisis. Pulsa Ejecutar otra vez.";
        return;
    }
    renderDiagnostics(analysis.diagnostics);
    pendingOutput.replaceChildren();
    outputPanel.replaceChildren();
    outputLineCount = 0;
    omittedOutputLines = 0;
    if (!analysis.program || analysis.diagnostics.some(diagnostic => diagnostic.severity === "error")) {
        debuggerPanel.hidden = true;
        consolePanel.classList.remove("console--debugging");
        openConsole();
        diagnosticsPanel.hidden = false;
        openDiagnosticsButton.setAttribute("aria-expanded", "true");
        return;
    }

    lastExecutionYieldAt = performance.now();
    openConsole();

    const controller = new AbortController();
    controller.signal.addEventListener("abort", () => finishInput(null), { once: true });
    executionController = controller;
    debuggerSession = debug ? {
        paused: false,
        pauseBeforeNext: true,
        resume: null,
        lastStatement: null,
        variables: new Map(),
        canStepBack: false,
        currentStepIndex: null
    } : null;
    debuggerPanel.hidden = !debug;
    diagnosticsPanel.hidden = debug || currentDiagnostics.length === 0;
    openDiagnosticsButton.setAttribute("aria-expanded", String(!diagnosticsPanel.hidden));
    consolePanel.classList.toggle("console--debugging", debug);
    debugButton.disabled = true;
    executeButton.disabled = true;
    stopExecutionButton.disabled = false;
    stopExecutionButton.hidden = false;
    if (debug) {
        initializeDebuggerGutter();
        editorElement.classList.add("debug-gutter-active");
        editorElement.textareaElement.readOnly = true;
        renderVariables(new Map());
        renderBreakpoints();
        renderDebuggerPosition("Iniciando", null, new Map());
    } else {
        editorElement.classList.remove("debug-gutter-active");
        debuggerGutter?.remove();
        debuggerGutter = null;
        debugCurrentLine = null;
        editorElement.scheduleHighlight?.();
    }

    try {
        const program = analysis.program;
        const options = {
            output: value => showOutput(value),
            input: async name => {
                flushOutput();
                return requestInput(name);
            },
            documentation: openDocumentation,
            yieldExecution,
            signal: controller.signal
        };
        if (debuggerSession) {
            options.onStep = createDebuggerHook(debuggerSession);
            options.historyLimit = 128;
            options.onRewind = context => {
                debuggerSession.currentStepIndex = context.stepIndex;
                removeOutputFromStep(context.stepIndex);
            };
        }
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
            showOutput(error.message || "Error inesperado al ejecutar el programa", "error", error);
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
closeDocumentationButton.addEventListener("click", () => documentationDialog.close());
stopExecutionButton.addEventListener("click", () => executionController?.abort());

continueButton.addEventListener("click", () => resumeDebugger("continue"));
stepButton.addEventListener("click", () => resumeDebugger("step"));
stepBackButton.addEventListener("click", () => resumeDebugger("back"));
openDiagnosticsButton.addEventListener("click", openDiagnostics);
closeDiagnosticsButton.addEventListener("click", () => {
    diagnosticsPanel.hidden = true;
    openDiagnosticsButton.setAttribute("aria-expanded", "false");
    if (!openDiagnosticsButton.hidden) openDiagnosticsButton.focus();
    else closeConsoleButton.focus();
});
pauseButton.addEventListener("click", () => {
    if (!debuggerSession || debuggerSession.paused) return;
    debuggerSession.pauseBeforeNext = true;
    debugStatus.textContent = "Pausa solicitada…";
    updateDebuggerControls();
});

breakpointForm.addEventListener("submit", event => {
    event.preventDefault();
    const line = Number(breakpointInput.value);
    const lineCount = getSourceLineIndex().starts.length;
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
    renderDebuggerGutter();
    scheduleDiagnostics();
});

editorElement.addEventListener("scroll", renderDebuggerGutter);
window.addEventListener("resize", renderDebuggerGutter);
renderBreakpoints();
scheduleDiagnostics();

document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !consolePanel.hidden) closeConsole();
});
