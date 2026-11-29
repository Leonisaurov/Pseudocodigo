const PROJECTS_STORAGE_KEY = "pseudocodigo.projects.v1";
const CURRENT_PROJECT_STORAGE_KEY = "pseudocodigo.current-project.v1";
const RECOVERY_DATABASE_NAME = "pseudocodigo-recovery.v1";
const RECOVERY_STORE_NAME = "drafts";
const RECOVERY_SESSION_KEY = "pseudocodigo.recovery-draft.v1";
const MAX_RECOVERY_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_LOCAL_PROJECTS = 50;
const MAX_PROJECT_SOURCE_LENGTH = 500000;
const NEW_PROJECT_SOURCE = 'Inicio:\n    Decir "Hola"\n    FIN\n';

const projectsButton = document.getElementById("projects");
const projectsDialog = document.getElementById("projects-dialog");
const closeProjectsButton = document.getElementById("close-projects");
const projectSelect = document.getElementById("project-select");
const projectNameInput = document.getElementById("project-name");
const projectNameForm = document.getElementById("project-name-form");
const projectStatus = document.getElementById("project-status");
const recoveryNotice = document.getElementById("recovery-notice");
const projectExamples = document.getElementById("example-list");
const importProjectInput = document.getElementById("import-project-file");
const importProjectBackupInput = document.getElementById("import-project-backup-file");
const deleteProjectButton = document.getElementById("delete-project");
const recoveryNoticeText = document.getElementById("recovery-notice-text");
let localProjects = [];
let activeProjectId = null;
let projectSaveTimeout = null;
let recoveryDraftTimeout = null;
let recoveryDraftRevision = 0;
let recoveryDatabasePromise = null;

const createProjectId = () => globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);

const setProjectStatus = message => {
    projectStatus.textContent = message;
};

const setRecoveryNotice = message => {
    if (!recoveryNotice || !recoveryNoticeText) return;
    recoveryNoticeText.textContent = message;
    recoveryNotice.hidden = !message;
};

const getRecoveryDatabase = () => {
    if (!window.indexedDB) return Promise.resolve(null);
    if (recoveryDatabasePromise) return recoveryDatabasePromise;
    recoveryDatabasePromise = new Promise(resolve => {
        let settled = false;
        const finish = database => {
            if (settled) return;
            settled = true;
            resolve(database);
        };
        try {
            const request = window.indexedDB.open(RECOVERY_DATABASE_NAME, 1);
            request.onupgradeneeded = () => {
                const database = request.result;
                if (!database.objectStoreNames.contains(RECOVERY_STORE_NAME)) {
                    database.createObjectStore(RECOVERY_STORE_NAME, { keyPath: "key" });
                }
            };
            request.onsuccess = () => finish(request.result);
            request.onerror = () => finish(null);
            request.onblocked = () => finish(null);
        } catch (error) {
            finish(null);
        }
    });
    return recoveryDatabasePromise;
};

const readRecoveryDraft = async () => {
    let indexedDraft = null;
    try {
        const database = await getRecoveryDatabase();
        if (database) {
            indexedDraft = await new Promise(resolve => {
                const transaction = database.transaction(RECOVERY_STORE_NAME, "readonly");
                const request = transaction.objectStore(RECOVERY_STORE_NAME).get("latest");
                request.onsuccess = () => resolve(request.result || null);
                request.onerror = () => resolve(null);
                transaction.onabort = () => resolve(null);
            });
        }
    } catch (error) {
        // Prueba el respaldo de sesión si IndexedDB no está disponible.
    }
    try {
        const sessionDraft = JSON.parse(window.sessionStorage.getItem(RECOVERY_SESSION_KEY) || "null");
        return Number.isFinite(sessionDraft?.savedAt) && sessionDraft.savedAt > (indexedDraft?.savedAt || 0)
            ? sessionDraft
            : indexedDraft;
    } catch (error) {
        return indexedDraft;
    }
};

const writeRecoveryDraft = async draft => {
    try {
        const database = await getRecoveryDatabase();
        if (database) {
            const saved = await new Promise(resolve => {
                const transaction = database.transaction(RECOVERY_STORE_NAME, "readwrite");
                transaction.objectStore(RECOVERY_STORE_NAME).put({ key: "latest", ...draft });
                transaction.oncomplete = () => resolve(true);
                transaction.onerror = () => resolve(false);
                transaction.onabort = () => resolve(false);
            });
            if (saved) return true;
        }
    } catch (error) {
        // Prueba el respaldo de sesión si IndexedDB no está disponible.
    }
    try {
        window.sessionStorage.setItem(RECOVERY_SESSION_KEY, JSON.stringify(draft));
        return true;
    } catch (error) {
        return false;
    }
};

