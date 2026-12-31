# dsh-preset-freehand-like

[简体中文](../README.md) | [English](README.en.md) | [日本語](README.ja.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Français](README.fr.md) | **Português** | [Русский](README.ru.md)

Plugin de preset de agente mínimo para DeepSeek Harness (DSH). Após ativar, novas sessões ganham duas opções no seletor de presets de agente:

- **Modo Freehand-like** (`freehand-like`): usa diretamente o shell da plataforma, jobs em segundo plano e `read_image`.
- **Modo Freehand-like PTC** (`freehand-like-ptc`): expõe apenas `run_code` e chama as mesmas capacidades dentro de programas.

Ambos os presets incluem prompt de sistema controlado, catálogo de skills, medidor de tokens, logs completos de saída de ferramentas, compactação por poda de contexto (CONTEXT PRUNING), página de configuração de compactação e limpeza de logs.

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

> Fonte de inspiração: <https://github.com/microsoft/FreeHand>

Requer DSH: `>=0.3.0-rc.2 <1.0.0-0`.

## Instalação e ativação

Instale este diretório/repositório na página de plugins do DSH ou adicione-o a um perfil via CLI:

```bash
dsh plugin --profile <profile> add <diretório-do-plugin-ou-repositório>
```

Você também pode instalá-lo diretamente do npm pelo nome do pacote (sem indicar uma versão, a versão mais recente é instalada):

```bash
dsh plugin --profile <profile> add dsh-preset-freehand-like
```

`<profile>` é, por exemplo, `desktop` ou `web`. Após instalar e ativar, reinicie ou atualize o DSH e, em uma nova sessão, selecione **Modo Freehand-like** ou **Modo Freehand-like PTC** como preset de agente. O plugin não modifica outros presets.

## Comportamento real

### Presets e ferramentas disponíveis

| Capacidade | Modo Freehand-like | Modo Freehand-like PTC |
| --- | --- | --- |
| Ferramentas diretas | Shell da plataforma (Windows: `pwsh`, outros: `bash`), `read_image`, `job_output`, `job_list`, `job_kill`, carregadores MCP correspondentes | Apenas `run_code` |
| Shell | Chamada direta | Chamar `tools.pwsh` ou `tools.bash` dentro do programa |
| Leitura de imagens | `read_image` | `tools.read_image` |
| Jobs em segundo plano | `job_output` / `job_list` / `job_kill` | `tools.job_output` / `tools.job_list` / `tools.job_kill` |
| Carregamento de skills | Sem ferramenta `skill`; o catálogo indica a localização das skills e arquivos de texto são lidos via shell | `tools.skill({ name })` |
| Dependências de execução | Não fornecidas | `tools.load_workspace_dependencies` (montado apenas no perfil desktop e quando `DSH_PRIMARY_RUNTIME` existe) |
| Inspeção da API de execução | Não fornecida | `tools.cordis_inspect` (somente leitura) |
| MCP | Permite conforme os dois interruptores da página de configurações: servidores eager e servidores on-demand podem ser ligados/desligados separadamente, ambos permitidos por padrão; desligar o on-demand também recolhe as ferramentas já carregadas | O mesmo carregador e as ferramentas carregadas podem ser chamados dentro de programas |
| Leitura/gravação/edição de arquivos | Sem `read` / `write` / `edit` / `apply_patch`; operações em arquivos de texto passam pelo shell | Igual |

Observações:

- Ambos os modos ativam apenas `readImage` em `tool-fs`; imagens podem ser lidas, mas leitura e gravação de arquivos de texto devem passar pelo shell.
- Ferramentas shell registradas no perfil de nível superior e no escopo atual do preset são reconhecidas pelo nome real de registro e mescladas na allowlist.
- No modo PTC, o modelo vê apenas `run_code`; outras capacidades aparecem somente como bindings `tools.*` dentro de programas.

### Prompt do sistema

- Por padrão, lê o prefixo de persona do preset minimal oficial do DSH (`@deepseek-ai/dsh-web-app/presets/minimal.patch.yml` ou `@deepseek-ai/dsh-sdk-preset/presets/minimal.patch.yml`).
- Pode ser substituído por texto fixo via `prompt.basePrompt`.
- Desativa a injeção padrão da seção de sistema runtime-context do host.
- Ao montar o prompt do sistema, mantém apenas: prefixo de persona (uma vez), `behavior:progress-updates` (quando o host fornece esse plugin), `tools:sdk` (assinaturas de ferramentas PTC), `ui:deliverable-file-references` (somente PTC, frases com present removidas). Outras seções extras de prompt do sistema vão para `<tool-contract>`.

### Contrato de ferramentas `<tool-contract>`

