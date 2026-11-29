const THEME_STORAGE_KEY = "pseudocodigo.theme.v1";
const AVAILABLE_THEMES = new Set([
    "graphite", "catppuccin-mocha", "catppuccin-latte", "dracula", "nord"
]);
let activeTheme = "graphite";
let themeSelect = null;

try {
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (AVAILABLE_THEMES.has(savedTheme)) activeTheme = savedTheme;
} catch (error) {
    // La apariencia predeterminada no depende del almacenamiento local.
}
document.documentElement.dataset.theme = activeTheme;

const aplicarTema = (theme, persist = false) => {
    activeTheme = AVAILABLE_THEMES.has(theme) ? theme : "graphite";
    document.documentElement.dataset.theme = activeTheme;
    if (themeSelect && themeSelect.value !== activeTheme) themeSelect.value = activeTheme;
    if (persist) {
        try {
            window.localStorage.setItem(THEME_STORAGE_KEY, activeTheme);
        } catch (error) {
            // El tema sigue aplicado aunque no se pueda guardar.
        }
    }
};

const inicializarApariencia = () => {
    themeSelect = document.getElementById("theme-select");
    const settings = document.querySelector(".appearance-settings");
    const summary = settings && settings.querySelector("summary");
    if (!themeSelect || !settings || !summary) return;

    themeSelect.value = activeTheme;
    themeSelect.addEventListener("change", () => {
        aplicarTema(themeSelect.value, true);
        settings.open = false;
        summary.focus();
    });
    document.addEventListener("pointerdown", event => {
        if (settings.open && !settings.contains(event.target)) settings.open = false;
    });
    settings.addEventListener("keydown", event => {
        if (event.key !== "Escape" || !settings.open) return;
        settings.open = false;
        summary.focus();
    });
};

const EDITOR_STORAGE_KEY = "pseudocodigo.editor.v1";
const PROJECT_STORE_GUARD_KEY = "pseudocodigo.projects.v1";
const MAX_HIGHLIGHTED_SOURCE_LENGTH = 50000;
const HIGHLIGHT_PATTERN = /\x60(?:\\.|[^\x60\\])*\x60|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:Booleano|Decir|DOC|FIN|IR|Leer|Numero|Pedir|RE|SI|SINO|SINOT|Texto)\b|\b(?:verdadero|falso|y|o)\b|\b\d+(?:\.\d+)?\b|==|!=|<=|>=|[+\-*/%^√=<>:!]|&/gu;
const HTML_ESCAPE_PATTERN = /[&<>"']/g;
const HTML_ESCAPE_VALUES = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
};
const HIGHLIGHT_KEYWORDS = new Set([
    "Booleano", "Decir", "DOC", "FIN", "IR", "Leer", "Numero", "Pedir", "RE",
    "SI", "SINO", "SINOT", "Texto", "verdadero", "falso", "y", "o"
]);
const AUTOCOMPLETE_COMMANDS = [
    { label: "Decir", detail: "Escribe un valor en la salida", insert: "Decir " },
    { label: "DOC", detail: "Abre la documentación", insert: "DOC" },
    { label: "Pedir", detail: "Solicita un valor al usuario", insert: "Pedir " },
    { label: "Leer", detail: "Lee un valor del usuario", insert: "Leer " },
    { label: "Numero", detail: "Convierte una variable a número", insert: "Numero " },
    { label: "Texto", detail: "Convierte una variable a texto", insert: "Texto " },
    { label: "Booleano", detail: "Convierte una variable a verdadero o falso", insert: "Booleano " },
    { label: "SI", detail: "Abre un bloque condicional", insert: "SI condición\n    \nFIN", caretOffset: 3, selectionLength: 9 },
    { label: "SINOT", detail: "Añade otra condición", insert: "SINOT " },
    { label: "SINO", detail: "Añade el caso restante", insert: "SINO" },
    { label: "FIN", detail: "Cierra un bloque o termina el programa", insert: "FIN" },
    { label: "IR", detail: "Llama a una etiqueta", insert: "IR " },
    { label: "RE", detail: "Regresa de una subrutina", insert: "RE" },
    { label: "verdadero", detail: "Valor lógico", insert: "verdadero" },
    { label: "falso", detail: "Valor lógico", insert: "falso" },
    { label: "y", detail: "Combina condiciones", insert: "y " },
    { label: "o", detail: "Combina alternativas", insert: "o " }
];
const AUTOCOMPLETE_SYMBOL_PATTERN = /^[ \t]*([_\p{L}][\p{L}\p{M}\p{N}_]*)[ \t]*(=|:)|^[ \t]*(?:Pedir|Leer|Numero|Texto|Booleano)[ \t]+([_\p{L}][\p{L}\p{M}\p{N}_]*)/gmu;
const AUTOCOMPLETE_IDENTIFIER_PART = /^[_\p{L}\p{M}\p{N}]$/u;
let saveTimeout = null;
let autocompleteController = null;
let autocompleteIndexRevision = 0;
let editorInitialized = false;
let debugCurrentLine = null;
const debugBreakpointLines = new Set();

