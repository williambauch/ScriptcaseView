# 📋 ScriptcaseView — Extensão Chrome

Extensão para Google Chrome que identifica o **nome da aplicação Scriptcase** ao clicar com o **botão direito** sobre um **parent** ou **iframe** e **copia o nome para a área de transferência** ao clicar no item do menu.

Isso permite buscar a aplicação dentro da IDE do Scriptcase pelo nome exato (ex.: `form_banco`, `grid_conta`, `control_ajustar_saldo`).

## ✨ Funcionalidades

- **Botão direito sobre parent ou iframe** → lista **todas** as aplicações Scriptcase da página **direto no menu** (sem submenu):
  - `👉 form_banco` — a aplicação em que você clicou (indicador 👉)
  - `grid_conta`, `form_conta`… — as demais aplicações da página
- **Clique em uma aplicação** → copia o nome dela para a área de transferência e mostra um aviso (toast).
- **Botão direito sobre um campo** (input, select, checkbox, radio, textarea, botão) → o **nome do campo** aparece no topo do menu (`🖊️ nome_do_campo`), seguido de um separador e da lista de aplicações:
  ```
  🖊️ nome_do_campo
  ─────────────────
  👉 form_banco
  grid_conta
  ```
- **Popup** → ao clicar no ícone da extensão, mostra a aplicação da página atual com botão de copiar.
- Funciona em **todos os frames** (parent e iframes de aplicações Scriptcase).
- Identificação por **URL** (`/scriptcase/app/{projeto}/{aplicacao}/index.php`) e por **marcadores do DOM** (`SC_lig_apl_orig`, `<title>`, classes `sc-form`/`sc-grid`) — cobre também aplicações publicadas sem "scriptcase" na URL.
- O nome é descoberto **no momento do clique direito** (evento `contextmenu` capturado pelo content script em cada frame), então o menu já aparece com os nomes antes mesmo de você clicar no item.

## 🚀 Instalação

1. Abra o Chrome e acesse `chrome://extensions`
2. Ative o **Modo do desenvolvedor** (canto superior direito)
3. Clique em **"Carregar sem compactação"** (Load unpacked)
4. Selecione a pasta `scriptcase-app-name-ext` deste projeto
5. Pronto! Abra uma aplicação Scriptcase e clique com o botão direito sobre ela (ou sobre o iframe dela)

## 🧪 Como testar

1. Abra a IDE do Scriptcase (ex.: `http://localhost/scriptcase/`) e execute/preview de uma aplicação
2. Clique com o botão direito **dentro** da aplicação (iframe) ou sobre a página
3. As aplicações aparecem **direto no menu**, com 👉 na que você clicou
4. Clique em uma (ex.: `form_banco`) — o nome vai para a área de transferência e um toast confirma
5. Clique com o botão direito **sobre um campo** (input, select, checkbox…) — o nome do campo aparece no topo do menu (`🖊️ nome_do_campo`), com a lista de aplicações logo abaixo

## ⚙️ Configurações

Clique no ícone da extensão → **⚙️ Configurações**, ou com o botão direito no ícone → Opções:

| Opção | Padrão | Descrição |
|---|---|---|
| Marcas Scriptcase na URL | `scriptcase` | Textos que identificam páginas Scriptcase na URL. Aceita **várias marcas separadas por vírgula** (ex.: `scriptcase, sc8, sc9`) — se qualquer uma aparecer no endereço, a página é tratada como Scriptcase |
| Detectar por DOM | ✔ | Identifica apps publicadas mesmo sem marca na URL (produção), usando marcadores gerados pelo Scriptcase no HTML (`SC_lig_apl_orig`, classes `sc-*`) |
| Formato do texto copiado | `{app}` | Use os marcadores `{app}`, `{project}` e `{url}` |
| Mostrar toast após copiar | ✔ | Aviso visual de confirmação |

### 🧠 Como a extensão descobre o nome da aplicação (em ordem)

| Situação | O que é usado |
|---|---|
| URL contém uma das marcas (ex.: `/scriptcase/app/meuprojeto/minha_aplicacao/index.php`) | Marcas da URL — a pasta da aplicação é o nome |
| URL sem marca, mas a página é uma aplicação publicada (produção) | Marcadores do DOM (`SC_lig_apl_orig`, classes `sc-form`/`sc-grid`) |
| Nenhum dos anteriores | `<title>` da página (último recurso) |

## 🔒 Permissões

- **contextMenus** — adicionar os itens ao menu de botão direito
- **clipboardWrite** — copiar o nome para a área de transferência
- **storage** — salvar as configurações
- **webNavigation** — listar todos os frames (iframes) da página para coletar as aplicações
- Acesso a **http://\*/\* e https://\*/\*** — necessário para rodar em todos os frames das aplicações (inclusive iframes); recomendado restringir aos domínios do Scriptcase se preferir

## � Depuração

A extensão tem logs de diagnóstico (prefixo `[SCV:BG]` no service worker e `[SCV:CS]` no content script). Para visualizar:

1. **Service worker**: abra `chrome://extensions` → card **ScriptcaseView** → clique no link **"Service worker"** (abre o DevTools do worker). Lá aparecem os logs `[SCV:BG]`.
2. **Content script**: abra o DevTools da página da aplicação (F12) → aba **Console**. Os logs `[SCV:CS]` aparecem para cada frame.

O que procurar (ao clicar com o botão direito):
- `🖱️ CONTEXT_MENU_OPEN` — o content script avisou o clique (app + campo)
- `👁️ onShown disparado` — o Chrome chamou o evento antes de desenhar o menu
- `▶ handleContextMenuOpen` e `✔ ... concluído em X ms` — o tempo de renderização
- `📡 APP_INFO` — os frames se registrando no cache

Para silenciar os logs, mude `DEBUG` para `false` em `background.js` e `content.js`.

## �📁 Estrutura

```
scriptcase-app-name-ext/
├── manifest.json      # Manifest V3
├── background.js      # Service worker: menu de contexto
├── content.js         # Detecta a aplicação em cada frame e copia
├── popup.html/js      # Popup com informações da página atual
├── options.html/js    # Página de configurações
├── generate-icons.ps1 # Script que gera os ícones (opcional)
└── icons/             # Ícones da extensão
```

## 🧠 Como o nome é identificado (ordem de prioridade)

1. **DOM**: `input[name="SC_lig_apl_orig"]` (marcador oficial gerado pelo Scriptcase)
2. **URL**: pasta da aplicação em `/scriptcase/app/{projeto}/{aplicacao}/index.php`
3. **`<title>`** da página (normalmente igual ao nome da aplicação)