- Modo nativo: nas definições de ferramentas visíveis ao modelo, `description` é removida e o restante do schema é mantido; descrições de ferramentas e parâmetros e orientações de comportamento são fornecidas por `<tool-contract>`.
- Modo PTC: `tools:sdk` mantém apenas o preâmbulo fixo oficial e as assinaturas de tipo compactas `declare const tools`; a `description` do `run_code` e as descrições de seus parâmetros ficam vazias; descrições de ferramentas/parâmetros, padrões, exemplos e orientações de comportamento ficam em `<tool-contract>`.
- No modo PTC restrito (`confine`), os bindings internos `tools.*` não expõem parâmetros de escalada de sandbox por chamada (`sandbox_permissions`, `justification`, etc.); campos de escalada e entradas `required` de mesmo nome são removidos do schema de binding.
- Quando o conjunto de ferramentas muda, a mensagem de contrato é republicada com aviso de substituição; quando ferramentas são removidas, um aviso de retirada é publicado; se a compactação ocultar a mensagem de contrato antiga, ela é reconstruída a partir do snapshot atual de ferramentas na próxima etapa.
- O conteúdo do contrato é deduplicado por digest SHA-256; se não mudar, não é injetado novamente.

### Medidor de tokens

Uma vez por turno, quando acionado por mensagem de usuário, contexto de tempo ou contexto de execução, um `<system-reminder>` é injetado, por exemplo:

```text
<system-reminder>
[dsh-meter] turn 1 step 1 | context ~12,345 / 128,000 tokens | in 900 (cached 500) out 120
</system-reminder>
```

- Mostra turn/step, tokens estimados de contexto, janela de contexto (opcional), tokens de entrada (incluindo leituras de cache; gravações de cache opcionais) e tokens de saída.
- Apenas um medidor é injetado por lote; invocações de skill duplicadas e instruções `AGENTS.md` idênticas são removidas.
- Mensagens de expansão de invocação de skill são movidas para depois do medidor.
- Não contém campos de custo nem tempo decorrido.
- A pressão de contexto vem de `sessionProjections`; em caso de falha, cai para `tokenMeter.measure()`.

### Catálogo de skills e `/skill-name`

- Cada agente gerenciado obtém as skills disponíveis no pre-step; somente quando a lista de skills muda um catálogo `<system-reminder>` é injetado ou atualizado, com entradas no formato `- nome: descrição (localização)` e descrição truncada em 500 caracteres por padrão.
- O modo nativo mantém apenas skills em diretórios do sistema de arquivos (exclui skills dentro de arquivos `.asar`); o modo PTC mantém todas as skills invocáveis pelo modelo.
- `/skill-name` em mensagens de usuário (letras minúsculas, dígitos, hífens) é expandido para as instruções completas da skill; a skill deve ser invocável pelo usuário e o mesmo nome e forma são expandidos apenas uma vez.
- No modo PTC, `tools.skill({ name })` carrega o texto completo da skill sob demanda; o modo nativo não expõe a ferramenta `skill` e o catálogo informa o caminho de `SKILL.md`, que o modelo lê com o shell.
- Quando o host proíbe trocar de host de execução e há um host atual conhecido, o catálogo de skills mantém apenas skills sem localização, com URL ou no host atual; as localizações de skill não levam `host` entre máquinas. Se a troca for permitida, um `host` ausente é preenchido com o alias local.

### Logs completos de saída

Diretório padrão: `$DSH_HOME/freehand-like/logs` (ou `~/.dsh/freehand-like/logs` quando `DSH_HOME` não está definido).

- Log de job em segundo plano: `<diretório-de-saída>/<sessionId>/jobs/<jobId>.log`
  - O cabeçalho registra `job_id`, `session_id`, `kind`, `started_at`, `tool_call_id` e o comando.
  - O corpo grava continuamente a saída completa conforme o cursor.
  - O rodapé registra `status`, `finished_at`, `exit_code`, `detail`, `cause` e os caminhos dos sidecars spill.
- Quando o buffer circular em memória perde dados, copia automaticamente os arquivos spill do host para sidecars no mesmo diretório:
  - `<jobId>.stdout.log`
  - `<jobId>.stderr.log`
  - `<jobId>.stream-N.log` quando há vários fluxos
- A saída pura de `run_code` com saída real e sem chamadas de subferramentas é gravada em `<diretório-de-saída>/<sessionId>/jobs/run_code-<callId>.log`, contendo description, código e saída.
- Um aviso de log é inserido antes do primeiro bloco de texto do resultado da ferramenta:
  - Em execução: `[freehand-like live output: <path>]`
  - Completo: `[freehand-like full output: <path>]`
  - Log principal parcial, mas há sidecar: `[freehand-like full output: <sidecar>]` mais `[freehand-like main log (partial): <main>]`
  - Incompleto sem arquivo spill: `[freehand-like output log (incomplete; no spill file): <path>]`
- Arquivos de log são criados com permissões `0600`; arquivos ativos sendo escritos são ignorados na limpeza.

### Compactação por poda de contexto (CONTEXT PRUNING)

