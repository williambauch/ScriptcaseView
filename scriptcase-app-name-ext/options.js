// ScriptcaseView — options
const DEFAULTS = {
  scPathMarker: "scriptcase",
  detectByDom: true,
  copyTemplate: "{app}",
  showToast: true
};

function $(id) {
  return document.getElementById(id);
}

document.addEventListener("DOMContentLoaded", () => {
  chrome.storage.sync.get(DEFAULTS, (s) => {
    $("scPathMarker").value = s.scPathMarker;
    $("detectByDom").checked = !!s.detectByDom;
    $("copyTemplate").value = s.copyTemplate;
    $("showToast").checked = !!s.showToast;
  });
});

document.getElementById("form").addEventListener("submit", (e) => {
  e.preventDefault();
  // Normaliza as marcas: separa por vírgula, remove espaços e entradas vazias
  const markers = $("scPathMarker")
    .value.split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .join(", ");
  chrome.storage.sync.set(
    {
      scPathMarker: markers,
      detectByDom: $("detectByDom").checked,
      copyTemplate: $("copyTemplate").value.trim() || "{app}",
      showToast: $("showToast").checked
    },
    () => {
      const st = $("status");
      st.textContent = "✓ Salvo!";
      setTimeout(() => (st.textContent = ""), 2000);
    }
  );
});
