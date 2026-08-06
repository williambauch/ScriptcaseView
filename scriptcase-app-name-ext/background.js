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

/* ================= DEBUG =================
 * Logs de diagnóstico no console do service worker:
 * chrome://extensions → card ScriptcaseView → link "Service worker"
 * Para silenciar, mude DEBUG para false (ou remova esta seção).
 * ========================================= */
const DEBUG = true;
function dbg(...args) {
  if (!DEBUG) return;
  try { console.log("[SCV:BG]", new Date().toISOString().slice(11, 23), ...args); } catch (e) {}
}
function dbgErr(...args) {
  if (!DEBUG) return;
  try { console.error("[SCV:BG]", new Date().toISOString().slice(11, 23), ...args); } catch (e) {}
}

dbg("🚀 worker iniciado");

const canContextMenus = !!(chrome.contextMenus && chrome.contextMenus.create);
// onShown é o evento oficial que dispara ANTES do menu ser desenhado pelo
// Chrome — é o único jeito de o 1º clique já mostrar os títulos atualizados.
// (Na primeira versão ele causou erro de worker; aqui é usado com detecção
// segura e fallback via CONTEXT_MENU_OPEN do content script.)
const hasOnShown = !!(chrome.contextMenus && chrome.contextMenus.onShown);

dbg("canContextMenus:", canContextMenus, "| hasOnShown:", hasOnShown);

let menuItemsCreated = false;
let appByMenuId = {};   // menuId -> { frameId, appName, project }
let menuBusy = Promise.resolve();
let createPromise = null; // serializa a criação (evita corrida entre wake e onInstalled)

// Contexto do clique mais recente, informado pelo content script via
// CONTEXT_MENU_OPEN (dispara no evento contextmenu, ANTES do onShown).
// Assim o onShown não precisa consultar os frames de novo — apenas renderiza
// a partir do cache, mantendo o hot path rápido o bastante para o Chrome
// desenhar o menu já atualizado no 1º clique.
let pendingCtx = null; // { tabId, frameId, fieldInfo, appInfo, ts }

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
    dbg("loadCache: abas no cache =", Object.keys(tabAppsCache).length);
  } catch (e) {
    dbgErr("loadCache erro:", e && e.message);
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

// Criação RÁPIDA e PARALELA dos itens. Não usa removeAll() no caminho
// quente: se os itens já existirem (persistem entre suspensões do worker),
// create() falha rápido com "duplicate id" e o erro é tratado (flag=true).
// removeAll só é usado no onInstalled, para limpar itens órfãos de versões
// antigas. Isso garante que no 1º clique os itens já existam quando o menu
// for desenhado.
async function createMenuItems(force) {
  if (!canContextMenus) {
    dbgErr("createMenuItems: contextMenus indisponível");
    return;
  }
  if (!force && menuItemsCreated) {
    dbg("createMenuItems: já criados (skip)");
    return;
  }
  // Serializa: se já estiver criando, espera a criação atual terminar
  if (createPromise) {
    dbg("createMenuItems: aguardando criação em andamento…");
    await createPromise;
    if (!force && menuItemsCreated) return;
  }
  createPromise = (async () => {
    dbg("createMenuItems: criando itens (force=" + force + ")…");
    if (force) {
      try { await chrome.contextMenus.removeAll(); } catch (e) { dbgErr("removeAll erro:", e && e.message); }
      menuItemsCreated = false;
    }
    try {
      await Promise.all([
        chrome.contextMenus.create({
          id: MENU_FIELD,
          title: "🖊️ …",
          visible: false,
          contexts: MENU_CONTEXTS,
          documentUrlPatterns: ["http://*/*", "https://*/*"]
        }),
        chrome.contextMenus.create({
          id: MENU_SEP,
          type: "separator",
          visible: false,
          contexts: MENU_CONTEXTS,
          documentUrlPatterns: ["http://*/*", "https://*/*"]
        })
      ].concat(
        Array.from({ length: MAX_ITEMS }, (_, i) =>
          chrome.contextMenus.create({
            id: "scv-app-" + i,
            title: "…",
            visible: false,
            contexts: MENU_CONTEXTS,
            documentUrlPatterns: ["http://*/*", "https://*/*"]
          })
        )
      ));
      menuItemsCreated = true;
      dbg("createMenuItems: OK (14 itens)");
    } catch (e) {
      // duplicate id = os itens já existem (worker reiniciou, itens persistem)
      menuItemsCreated = true;
      dbg("createMenuItems: itens já existiam (", e && e.message, ")");
    }
  })();
  await createPromise;
  createPromise = null;
}

// Criação ansiosa: roda sempre que o worker inicia/acorda, para os itens
// existirem ANTES do primeiro clique.
createMenuItems(false).catch(() => {});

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
  dbg("renderAppList: apps=", JSON.stringify(apps.map((a) => ({ app: a.appName, click: a.clicked }))), "| showLoading=", showLoading);
  appByMenuId = {};
  const loading = showLoading && apps.length === 0;
  const tasks = [];
  for (let i = 0; i < MAX_ITEMS; i++) {
    const menuId = "scv-app-" + i;
    const app = apps[i];
    if (app) {
      const prefix = app.clicked ? "👉 " : "";
      appByMenuId[menuId] = app;
      tasks.push(
        chrome.contextMenus
          .update(menuId, { title: prefix + app.appName, visible: true })
          .catch(() => {})
      );
    } else if (loading && i === 0) {
      // Cache ainda vazio: placeholder de carregamento (a lista chega no
      // refresh em segundo plano / próximo clique)
      tasks.push(
        chrome.contextMenus
          .update(menuId, { title: "⏳ Carregando aplicações…", visible: true })
          .catch(() => {})
      );
    } else {
      tasks.push(chrome.contextMenus.update(menuId, { visible: false }).catch(() => {}));
    }
  }
  await Promise.all(tasks);
  dbg("renderAppList: concluído");
}