const crearIndiceAutocompletado = source => {
    const symbolsByPrefix = new Map();
    const labelsByPrefix = new Map();
    const seenSymbolsByPrefix = new Map();
    const seenLabelsByPrefix = new Map();
    const sourceText = String(source ?? "");
    for (const match of sourceText.matchAll(AUTOCOMPLETE_SYMBOL_PATTERN)) {
        const name = match[1] || match[3];
        if (!name) continue;
        const prefix = name.slice(0, 2);

        let seenSymbols = seenSymbolsByPrefix.get(prefix);
        if (!seenSymbols) seenSymbolsByPrefix.set(prefix, seenSymbols = new Set());
        const detail = match[2] === ":" ? "Etiqueta" : "Variable";
        const symbolKey = detail + "\0" + name;
        if (!seenSymbols.has(symbolKey)) {
            seenSymbols.add(symbolKey);
            let matches = symbolsByPrefix.get(prefix);
            if (!matches) symbolsByPrefix.set(prefix, matches = []);
            matches.push({ label: name, detail, insert: name });
        }

        if (detail === "Etiqueta") {
            let seenLabels = seenLabelsByPrefix.get(prefix);
            if (!seenLabels) seenLabelsByPrefix.set(prefix, seenLabels = new Set());
            if (seenLabels.has(name)) continue;
            seenLabels.add(name);
            let labels = labelsByPrefix.get(prefix);
            if (!labels) labelsByPrefix.set(prefix, labels = []);
            labels.push({ label: name, detail, insert: name });
        }
    }

    return { symbolsByPrefix, labelsByPrefix };
};

const actualizarSimbolosAutocompletado = () => {
    const editor = document.querySelector("code-input");
    if (!editor || !autocompleteController) return;
    const revision = ++autocompleteIndexRevision;
    if (typeof window.programarIndiceAutocompletado === "function") {
        window.programarIndiceAutocompletado(editor.value, revision);
        return;
    }
    const index = crearIndiceAutocompletado(editor.value);
    autocompleteController.setSymbols(index.symbolsByPrefix, index.labelsByPrefix);
};

window.addEventListener("indice-autocompletado-listo", event => {
    if (event.detail.revision !== autocompleteIndexRevision || !autocompleteController) return;
    autocompleteController.setSymbols(event.detail.symbolsByPrefix, event.detail.labelsByPrefix);
});

window.addEventListener("indice-autocompletado-fallback", event => {
    if (event.detail.revision !== autocompleteIndexRevision || !autocompleteController) return;
    const index = crearIndiceAutocompletado(event.detail.source);
    autocompleteController.setSymbols(index.symbolsByPrefix, index.labelsByPrefix);
});

