const EDITOR_STORAGE_KEY = "pseudocodigo.editor.v1";

const guardarTextoEnAlmacenamiento = () => {
    const editor = document.querySelector("code-input");
    if (!editor) return;

    try {
        window.localStorage.setItem(EDITOR_STORAGE_KEY, editor.value);
    } catch (error) {
        // El navegador puede bloquear el almacenamiento local.
    }
};

const cargarTextoDesdeAlmacenamiento = () => {
    const editor = document.querySelector("code-input");
    if (!editor) return;

    try {
        const source = window.localStorage.getItem(EDITOR_STORAGE_KEY);
        if (source !== null) editor.value = source;
    } catch (error) {
        // El editor sigue siendo usable aunque el almacenamiento esté bloqueado.
    }
};

const resaltarCodigo = resultElement => {
    const source = resultElement.textContent;
    const tokenPattern = /\x60(?:\\.|[^\x60\\])*\x60|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:Booleano|Decir|DOC|FIN|IR|Leer|Numero|Pedir|RE|SI|SINO|SINOT|Texto)\b|\b(?:verdadero|falso|y|o)\b|\b\d+(?:\.\d+)?\b|==|!=|<=|>=|[+\-*/%^√=<>:!]/gu;
    const fragment = document.createDocumentFragment();
    let lastIndex = 0;

    for (const match of source.matchAll(tokenPattern)) {
        const token = match[0];
        const index = match.index;
        fragment.append(document.createTextNode(source.slice(lastIndex, index)));

        const highlighted = document.createElement("strong");
        highlighted.textContent = token;
        if (/^["'\x60]/.test(token)) {
            highlighted.style.color = "#e2b23a";
        } else if (/^(Booleano|Decir|DOC|FIN|IR|Leer|Numero|Pedir|RE|SI|SINO|SINOT|Texto|verdadero|falso|y|o)$/.test(token)) {
            highlighted.style.color = "#337dff";
        } else if (/^\d/.test(token)) {
            highlighted.style.color = "#ffdb1a";
        } else {
            highlighted.style.color = "#988f81";
        }
        fragment.append(highlighted);
        lastIndex = index + token.length;
    }

    fragment.append(document.createTextNode(source.slice(lastIndex)));
    resultElement.replaceChildren(fragment);
};

codeInput.registerTemplate(
    "syntax-highlighted",
    new codeInput.Template(
        resaltarCodigo,
        true,
        true,
        false,
        [
            new codeInput.plugins.Indent(
                true,
                4,
                null,
                true
            )
        ]
    )
);

window.addEventListener("DOMContentLoaded", () => {
    cargarTextoDesdeAlmacenamiento();
    const editor = document.querySelector("code-input");
    if (editor) editor.addEventListener("input", guardarTextoEnAlmacenamiento);
});
