const EDITOR_STORAGE_KEY = "pseudocodigo.editor.v1";
const HIGHLIGHT_TOKEN_PATTERN = /\x60(?:\\.|[^\x60\\])*\x60|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:Booleano|Decir|DOC|FIN|IR|Leer|Numero|Pedir|RE|SI|SINO|SINOT|Texto)\b|\b(?:verdadero|falso|y|o)\b|\b\d+(?:\.\d+)?\b|==|!=|<=|>=|[+\-*/%^√=<>:!]/gu;
const HTML_ESCAPE_PATTERN = /[&<>"']/g;
const HTML_ESCAPE_VALUES = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
};
const HIGHLIGHT_KEYWORD_PATTERN = /^(Booleano|Decir|DOC|FIN|IR|Leer|Numero|Pedir|RE|SI|SINO|SINOT|Texto|verdadero|falso|y|o)$/;
let saveTimeout = null;

const guardarTextoEnAlmacenamiento = () => {
    if (saveTimeout !== null) {
        window.clearTimeout(saveTimeout);
        saveTimeout = null;
    }
    const editor = document.querySelector("code-input");
    if (!editor) return;

    try {
        window.localStorage.setItem(EDITOR_STORAGE_KEY, editor.value);
    } catch (error) {
        // El navegador puede bloquear el almacenamiento local.
    }
};

const programarGuardado = () => {
    if (saveTimeout !== null) window.clearTimeout(saveTimeout);
    saveTimeout = window.setTimeout(guardarTextoEnAlmacenamiento, 250);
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
    const html = [];
    let lastIndex = 0;

    for (const match of source.matchAll(HIGHLIGHT_TOKEN_PATTERN)) {
        const token = match[0];
        const index = match.index;
        html.push(escapeHTML(source.slice(lastIndex, index)));
        let tokenClass = "token--operator";
        if (/^["'\x60]/.test(token)) {
            tokenClass = "token--string";
        } else if (HIGHLIGHT_KEYWORD_PATTERN.test(token)) {
            tokenClass = "token--keyword";
        } else if (/^\d/.test(token)) {
            tokenClass = "token--number";
        }
        html.push('<strong class="', tokenClass, '">', escapeHTML(token), "</strong>");
        lastIndex = index + token.length;
    }

    html.push(escapeHTML(source.slice(lastIndex)));
    resultElement.innerHTML = html.join("");
};

const escapeHTML = value => value.replace(HTML_ESCAPE_PATTERN, character => HTML_ESCAPE_VALUES[character]);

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
    if (editor) editor.addEventListener("input", programarGuardado);
});

window.addEventListener("pagehide", guardarTextoEnAlmacenamiento);
