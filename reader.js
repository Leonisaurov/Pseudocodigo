const codeText = document.getElementById("code");
const executeButton = document.getElementById("execute");
const clearOutputButton = document.getElementById("clear-output");
const outputPanel = document.getElementById("output");
const inputForm = document.getElementById("input-form");
const inputLabel = document.getElementById("input-label");
const inputValue = document.getElementById("input-value");
const cancelInputButton = document.getElementById("cancel-input");
let resolvePendingInput = null;

const showOutput = (value, kind = "normal") => {
    const line = document.createElement("div");
    line.className = kind === "error" ? "output-line output-line--error" : "output-line";
    line.textContent = String(value);
    outputPanel.append(line);
    outputPanel.scrollTop = outputPanel.scrollHeight;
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
    outputPanel.replaceChildren();
    guardarTextoEnAlmacenamiento();
    executeButton.disabled = true;
    executeButton.textContent = "Ejecutando…";

    try {
        const program = parser(scanner(codeText.value));
        await interpreter(program, {
            output: value => showOutput(value),
            input: requestInput
        });
    } catch (error) {
        showOutput(error.message || "Error inesperado al ejecutar el programa", "error");
    } finally {
        executeButton.disabled = false;
        executeButton.textContent = "Ejecutar";
    }
});

clearOutputButton.addEventListener("click", () => {
    outputPanel.replaceChildren();
});
