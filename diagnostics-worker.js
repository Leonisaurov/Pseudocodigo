importScripts("scanner.js", "parser.js", "diagnostics.js");

const WORKER_AUTOCOMPLETE_SYMBOL_PATTERN = /^[ \t]*([_\p{L}][\p{L}\p{M}\p{N}_]*)[ \t]*(=|:)|^[ \t]*(?:Pedir|Leer|Numero|Texto|Booleano)[ \t]+([_\p{L}][\p{L}\p{M}\p{N}_]*)/gmu;

const buildAutocompleteIndex = source => {
    const symbolsByPrefix = new Map();
    const labelsByPrefix = new Map();
    const seenSymbolsByPrefix = new Map();
    const seenLabelsByPrefix = new Map();

    for (const match of source.matchAll(WORKER_AUTOCOMPLETE_SYMBOL_PATTERN)) {
        const name = match[1] || match[3];
        if (!name) continue;
        const prefix = name.slice(0, 2);
        const detail = match[2] === ":" ? "Etiqueta" : "Variable";
        let seenSymbols = seenSymbolsByPrefix.get(prefix);
        if (!seenSymbols) seenSymbolsByPrefix.set(prefix, seenSymbols = new Set());
        const key = detail + "\0" + name;
        if (!seenSymbols.has(key)) {
            seenSymbols.add(key);
            let symbols = symbolsByPrefix.get(prefix);
            if (!symbols) symbolsByPrefix.set(prefix, symbols = []);
            symbols.push({ label: name, detail, insert: name });
        }

        if (detail !== "Etiqueta") continue;
        let seenLabels = seenLabelsByPrefix.get(prefix);
        if (!seenLabels) seenLabelsByPrefix.set(prefix, seenLabels = new Set());
        if (seenLabels.has(name)) continue;
        seenLabels.add(name);
        let labels = labelsByPrefix.get(prefix);
        if (!labels) labelsByPrefix.set(prefix, labels = []);
        labels.push({ label: name, detail, insert: name });
    }

    return { task: "autocomplete-index", symbolsByPrefix, labelsByPrefix };
};

self.addEventListener("message", event => {
    const request = event.data || {};
    if (!Number.isInteger(request.id) || typeof request.source !== "string") return;

    try {
        const options = request.options && typeof request.options === "object" ? request.options : {};
        if (options.task === "autocomplete-index") {
            self.postMessage({ id: request.id, result: buildAutocompleteIndex(request.source) });
            return;
        }
        const result = analyzeProgram(request.source, options);
        if (options.includeProgram !== true) result.program = null;
        self.postMessage({ id: request.id, result });
    } catch (error) {
        self.postMessage({ id: request.id, error: error && error.message ? error.message : "Falló el análisis." });
    }
});