- **Intervalo e entrada**: da primeira mensagem não sistêmica até antes da cauda recente mantida; a mensagem de sistema inicial nunca é incluída, o intervalo não separa um par chamada/resultado e mantém pelo menos a mensagem mais recente. A entrada é a mensagem de sistema, as definições de ferramentas da solicitação e as mensagens originais do intervalo, seguidas da instrução de poda.
- **Formato da lista**: `#0` é `Session start [system]` (com `<text>` quando há texto; selecionável, mas não é gravado no histórico mantido); os demais itens são numerados consecutivamente a partir de `#1` na ordem do conteúdo e rotulados `Turn x Step y`, sem o texto da mensagem. Papéis usam `[system]`, `[user]`, `[assistant]`, `[tool]`; outras mensagens de sistema continuam a numeração e são rotuladas `[system]`, com turno/passo `Turn ? Step ?`, e quando mantidas são escritas como um segmento `<|System|>` dentro de `<session-history>`. Tipos usam `<text>`, `<image>`, `<file>`, `<unknown>` ou outro nome de tipo; texto vazio não emite `<text>`; um assistente vazio usa `<assistant>`; um item User com `source.kind` diferente de `user` acrescenta `<kind:<source.kind>>` no final (por exemplo `<kind:agent-instructions>`, `<kind:freehand-like-meter>`).
- **Separação dos itens**: um assistente com texto é um item `[assistant] <text>` separado; uma chamada de ferramenta e seu resultado formam um item `[tool]` separado; sem texto no assistente, o item de ferramenta é `<assistant> [tool]`. Itens de texto do assistente e de ferramenta são selecionados e mantidos ou excluídos separadamente.
- **Orientações do prompt**: os ids são apenas números de itens selecionáveis, com Turn/Step correspondendo à etapa da mensagem; a exclusão se limita a conteúdo obsoleto, repetido ou substituído; resultados de ferramentas ainda relevantes devem ser mantidos, e os longos podem ser comprimidos com `summary`.
- **Plano e substituição**: o modelo devolve apenas um plano JSON de retenção; `summary` só é permitido em itens Tool e itens User com `<kind:compact-checkpoint>`; as regras de plano e nova tentativa não mudam. O histórico mantido é remontado na ordem original e envolvido em `<session-history>` como uma mensagem de usuário substituindo o intervalo original. Exemplo:
  ```text
  Session start #0 [system] <text>
  Turn 1 Step 1 #1 [user] <image> <text>
  Turn 1 Step 1 #2 [user] <text> <kind:agent-instructions>
  Turn 1 Step 1 #3 [user] <text> <kind:freehand-like-meter>
  Turn 1 Step 1 #4 [assistant] <text>
  Turn 1 Step 1 #5 [tool]
  Turn 1 Step 2 #6 <assistant> [tool]
  ```

### Compactação e página de configuração

A página de configuração é registrada na área de configurações como **Modo Freehand-like**, ordem 60. Desativar a linha de UI da página apenas oculta a página; não afeta as configurações salvas nem o preset em si.

- **Compactação automática**: ativada por padrão. Quando desativada, não realiza compactação automática por pressão nem recuperação de estouro; `/compact` manual continua funcionando; quando uma requisição termina por truncamento `max-tokens` e há histórico compactável, ela é reenviada (limitado por `maxOverflowRetries`) sem compactação antes do reenvio. O interruptor principal tem efeito imediato ao alternar; não é enviado por «Salvar configurações» e não afeta as demais configurações de compactação.
- **Acesso a ferramentas MCP**: dois interruptores que têm efeito imediato ao alternar (ambos ativados por padrão, não enviados por «Salvar configurações»). Permitir servidores eager controla se as ferramentas de um servidor eager entram diretamente na lista de ferramentas; Permitir servidores on-demand controla se o carregador de um servidor on-demand pode ser usado — desativá-lo também recolhe o carregador e as ferramentas já carregadas.
- **Parâmetros padrão**: taxa de disparo 100%, margem de segurança `max(0, janela − 2×reserva de saída)`, retenção 0 e 1 tentativa cada para resultado grande demais, estouro da solicitação de compactação e plano de compactação; se o limite de saída do resumo não for definido explicitamente, usa primeiro a margem de segurança definida explicitamente no mesmo nível ou globalmente; só quando ela também não existir usa a reserva de saída do modelo da sessão atual (ou a saída máxima padrão do modelo de resumo, se houver um modelo separado configurado).
- **Reserva de saída O**: prioriza `maxTokens` do cabeçalho da requisição; caso contrário, o `defaultMaxTokens` do modelo; quando O falta ou é 0, o motor usa `floor(janela / 3)` e exige `0 < O < janela`.
- **Disparo e retenção**: taxa de disparo (%), margem de segurança (tokens), taxa de retenção literal (%) ou retenção fixa (tokens), limite de saída do resumo (tokens).
- **Resumo e tentativas**: modelo de resumo (provider/model escolhidos em par; se ficar vazio em um cartão por modelo, usa o modelo selecionado nesse cartão; sem cartão correspondente, usa a configuração global explícita e, se também estiver vazia, o modelo da sessão atual), novas tentativas por resultado grande demais, novas tentativas por estouro da solicitação de compactação e novas tentativas do plano de compactação.
- **Substituições por modelo**: um cartão de esquema de compactação por modelo; adicionar, editar, remover; se o modelo de resumo estiver vazio, usa diretamente o modelo selecionado no cartão, enquanto os demais campos vazios herdam primeiro os valores globais explícitos e, senão, os padrões do próprio modelo; se o limite de saída do resumo ficar vazio, usa primeiro a margem de segurança explícita do mesmo cartão de modelo ou global e depois recorre à reserva de saída do modelo.
- **Prévia do orçamento de contexto**: com base no modelo da sessão atual (ou no modelo padrão do catálogo), desenha o limite da janela, a saída máxima do modelo, a margem de segurança, a linha da taxa de disparo, o ponto de disparo real, a retenção literal e o limite do resumo.
  - Orçamento de mensagens = janela de contexto − saída máxima do modelo
  - Orçamento de pressão = orçamento de mensagens − margem de segurança
  - Ponto de disparo real = `min(floor(janela × taxa de disparo), orçamento de pressão)`
  - A retenção literal é tokens fixos ou `floor(ponto de disparo real × taxa de retenção)`
  - Exibe aviso quando a retenção literal não é menor que o ponto de disparo real.
