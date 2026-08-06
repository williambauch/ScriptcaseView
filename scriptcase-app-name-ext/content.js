/**
 * ScriptcaseView — content script
 *
 * Roda em TODOS os frames (all_frames), ou seja, tanto no "parent" quanto
 * dentro de cada iframe da aplicação Scriptcase. Cada frame identifica a
 * própria aplicação e responde aos comandos do background/popup.
 */
(function () {
  if (window.__scAppNameExtLoaded) return;
  window.__scAppNameExtLoaded = true;

  /* ================= DEBUG =================
   * Logs no console da página (F12) — cada frame tem o seu.
   * Para silenciar, mude DEBUG para false.
   * ========================================= */
  const DEBUG = true;
  function dbg(...args) {
    if (!DEBUG) return;
    try { console.log("[SCV:CS]", new Date().toISOString().slice(11, 23), ...args); } catch (e) {}
  }

  dbg("content script carregado | frameId=", (window.frameElement && window.frameElement.id) || "(top)", "| url=", location.href.slice(0, 100));

  const DEFAULTS = {
    scPathMarker: "scriptcase", // marca na URL de páginas Scriptcase
    detectByDom: true,          // detecta apps publicadas via marcadores do DOM
    copyTemplate: "{app}",      // formato do texto copiado
    showToast: true             // aviso visual após copiar
  };

  let config = Object.assign({}, DEFAULTS);

  try {
    chrome.storage.sync.get(DEFAULTS, (stored) => {
      if (chrome.runtime.lastError) return;
      config = Object.assign({}, DEFAULTS, stored);
    });
  } catch (e) { /* storage indisponível */ }

  /* ---------------- detecção ---------------- */

  // Marcas de URL podem ser múltiplas, separadas por vírgula
  // (ex.: "scriptcase, sc8, sc9")
  function getMarkers() {
    const raw = config.scPathMarker ? String(config.scPathMarker) : "";
    return raw
      .split(",")
      .map((m) => m.trim().toLowerCase())
      .filter((m) => m.length > 0);
  }

  function getProjectFromUrl() {
    const m = location.pathname.match(/\/app\/([^/]+)\/[^/]+\/index\.php$/i);
    return m ? m[1] : null;
  }

  function getAppNameFromUrl() {
    // /scriptcase/app/{projeto}/{aplicacao}/...  (desenvolvimento)
    // Casa com index.php E com arquivos internos do Scriptcase (pesquisa,
    // refinamento de filtro, exportação etc.) que ficam na pasta da app,
    // ex.: .../grid_public_mro_tasks/grid_public_mro_tasks_refin_modal.php
    const m = location.pathname.match(/\/app\/[^/]+\/([^/]+)\//i);
    if (m) {
      const name = m[1];
      if (name && name !== "_lib") return name;
    }
    // /{pasta}/{aplicacao}/index.php  (publicação genérica)
    const m2 = location.pathname.match(/\/([^/]+)\/index\.php$/i);
    if (m2) {
      const name = m2[1];
      const markers = getMarkers();
      // Evita tratar a raiz da IDE (ex.: /scriptcase/index.php) como aplicação
      if (markers.includes(name.toLowerCase())) return null;
      return name;
    }
    return null;
  }

  function getAppNameFromDom() {
    // Marcador oficial do Scriptcase: <input name="SC_lig_apl_orig" value="app">
    const inp = document.querySelector('input[name="SC_lig_apl_orig"]');
    if (inp && inp.value) return inp.value.trim();
    // Frames de filtro/modal (ex.: *_refin_modal.php) nem sempre têm o
    // marcador; o frame PAI (a aplicação) normalmente tem. Mesma origem =
    // podemos ler o document do parent.
    try {
      if (window.parent && window.parent.document && window.parent.document !== document) {
        const pInp = window.parent.document.querySelector('input[name="SC_lig_apl_orig"]');
        if (pInp && pInp.value) return pInp.value.trim();
      }
    } catch (e) { /* cross-origin */ }
    return null;
  }

  function getTitleName() {
    // O <title> do Scriptcase normalmente é o nome da aplicação
    const t = (document.title || "").trim();
    if (!t) return null;
    // Títulos de filtro (ex.: "Filtro de public.mro_tasks") não são nomes
    // de aplicação — ignora para não poluir a lista
    if (/^filtro de /i.test(t)) return null;
    return t;
  }

  function hasScriptcaseDomMarker() {
    return !!(
      document.querySelector('input[name="SC_lig_apl_orig"]') ||
      document.querySelector(
        'form[name="F0"], form[name="F2"], form[name="F5"], form[name="FCAP"], ' +
        '.sc-form, .sc-grid, .scFormBody, .scFormProcessFixed'
      ) ||
      /(^|\s)sc-/i.test(document.documentElement.className || "")
    );
  }

  function isScriptcasePage() {
    const path = (location.pathname + location.search).toLowerCase();
    const markers = getMarkers();
    if (markers.length && markers.some((m) => path.includes(m))) {
      // URL contém uma das marcas (ex.: /scriptcase/...)
      if (/\/app\//i.test(path)) return true; // aplicação: /scriptcase/app/{projeto}/{app}/index.php
      const m = location.pathname.match(/\/([^/]+)\/index\.php$/i);
      // Página index.php do Scriptcase (mas não a raiz da IDE)
      if (m && !markers.includes(m[1].toLowerCase())) return true;
    }
    // Aplicações publicadas sem a marca na URL: detecta pelos marcadores do DOM
    if (config.detectByDom && hasScriptcaseDomMarker()) return true;
    return false;
  }

  function getAppName() {
    // Prioridade: marcador DOM → pasta na URL → <title>
    return getAppNameFromDom() || getAppNameFromUrl() || getTitleName();
  }

  function getAppInfo() {
    const appName = getAppName();
    return {
      appName: appName || null,
      project: getProjectFromUrl(),
      url: location.href,
      isScriptcase: isScriptcasePage() && !!appName
    };
  }

  /* ---------------- cópia ---------------- */

  function formatCopyText(info) {
    const tpl = config.copyTemplate || "{app}";
    return tpl
      .replace(/\{app\}/g, info.appName || "")
      .replace(/\{project\}/g, info.project || "")
      .replace(/\{url\}/g, info.url || "");
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      // Fallback (funciona com a permissão clipboardWrite do manifesto)
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;top:-1000px;left:-1000px;opacity:0;";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch (e2) {
        return false;
      }
    }
  }

  /* ---------------- toast ---------------- */

  function showToast(msg) {
    if (!config.showToast) return;
    let toast = document.getElementById("sc-appname-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "sc-appname-toast";
      (document.body || document.documentElement).appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.add("sc-appname-toast-show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toast.classList.remove("sc-appname-toast-show"), 2200);
  }

  try {
    const style = document.createElement("style");
    style.textContent =
      "#sc-appname-toast{position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:80vw;" +
      "background:#1a73e8;color:#fff;font:13px/1.4 Segoe UI,Arial,sans-serif;padding:10px 16px;border-radius:6px;" +
      "box-shadow:0 4px 14px rgba(0,0,0,.35);opacity:0;transform:translateY(12px);" +
      "transition:opacity .2s,transform .2s;pointer-events:none;}" +
      "#sc-appname-toast.sc-appname-toast-show{opacity:1;transform:translateY(0);}";
    (document.head || document.documentElement).appendChild(style);
  } catch (e) { /* sem head/body ainda */ }

  /* ---------------- registro do frame ---------------- */

  // Cada frame informa sua aplicação ao service worker assim que carrega.
  // Assim o menu já está atualizado ANTES do primeiro clique direito
  // (resolve o problema de a lista só aparecer correta no segundo clique).
  function reportAppInfo() {
    const info = getAppInfo();
    dbg("📡 APP_INFO | app=", info.appName, "| project=", info.project, "| isSc=", info.isScriptcase);
    try {
      chrome.runtime.sendMessage({ type: "APP_INFO", appInfo: info });
    } catch (e) { /* extensão em recarga */ }
  }

  // Registra agora e repetidamente: marcadores do DOM podem aparecer depois
  // que a aplicação termina de renderizar, e o service worker pode ter
  // reiniciado (perdendo o cache) — reenviar mantém o cache sempre quente.
  let reports = 0;
  function reportLoop() {
    reportAppInfo();
    reports++;
    if (reports < 6) setTimeout(reportLoop, 1500); // ~9s de tentativas
  }
  reportLoop();

  // Se o frame navegar para outra aplicação (SPA ou troca de iframe),
  // atualiza o registro.
  try {
    window.addEventListener("pageshow", reportAppInfo);
  } catch (e) {}

  /* ---------------- clique direito ---------------- */

  // Último campo clicado com o botão direito (para a mensagem COPY_FIELD_NAME)
  let lastFieldInfo = null;

  // Detecta se o alvo do clique é um campo de formulário e extrai seu nome
  function getFieldInfo(target) {
    if (!target || target.nodeType !== 1) return null;
    let el = null;
    try {
      el = target.closest("input, select, textarea, button");
    } catch (e) {
      return null;
    }
    if (!el) return null;
    const fieldName =
      (el.getAttribute && (el.getAttribute("name") || el.getAttribute("id"))) || null;
    if (!fieldName) return null;
    return {
      fieldName: fieldName.trim(),
      fieldType: el.tagName.toLowerCase() + (el.type ? ":" + el.type : "")
    };
  }

  // O service worker (MV3) nem sempre expõe chrome.contextMenus.onShown
  // (neste Chrome: hasOnShown=false). Sem onShown, o menu é desenhado pelo
  // Chrome assim que o botão direito é solto — qualquer atualização feita
  // depois disso só vale para o próximo menu.
  //
  // Solução: avisar o background já no MOUSEDOWN (botão direito PRESSIONADO),
  // que dispara ~100-300ms ANTES do menu abrir. Isso dá tempo ao worker de
  // acordar e renderizar os itens antes de o Chrome desenhar o menu.
  let lastSentTs = 0;
  function notifyBackground(target, source) {
    const info = getAppInfo();
    const fieldInfo = getFieldInfo(target);
    lastFieldInfo = fieldInfo;
    // Dedup: mousedown + contextmenu podem disparar juntos; envia só 1x
    const now = Date.now();
    if (now - lastSentTs < 300) {
      dbg("⏭️ skip notify (dedup ", source, ")");
      return;
    }
    lastSentTs = now;
    dbg("🖱️", source, "| app=", info.appName, "| campo=", fieldInfo && fieldInfo.fieldName);
    try {
      chrome.runtime.sendMessage({ type: "CONTEXT_MENU_OPEN", appInfo: info, fieldInfo: fieldInfo });
    } catch (err) { /* extensão em recarga */ }
  }

  // 1) MOUSEDOWN com botão direito — o mais cedo possível (antes do menu)
  document.addEventListener(
    "mousedown",
    (e) => {
      if (e.button === 2) notifyBackground(e.target, "mousedown");
    },
    true
  );

  // 2) CONTEXTMENU — redundância (menu via teclado Shift+F10, touch, etc.)
  document.addEventListener(
    "contextmenu",
    (e) => notifyBackground(e.target, "contextmenu"),
    true // fase de captura: funciona mesmo se a aplicação parar a propagação
  );

  /* ---------------- mensagens ---------------- */

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.type) return;

    if (msg.type === "GET_APP_INFO") {
      const info = getAppInfo();
      dbg("📥 GET_APP_INFO →", JSON.stringify(info));
      sendResponse(info);
      return;
    }

    if (msg.type === "GET_FIELD_INFO") {
      dbg("📥 GET_FIELD_INFO →", JSON.stringify(lastFieldInfo));
      sendResponse(lastFieldInfo);
      return;
    }

    if (msg.type === "COPY_APP_NAME") {
      const info = getAppInfo();
      if (!info.appName) {
        sendResponse({ ok: false, reason: "no-app" });
        return;
      }
      const text = formatCopyText(info);
      copyText(text).then((ok) => {
        if (ok && config.showToast) {
          showToast("✅ Copiado: " + text);
        }
        sendResponse({ ok: ok, text: text });
      });
      return true; // resposta assíncrona
    }

    if (msg.type === "COPY_FIELD_NAME") {
      const field = lastFieldInfo;
      if (!field || !field.fieldName) {
        sendResponse({ ok: false, reason: "no-field" });
        return;
      }
      copyText(field.fieldName).then((ok) => {
        if (ok && config.showToast) {
          showToast("✅ Nome do campo: " + field.fieldName);
        }
        sendResponse({ ok: ok, text: field.fieldName });
      });
      return true; // resposta assíncrona
    }
  });
})();
