/**
 * ScriptcaseView — service worker (background)
 *
 * Ao clicar com o botão direito (evento "contextmenu" capturado pelo content
 * script): se o clique foi num campo, mostra o nome do campo no topo; abaixo,
 * lista TODAS as aplicações Scriptcase da página (parent + iframes) como
 * itens diretos do menu — sem submenu — marcando com 👉 a que foi clicada.
 */
const MENU_FIELD = "scv-field";
const MENU_SEP = "scv-sep";
const MAX_ITEMS = 12;
const MENU_CONTEXTS = ["page", "frame", "selection", "editable", "link", "image", "video", "audio"];

const canContextMenus = !!(chrome.contextMenus && chrome.contextMenus.create);
// onShown é o evento oficial que dispara ANTES do menu ser desenhado pelo
// Chrome — é o único jeito de o 1º clique já mostrar os títulos atualizados.
// (Na primeira versão ele causou erro de worker; aqui é usado com detecção
// segura e fallback via CONTEXT_MENU_OPEN do content script.)
const hasOnShown = !!(chrome.contextMenus && chrome.contextMenus.onShown);

let menuItemsCreated = false;
let appByMenuId = {};   // menuId -> { frameId, appName, project }
let menuBusy = Promise.resolve();

// Cache de aplicações por aba: tabId -> { frameId: {frameId, appName, project} }
// Persistido em chrome.storage.session: sobrevive ao reinício do service worker
// (MV3 encerra o worker após ~30s inativo). Sem isso, o cache em memória se
// perde e o 1º clique renderiza itens desatualizados — o 2º clique funciona
// porque o refresh em segundo plano já repovoou o cache.
const STORAGE_KEY = "scvTabAppsCache";
let tabAppsCache = {};

async function loadCache() {
  try {
    const data = await chrome.storage.session.get(STORAGE_KEY);
    if (data && data[STORAGE_KEY]) {
      tabAppsCache = data[STORAGE_KEY];
    } else {
      tabAppsCache = {};
    }
  } catch (e) {
    tabAppsCache = {};
  }
}

function saveCache() {
  try {
    chrome.storage.session.set({ [STORAGE_KEY]: tabAppsCache });
  } catch (e) { /* storage indisponível */ }
}

function upsertCache(tabId, frameId, info) {
  if (tabId == null) return false;
  if (!tabAppsCache[tabId]) tabAppsCache[tabId] = {};
  const cache = tabAppsCache[tabId];
  const key = "f" + frameId;
  let changed = false;
  if (info && info.isScriptcase && info.appName) {
    if (!(cache[key] && cache[key].appName === info.appName)) {
      cache[key] = { frameId: frameId, appName: info.appName, project: info.project };
      changed = true;
    }
  } else if (cache[key]) {
    delete cache[key];
    changed = true;
  }
  if (changed) saveCache();
  return changed;
}

function safeRegister(fn) {
  try { fn(); } catch (e) { /* API indisponível neste contexto */ }
}

/* ---------- criação do menu ---------- */

async function createMenuItems() {
  if (menuItemsCreated || !canContextMenus) return;
  try {
    // Remove itens órfãos de execuções anteriores do worker (que persistem no
    // Chrome após o reinício do service worker). Evita "duplicate id".
    await chrome.contextMenus.removeAll();
    await chrome.contextMenus.create({
      id: MENU_FIELD,
      title: "🖊️ …",
      visible: false,
      contexts: MENU_CONTEXTS,
      documentUrlPatterns: ["http://*/*", "https://*/*"]
    });
    await chrome.contextMenus.create({
      id: MENU_SEP,
      type: "separator",
      visible: false,
      contexts: MENU_CONTEXTS,
      documentUrlPatterns: ["http://*/*", "https://*/*"]
    });
    for (let i = 0; i < MAX_ITEMS; i++) {
      await chrome.contextMenus.create({
        id: "scv-app-" + i,
        title: "…",
        visible: false,
        contexts: MENU_CONTEXTS,
        documentUrlPatterns: ["http://*/*", "https://*/*"]
      });
    }
    menuItemsCreated = true;
  } catch (e) { /* item já existe ou erro transitório */ }
}

