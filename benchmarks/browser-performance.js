const { spawn } = require("node:child_process");
const { chromium } = require("playwright");

const port = Number(process.env.BENCH_PORT || 4189);
const baseURL = "http://127.0.0.1:" + port;
const server = spawn(process.execPath, ["tests/serve.js"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port) },
    stdio: "ignore"
});

const waitForServer = async () => {
    for (let attempt = 0; attempt < 80; attempt++) {
        try {
            const response = await fetch(baseURL);
            if (response.ok) return;
        } catch (error) {
            await new Promise(resolve => setTimeout(resolve, 100));
        }
    }
    throw new Error("El servidor local de medición no respondió.");
};

const generateSource = count => Array.from({ length: count }, () => "total = total + 1").join("\n");

const main = async () => {
    let browser;
    try {
        await waitForServer();
        browser = await chromium.launch({ headless: true });
        const page = await browser.newPage();
        await page.goto(baseURL);
        await page.waitForFunction(() => document.querySelector("code-input")?.textareaElement);

        const editorRows = [];
        for (const count of [1000, 10000, 50000]) {
            const source = generateSource(count);
            const metrics = await page.evaluate(async sourceText => {
                const editor = document.querySelector("code-input");
                editor.value = sourceText;
                const autocompleteSamples = [];
                let symbolCount = 0;
                for (let sample = 0; sample < 5; sample++) {
                    const start = performance.now();
                    await new Promise(resolve => {
                        const finish = event => {
                            if (event.detail.revision !== autocompleteIndexRevision) return;
                            window.removeEventListener("indice-autocompletado-listo", onReady);
                            window.removeEventListener("indice-autocompletado-fallback", onFallback);
                            resolve();
                        };
                        const onReady = event => {
                            finish(event);
                        };
                        const onFallback = event => finish(event);
                        window.addEventListener("indice-autocompletado-listo", onReady);
                        window.addEventListener("indice-autocompletado-fallback", onFallback);
                        actualizarSimbolosAutocompletado();
                    });
                    autocompleteSamples.push(performance.now() - start);
                    symbolCount = Array.from(autocompleteController.symbolsByPrefix.values())
                        .reduce((sum, group) => sum + group.length, 0);
                }

                const result = document.createElement("div");
                result.append(document.createTextNode(sourceText));
                const highlightSamples = [];
                for (let sample = 0; sample < 5; sample++) {
                    result.replaceChildren(document.createTextNode(sourceText));
                    const start = performance.now();
                    resaltarCodigo(result);
                    highlightSamples.push(performance.now() - start);
                }
                autocompleteSamples.sort((left, right) => left - right);
                highlightSamples.sort((left, right) => left - right);
                return {
                    chars: sourceText.length,
                    symbolCount,
                    autocompleteMs: autocompleteSamples[2],
                    highlightMs: highlightSamples[2]
                };
            }, source);
            editorRows.push({ count, ...metrics });
        }

        const runCount = 20000;
        const runSource = "total = 0\n" + Array.from({ length: runCount }, () => "total = total + 1").join("\n") +
            "\nDecir total\nFIN";
        await page.evaluate(source => {
            const editor = document.querySelector("code-input");
            editor.value = source;
            editor.textareaElement.dispatchEvent(new Event("input", { bubbles: true }));
        }, runSource);
        const executionStart = await page.evaluate(() => {
            window.__perfFrameCount = 0;
            const countFrame = () => {
                window.__perfFrameCount++;
                requestAnimationFrame(countFrame);
            };
            requestAnimationFrame(countFrame);
            document.getElementById("execute").click();
            return performance.now();
        });
        await page.waitForFunction(() => document.querySelector("#output").textContent.includes("20000"), null, { timeout: 30000 });
        const execution = await page.evaluate(start => ({
            elapsedMs: performance.now() - start,
            animationFrames: window.__perfFrameCount,
            result: document.querySelector("#output").textContent.trim()
        }), executionStart);

        console.log("Browser: Chromium " + browser.version() + " · headless · generated workloads");
        console.log("\n| Workload | Source | Indexed symbols | Autocomplete index round trip | Highlight pass |");
        console.log("|---|---:|---:|---:|---:|");
        for (const row of editorRows) {
            console.log("| " + row.count.toLocaleString("en-US") + " repeated assignments | " +
                (row.chars / 1024).toFixed(1) + " KiB | " + row.symbolCount.toLocaleString("en-US") +
                " | " + row.autocompleteMs.toFixed(2) + " ms | " + row.highlightMs.toFixed(2) + " ms |");
        }
        console.log("\n| Execution workload | Wall time | Frames during run | Output |");
        console.log("|---|---:|---:|---:|");
        console.log("| " + runCount.toLocaleString("en-US") + " assignments through the UI | " +
            execution.elapsedMs.toFixed(2) + " ms | " + execution.animationFrames.toLocaleString("en-US") +
            " | " + execution.result + " |");
    } finally {
        if (browser) await browser.close();
        server.kill("SIGTERM");
    }
};

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