- **Comportamento de salvamento**: apenas campos preenchidos explicitamente são gravados na configuração; campos vazios usam `unset` para limpar substituições e herdar padrões; antes de salvar, valida entradas e unicidade das substituições por modelo; um conflito de revisão de configuração rejeita o salvamento e solicita nova tentativa.
- **Redefinir padrões / Descartar alterações / Salvar configurações**: limpam todas as substituições, retornam ao último snapshot salvo e enviam alterações do formulário, respectivamente.
- **Limpar cache**: mostra quantidade de arquivos de log deste plugin, tamanho total, arquivos ativos e diretórios de log; atualiza estatísticas; após confirmação, exclui somente logs gerados por este plugin, ignora logs ativos e tenta remover diretórios `jobs/` e de sessão vazios; não toca em sessões, configurações, skills ou caches de outros plugins.

APIs de backend da página de configuração:

| Método | Caminho | Finalidade |
| --- | --- | --- |
| `GET` | `/freehand-like-settings/state` | Retorna catálogo de modelos, modelo padrão, estatísticas de logs, padrões de compactação calculados para o modelo padrão e erros |
| `GET` | `/freehand-like-settings/model-info?provider=&model=` | Consulta a janela de contexto e a saída máxima padrão de um modelo |
| `POST` | `/freehand-like-settings/clear-logs` | Limpa logs em solicitações de mesma origem e retorna estatísticas atualizadas |

## Configuração

Estas configurações ficam nas linhas de plugin correspondentes em `cordis.patch.yml`; parâmetros de compactação são gerenciados pela página de configuração.

| Caminho de configuração | Padrão | Efeito |
| --- | --- | --- |
| `prompt.basePrompt` | `null` | Com `null`, lê o prefixo de persona minimal oficial; string não vazia o substitui |
| `gate.allowLoadTools` | `true` | Interruptor mestre de MCP: desligado, nenhuma das duas categorias de ferramentas MCP é permitida; os dois interruptores da página de configuração só valem enquanto ele estiver ligado |
| `gate.loaderPattern` | `^mcp__[A-Za-z0-9_-]+__load_tools$` | Regex dos nomes de ferramentas de carregador MCP (reserva para detectar servidores on-demand quando a configuração não está disponível) |
| `skills.enabled` | `true` | Registra a ferramenta skill, injeção de catálogo e expansão por barra |
| `skills.slashInvocation` | `true` | Se expande `/skill-name` |
| `skills.maxDescriptionChars` | `500` | Máximo de caracteres de descrição no catálogo de skills (mínimo 3) |
| `meter.enabled` | `true` | Se injeta o medidor de tokens |
| `meter.includeContextWindow` | `true` | Se o medidor exibe `/ janela de contexto` |
| `meter.includeCacheWrite` | `false` | Se o medidor exibe `cache write` |
| `output-log.enabled` | `true` | Se grava logs completos de saída |
| `output-log.outputDir` | `$DSH_HOME/freehand-like/logs` | Raiz dos logs; caminhos relativos são resolvidos em relação à raiz do pacote |

Os campos de compactação da linha `freehand-like-settings` (`auto`, `thresholdRatio`, `headroomTokens`, `retainRatio`, `retainTokens`, `maxTokens`, `planRetries`, `summarizationProvider`, `summarizationModel`, `compactionRetries`, `maxOverflowRetries`, `modelPolicies`) são gravados pela página de configuração e não constam na tabela de padrões fixos acima; `auto` é `true` por padrão. A linha também contém os campos de acesso MCP (`mcpAllowEager`, `mcpAllowOnDemand`), gravados imediatamente pelos dois interruptores da página de configuração, ambos `true` por padrão.

## Compatibilidade e limitações

