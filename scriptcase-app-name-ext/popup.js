// ScriptcaseView — popup
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs && tabs[0] ? tabs[0] : null;
}

function render(info) {
  const el = document.getElementById("info");
  if (!info || !info.appName) {
    el.innerHTML =
      '<div class="row"><div class="label">Esta página não parece ser uma aplicação Scriptcase.</div></div>' +
      '<p class="hint">Abra uma aplicação (parent ou iframe) e tente novamente.<br>' +
      'Você também pode clicar com o botão direito sobre a aplicação para copiar o nome.</p>';
    return;
  }
  el.innerHTML =
    '<div class="row"><div class="label">Aplicação</div><div class="val">' + escapeHtml(info.appName) + "</div></div>" +
    (info.project
      ? '<div class="row"><div class="label">Projeto</div><div class="val">' + escapeHtml(info.project) + "</div></div>"
      : "") +
    '<div class="row"><div class="label">URL</div><div class="val small">' + escapeHtml(info.url) + "</div></div>" +
    '<div class="actions"><button id="copyName">Copiar nome</button></div>' +
    '<div id="status"></div>';

  document.getElementById("copyName").addEventListener("click", () => copy());
}

async function copy() {
  const tab = await getActiveTab();
  if (!tab) return;
  try {
    const resp = await chrome.tabs.sendMessage(tab.id, { type: "COPY_APP_NAME" });
    const st = document.getElementById("status");
    st.textContent = resp && resp.ok ? "Nome copiado!" : "Falha ao copiar.";
  } catch (e) {
    document.getElementById("status").textContent = "Falha ao copiar.";
  }
}

document.getElementById("openOptions").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

(async () => {
  const tab = await getActiveTab();
  if (!tab) {
    render(null);
    return;
  }
  try {
    const resp = await chrome.tabs.sendMessage(tab.id, { type: "GET_APP_INFO" });
    render(resp);
  } catch (e) {
    render(null);
  }
})();