async function handleContextMenuOpen(tabId, clickedFrameId, fieldInfo, isScriptcasePage) {
  dbg("▶ handleContextMenuOpen | tab=", tabId, "| frame=", clickedFrameId, "| isSc=", isScriptcasePage, "| campo=", fieldInfo && fieldInfo.fieldName);
  const t0 = Date.now();
  // Garante o cache carregado e os itens criados (worker pode ter reiniciado)
  await Promise.all([loadCache(), createMenuItems(false)]);

  // Nome do campo (se o clique foi num campo) + separador — em paralelo
  const hasField = !!(fieldInfo && fieldInfo.fieldName);
  await Promise.all([
    chrome.contextMenus
      .update(MENU_FIELD, {
        title: hasField ? "🖊️ " + fieldInfo.fieldName : "🖊️ …",
        visible: hasField
      })
      .catch(() => {}),
    chrome.contextMenus.update(MENU_SEP, { visible: hasField }).catch(() => {})
  ]);

  // Renderização IMEDIATA a partir do cache — o menu abre já atualizado
  const apps = getCachedApps(tabId, clickedFrameId);
  await renderAppList(apps, isScriptcasePage);
  refreshMenus();
  dbg("✔ handleContextMenuOpen concluído em", Date.now() - t0, "ms");

  // Sincronização em segundo plano (não bloqueia a abertura do menu)
  refreshAppsFromFrames(tabId, clickedFrameId, isScriptcasePage);
}

/* ---------- eventos ---------- */