function refreshMenus() {
  if (chrome.contextMenus && typeof chrome.contextMenus.refresh === "function") {
    try { chrome.contextMenus.refresh(); } catch (e) {}
  }
}

/* ---------- coleta das aplicações da página ---------- */

// Monta a lista de aplicações a partir do cache (rápido, sem consultar frames)
function getCachedApps(tabId, clickedFrameId) {
  const cache = tabAppsCache[tabId] || {};
  const apps = Object.keys(cache).map((key) => ({
    frameId: cache[key].frameId,
    appName: cache[key].appName,
    project: cache[key].project,
    clicked: cache[key].frameId === clickedFrameId
  }));
  // Clicada primeiro, depois em ordem alfabética; remove duplicadas por nome
  apps.sort((a, b) => (b.clicked ? 1 : 0) - (a.clicked ? 1 : 0) || a.appName.localeCompare(b.appName));
  const seen = new Set();
  return apps.filter((a) => {
    const key = a.appName.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Atualização em segundo plano: consulta todos os frames e sincroniza o cache
async function refreshAppsFromFrames(tabId, clickedFrameId, showLoading) {
  let frames = [];
  try {
    frames = await chrome.webNavigation.getAllFrames({ tabId: tabId });
  } catch (e) {
    frames = [{ frameId: clickedFrameId }];
  }
  let changed = false;
  for (const f of frames) {
    if (f.errorOccurred) continue;
    try {
      const resp = await chrome.tabs.sendMessage(tabId, { type: "GET_APP_INFO" }, { frameId: f.frameId });
      if (upsertCache(tabId, f.frameId, resp)) changed = true;
    } catch (e) {
      // Frame sem content script (ainda carregando ou página não-Scriptcase)
      if (upsertCache(tabId, f.frameId, null)) changed = true;
    }
  }
  if (changed) {
    await renderAppList(getCachedApps(tabId, clickedFrameId), showLoading);
    refreshMenus();
  }
}

/* ---------- renderização do menu ---------- */

async function renderAppList(apps, showLoading) {
  if (!menuItemsCreated || !canContextMenus) return;
  appByMenuId = {};
  const loading = showLoading && apps.length === 0;
  for (let i = 0; i < MAX_ITEMS; i++) {
    const menuId = "scv-app-" + i;
    const app = apps[i];
    try {
      if (app) {
        const prefix = app.clicked ? "👉 " : "";
        await chrome.contextMenus.update(menuId, {
          title: prefix + app.appName,
          visible: true
        });
        appByMenuId[menuId] = app;
      } else if (loading && i === 0) {
        // Cache ainda vazio: placeholder de carregamento (a lista chega no
        // refresh em segundo plano / próximo clique)
        await chrome.contextMenus.update(menuId, {
          title: "⏳ Carregando aplicações…",
          visible: true
        });
      } else {
        await chrome.contextMenus.update(menuId, { visible: false });
      }
    } catch (e) {}
  }
}

async function handleContextMenuOpen(tabId, clickedFrameId, fieldInfo, isScriptcasePage) {
  // Garante o cache carregado (o worker pode ter reiniciado desde o último uso)
  await loadCache();
  await createMenuItems();

  // Nome do campo (se o clique foi num campo) + separador
  const hasField = !!(fieldInfo && fieldInfo.fieldName);
  try {
    await chrome.contextMenus.update(MENU_FIELD, {
      title: hasField ? "🖊️ " + fieldInfo.fieldName : "🖊️ …",
      visible: hasField
    });
    await chrome.contextMenus.update(MENU_SEP, { visible: hasField });
  } catch (e) {}

  // Renderização IMEDIATA a partir do cache — o menu abre já atualizado
  const apps = getCachedApps(tabId, clickedFrameId);
  await renderAppList(apps, isScriptcasePage);
  refreshMenus();

  // Sincronização em segundo plano (não bloqueia a abertura do menu)
  refreshAppsFromFrames(tabId, clickedFrameId, isScriptcasePage);
}

/* ---------- eventos ---------- */

safeRegister(() => {
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.type) return;

    const tabId = sender.tab ? sender.tab.id : null;
    const frameId = typeof sender.frameId === "number" ? sender.frameId : 0;

    // Registro do frame: alimenta o cache (acontece no load da página)
    if (msg.type === "APP_INFO") {
      upsertCache(tabId, frameId, msg.appInfo || null);
      return;
    }

    if (msg.type !== "CONTEXT_MENU_OPEN") return;

    // Atualiza o cache com a aplicação do frame clicado
    upsertCache(tabId, frameId, msg.appInfo || null);
    const isSc = !!(msg.appInfo && msg.appInfo.isScriptcase);

    if (hasOnShown) {
      // Com onShown, a renderização acontece lá (timing correto: antes do
      // menu ser desenhado). Aqui só alimentamos o cache.
      sendResponse({ ok: true });
      return;
    }

    // Fallback (Chrome sem onShown): renderiza via mensagem do content script
    menuBusy = menuBusy
      .then(() => handleContextMenuOpen(tabId, frameId, msg.fieldInfo || null, isSc))
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true; // resposta assíncrona
  });
});