- Requer DSH `>=0.3.0-rc.2 <1.0.0-0`.
- Sem `dependencies` npm extras; os pacotes do host são declarados como `peerDependencies` opcionais e fornecidos pelo host DSH.
- Nenhum dos modos fornece ferramentas de leitura/gravação/edição de arquivos de texto; E/S de arquivos deve passar pelo shell.
- O modo nativo não expõe `skill`, `load_workspace_dependencies` nem `cordis_inspect`; os dois últimos são montados apenas no modo PTC.
- `load_workspace_dependencies` é montado apenas no perfil desktop quando a variável de ambiente de runtime principal do DSH `DSH_PRIMARY_RUNTIME` existe.
- As ferramentas MCP seguem os dois interruptores da página de configuração: servidores eager e on-demand podem ser alternados separadamente e ambos são permitidos por padrão; desligar on-demand recolhe também o carregador e as ferramentas já carregadas; quando a configuração não está disponível, usa-se a ferramenta de carregador para detectar on-demand.
- A compactação automática está ativada por padrão; desative-a na página de configuração quando não for necessária.
- A compactação por poda de contexto reescreve o histórico: fatos, restrições, resultados de ferramentas e raciocínios removidos pelo modelo deixam de ficar visíveis, e resultados de ferramentas também podem ser encurtados, resumidos ou reescritos, de modo que detalhes importantes podem se perder; restrições que precisam persistir devem ser escritas em arquivos do espaço de trabalho como `AGENTS.md`.
- A mensagem podada deve ser estritamente menor que o conteúdo substituído, caso contrário a compactação falha e a substituição não é gravada; a compactação automática também dá erro se o contexto continuar acima do ponto de disparo após esgotar as tentativas.
- Se a saída da poda for truncada em `maxTokens` (`MAX_TOKENS`) ou contiver imagem, a compactação falha e nenhum histórico parcial é gravado.
- Se o plano de poda continuar inválido após `planRetries` tentativas, a compactação falha e nenhuma substituição é gravada; o histórico original é mantido. Cada tentativa falha registra seu uso (tokens de entrada/saída/leitura e escrita de cache), e o erro final inclui um resumo de uso.
- A taxa de retenção literal `retainRatio` deve ser menor que 1, e a retenção fixa não pode atingir o ponto de disparo; se a margem de segurança e a reserva de saída esgotarem a janela (sem orçamento de pressão), a configuração de compactação desse modelo é rejeitada.
- O `/compact` manual exige um agent ocioso; é rejeitado se houver um turno aberto ou trabalho enfileirado pendente.
- Os logs de saída continuam consumindo disco; limpe-os manualmente na página de configuração; logs ativos não podem ser excluídos.
- Quando `prompt.basePrompt` é `null`, o plugin depende do preset minimal oficial; se o host não tiver `@deepseek-ai/dsh-web-app` ou `@deepseek-ai/dsh-sdk-preset` e `basePrompt` não estiver configurado explicitamente, o carregamento do plugin falha.
- O modo PTC depende da estrutura de entrada do `PtcToolRegistry` oficial; se a estrutura upstream mudar, o plugin falha na ativação em vez de degradar silenciosamente.
- Orientações de comportamento independentes das ferramentas do host vão para `<tool-contract>`.
- A prévia do orçamento usa o `defaultMaxTokens` do modelo; o motor reserva saída priorizando o `maxTokens` do cabeçalho da requisição, então os pontos de disparo diferem quando os dois não coincidem.
- A página de configuração envia pelo esquema Schemastery e o runtime do plugin revalida com regras mais estritas; se um patch manual gravar uma combinação inválida, `/state` não informa o `validationError` do runtime, a página pode mostrar salvo enquanto o motor mantém a configuração antiga.
- Quando a atualização do portão em `tools/change` falha, a restrição antiga é liberada primeiro e apenas um aviso é registrado; se o host ou um plugin personalizado causar a falha, esse agente pode ficar temporariamente sem a restrição da allowlist.
- Após recarregar o serviço `jobs`, o `disposed` na closure do output-log não é redefinido; os logs seguintes podem parar. Recarregue o plugin ou reinicie o host para recuperar.
- Os logs completos de saída gravam comandos e saída bruta e podem conter informações sensíveis; são protegidos apenas por permissões `0600` e devem ser limpos manualmente na página de configuração.

## Implementação técnica

### Linhas de plugin e registro de presets

- `cordis.patch.yml` insere duas linhas: `preset-freehand-like` (serviço de configurações, rotas HTTP, registro dos presets nativo/PTC) e `freehand-like-settings` (apenas carrega a política da linha de UI da página de configurações web).
- `FreehandLikePreset` em `lib/preset.js`, na inicialização:
  1. instala o observador de registro de shell e o observador de seções do prompt do sistema;
  2. monta o serviço de configurações;
  3. registra o preset nativo;
  4. via `derivePtcPlugins`, substitui o registro raiz nativo da tabela base de plugins por `ptc-registry` e acrescenta plugins exclusivos de PTC (`workspace-dependencies`, `tool-cordis`);
  5. registra o preset PTC;
  6. libera ambos os presets ao descarregar.
- Mesmo com a linha de configurações desativada, a linha de preset continua lendo configurações da entrada do Loader; portanto, as configurações continuam valendo.

### Controle do prompt