safeRegister(() => {
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.type) return;

    const tabId = sender.tab ? sender.tab.id : null;
    const frameId = typeof sender.frameId === "number" ? sender.frameId : 0;

    // Registro do frame: alimenta o cache e RENDERIZA o menu imediatamente,
    // para os títulos já estarem corretos quando o usuário clicar.
    if (msg.type === "APP_INFO") {
      dbg("📡 APP_INFO | tab=", tabId, "| frame=", frameId, "| app=", msg.appInfo && msg.appInfo.appName, "| isSc=", msg.appInfo && msg.appInfo.isScriptcase);
      const changed = upsertCache(tabId, frameId, msg.appInfo || null);
      if (changed) {
        menuBusy = menuBusy
          .then(async () => {
            await loadCache();
            await createMenuItems(false);
            // -1 = nenhum frame marcado como clicado (renderização proativa)
            await renderAppList(getCachedApps(tabId, -1), false);
          })
          .catch(() => {});
      }
      return;
    }

    if (msg.type !== "CONTEXT_MENU_OPEN") return;

    dbg("🖱️ CONTEXT_MENU_OPEN | tab=", tabId, "| frame=", frameId, "| app=", msg.appInfo && msg.appInfo.appName, "| campo=", msg.fieldInfo && msg.fieldInfo.fieldName);
    // Atualiza o cache e guarda o contexto do clique (consumido pelo onShown)
    upsertCache(tabId, frameId, msg.appInfo || null);
    pendingCtx = {
      tabId: tabId,
      frameId: frameId,
      fieldInfo: msg.fieldInfo || null,
      appInfo: msg.appInfo || null,
      ts: Date.now()
    };
    const isSc = !!(msg.appInfo && msg.appInfo.isScriptcase);

    if (hasOnShown) {
      // Com onShown, a renderização acontece lá (timing correto: antes do
      // menu ser desenhado). Aqui só alimentamos cache + contexto.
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
// com a lista correta. Usa o pendingCtx (sem consultar frames) para manter
// o hot path rápido.
if (hasOnShown) {
  safeRegister(() => {
    chrome.contextMenus.onShown.addListener(async (info, tab) => {
      if (!tab || tab.id == null) return;
      const frameId = typeof info.frameId === "number" ? info.frameId : 0;
      dbg("👁️ onShown disparado | tab=", tab.id, "| frame=", frameId, "| pageUrl=", (info.pageUrl || "").slice(0, 90));
      const t0 = Date.now();

      let fieldInfo = null;
      let isSc = false;
      const pc = pendingCtx;
      if (pc && pc.tabId === tab.id && pc.frameId === frameId && Date.now() - pc.ts < 3000) {
        // Contexto fresco vindo do content script: sem round-trips a frames
        fieldInfo = pc.fieldInfo;
        isSc = !!(pc.appInfo && pc.appInfo.isScriptcase);
        dbg("👁️ onShown: usando pendingCtx (idade", Date.now() - pc.ts, "ms)");
      } else {
        dbg("👁️ onShown: pendingCtx NÃO bateu (", pc ? "pc=" + pc.tabId + "/" + pc.frameId + " idade=" + (Date.now() - pc.ts) + "ms" : "sem pc", ") → consultando frame…");
        // Fallback: consulta o frame diretamente
        try {
          const r = await chrome.tabs.sendMessage(tab.id, { type: "GET_FIELD_INFO" }, { frameId: frameId });
          if (r && r.fieldName) fieldInfo = r;
        } catch (e) { dbg("onShown: GET_FIELD_INFO sem resposta"); }
        try {
          const r = await chrome.tabs.sendMessage(tab.id, { type: "GET_APP_INFO" }, { frameId: frameId });
          isSc = !!(r && r.isScriptcase);
        } catch (e) { dbg("onShown: GET_APP_INFO sem resposta"); }
      }

      await handleContextMenuOpen(tab.id, frameId, fieldInfo, isSc);
      dbg("👁️ onShown concluído em", Date.now() - t0, "ms");
    });
  });
}

// Ao navegar para outra página, limpa o cache da aba
safeRegister(() => {
  chrome.webNavigation.onCommitted.addListener((details) => {
    if (details.frameId === 0) {
      dbg("🧭 navegação (tab", details.tabId, ") → cache da aba limpo");
      delete tabAppsCache[details.tabId];
      saveCache();
    }
  });
});

// Log quando o worker é suspenso (útil p/ entender ciclos de vida)
safeRegister(() => {
  chrome.runtime.onSuspend.addListener(() => {
    dbg("😴 worker suspenso");
  });
});

safeRegister(() => {
  chrome.runtime.onInstalled.addListener(async (details) => {
    // Sem removeAll forçado: os IDs são fixos e a criação serializada evita
    // corrida com o createMenuItems do wake (que causava "duplicate id").
    await loadCache();
    await createMenuItems(false);
    if (details && details.reason === "install") {
      chrome.runtime.openOptionsPage();
    }
  });
});

safeRegister(() => {
  chrome.runtime.onStartup.addListener(async () => {
    await loadCache();
    await createMenuItems(false);
  });
});

// Carrega o cache assim que o worker inicia (mesmo sem eventos)
loadCache();

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || tab.id == null) return;
  dbg("🖱️ onClicked | menuId=", info.menuItemId, "| tab=", tab.id, "| frame=", info.frameId);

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