// MECANISMO OFICIAL: dispara ANTES do menu ser desenhado pelo Chrome.
// Atualiza campo + aplicações e chama refresh() — o 1º clique já abre
// com a lista correta.
if (hasOnShown) {
  safeRegister(() => {
    chrome.contextMenus.onShown.addListener(async (info, tab) => {
      if (!tab || tab.id == null) return;
      const frameId = typeof info.frameId === "number" ? info.frameId : 0;

      // Campo clicado (o content script guarda o último alvo do contextmenu)
      let fieldInfo = null;
      try {
        const resp = await chrome.tabs.sendMessage(tab.id, { type: "GET_FIELD_INFO" }, { frameId: frameId });
        if (resp && resp.fieldName) fieldInfo = resp;
      } catch (e) { /* frame sem content script */ }

      // A página clicada é Scriptcase? (para decidir se mostra loading)
      let isSc = false;
      try {
        const resp = await chrome.tabs.sendMessage(tab.id, { type: "GET_APP_INFO" }, { frameId: frameId });
        isSc = !!(resp && resp.isScriptcase);
      } catch (e) {}

      await handleContextMenuOpen(tab.id, frameId, fieldInfo, isSc);
    });
  });
}

// Ao navegar para outra página, limpa o cache da aba
safeRegister(() => {
  chrome.webNavigation.onCommitted.addListener((details) => {
    if (details.frameId === 0) {
      delete tabAppsCache[details.tabId];
      saveCache();
    }
  });
});

safeRegister(() => {
  chrome.runtime.onInstalled.addListener(async (details) => {
    await loadCache();
    await createMenuItems();
    if (details && details.reason === "install") {
      chrome.runtime.openOptionsPage();
    }
  });
});

safeRegister(() => {
  chrome.runtime.onStartup.addListener(async () => {
    await loadCache();
    await createMenuItems();
  });
});

// Carrega o cache assim que o worker inicia (mesmo sem eventos)
loadCache();

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || tab.id == null) return;

  // Copiar nome do campo clicado
  if (info.menuItemId === MENU_FIELD) {
    try {
      const resp = await chrome.tabs.sendMessage(tab.id, { type: "COPY_FIELD_NAME" }, { frameId: info.frameId });
      if (!resp || !resp.ok) throw new Error("copy falhou no frame");
    } catch (e) { /* frame sem content script ou sem campo */ }
    return;
  }

  const app = appByMenuId[info.menuItemId];
  if (!app) return;

  try {
    const resp = await chrome.tabs.sendMessage(tab.id, { type: "COPY_APP_NAME" }, { frameId: app.frameId });
    if (!resp || !resp.ok) throw new Error("copy falhou no frame");
  } catch (e) {
    // Fallback: deriva o nome da URL do frame e copia a partir do worker
    const url = info.frameUrl || info.pageUrl || "";
    const name = extractAppNameFromUrl(url);
    if (!name) return;
    try {
      await navigator.clipboard.writeText(name);
    } catch (e2) { /* clipboard indisponível */ }
  }
});

function extractAppNameFromUrl(url) {
  try {
    const p = new URL(url).pathname;
    const m = p.match(/\/app\/[^/]+\/([^/]+)\/index\.php$/i);
    if (m) return m[1];
    const m2 = p.match(/\/([^/]+)\/index\.php$/i);
    if (m2) return m2[1];
  } catch (e) {}
  return null;
}
