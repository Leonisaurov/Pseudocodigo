const codeText = document.getElementById("code");
const executeButton = document.getElementById("execute");
const clearOutputButton = document.getElementById("clear-output");
const outputPanel = document.getElementById("output");
const inputForm = document.getElementById("input-form");
const inputLabel = document.getElementById("input-label");
const inputValue = document.getElementById("input-value");
const cancelInputButton = document.getElementById("cancel-input");
const MAX_OUTPUT_LINES = 10000;
let resolvePendingInput = null;
let pendingOutput = document.createDocumentFragment();
let outputLineCount = 0;
let omittedOutputLines = 0;
let lastExecutionYieldAt = 0;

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

inputForm.addEventListener("submit", event => {
    event.preventDefault();
    finishInput(inputValue.value);
});

cancelInputButton.addEventListener("click", () => finishInput(null));

executeButton.addEventListener("click", async () => {
    if (executeButton.disabled) return;
    pendingOutput.replaceChildren();
    outputPanel.replaceChildren();
    outputLineCount = 0;
    omittedOutputLines = 0;
    lastExecutionYieldAt = performance.now();
    guardarTextoEnAlmacenamiento();
    executeButton.disabled = true;
    executeButton.textContent = "Ejecutando…";

    try {
        const program = parser(scanner(codeText.value));
        await interpreter(program, {
            output: value => showOutput(value),
            input: async name => {
                flushOutput();
                return requestInput(name);
            },
            yieldExecution
        });
    } catch (error) {
        showOutput(error.message || "Error inesperado al ejecutar el programa", "error");
    } finally {
        flushOutput();
        executeButton.disabled = false;
        executeButton.textContent = "Ejecutar";
    }
});

clearOutputButton.addEventListener("click", () => {
    pendingOutput.replaceChildren();
    outputPanel.replaceChildren();
    outputLineCount = 0;
    omittedOutputLines = 0;
});
