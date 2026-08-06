# ScriptcaseView

Extensão para Google Chrome que ajuda desenvolvedores Scriptcase a localizar aplicações na IDE.

## Funcionalidades

- **Botão direito sobre parent ou iframe** → lista **todas** as aplicações Scriptcase da página **direto no menu de contexto**:
  - `👉 form_banco` — a aplicação em que você clicou (indicador 👉)
  - `grid_conta`, `form_conta`… — as demais aplicações da página
- **Clique em uma aplicação** → copia o nome dela para a área de transferência
- **Botão direito sobre um campo** (input, select, checkbox, radio, textarea, botão) → o **nome do campo** aparece no topo do menu (`🖊️ nome_do_campo`)
- **Popup** com a aplicação da página atual e botão de copiar

## Instalação

1. Abra o Chrome e acesse `chrome://extensions`
2. Ative o **Modo do desenvolvedor**
3. Clique em **"Carregar sem compactação"** (Load unpacked)
4. Selecione a pasta `scriptcase-app-name-ext`

## Estrutura

```
scriptcase-app-name-ext/
├── manifest.json      # Manifest V3
├── background.js      # Service worker: menu de contexto + cache de apps por aba
├── content.js         # Detecta a aplicação em cada frame, campo clicado e copia
├── popup.html/js      # Popup com informações da página atual
├── options.html/js    # Página de configurações
├── generate-icons.ps1 # Script que gera os ícones (opcional)
└── icons/             # Ícones da extensão
```

Veja o [README da extensão](scriptcase-app-name-ext/README.md) para detalhes completos.
