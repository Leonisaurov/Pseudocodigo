const { test, expect } = require("@playwright/test");

const setCode = async (page, source) => {
    await page.locator("code-input").evaluate((editor, value) => {
        editor.value = value;
        editor.textareaElement.dispatchEvent(new Event("input", { bubbles: true }));
    }, source);
};

test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.waitForFunction(() => document.querySelector("code-input")?.textareaElement);
});

test("mantiene el editor completo y abre la consola flotante al ejecutar", async ({ page }) => {
    await setCode(page, 'Decir "Listo"\nFIN');
    await page.getByRole("button", { name: "Ejecutar" }).click();

    await expect(page.locator("#console")).toBeVisible();
    await expect(page.locator("#output")).toContainText("Listo");
    await expect(page.locator("#console")).toHaveCSS("position", "fixed");
    await page.getByRole("button", { name: "Ocultar consola" }).click();
    await expect(page.locator("#console")).toBeHidden();
});

test("abre DOC, pausa el programa y continúa al cerrar la guía", async ({ page }) => {
    await setCode(page, 'DOC\nDecir "después"\nFIN');
    await page.getByRole("button", { name: "Ejecutar" }).click();

    const docsDialog = page.locator("#documentation-dialog");
    await expect(docsDialog).toBeVisible();
    await expect(docsDialog.locator("iframe")).toHaveAttribute("src", /documentation\.html\?theme=/);
    await expect(page.locator("#output")).not.toContainText("después");
    await docsDialog.getByRole("button", { name: "Cerrar documentación" }).click();
    await expect(page.locator("#output")).toContainText("después");
});

