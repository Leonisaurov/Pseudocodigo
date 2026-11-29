const { performance } = require("node:perf_hooks");
const scanner = require("../scanner.js");
const parser = require("../parser.js");
const interpreter = require("../interpreter.js");
const analyzeProgram = require("../diagnostics.js");

const DEFAULT_SIZES = [1000, 10000, 50000];
const RUN_STATEMENTS = 80000;
const SAMPLE_COUNT = 5;

const generateProgram = statementCount => {
    const lines = ["total = 0"];
    for (let index = 0; index < statementCount; index++) {
        lines.push("total = total + " + (index % 9 + 1));
    }
    lines.push("Decir total", "FIN");
    return lines.join("\n");
};

const generateExpressionProgram = (statementCount, operationsPerStatement) => {
    const expression = Array(operationsPerStatement + 1).fill("1").join(" + ");
    const lines = ["total = 0"];
    for (let index = 0; index < statementCount; index++) lines.push("total = " + expression);
    lines.push("Decir total", "FIN");
    return lines.join("\n");
};

const generateControlFlowProgram = blockCount => {
    const lines = ["total = 0"];
    for (let index = 0; index < blockCount; index++) {
        lines.push("SI verdadero", "    total = total + 1", "FIN");
    }
    lines.push("Decir total", "FIN");
    return lines.join("\n");
};

const median = values => {
    const sorted = [...values].sort((left, right) => left - right);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const measure = async (operation, sampleCount = SAMPLE_COUNT, warmupCount = 2) => {
    for (let index = 0; index < warmupCount; index++) await operation();
    const samples = [];
    for (let index = 0; index < sampleCount; index++) {
        if (global.gc) global.gc();
        const start = performance.now();
        await operation();
        samples.push(performance.now() - start);
    }
    return median(samples);
};

const formatMs = value => value.toFixed(2);
const formatMiB = value => (value / 1024 / 1024).toFixed(1);

const main = async () => {
    const sizes = process.argv.includes("--quick") ? [1000, 10000] : DEFAULT_SIZES;
    const rows = [];

    for (const size of sizes) {
        const source = generateProgram(size);
        if (global.gc) global.gc();
        const baselineHeap = process.memoryUsage().heapUsed;
        const tokens = scanner(source);
        if (global.gc) global.gc();
        const tokenHeap = process.memoryUsage().heapUsed;
        const program = parser(tokens);
        if (global.gc) global.gc();
        const astHeap = process.memoryUsage().heapUsed;
        const scanMs = await measure(() => scanner(source));
        const parseMs = await measure(() => parser(tokens));
        const diagnosticsMs = await measure(() => analyzeProgram(source, { force: true }), 3, 1);
        rows.push({
            program: size.toLocaleString("en-US") + " assignments",
            bytes: Buffer.byteLength(source),
            tokens: tokens.length,
            scanMs,
            parseMs,
            diagnosticsMs,
            tokenBytes: tokenHeap - baselineHeap,
            astBytes: astHeap - tokenHeap
        });
        void program;
    }

    const runtimeCases = [
        { name: "Repeated arithmetic assignments", source: generateProgram(RUN_STATEMENTS) },
        { name: "Long expression chains", source: generateExpressionProgram(3000, 40) },
        { name: "Nested block dispatch", source: generateControlFlowProgram(20000) }
    ];
    const runtimeRows = [];
    for (const testCase of runtimeCases) {
        const runProgram = parser(scanner(testCase.source));
        let finalResult = null;
        const executionMs = await measure(() => interpreter(runProgram, {
            output: value => { finalResult = value; }
        }), 5);
        if (finalResult === null) throw new Error(testCase.name + " no terminó correctamente.");
        runtimeRows.push({ name: testCase.name, statements: runProgram.length, finalResult, executionMs });
    }

    if (global.gc) global.gc();
    const heapMiB = process.memoryUsage().heapUsed;
    console.log("Runtime: Node " + process.version + " · V8 " + process.versions.v8);
    console.log("Synthetic workloads generated in memory; timings are medians.");
    console.log("\n| Workload | Source | Tokens | Scan | Parse | Diagnostics | Token memory | AST memory |");
    console.log("|---|---:|---:|---:|---:|---:|---:|---:|");
    for (const row of rows) {
        console.log("| " + row.program + " | " + (row.bytes / 1024).toFixed(1) + " KiB | " +
            row.tokens.toLocaleString("en-US") + " | " + formatMs(row.scanMs) + " ms | " +
            formatMs(row.parseMs) + " ms | " + formatMs(row.diagnosticsMs) + " ms | " +
            formatMiB(row.tokenBytes) + " MiB | " + formatMiB(row.astBytes) + " MiB |");
    }
    console.log("\n| Runtime workload | Top-level statements | Final result | Median execution |");
    console.log("|---|---:|---:|---:|");
    for (const row of runtimeRows) {
        console.log("| " + row.name + " | " + row.statements.toLocaleString("en-US") + " | " +
            row.finalResult.toLocaleString("en-US") + " | " + formatMs(row.executionMs) + " ms |");
    }
    console.log("\nHeap after generated programs: " + formatMiB(heapMiB) + " MiB");
};

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