const guardarTextoEnAlmacenamiento = (refreshAutocomplete = true) => {
    if (saveTimeout !== null) {
        window.clearTimeout(saveTimeout);
        saveTimeout = null;
    }
    const editor = document.querySelector("code-input");
    if (!editor) return;

    try {
        if (window.localStorage.getItem(PROJECT_STORE_GUARD_KEY) === null) {
            window.localStorage.setItem(EDITOR_STORAGE_KEY, editor.value);
        }
    } catch (error) {
        // El navegador puede bloquear el almacenamiento local.
    }
    if (refreshAutocomplete) actualizarSimbolosAutocompletado();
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
    if (source.length > MAX_HIGHLIGHTED_SOURCE_LENGTH) {
        resultElement.textContent = source;
        return;
    }
    const highlightTokens = line => line.replace(HIGHLIGHT_PATTERN, token => {
        if (token === "&") return "&amp;";

        const first = token.charCodeAt(0);
        let tokenClass = "token--operator";
        if (first === 34 || first === 39 || first === 96) {
            tokenClass = "token--string";
        } else if (HIGHLIGHT_KEYWORDS.has(token)) {
            tokenClass = "token--keyword";
        } else if (first >= 48 && first <= 57) {
            tokenClass = "token--number";
        }
        return '<strong class="' + tokenClass + '">' + escapeHTML(token) + "</strong>";
    });
    if (debugCurrentLine === null && debugBreakpointLines.size === 0) {
        resultElement.innerHTML = highlightTokens(source);
        return;
    }
    resultElement.innerHTML = source.split("\n").map((line, index) => {
        const classes = [];
        if (index + 1 === debugCurrentLine) classes.push("debug-current-line");
        if (debugBreakpointLines.has(index + 1)) classes.push("debug-breakpoint-line");
        const highlightedLine = highlightTokens(line);
        return classes.length
            ? '<span class="' + classes.join(" ") + '">' + (highlightedLine || "&#8203;") + "</span>"
            : highlightedLine;
    }).join("\n");
};

const escapeHTML = value => value.replace(HTML_ESCAPE_PATTERN, character => HTML_ESCAPE_VALUES[character]);

const isAutocompleteIdentifierPart = character => {
    const code = character.codePointAt(0);
    return code === 95 || (code >= 48 && code <= 57) || (code >= 65 && code <= 90) ||
        (code >= 97 && code <= 122) || (code > 127 && AUTOCOMPLETE_IDENTIFIER_PART.test(character));
};