test("la guía sigue el tema del editor y contiene su desbordamiento en móvil", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.locator(".appearance-settings summary").click();
    await page.locator("#theme-select").selectOption("dracula");
    await setCode(page, "DOC\nFIN");
    await page.getByRole("button", { name: "Ejecutar" }).click();
    const frameLocator = page.frameLocator("#documentation-dialog iframe");
    await expect(frameLocator.locator("html")).toHaveAttribute("data-theme", "dracula");
    const frame = page.frames().find(item => item.url().includes("/documentation.html?theme="));
    const dimensions = await frame.evaluate(() => ({
        rootWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
        bodyWidth: document.body.scrollWidth
    }));
    expect(dimensions.rootWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
    expect(dimensions.bodyWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
});

test("el autocompletado ofrece la instrucción DOC", async ({ page }) => {
    const textarea = page.locator("code-input textarea");
    await textarea.focus();
    await textarea.press("Control+Space");
    await expect(page.getByRole("option", { name: "DOC Abre la documentación" })).toBeVisible();
});

test("los errores llevan al código señalado", async ({ page }) => {
    await setCode(page, "resultado = 1 / 0\nDecir resultado\nFIN");
    await page.getByRole("button", { name: "Ejecutar" }).click();

    const error = page.locator(".output-line--error");
    await expect(error).toContainText("dividir por cero");
    await error.click();
    await expect(page.locator("#console")).toBeHidden();
    await expect(page.locator("code-input textarea")).toBeFocused();
    expect(await page.locator("code-input").evaluate(editor => editor.textareaElement.selectionStart)).toBeGreaterThan(0);
});

test("el diagnóstico anticipa referencias ausentes y permite saltar a la línea", async ({ page }) => {
    await setCode(page, "Decir desconocida\nFIN");
    const trigger = page.locator("#open-diagnostics");
    await expect(trigger).toBeVisible();
    await expect(trigger).toContainText("1 aviso");
    await trigger.click();
    const diagnostic = page.locator("#diagnostics-list .diagnostic-entry");
    await expect(diagnostic).toContainText("desconocida");
    await diagnostic.click();
    await expect(page.locator("#console")).toBeHidden();
    await expect(page.locator("code-input textarea")).toBeFocused();

    await page.getByRole("button", { name: "Ejecutar" }).click();
    await expect(page.locator(".output-line--error")).toContainText("no tiene un valor");
});

test("los errores de sintaxis aparecen antes de ejecutar", async ({ page }) => {
    await setCode(page, "SI verdadero\n    Decir 1\n");
    await page.getByRole("button", { name: "Ejecutar" }).click();

    await expect(page.locator("#diagnostics-panel")).toBeVisible();
    await expect(page.locator("#diagnostics-list")).toContainText("Falta FIN");
    await expect(page.locator("#output")).toBeEmpty();
    await expect(page.locator("#debugger-panel")).toBeHidden();
});

test("los breakpoints del margen pausan y el paso actualiza las variables", async ({ page }) => {
    await setCode(page, "total = 7\nDecir total\nFIN");
    await page.getByRole("button", { name: "Depurar" }).click();

    await expect(page.locator("#debug-status")).toHaveText(/Pausado · línea 1/);
    const secondLine = page.locator('.debug-gutter-line[data-line="2"]');
    await expect(secondLine).toBeVisible();
    await secondLine.click();
    await expect(page.locator(".breakpoint-chip")).toContainText("Línea 2");

    await page.getByRole("button", { name: "Paso", exact: true }).click();
    await expect(page.locator("#debug-status")).toHaveText(/Pausado · línea 2/);
    await expect(page.locator("#variable-list")).toContainText("total");
    await expect(page.locator("#variable-list")).toContainText("7");

    await secondLine.click();
    await page.getByRole("button", { name: "Paso", exact: true }).click();
    await expect(page.locator("#output")).toContainText("7");
    await expect(page.locator("#debug-status")).toHaveText(/Pausado · línea 3/);
    await page.getByRole("button", { name: "Paso", exact: true }).click();
    await expect(page.locator("#debug-status")).toHaveText("Programa terminado");
});

test("paso atrás restaura variables y retira las salidas del tramo repetido", async ({ page }) => {
    await setCode(page, "total = 1\nDecir total\ntotal = 2\nDecir total\nFIN");
    await page.getByRole("button", { name: "Depurar" }).click();

    for (let line = 1; line <= 4; line++) {
        await expect(page.locator("#debug-status")).toHaveText(new RegExp("Pausado · línea " + line));
        await page.getByRole("button", { name: "Paso", exact: true }).click();
    }
    await expect(page.locator("#debug-status")).toHaveText(/Pausado · línea 5/);
    await expect(page.locator("#output .output-line")).toHaveText(["1", "2"]);
    await expect(page.getByRole("button", { name: "Paso atrás" })).toBeEnabled();
    await page.getByRole("button", { name: "Paso atrás" }).click();

    await expect(page.locator("#debug-status")).toHaveText(/Pausado · línea 4/);
    await expect(page.locator("#variable-list")).toContainText("2");
    await expect(page.locator("#output .output-line")).toHaveText(["1"]);
    await page.getByRole("button", { name: "Paso", exact: true }).click();
    await expect(page.locator("#output .output-line")).toHaveText(["1", "2"]);
});

test("gestiona proyectos locales, ejemplos, exportación e importación", async ({ page }) => {
    await page.getByRole("button", { name: "Proyectos y ejemplos" }).click();
    const dialog = page.locator("#projects-dialog");
    await expect(dialog).toBeVisible();
    await expect(page.locator(".example-card")).toHaveCount(8);

    await page.getByRole("button", { name: "Nuevo" }).click();
    await page.locator("#project-name").fill("Prueba local");
    await page.getByRole("button", { name: "Renombrar" }).click();
    await setCode(page, 'Decir "guardado"\nFIN');
    await expect.poll(() => page.evaluate(() => {
        const projects = JSON.parse(localStorage.getItem("pseudocodigo.projects.v1"));
        return projects.find(project => project.name === "Prueba local")?.code;
    })).toBe('Decir "guardado"\nFIN');

    const downloadEvent = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exportar .pseudo" }).click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toBe("Prueba-local.pseudo");

    await page.getByRole("button", { name: "Saludo" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator("#project-select")).toHaveValue(/.+/);
    expect(await page.locator("code-input").evaluate(editor => editor.value)).toContain("Pedir");

    await page.getByRole("button", { name: "Proyectos y ejemplos" }).click();
    await page.locator("#import-project-file").setInputFiles({
        name: "importado.pseudo",
        mimeType: "text/plain",
        buffer: Buffer.from('Decir "importado"\nFIN', "utf8")
    });
    await expect(page.locator("#projects-dialog")).toBeHidden();
    expect(await page.locator("code-input").evaluate(editor => editor.value)).toBe('Decir "importado"\nFIN');

    await page.reload();
    expect(await page.locator("code-input").evaluate(editor => editor.value)).toBe('Decir "importado"\nFIN');
});

test("crea y restaura respaldos de varios proyectos sin pisar los actuales", async ({ page }) => {
    await page.getByRole("button", { name: "Proyectos y ejemplos" }).click();
    const exportEvent = page.waitForEvent("download");
    await page.getByRole("button", { name: "Respaldar todo" }).click();
    const backup = await exportEvent;
    expect(backup.suggestedFilename()).toBe("respaldo-pseudocodigo.json");

    const contents = JSON.stringify({
        format: "pseudocodigo-projects",
        version: 1,
        projects: [
            { name: "Restaurado", code: 'Decir "uno"\nFIN' },
            { name: "Restaurado", code: 'Decir "dos"\nFIN' }
        ]
    });
    await page.locator("#import-project-backup-file").setInputFiles({
        name: "respaldo.json",
        mimeType: "application/json",
        buffer: Buffer.from(contents, "utf8")
    });
    await expect(page.locator("#project-status")).toHaveText("2 proyectos restaurados.");
    await expect(page.locator("#project-select option")).toContainText(["Restaurado", "Restaurado 2"]);
});

test("el menú de proyectos cabe en un teléfono y deja visible el editor", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.locator("#execute")).toBeVisible();
    const editorBox = await page.locator("code-input").boundingBox();
    const runBox = await page.locator("#execute").boundingBox();
    expect(editorBox.height).toBeGreaterThan(300);
    expect(runBox.y + runBox.height).toBeLessThanOrEqual(812);

    await page.getByRole("button", { name: "Proyectos y ejemplos" }).click();
    const dialogBox = await page.locator("#projects-dialog").boundingBox();
    expect(dialogBox.x).toBeGreaterThanOrEqual(0);
    expect(dialogBox.y).toBeGreaterThanOrEqual(0);
    expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(375);
    expect(dialogBox.y + dialogBox.height).toBeLessThanOrEqual(812);
    await expect(page.locator(".example-list")).toBeVisible();
});

test("el contenido largo queda dentro del editor sin cambiar el marco de pantalla", async ({ page }) => {
    const viewport = page.viewportSize();
    const editor = page.locator("code-input");
    const before = await editor.boundingBox();
    const source = Array.from({ length: 1200 }, (_, index) => "valor_" + index + " = " + index).join("\n") +
        '\nDecir "' + "x".repeat(2000) + '"';
    await setCode(page, source);
    await page.waitForTimeout(500);
    const after = await editor.boundingBox();
    const dimensions = await page.evaluate(() => ({
        pageWidth: document.documentElement.scrollWidth,
        bodyHeight: document.body.scrollHeight,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight
    }));

    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1);
    expect(dimensions.pageWidth).toBeLessThanOrEqual(viewport.width);
    expect(dimensions.bodyHeight).toBeLessThanOrEqual(viewport.height);
});