- `lib/prompt.js` localiza e analisa o YAML do preset minimal oficial via `createRequire` / `import.meta.resolve`, extraindo `persona.config.prefix`.
- Chama `systemPrompt.suppressRuntimeContext()` para desativar a seção de sistema runtime-context do host.
- Em `system-prompt/assemble` com prioridade prepend, filtra seções e mantém apenas `deployment:persona-prefix`, `behavior:progress-updates`, `tools:sdk`, `ui:deliverable-file-references` (somente PTC, frases com present removidas); mantém um único prefixo de persona e força o texto resolvido.

### Portão de ferramentas

- `lib/shell-registry.js` envolve `tools.register` e `systemPrompt.section`: registra os nomes reais de ferramentas shell (agrupados por escopo Cordis, unindo nomes de nível superior com a cadeia de escopos) e a propriedade e o texto das seções de orientação de comportamento `tool:*` / `mcp:<server>:tools`.
- `lib/mcp-modes.js` lê o modo eager/on-demand de cada servidor MCP (linha de configuração `toolLoading`, depois `mcpManager`) e os dois interruptores da página de configuração; o portão e os registros raiz nativo/PTC compartilham essa decisão.
- `lib/gate.js` deriva ferramentas base da árvore Loader do preset: ferramentas da configuração `tool-fs`, as três ferramentas de jobs, `skill` de skills, `load_workspace_dependencies` de `workspace-dependencies` e `cordis_inspect` de `tool-cordis`.
- Em cada `agent/created` e `tools/change`, calcula a allowlist para agentes no escopo atual do preset e chama `agent.ctx.tools.restrict({ allow })`; rollback estrito em falha na criação, novas tentativas não estritas (3) em mudanças de ferramentas; também assina `freehandLikeSettings` e recalcula em mudanças de configuração.
- O modo nativo exclui `skill`, `load_workspace_dependencies` e `cordis_inspect` via `NATIVE_BLOCKED_TOOLS`.

### Definições compactas de ferramentas e contrato de ferramentas

- `lib/ptc-sdk.js`: obtém o preâmbulo fixo do `renderToolsSdk` oficial, corta na cerca de declaração TypeScript; renderiza ele mesmo assinaturas de tipo JSON Schema → TypeScript compactas; também gera anotações de ferramenta/parâmetro e orientações de comportamento (entradas `- guidance:`). Se o host fornecer `projectBindingSchema`, essa exportação é usada com `confine`; caso contrário, usa-se `projectToolSchema` e, sob `confine`, campos de escalada e entradas `required` de mesmo nome são removidos recursivamente conforme os `ESCALATION_SCHEMA_FIELDS` do host (com `sandbox_permissions`, `justification` como retorno se não puder ser lido).
- `lib/ptc-registry.js`: estende o `PtcToolRegistry` oficial, substitui a entrada `run_code` visível ao modelo por descrição vazia e sem descrições de parâmetros; `renderSdk` retorna assinaturas compactas e armazena anotações do mesmo snapshot de bindings em um snapshot por agente; `bindings` / `declaredBindings` filtram pelos interruptores MCP, e o snapshot de contrato é reconstruído após `system-prompt/assemble` com as sections reais.
- `lib/native-registry.js`: estende o `NativeToolRegistry` oficial, aplica `description: ''` às definições visíveis ao modelo e remove recursivamente `description` do schema, e filtra `get` / `getAll` pelos interruptores MCP; os callbacks de execução permanecem inalterados da definição original, e durante `system-prompt/assemble` resolve a definição original pela cadeia `origin` ou correspondência de nome + validação da estrutura de parâmetros e gera um snapshot de contrato (incluindo orientações de comportamento, nome da section `tools:native`).
- `lib/tool-contract.js`: em `agent/pre-step` lê o snapshot da mesma etapa; se o digest diferir do contrato atualmente visível, anexa uma mensagem de usuário `<tool-contract>`; suporta avisos de substituição e retirada e republica após compactação/substituição usando `session.surface.replaceGeneration` (nome da section PTC `tools:sdk`, nativo `tools:native`).

### Skills

- `lib/skills.js` reutiliza o serviço `skills` do host e não carrega o `dsh-tool-skill` oficial, evitando catálogos de skills duplicados e lógica `/name` duplicada.
- `lib/skill-tool.js` registra a ferramenta `skill`: valida o nome da skill, verifica invocabilidade pelo modelo e disponibilidade, retornando `name`, `provider`, `resourceBase` e `content`.
- `lib/host-policy.js`: `canSwitchHosts` usa `execHostPolicy.canSwitchHosts(session)` quando existe; caso contrário, lê `toolExecHosts.allowHostSwitch`; se nenhum existir, retorna `true`; em exceção na chamada, registra um aviso e retorna `false`. `localHostAlias` obtém `toolExecHosts.localAlias`, depois `execHostPolicy.localAlias`, depois `execHosts.localAlias`. `skills.js` / `skill-tool.js` compartilham `usableSkill` e `locatedResourceBase`: quando há um host atual e a troca é proibida, as consultas levam `hostIsOnlyMachine: true`, e só são permitidas skills sem `resourceBase`, com `kind: 'url'` ou com host de diretório igual ao atual; locais de diretório omitem `host` quando a troca é proibida e, quando permitida, mantêm o host original ou o preenchem com o alias local.
- A injeção do catálogo e a expansão por barra acontecem em `agent/pre-step`; o digest do catálogo é baseado em SHA-256 e catálogos inalterados não são reinjetados; mensagens de invocação de skill são deduplicadas e movidas para o final pelo plugin de medidor.

