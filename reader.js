const codeText = document.getElementById("code");
const executeButton = document.getElementById("execute");
const clearOutputButton = document.getElementById("clear-output");
const outputPanel = document.getElementById("output");

const showOutput = (value, kind = "normal") => {
    const line = document.createElement("div");
    line.className = kind === "error" ? "output-line output-line--error" : "output-line";
    line.textContent = String(value);
    outputPanel.append(line);
    outputPanel.scrollTop = outputPanel.scrollHeight;
};

executeButton.addEventListener("click", () => {
    outputPanel.replaceChildren();
    guardarTextoEnAlmacenamiento();

    try {
        const program = parser(scanner(codeText.value));
        interpreter(program, {
            output: value => showOutput(value),
            input: name => window.prompt("Introduce un valor para " + name + ":")
        });
    } catch (error) {
        showOutput(error.message || "Error inesperado al ejecutar el programa", "error");
    }
});

clearOutputButton.addEventListener("click", () => {
    outputPanel.replaceChildren();
});
