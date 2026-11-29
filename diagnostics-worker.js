importScripts("scanner.js", "parser.js", "diagnostics.js");

self.addEventListener("message", event => {
    const request = event.data || {};
    if (!Number.isInteger(request.id) || typeof request.source !== "string") return;

    try {
        const options = request.options && typeof request.options === "object" ? request.options : {};
        const result = analyzeProgram(request.source, options);
        if (options.includeProgram !== true) result.program = null;
        self.postMessage({ id: request.id, result });
    } catch (error) {
        self.postMessage({ id: request.id, error: error && error.message ? error.message : "Falló el análisis." });
    }
});