const scheduleRecoveryDraft = (delay = 500) => {
    if (recoveryDraftTimeout !== null) window.clearTimeout(recoveryDraftTimeout);
    const project = activeProject();
    if (!project) return;
    const draft = { projectId: project.id, projectName: project.name, source: codeText.value, savedAt: Date.now() };
    const revision = ++recoveryDraftRevision;
    recoveryDraftTimeout = window.setTimeout(async () => {
        recoveryDraftTimeout = null;
        if (revision !== recoveryDraftRevision) return;
        const saved = await writeRecoveryDraft(draft);
        if (!saved && recoveryNotice && !recoveryNotice.hidden) {
            setRecoveryNotice("No se pudo crear una copia de recuperación. Exporta tus proyectos para conservarlos.");
        }
    }, delay);
};

const readSavedProjects = () => {
    try {
        const saved = JSON.parse(window.localStorage.getItem(PROJECTS_STORAGE_KEY) || "[]");
        if (!Array.isArray(saved)) return [];
        return saved.filter(project => project && typeof project.id === "string" &&
            typeof project.name === "string" && typeof project.code === "string")
            .slice(0, MAX_LOCAL_PROJECTS);
    } catch (error) {
        return [];
    }
};

const persistProjects = () => {
    try {
        window.localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(localProjects));
        if (activeProjectId) window.localStorage.setItem(CURRENT_PROJECT_STORAGE_KEY, activeProjectId);
        if (/^No se pudo (guardar|crear)/.test(recoveryNoticeText?.textContent || "")) setRecoveryNotice("");
        return true;
    } catch (error) {
        setProjectStatus("No se pudo guardar: el almacenamiento local está lleno o bloqueado.");
        setRecoveryNotice("No se pudo guardar en el almacenamiento principal; se intentará conservar un borrador de recuperación.");
        return false;
    }
};

const activeProject = () => localProjects.find(project => project.id === activeProjectId) || null;

const saveActiveProject = () => {
    const project = activeProject();
    if (!project) return;
    project.code = codeText.value;
    project.updatedAt = Date.now();
    persistProjects();
};

const renderProjectList = () => {
    projectSelect.replaceChildren();
    for (const project of localProjects) {
        const option = document.createElement("option");
        option.value = project.id;
        option.textContent = project.name;
        projectSelect.append(option);
    }
    projectSelect.value = activeProjectId || "";
    const project = activeProject();
    projectNameInput.value = project ? project.name : "";
    deleteProjectButton.disabled = localProjects.length <= 1;
};

const loadProjectIntoEditor = project => {
    if (!project) return false;
    activeProjectId = project.id;
    codeText.value = project.code;
    codeText.dispatchEvent(new Event("input", { bubbles: true }));
    projectSelect.value = project.id;
    projectNameInput.value = project.name;
    return persistProjects();
};

const uniqueProjectName = baseName => {
    const names = new Set(localProjects.map(project => project.name.toLocaleLowerCase()));
    if (!names.has(baseName.toLocaleLowerCase())) return baseName;
    let suffix = 2;
    while (names.has((baseName + " " + suffix).toLocaleLowerCase())) suffix++;
    return baseName + " " + suffix;
};

const addProject = (name, source, closeDialog = false) => {
    if (localProjects.length >= MAX_LOCAL_PROJECTS) {
        setProjectStatus("Llegaste al límite de " + MAX_LOCAL_PROJECTS + " proyectos locales.");
        return false;
    }
    if (source.length > MAX_PROJECT_SOURCE_LENGTH) {
        setProjectStatus("El archivo supera el límite de " + MAX_PROJECT_SOURCE_LENGTH.toLocaleString("es") + " caracteres.");
        return false;
    }
    saveActiveProject();
    const project = {
        id: createProjectId(),
        name: uniqueProjectName(name.trim() || "Proyecto sin título"),
        code: source,
        updatedAt: Date.now()
    };
    localProjects.push(project);
    const saved = loadProjectIntoEditor(project);
    renderProjectList();
    if (saved) setProjectStatus("Proyecto guardado en este navegador.");
    if (closeDialog && projectsDialog.open) projectsDialog.close();
    return true;
};

const openProjectsDialog = () => {
    saveActiveProject();
    renderProjectList();
    projectStatus.textContent = "";
    if (!projectsDialog.open) projectsDialog.showModal();
};