const inicializarAutocompletado = editor => {
    const textarea = editor.textareaElement;
    if (!textarea) return null;

    const popup = document.createElement("div");
    popup.id = "autocomplete-list";
    popup.className = "autocomplete-popup";
    popup.setAttribute("role", "listbox");
    popup.setAttribute("aria-label", "Sugerencias de pseudocódigo");
    popup.hidden = true;

    const list = document.createElement("div");
    list.className = "autocomplete-options";
    popup.append(list);

    const hint = document.createElement("p");
    hint.className = "autocomplete-hint";
    hint.textContent = "↑↓ elegir · Tab completar · Esc cerrar · Ctrl+Espacio sugerir";
    popup.append(hint);
    editor.insertAdjacentElement("afterend", popup);

    const controller = {
        symbolsByPrefix: new Map(),
        labelsByPrefix: new Map(),
        setSymbols(symbols, labels) {
            this.symbolsByPrefix = symbols;
            this.labelsByPrefix = labels;
            this.firstLabels = [];
            for (const group of labels.values()) {
                for (const label of group) {
                    this.firstLabels.push(label);
                    if (this.firstLabels.length === 7) break;
                }
                if (this.firstLabels.length === 7) break;
            }
            refresh();
        },
        firstLabels: []
    };
    let suggestions = [];
    let activeIndex = 0;
    let replacementStart = 0;
    let replacementEnd = 0;
    let replacementPrefix = "";

    const hide = () => {
        popup.hidden = true;
        textarea.setAttribute("aria-expanded", "false");
        textarea.removeAttribute("aria-activedescendant");
    };

    const getContext = (value, tokenStart) => {
        const lineStart = value.lastIndexOf("\n", tokenStart - 1) + 1;
        const beforePrefix = value.slice(lineStart, tokenStart);
        let quote = null;
        let escaped = false;
        for (let index = 0; index < beforePrefix.length; index++) {
            const character = beforePrefix[index];
            if (quote !== null) {
                if (escaped) escaped = false;
                else if (character === "\\") escaped = true;
                else if (character === quote) quote = null;
            } else if (character === "/" && beforePrefix[index + 1] === "/") {
                return null;
            } else if (character === "\"" || character === "'" || character === "`") {
                quote = character;
            }
        }
        if (quote !== null) return null;
        const trimmed = beforePrefix.trim();
        if (trimmed === "IR") return "label";
        if (trimmed === "") return "command";
        return "symbol";
    };

    const findSuggestions = (prefix, context) => {
        const normalized = prefix.toLowerCase();
        let candidates = [];
        if (context === "command") {
            candidates = AUTOCOMPLETE_COMMANDS;
        } else if (context === "label") {
            candidates = normalized.length === 0
                ? controller.firstLabels
                : controller.labelsByPrefix.get(prefix.slice(0, 2)) || [];
        } else {
            candidates = controller.symbolsByPrefix.get(prefix.slice(0, 2)) || [];
            if (prefix.length === 0) candidates = [];
            candidates = candidates.concat([
                { label: "verdadero", detail: "Valor lógico", insert: "verdadero" },
                { label: "falso", detail: "Valor lógico", insert: "falso" }
            ]);
        }

        const matches = [];
        const seen = new Set();
        for (const item of candidates) {
            const isSymbol = item.detail === "Variable" || item.detail === "Etiqueta";
            const key = isSymbol ? item.label : item.label.toLowerCase();
            const searchPrefix = isSymbol ? prefix : normalized;
            if (!key.startsWith(searchPrefix) || seen.has(key)) continue;
            seen.add(key);
            matches.push(item);
            if (matches.length === 7) break;
        }
        return matches;
    };

    const render = () => {
        const fragment = document.createDocumentFragment();
        suggestions.forEach((suggestion, index) => {
            const option = document.createElement("div");
            option.id = "autocomplete-option-" + index;
            option.className = "autocomplete-option";
            option.setAttribute("role", "option");
            option.setAttribute("aria-selected", String(index === activeIndex));
            option.dataset.suggestionIndex = index;

            const label = document.createElement("span");
            label.className = "autocomplete-label";
            label.textContent = suggestion.label;
            const detail = document.createElement("small");
            detail.textContent = suggestion.detail;
            option.append(label, detail);
            fragment.append(option);
        });
        list.replaceChildren(fragment);
        popup.hidden = suggestions.length === 0;
        textarea.setAttribute("aria-expanded", String(!popup.hidden));
        if (popup.hidden) {
            textarea.removeAttribute("aria-activedescendant");
        } else {
            textarea.setAttribute("aria-activedescendant", "autocomplete-option-" + activeIndex);
        }
    };

    const refresh = (force = false) => {
        if (document.activeElement !== textarea || textarea.selectionStart !== textarea.selectionEnd) {
            hide();
            return;
        }
        const value = editor.value;
        const cursor = textarea.selectionStart;
        replacementStart = cursor;
        while (replacementStart > 0) {
            let characterStart = replacementStart - 1;
            const lastCode = value.charCodeAt(characterStart);
            if (lastCode >= 0xDC00 && lastCode <= 0xDFFF && characterStart > 0) {
                const previousCode = value.charCodeAt(characterStart - 1);
                if (previousCode >= 0xD800 && previousCode <= 0xDBFF) characterStart--;
            }
            if (!isAutocompleteIdentifierPart(value.slice(characterStart, replacementStart))) break;
            replacementStart = characterStart;
        }
        replacementEnd = cursor;
        while (replacementEnd < value.length) {
            let characterEnd = replacementEnd + 1;
            const firstCode = value.charCodeAt(replacementEnd);
            if (firstCode >= 0xD800 && firstCode <= 0xDBFF && characterEnd < value.length) {
                const nextCode = value.charCodeAt(characterEnd);
                if (nextCode >= 0xDC00 && nextCode <= 0xDFFF) characterEnd++;
            }
            if (!isAutocompleteIdentifierPart(value.slice(replacementEnd, characterEnd))) break;
            replacementEnd = characterEnd;
        }
        replacementPrefix = value.slice(replacementStart, cursor);
        if (!force && replacementPrefix.length < 2) {
            hide();
            return;
        }
        const context = getContext(value, replacementStart);
        if (context === null) {
            hide();
            return;
        }
        suggestions = findSuggestions(replacementPrefix, context);
        activeIndex = 0;
        render();
    };

    const accept = () => {
        const suggestion = suggestions[activeIndex];
        if (!suggestion) return;
        textarea.setRangeText(suggestion.insert, replacementStart, replacementEnd, "end");
        const selectionStart = replacementStart + (suggestion.caretOffset ?? suggestion.insert.length);
        const selectionEnd = selectionStart + (suggestion.selectionLength || 0);
        textarea.setSelectionRange(selectionStart, selectionEnd);
        textarea.dispatchEvent(new Event("input", { bubbles: true }));
        hide();
        textarea.focus();
    };

    popup.addEventListener("mousedown", event => event.preventDefault());
    popup.addEventListener("click", event => {
        const option = event.target.closest("[data-suggestion-index]");
        if (!option) return;
        activeIndex = Number(option.dataset.suggestionIndex);
        accept();
    });

    textarea.setAttribute("aria-autocomplete", "list");
    textarea.setAttribute("aria-controls", popup.id);
    textarea.setAttribute("aria-expanded", "false");
    textarea.addEventListener("input", () => refresh());
    textarea.addEventListener("blur", hide);
    textarea.addEventListener("mouseup", () => refresh());
    textarea.addEventListener("keydown", event => {
        if ((event.ctrlKey || event.metaKey) && event.code === "Space") {
            event.preventDefault();
            event.stopImmediatePropagation();
            refresh(true);
            return;
        }
        if (popup.hidden) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            event.stopImmediatePropagation();
            const direction = event.key === "ArrowDown" ? 1 : -1;
            activeIndex = (activeIndex + direction + suggestions.length) % suggestions.length;
            render();
        } else if (event.key === "Tab") {
            event.preventDefault();
            event.stopImmediatePropagation();
            accept();
        } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopImmediatePropagation();
            hide();
        }
    }, true);
    textarea.addEventListener("keyup", event => {
        if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) refresh();
    });

    controller.refresh = refresh;
    return controller;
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

const iniciarEditor = () => {
    if (editorInitialized) return;
    const editor = document.querySelector("code-input");
    if (!editor) return;
    if (!editor.textareaElement) {
        editor.addEventListener("code-input_load", iniciarEditor, { once: true });
        return;
    }

    editorInitialized = true;
    cargarTextoDesdeAlmacenamiento();
    autocompleteController = inicializarAutocompletado(editor);
    actualizarSimbolosAutocompletado();
    editor.addEventListener("input", programarGuardado);
};

window.addEventListener("storage", event => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    aplicarTema(event.key === null ? null : event.newValue);
});

if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", inicializarApariencia, { once: true });
    window.addEventListener("DOMContentLoaded", iniciarEditor, { once: true });
    window.addEventListener("load", iniciarEditor, { once: true });
} else {
    inicializarApariencia();
    iniciarEditor();
}

window.addEventListener("pagehide", () => guardarTextoEnAlmacenamiento(false));