### Medidor de tokens

- `lib/meter.js` anexa listeners apenas a agentes deste preset via escopo do preset.
- As métricas preferem `contextPressure` / `tokenUsage` de `sessionProjections`, caindo para `tokenMeter.measure()` em falha.
- Mensagens do medidor carregam `source.kind = 'freehand-like-meter'`; quando o host grava runtime-context após a etapa, um microtask anexa um medidor tardio para a próxima solicitação.
- No mesmo lote, o catálogo oficial de skills do host (`skill-catalog`), invocações de skill duplicadas e texto `agent-instructions` idêntico são removidos; o catálogo próprio deste plugin (`freehand-like-skill-catalog`) não é limpo aqui e é mantido pelo plugin skills por digest.

### Logs de saída

- `lib/output-log.js` assina o fluxo de eventos de jobs do escopo atual do preset.
- Associa toolCallId a jobId via `tool/call`, `tool/ptc-dispatch-start` e `job/registered` de `session/event`.
- Usa `jobs.readAt(jobId, cursor, owner)` para ler a saída incrementalmente e gravar logs; em `lossy`, grava um marcador e copia arquivos sidecar spill.
- Em `tools/post-execute`, insere o aviso de log antes do primeiro bloco de texto do resultado da ferramenta conforme o status do job, os sidecars e o caso de `run_code` puro.
- Os mapas de associação em memória `logRecords`, `jobPaths` e `pendingCallIds` mantêm no máximo as 4096 entradas mais recentes cada.
- `lib/log-cleanup.js` reconhece apenas nomes de arquivo da allowlist `^[A-Za-z0-9_][A-Za-z0-9._-]*\.log$`, percorre apenas `<root>/<session>/jobs`, ignora arquivos ativos e depois exclui e recupera diretórios vazios. O serviço de configurações varre e limpa de forma assíncrona via `scanOwnedLogsAsync` / `clearOwnedLogsAsync`.

### Compactação, configuração e internacionalização

- lib/compaction.js define FreehandLikeCompactionEngine, que estende a classe de serviço pública oficial CompactionEngine; lib/compaction-runtime.js registra os listeners automáticos (agent/pre-step, agent/status, session/event, agent/request-error, agent/request-finish) sem ler nem gravar o this.config privado do host; política de pressão, entrada de poda, instrução de poda, enquadramento de substituição e transação manual são assumidos pelo plugin. O interruptor de compactação automática é controlado por `freehandLikeSettings.getEngineConfig().auto`; `compactNow` não é restrito pelo interruptor automático.
- O caminho automático é composto por cinco pontos de escuta: `agent/pre-step` trata a troca de modelo e a compactação normal por `pressure` quando auto está ativado — na troca, executa compactação por pressão com o cabeçalho da requisição de destino e, em caso de falha, lança `MODEL_SWITCH_COMPACTION_FAILED` mantendo o modelo original; sem troca, dispara a compactação por pressão normal; `agent/status` (idle) e `session/event` (`assistant/message`) limpam `overflowRetries`; `agent/request-error` trata a recuperação de `CONTEXT_WINDOW_EXCEEDED` quando auto está ativado; `agent/request-finish` trata tanto a recuperação de `CONTEXT_WINDOW_EXCEEDED` quanto o reenvio por truncamento `max-tokens`, o ramo de truncamento não verifica o interruptor auto e chama `compactIfNeeded` antes de reenviar (com auto desativado retorna `null` diretamente). Se o host fornecer `toolResultPruner`, os resultados antigos de ferramentas são podados e medidos novamente antes do disparo: o caminho de pressão só seleciona um intervalo se o ponto de disparo ainda for atingido, enquanto a recuperação de estouro de contexto seleciona diretamente um intervalo compactável. O `/compact` manual seleciona todo o intervalo compactável (retenção 0) e roda em uma transação de manutenção.
- `lib/compaction-config.js` calcula disparo, margem de segurança, limite de resumo e retenção padrão por janela/reserva de saída do modelo de destino e mescla substituições globais/por modelo; a retenção é derivada do ponto de disparo (`floor(ponto de disparo × retainRatio)`) e deve ser menor que o ponto de disparo. Quando um cartão por modelo corresponde, um modelo de resumo vazio usa o modelo do cartão; somente quando nenhum cartão corresponde é que se recorre ao modelo de resumo global explícito.
- `lib/compaction.js` monta o índice de itens selecionáveis dentro de `summarize()`, valida o plano com até `planRetries` novas tentativas dentro da mesma compactação e deixa o plugin montar o histórico a partir das mensagens originais; `lib/compaction-plan.js` monta o índice, analisa/valida planos e monta o histórico; `lib/compaction-prompt.js` fornece a instrução de poda por plano (com ids de item/Turn-Step, retenção de resultados de ferramentas e orientação de compressão com `summary`) e o envoltório `<session-history>`; `lib/compaction-messages.js` reconstrói a entrada de poda e resolve o destino do resumo; `lib/compaction-transaction.js` cuida de seleção, bloqueio, commit/rollback da transação e flush; a mensagem de substituição é uma mensagem de usuário com `compactCheckpointSource`, e o resultado é verificado como estritamente menor. A solicitação de compactação herda o `reasoningEffort` do cabeçalho da última requisição quando presente, mantendo o prefixo de cache alinhado às requisições normais.
- `lib/settings.js` faz validação estrita de campos, validação em par do modelo de resumo e validação de unicidade das substituições por modelo, retornando `overrides` e `engineConfig`; `auto` é `true` por padrão quando não informado. O plugin resolve os parâmetros de compactação a partir da capacidade do modelo e das configurações explícitas.
- `lib/settings-service.js` fornece o serviço `freehandLikeSettings`, retenção de erros de validação, cache de consultas de catálogo/janela de modelos (5 minutos em sucesso, 15 segundos em erro), consulta de interruptores MCP (`getMcpPolicy`), registro de diretórios de log e logs ativos, e recarga a quente via `loader/volatile-update`.
- `lib/settings-route.js` monta rotas sob o prefixo `/freehand-like-settings`; o POST clear-logs verifica mesma origem via `Sec-Fetch-Site` e `Origin`/`Host`.
- `client.js` carrega como módulo `window.__ModuleLoader__` e registra `settings.section`; lê/envia configuração via `ctx.configForms`; renderiza barras de orçamento, cartões de substituição por modelo, avisos de validação e o diálogo de confirmação de limpeza com React (sem React, a página de configuração não é registrada).
- `locale/*.json`, `locale/preset/*.json`, `locale/settings/*.json` e textos embutidos em `client.js` cobrem 8 idiomas: `zh`, `en`, `ja`, `de`, `fr`, `es`, `pt`, `ru`.

