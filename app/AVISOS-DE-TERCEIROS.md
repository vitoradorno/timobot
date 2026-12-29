# Avisos de terceiros

O Timobot é um programa próprio que aproveita trechos de projetos abertos e usa bibliotecas de código aberto. Aqui está o que veio de fora, de quem é e com que licença. Este arquivo é gerado por `node ferramentas/avisos.mjs` a partir da primeira linha de cada arquivo adaptado.

## Código adaptado

### OpenMausBot

Copyright 2026 Supamaus Software Private Limited and OpenMausBot contributors. Licença Apache-2.0. https://github.com/milind-soni/OpenMausBot

A parte do Antigravity do OpenMausBot adapta, por sua vez, o T3 Code (MIT, Copyright 2026 T3 Tools Inc.). A camada de texto do visor de PDF vem do pdf.js (Apache-2.0, Copyright Mozilla Foundation).

Os arquivos abaixo foram modificados em relação ao original:

- `servidor/cerebro/recados.ts`: Adaptado de Rakazo (Apache-2.0): packages/db/src/threads/thread-steering.ts e OpenMausBot (Apache-2.0): server/index.ts
- `servidor/cerebro/titulo-conversa.ts`: Adaptado de OpenMausBot (Apache-2.0): server/thread-title.ts, server/host/thread-titles.ts e server/thread-title-generate.ts
- `servidor/computador/achar-chrome.ts`: Adaptado de OpenMausBot (Apache-2.0): server/browser/chrome/resolve.ts, onde o Chrome e o Edge ficam em cada sistema.
- `servidor/habilidades/chamada.ts`: Adaptado de OpenMausBot (Apache-2.0): server/skills-index.ts e shared/skill-command.ts
- `servidor/habilidades/importar.ts`: Adaptado de OpenMausBot (Apache-2.0): server/workspace-skills-archive.ts e server/skill-fetch.ts
- `servidor/habilidades/leitor.ts`: Adaptado de OpenMausBot (Apache-2.0): shared/skill-md.ts
- `servidor/habilidades/pasta.ts`: Adaptado de OpenMausBot (Apache-2.0): server/skill-folder.ts e electron/skill-folder-plan.mjs
- `servidor/habilidades/zip.ts`: Adaptado de OpenMausBot (Apache-2.0): server/zip-archive.ts
- `servidor/motores/acp/ambiente.ts`: Adaptado de OpenMausBot (Apache 2.0): server/drivers/antigravity-acp.ts e server/drivers/antigravity-native-status.ts
- `servidor/motores/acp/login.ts`: Adaptado de OpenMausBot (Apache 2.0): server/drivers/antigravity-native-login.ts
- `servidor/motores/acp/permissoes.ts`: Adaptado de OpenMausBot (Apache 2.0): server/drivers/permission-command.ts e Rakazo (Apache 2.0): packages/adapters/src/providers/agent-cli/antigravity/antigravity-agent.ts
- `servidor/motores/acp/protocolo.ts`: Adaptado de OpenMausBot (Apache 2.0): server/drivers/acp/config-options.ts, server/drivers/acp/prompt-usage.ts, server/drivers/antigravity-native-login.ts
- `servidor/motores/acp/recados.ts`: Adaptado de OpenMausBot (Apache-2.0): server/drivers/antigravity-acp.ts e server/drivers/acp/steer.ts
- `servidor/motores/acp/sessao.ts`: Adaptado de OpenMausBot (Apache 2.0): server/drivers/acp/core.ts e server/drivers/antigravity.ts
- `servidor/motores/claude-recados.ts`: Adaptado de OpenMausBot (Apache-2.0): server/drivers/claude.ts, steer e retenção de result
- `servidor/motores/programa.ts`: Adaptado de OpenMausBot (Apache-2.0): server/env-path.ts, como achar um programa no Windows e o que um atalho .cmd do npm chama.
- `compartilhado/chamadas.ts`: Adaptado de OpenMausBot (Apache-2.0): shared/skill-command.ts
- `compartilhado/rotina.ts`: Adaptado em parte de OpenMausBot (Apache 2.0): packages/phone-protocol/src/routine-schedule.ts (validação de fuso IANA e cálculo de próximas datas em horário de verão)
- `web/src/componentes/documento/VisorPdf.css`: Regras de .textLayer adaptadas de OpenMausBot / pdf.js (Apache-2.0): src/components/file-viewers/pdf-viewer.css.
- `web/src/componentes/documento/VisorPdf.tsx`: Adaptado de OpenMausBot (Apache-2.0): src/components/file-viewers/PdfViewer.tsx (carregamento de worker via ?url e janela de páginas visíveis).
- `web/src/componentes/ia/MarcaDaIa.tsx`: Adaptado de OpenMausBot (Apache-2.0): src/components/ProviderIcons.tsx
- `web/src/componentes/ia/MenuDaIa.tsx`: Adaptado de OpenMausBot (Apache-2.0): src/components/SimpleModelMenu.tsx
- `web/src/componentes/ia/marcasDeIa.ts`: Adaptado de OpenMausBot (Apache-2.0): src/components/ProviderIcons.tsx
- `web/src/telas/CampoMensagem.ia.tsx`: Adaptado de OpenMausBot (Apache-2.0): src/components/ModelPickerTrigger.tsx
- `web/src/telas/conversa/Abas.logica.ts`: Adaptado de OpenMausBot (Apache-2.0): src/components/thread-tabs.ts

### Rakazo

Copyright 2026 Rakazo contributors. Licença Apache-2.0. https://github.com/elie222/rakazo

Os arquivos abaixo foram modificados em relação ao original:

- `servidor/aplicativos/catalogo/enderecos.ts`: Adaptado de Rakazo (Apache-2.0): packages/core/src/integrations/mcp-source-presets.ts
- `servidor/aplicativos/catalogo/entrada.ts`: Adaptado de Rakazo (Apache-2.0): packages/core/src/integrations/mcp-oauth-issuers.ts
- `servidor/aplicativos/registro.ts`: Adaptado de Rakazo (Apache-2.0): packages/core/src/integrations/integration-catalog-search.ts
- `servidor/cerebro/recados.ts`: Adaptado de Rakazo (Apache-2.0): packages/db/src/threads/thread-steering.ts e OpenMausBot (Apache-2.0): server/index.ts
- `servidor/cerebro/segunda-ia/juiz.ts`: Adaptado de Rakazo (Apache-2.0): packages/adapters/src/approvals/auto-review.ts e auto-review.prompt.ts
- `servidor/motores/acp/conexao.ts`: Adaptado de Rakazo (Apache 2.0): packages/adapters/src/runtime/acp/acp-connection.ts
- `servidor/motores/acp/permissoes.ts`: Adaptado de OpenMausBot (Apache 2.0): server/drivers/permission-command.ts e Rakazo (Apache 2.0): packages/adapters/src/providers/agent-cli/antigravity/antigravity-agent.ts
- `servidor/paginas/kit/estilo.css`: Adaptado de Rakazo (Apache 2.0): packages/ui-tokens/src/index.ts (paleta de dados e tons de estado).
- `servidor/paginas/kit/graficos.js`: Adaptado de Rakazo (Apache 2.0): packages/page-kit/src/kit/charts.tsx (ideia de espaçamento de rótulos no eixo X).
- `compartilhado/email.ts`: Adaptado de Rakazo (Apache-2.0): packages/adapters/src/routines/routine-triggers.ts
- `web/src/telas/computador/teclas.ts`: `mudancaNoTexto` adaptada de Rakazo (Apache 2.0): infra/sandboxes/computer/mobile-keyboard.js
- `testes/apoio/acp-falso.mjs`: Adaptado de Rakazo (Apache 2.0): packages/adapters/src/runtime/acp/fake-acp-agent.test-support.mjs

### Hermes Agent

Copyright (c) 2025 Nous Research. Licença MIT. https://github.com/NousResearch/hermes-agent

Os arquivos abaixo foram modificados em relação ao original:

- `servidor/canais/pareamento.ts`: Adaptado de Hermes Agent (MIT): gateway/pairing.py (alfabeto sem ambiguidade, expiração de 1 hora e limite de 3 pedidos)
- `servidor/cerebro/aprovacoes.ts`: Adaptado de Hermes Agent (MIT): approval/gate.py (pedido preso ao cartão certo e regra que só vale se gravou)
- `servidor/computador/caixa/imagem/escritorio.py`: Adaptado de Hermes Agent (MIT): bots/desktop/launcher.sh (a espera pelo gerenciador de janelas).
- `servidor/computador/caixa/rfb.ts`: Adaptado de Hermes Agent (MIT): bots/desktop/rfb_filter.py, tamanhos das mensagens RFB.
- `servidor/gatilhos/cota.ts`: Adaptado de Hermes Agent (MIT): cron/quota_hold.py (consolidação de execuções perdidas enquanto a cota da IA está fechada)
- `servidor/habilidades/seguranca.ts`: Adaptado de Hermes Agent (MIT): tools/skills_guard.py e tools/skills_guard_credentials.py
- `servidor/motores/api/erros.ts`: Adaptado de Hermes Agent (MIT): agent/retry_utils.py (parsing de Retry-After, extração de reset e espera com sorteio)
- `servidor/motores/api/laco.ts`: Adaptado de Hermes Agent (MIT): agent/agent_runtime_helpers.py, apply_pending_steer_to_tool_results
- `servidor/motores/api/openai.ts`: Adaptado de Hermes Agent (MIT): agent/chat_completion_helpers_tool_calls.py (acumulador de tool_calls em pedaços)
- `servidor/motores/esforco.ts`: Adaptado de Hermes Agent (MIT): agent/reasoning_effort.py, clamp_effort

## Projetos estudados, sem código aproveitado

Serviram para entender o comportamento esperado de um produto assim. Nada foi copiado deles.

- agentes.chat, licença AGPL-3.0: https://github.com/agentes-chat/agentes-chat
- DougBot, licença AGPL-3.0: https://github.com/DougBotAPP/DougBot
- DuskBot, licença PolyForm Noncommercial 1.0.0: https://github.com/DuskBotAI/duskbot
- openbot (openbot-hub), licença PolyForm Noncommercial 1.0.0: https://github.com/openbot-hub/openbot

Grok Bot e Muse são produtos fechados: só foram observados em uso. Nomes, marcas, desenhos e textos deles não estão aqui.

## Fontes

Geist e Geist Mono, Copyright 2024 The Geist Project Authors, licença SIL Open Font License 1.1 (texto em `node_modules/@fontsource-variable/geist/LICENSE`).

## Bibliotecas da interface

A lista completa do que vai dentro da interface compilada, com o texto de cada licença, sai junto com ela em `dist/licencas.md`. Entre elas estão React, Radix, Lucide, Zustand, react-markdown, xterm.js e noVNC. O noVNC é MPL 2.0 e está sem mudança: o código-fonte é o do pacote `@novnc/novnc` do npm.

## Textos das licenças

### MIT

Copyright (c) 2025 Nous Research  
Copyright (c) 2026 T3 Tools Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

### Apache-2.0

```text
Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS
```