const exportActiveProject = () => {
    const project = activeProject();
    if (!project) return;
    saveActiveProject();
    const safeName = project.name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "programa";
    const url = URL.createObjectURL(new Blob([project.code], { type: "text/plain;charset=utf-8" }));
    const download = document.createElement("a");
    download.href = url;
    download.download = safeName + ".pseudo";
    download.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const downloadTextFile = (filename, contents, mimeType) => {
    const url = URL.createObjectURL(new Blob([contents], { type: mimeType }));
    const download = document.createElement("a");
    download.href = url;
    download.download = filename;
    download.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const exportAllProjects = () => {
    saveActiveProject();
    const backup = {
        format: "pseudocodigo-projects",
        version: 1,
        exportedAt: new Date().toISOString(),
        projects: localProjects.map(({ name, code }) => ({ name, code }))
    };
    downloadTextFile("respaldo-pseudocodigo.json", JSON.stringify(backup, null, 2), "application/json;charset=utf-8");
    setProjectStatus("Respaldo descargado.");
};

const importProjectBackup = async () => {
    const file = importProjectBackupInput.files && importProjectBackupInput.files[0];
    importProjectBackupInput.value = "";
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
        setProjectStatus("El respaldo supera el límite de 20 MB.");
        return;
    }
    try {
        const backup = JSON.parse(await file.text());
        if (!backup || backup.format !== "pseudocodigo-projects" || backup.version !== 1 ||
            !Array.isArray(backup.projects) || backup.projects.length === 0) {
            throw new Error("El archivo no es un respaldo compatible.");
        }
        if (localProjects.length + backup.projects.length > MAX_LOCAL_PROJECTS) {
            throw new Error("El respaldo excede el límite de " + MAX_LOCAL_PROJECTS + " proyectos locales.");
        }
        const reservedNames = new Set(localProjects.map(project => project.name.toLocaleLowerCase()));
        const reserveUniqueName = requestedName => {
            const baseName = requestedName.trim() || "Proyecto importado";
            let name = baseName;
            let suffix = 2;
            while (reservedNames.has(name.toLocaleLowerCase())) name = baseName + " " + suffix++;
            reservedNames.add(name.toLocaleLowerCase());
            return name;
        };
        const imported = backup.projects.map(project => {
            if (!project || typeof project.name !== "string" || typeof project.code !== "string" ||
                project.code.length > MAX_PROJECT_SOURCE_LENGTH) {
                throw new Error("El respaldo contiene un proyecto inválido o demasiado grande.");
            }
            return {
                id: createProjectId(),
                name: reserveUniqueName(project.name),
                code: project.code,
                updatedAt: Date.now()
            };
        });
        saveActiveProject();
        localProjects.push(...imported);
        const saved = persistProjects();
        renderProjectList();
        setProjectStatus(saved ? imported.length + " proyectos restaurados." :
            "Los proyectos se cargaron en memoria, pero no se pudieron guardar en este navegador.");
    } catch (error) {
        setProjectStatus(error.message || "No se pudo leer el respaldo.");
    }
};

const importProjectFile = async () => {
    const file = importProjectInput.files && importProjectInput.files[0];
    importProjectInput.value = "";
    if (!file) return;
    try {
        const source = await file.text();
        const name = file.name.replace(/\.(pseudo|txt)$/i, "").trim() || "Proyecto importado";
        addProject(name, source, true);
    } catch (error) {
        setProjectStatus("No se pudo leer ese archivo.");
    }
};

const renderExampleList = examples => {
    projectExamples.replaceChildren();
    for (const example of examples) {
        if (!example || typeof example.name !== "string" || typeof example.description !== "string" ||
            typeof example.file !== "string" || !/^[\w-]+\.pseudo$/i.test(example.file)) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "example-card";
        const name = document.createElement("strong");
        const description = document.createElement("span");
        name.textContent = example.name;
        description.textContent = example.description;
        button.append(name, description);
        button.addEventListener("click", async () => {
            button.disabled = true;
            try {
                const response = await fetch("examples/" + example.file);
                if (!response.ok) throw new Error("No se pudo cargar el ejemplo");
                const source = await response.text();
                addProject(example.name, source, true);
            } catch (error) {
                setProjectStatus("No se pudo cargar el ejemplo. Vuelve a intentarlo.");
            } finally {
                button.disabled = false;
            }
        });
        projectExamples.append(button);
    }
    if (!projectExamples.childElementCount) {
        const empty = document.createElement("span");
        empty.className = "dialog-hint";
        empty.textContent = "No hay ejemplos disponibles.";
        projectExamples.append(empty);
    }
};

const loadExamples = async () => {
    try {
        const response = await fetch("examples/index.json");
        if (!response.ok) throw new Error("No se pudo cargar el índice");
        renderExampleList(await response.json());
    } catch (error) {
        projectExamples.textContent = "No se pudieron cargar los ejemplos.";
    }
};

const initializeProjects = async () => {
    localProjects = readSavedProjects();
    const hadSavedProjects = localProjects.length > 0;
    if (!localProjects.length) {
        let startingCode = codeText.value;
        try {
            startingCode = window.localStorage.getItem("pseudocodigo.editor.v1") ?? startingCode;
        } catch (error) {
            // El primer proyecto toma el texto que ya está en el editor.
        }
        localProjects = [{ id: createProjectId(), name: "Mi programa", code: startingCode, updatedAt: Date.now() }];
        activeProjectId = localProjects[0].id;
        persistProjects();
        if (codeText.value !== startingCode) {
            codeText.value = startingCode;
            codeText.dispatchEvent(new Event("input", { bubbles: true }));
        }
    } else {
        let savedId = null;
        try {
            savedId = window.localStorage.getItem(CURRENT_PROJECT_STORAGE_KEY);
        } catch (error) {
            // Si el almacenamiento está bloqueado, se abre el primer proyecto.
        }
        activeProjectId = localProjects.some(project => project.id === savedId) ? savedId : localProjects[0].id;
        loadProjectIntoEditor(activeProject());
    }
    renderProjectList();
    loadExamples();
    const draft = await readRecoveryDraft();
    const project = activeProject();
    if (!draft || !project || typeof draft.projectId !== "string" || typeof draft.source !== "string" ||
        draft.source.length > MAX_PROJECT_SOURCE_LENGTH || !Number.isFinite(draft.savedAt) ||
        draft.savedAt > Date.now() + 60000) return;
    const sameProject = draft.projectId === project.id;
    const orphanedRecentDraft = !hadSavedProjects && Date.now() - draft.savedAt <= MAX_RECOVERY_AGE_MS;
    if (!sameProject && !orphanedRecentDraft) return;
    if (sameProject && draft.savedAt < (project.updatedAt || 0)) return;
    if (draft.source === project.code) return;

    project.code = draft.source;
    if (!sameProject && typeof draft.projectName === "string") {
        project.name = draft.projectName.trim().slice(0, 60) || "Proyecto recuperado";
    }
    project.updatedAt = draft.savedAt;
    codeText.value = draft.source;
    codeText.dispatchEvent(new Event("input", { bubbles: true }));
    const saved = persistProjects();
    setRecoveryNotice(saved
        ? "Se recuperó y guardó una edición reciente del borrador."
        : "Se recuperó una edición reciente del borrador. Exporta tus proyectos para conservarla.");
};

projectsButton.addEventListener("click", openProjectsDialog);
closeProjectsButton.addEventListener("click", () => projectsDialog.close());
projectsDialog.addEventListener("close", () => projectsButton.focus());

projectSelect.addEventListener("change", () => {
    saveActiveProject();
    const saved = loadProjectIntoEditor(activeProjectById(projectSelect.value));
    if (saved) setProjectStatus("Proyecto abierto.");
});

const activeProjectById = id => localProjects.find(project => project.id === id);

document.getElementById("new-project").addEventListener("click", () => {
    addProject("Proyecto nuevo", NEW_PROJECT_SOURCE);
    renderProjectList();
    projectNameInput.focus();
});

projectNameForm.addEventListener("submit", event => {
    event.preventDefault();
    const project = activeProject();
    const name = projectNameInput.value.trim();
    if (!project || !name) return;
    if (localProjects.some(other => other.id !== project.id && other.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
        setProjectStatus("Ya existe un proyecto con ese nombre.");
        return;
    }
    project.name = name;
    project.updatedAt = Date.now();
    const saved = persistProjects();
    renderProjectList();
    if (saved) setProjectStatus("Nombre actualizado.");
});

document.getElementById("delete-project").addEventListener("click", () => {
    const project = activeProject();
    if (!project || localProjects.length <= 1) return;
    if (!window.confirm("¿Eliminar el proyecto «" + project.name + "»?")) return;
    localProjects = localProjects.filter(item => item.id !== project.id);
    activeProjectId = localProjects[0].id;
    const saved = loadProjectIntoEditor(activeProject());
    renderProjectList();
    if (saved) setProjectStatus("Proyecto eliminado.");
});

document.getElementById("export-project").addEventListener("click", exportActiveProject);
document.getElementById("import-project").addEventListener("click", () => importProjectInput.click());
importProjectInput.addEventListener("change", importProjectFile);
document.getElementById("export-all-projects").addEventListener("click", exportAllProjects);
document.getElementById("import-project-backup").addEventListener("click", () => importProjectBackupInput.click());
importProjectBackupInput.addEventListener("change", importProjectBackup);

editorElement.addEventListener("input", () => {
    if (projectSaveTimeout !== null) window.clearTimeout(projectSaveTimeout);
    projectSaveTimeout = window.setTimeout(() => {
        saveActiveProject();
        projectSaveTimeout = null;
    }, 250);
    scheduleRecoveryDraft();
});

window.addEventListener("pagehide", () => {
    saveActiveProject();
    scheduleRecoveryDraft(0);
});

document.getElementById("close-recovery-notice")?.addEventListener("click", () => setRecoveryNotice(""));

if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", initializeProjects, { once: true });
} else {
    initializeProjects();
}