### Estrutura de arquivos

| Caminho | Finalidade |
| --- | --- |
| `cordis.patch.yml` | Linhas de plugin, tabelas de plugins de preset, plugins exclusivos de PTC, configuração base |
| `lib/index.js` | Entrada da linha UI `freehand-like-settings` e desativação automática do formulário |
| `lib/preset.js` | Registro de presets nativo/PTC e leitura de configurações |
| `lib/preset-agents.js` | Pertencimento ao scope do preset e auxiliar de agentes vivos |
| `lib/prompt.js` | Resolução da persona minimal oficial e filtragem do prompt do sistema |
| `lib/gate.js` | Allowlist de ferramentas e atualização de `tools.restrict` |
| `lib/mcp-modes.js` | Modos de carregamento MCP e verificação dos interruptores |
| `lib/shell-registry.js` | Observa nomes de ferramentas shell e propriedade de seções de orientação de comportamento |
| `lib/native-registry.js` | Registro compacto nativo de ferramentas e snapshots de contrato |
| `lib/ptc-registry.js` / `lib/ptc-sdk.js` | Registro compacto PTC, assinaturas SDK e renderização de contrato (com orientações de comportamento) |
| `lib/tool-contract.js` | Injeção de contexto `<tool-contract>` e avisos de substituição (PTC `tools:sdk` / nativo `tools:native`) |
| `lib/skills.js` / `lib/skill-tool.js` | Catálogo de skills, invocação por barra e ferramenta `skill` |
| `lib/host-policy.js` | Política de host de execução e adaptação de locais de skills |
| `lib/meter.js` | Injeção do medidor de tokens e tratamento tardio de runtime-context |
| `lib/output-log.js` | Logs completos de saída de ferramentas e avisos de resultado |
| `lib/log-cleanup.js` | Varredura de logs, omissão de arquivos ativos e limpeza |
| `lib/compaction.js` | Motor de compactação por poda de contexto, interruptor automático e chamada de poda |
| `lib/compaction-runtime.js` | Listeners de compactação automática e orçamento de novas tentativas |
| `lib/compaction-config.js` | Resolve parâmetros de compactação a partir da janela/reserva de saída do modelo |
| `lib/compaction-messages.js` | Reconstrução da entrada de poda e resolução do destino do resumo |
| `lib/compaction-prompt.js` | Instrução de poda por plano e envoltório `<session-history>` |
| `lib/compaction-plan.js` | Índice de itens selecionáveis, validação do plano e montagem do histórico |
| `lib/compaction-transaction.js` | Seleção, bloqueio, commit/rollback da transação e flush |
| `lib/settings-schema.js` | Esquema Schemastery do formulário de configuração |
| `lib/settings.js` / `lib/settings-service.js` / `lib/settings-route.js` | Validação de configurações, serviço e rotas HTTP |
| `client.js` | Página de configurações web |
| `locale/` | Metadados e textos da página de configurações em 8 idiomas |

A árvore de código-fonte contém `client-src/01-runtime.js` até `07-app.js` e `scripts/build-client.mjs`, que gera `client.js`; o pacote publicado contém apenas `client.js`.

## License

MIT
