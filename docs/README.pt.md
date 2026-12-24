# dsh-preset-freehand-like

[简体中文](../README.md) | [English](README.en.md) | [日本語](README.ja.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Français](README.fr.md) | **Português** | [Русский](README.ru.md)

Suíte de presets de Agent “Freehand-like” para o DSH, com dois modos:

| Modo | id | Forma de chamada |
| --- | --- | --- |
| Modo Freehand-like | `freehand-like` | Chamada nativa direta de ferramentas |
| Modo Freehand-like PTC | `freehand-like-ptc` | O modelo chama diretamente apenas `run_code` e, dentro dos programas, invoca ferramentas por `tools.*` |

Os dois modos compartilham o mesmo Shell, jobs em segundo plano, `read_image`, carregador MCP sob demanda, skills, controle de prompt, medidor de tokens, logs completos de saída e configurações de compactação.

## Funcionalidades

- **Modo nativo `freehand-like`**: ferramentas nativas de shell (como `bash` / `pwsh`, identificadas pelo nome real registrado), jobs em segundo plano, `job_output` / `job_list` / `job_kill`, `read_image`, skills do sistema de arquivos, instruções do agente e contexto de tempo. O campo `description` das definições de ferramenta é removido para `<tool-contract>` (declarações envolvidas por um host recuperam a definição original pela cadeia `origin` ou por uma verificação de mesmo nome + estrutura de parâmetros e preenchem as descrições; se não encontrar, avisa uma vez); `default` / `examples` permanecem no schema nativo de parâmetros e não são duplicados no contrato.
- **Modo PTC `freehand-like-ptc`**: substitui o registro raiz pelo registro PTC compacto do plugin. A única entrada que o modelo vê diretamente é `run_code`; os programas chamam as mesmas ferramentas pelas declarações `tools.*` geradas. A seção `tools:sdk` do prompt do sistema mantém apenas a estrutura de chamada (assinaturas/tipos), enquanto as anotações de ferramentas e parâmetros passam para a mensagem de contexto `<tool-contract>`.
- **Prompt controlado**: por padrão lê o prefixo de persona do preset minimal oficial, ou pode ser sobrescrito com `prompt.basePrompt`. O contexto de execução do host é desativado, restando apenas a seção de persona, as seções de orientação de ferramentas MCP e a estrutura compacta de chamada `tools:sdk` gerada por este plugin. As anotações de ferramentas/parâmetros são renderizadas a partir do mesmo snapshot de bindings em uma mensagem de contexto persistente `<tool-contract>`: quando mudam, seguem a redação de substituição do prompt do sistema; após serem ocultadas pela compactação, são reconstruídas a partir do snapshot atual.
- **Portão de ferramentas**: as raízes nativa e PTC usam a mesma lista de permissões (ferramentas básicas, ferramentas de shell registradas no escopo do preset atual e carregador MCP sob demanda). No PTC, o portão restringe os bindings `tools.*` dentro dos programas.
- **Skills**: injeta automaticamente o catálogo de skills disponíveis e só o atualiza quando muda; a dica do catálogo indica a chamada real conforme o modo (nativo `skill({ name: "<name>" })`; PTC `await tools.skill({ name: "<name>" })` dentro de `run_code`); suporta expansão com barra `/skill-name` e fornece uma ferramenta de carregamento `skill({ name })` (seguindo a definição e a semântica de chamada da ferramenta oficial `dsh-tool-skill`; seu catálogo de skills e o tratamento de `/name` não são carregados, e o catálogo continua sendo mantido por este plugin).
- **Medidor de tokens**: adiciona uma linha `[dsh-meter]` após mensagens do usuário, contexto de tempo ou contexto de execução. Apenas uma linha é injetada por lote, e catálogos de skills, invocações de skills e instruções de agente duplicados são removidos.
- **Logs completos de saída**: jobs de shell são gravados em `$DSH_HOME/freehand-like/logs/<session>/jobs/<job>.log`, arquivos spill são copiados e o caminho é informado no resultado. Subchamadas PTC são associadas por `subCallId`; apenas um `run_code` independente com saída grava também `run_code-*.log`.
- **Configurações de compactação**: a página de configurações permite ajustar a ativação da compactação automática, a proporção de disparo, a margem de segurança, a política de retenção, o modelo de resumo e as sobrescritas por modelo. Os dois modos compartilham a mesma configuração.
- **Página de configurações e limpeza**: a página web de configurações visualiza o orçamento de contexto; a API de limpeza trata apenas arquivos `<session>/jobs/*.log` nos diretórios de saída registrados pelo plugin e ignora arquivos que ainda estão sendo escritos.

## Requisitos

- DSH `>=0.3.0-rc.2 <1.0.0-0`
- Node 22 (desenvolvimento/empacotamento)
- O plugin não instala pacotes do host; `@deepseek-ai/*` é fornecido pelo DSH, e apenas o peer opcional `@deepseek-ai/dsh` é declarado.

## Instalação

Após publicar no npm ou em um registro privado:

```bash
dsh plugin --profile web add dsh-preset-freehand-like
```

Empacotamento local a partir do código-fonte:

```bash
pnpm pack
# Depois, instale o tgz gerado com: dsh plugin --profile web add <arquivo>
```

## Configuração

`cordis.patch.yml` insere duas linhas de componente:

- `freehand-like-settings`: fornece apenas a interface web de configurações
- `preset-freehand-like`: fornece o serviço de configurações e a API HTTP, e registra os dois presets de Agent

O `config.plugins` de `preset-freehand-like` é a lista de plugins do modo nativo. `lib/preset.js` registra `freehand-like` e depois reutiliza a mesma lista, substituindo apenas `tool-registry-native` pelo registro PTC do próprio plugin (`lib/ptc-registry.js`) para registrar `freehand-like-ptc`. Desativar `freehand-like-settings` apenas oculta a página de configurações; os dois modos continuam lendo sua configuração.

O preset `freehand-like` declara `tool-bash` / `tool-pwsh` conforme a plataforma: o Windows ativa `tool-pwsh` por padrão e as demais plataformas ativam `tool-bash` por padrão. O DSH o combina com as ferramentas de shell ativadas no nível superior; `shell-registry` registra os nomes reais das ferramentas, e o portão e o log de saída usam esses nomes reais.

```yaml
# Prompt
freehand-like-prompt:
  basePrompt: null          # null significa ler o prefixo de persona do preset minimal oficial

# Portão de ferramentas
freehand-like-gate:
  allowLoadTools: true
  loaderPattern: '^mcp__[A-Za-z0-9_-]+__load_tools$'

# Medidor de tokens
freehand-like-meter:
  enabled: true
  includeContextWindow: true
  includeCacheWrite: false

# Catálogo de skills e invocação com barra
freehand-like-skills:
  enabled: true
  maxDescriptionChars: 500
  slashInvocation: true

# Logs completos de saída
freehand-like-output-log:
  enabled: true
  # Se outputDir for omitido, usa-se $DSH_HOME/freehand-like/logs
  # Caminhos relativos são resolvidos em relação à raiz do pacote
```

Os parâmetros de compactação são configurados na página de configurações e, por fim, validados e completados com valores padrão pelo `BasicCompactionEngine` oficial:

| Campo | Descrição |
| --- | --- |
| `auto` | Ativa ou não a compactação automática; `/compact` manual não é afetado |
| `thresholdRatio` | Proporção de disparo da janela de contexto, `(0, 1]` |
| `headroomTokens` | Margem de segurança, inteiro não negativo |
| `retainRatio` / `retainTokens` | Política de retenção do texto original; escolha uma |
| `maxTokens` | Limite de saída do resumo, inteiro positivo |
| `summarizationProvider` / `summarizationModel` | Modelo de resumo; informe em par |
| `compactionRetries` | Repetições quando o alvo não é atingido |
| `maxOverflowRetries` | Recuperações após um estouro real |
| `modelPolicies` | Sobrescreve os campos acima por `provider + model` |

## API HTTP

A página de configurações usa os seguintes endpoints de mesma origem:

| Método | Caminho | Descrição |
| --- | --- | --- |
| `GET` | `/freehand-like-settings/state` | Catálogo de modelos, modelo padrão, estatísticas de logs e valores padrão oficiais de compactação |
| `GET` | `/freehand-like-settings/model-info?provider=&model=` | Janela de contexto e saída máxima padrão de um modelo |
| `POST` | `/freehand-like-settings/clear-logs` | Limpa os logs gerados por este plugin; requisições entre sites retornam 403 |

## Estrutura de arquivos

| Arquivo | Responsabilidade |
| --- | --- |
| `cordis.patch.yml` | Insere linhas da página de configurações, configuração base do preset e ordem dos plugins |
| `lib/index.js` | Linha host da interface de configurações e política automática de formulários |
| `lib/preset.js` | Registra `freehand-like` / `freehand-like-ptc`, fornece o serviço de configurações e a API HTTP |
| `lib/settings-service.js` | Leitura/validação de configurações, atualização a quente, consulta de modelos e montagem de rotas |
| `lib/prompt.js` | Prefixo de persona, filtragem do prompt do sistema e retenção da seção PTC |
| `lib/ptc-sdk.js` | Separa os bindings reais na estrutura de chamada `tools:sdk` e no texto de anotações `<tool-contract>` |
| `lib/ptc-registry.js` | Registro PTC raiz compacto; armazena em cache o snapshot de bindings da mesma etapa e monta a injeção do contrato de ferramentas |
| `lib/native-registry.js` | Registro nativo raiz compacto; remove descrições, preserva `default` / `examples`; ao capturar snapshots, recupera a definição original pela cadeia `origin` ou por uma verificação de mesmo nome + estrutura e preenche as descrições (avisa uma vez se não encontrar), para `<tool-contract>` |
| `lib/tool-contract.js` | Injeção de contexto `<tool-contract>`, avisos de substituição por seção (`tools:sdk` / `tools:native`) e reconstrução após compactação |
| `lib/gate.js` | Lista de permissões de ferramentas nativa/PTC e portão `tools.restrict` |
| `lib/shell-registry.js` | Registra os nomes reais das ferramentas de shell por escopo; compartilhado pelo portão e pelo log de saída |
| `lib/compaction.js` | Estende o motor de compactação oficial e conecta as configurações em tempo real |
| `lib/official-compaction.js` | Resolve a configuração padrão de compactação usando o motor oficial |
| `lib/preset-agents.js` | Determina se um agente pertence ao escopo do preset atual |
| `lib/meter.js` | Injeção do medidor de tokens e limpeza de contextos duplicados |
| `lib/skills.js` | Injeção do catálogo de skills (a dica indica a chamada conforme o modo), expansão de `/skill-name` e ligação da ferramenta `skill` |
| `lib/skill-tool.js` | Ferramenta `skill({ name })` registrada no plugin segundo a definição e semântica oficiais de `dsh-tool-skill`; reutiliza o catálogo de skills do plugin e `ctx.skills` |
| `lib/output-log.js` | Logs completos de saída para chamadas de shell e subchamadas PTC |
| `lib/log-cleanup.js` | Varredura, limpeza e proteção de arquivos de log ativos |
| `lib/settings-schema.js` | Schema Schemastery do formulário de configurações |
| `lib/settings.js` | Leitura, validação e resolução das configurações |
| `lib/settings-route.js` | Rotas HTTP da página de configurações |
| `locale/`, `locale/preset/` | Apresentações multilíngues de componentes para as linhas raiz e de preset |
| `client.js` | Interface web de configurações, visualização do orçamento e diálogo de confirmação da limpeza |

## Limites de segurança

- O portão de ferramentas só permite ferramentas básicas da árvore do preset (incluindo `skill` quando o componente de skills deste plugin está ativo), ferramentas de shell realmente registradas no escopo do preset atual e carregadores MCP que correspondam a `loaderPattern`. Não mapeia nomes de ferramentas por nome de pacote. No PTC, restringe os bindings `tools.*`; `run_code` é a própria entrada.
- Outras ferramentas montadas diretamente por plugins do host no escopo do próprio agente (por exemplo `cua_run_code` quando `dsh-cua` está ativo) ficam fora deste portão.
- A limpeza de logs processa apenas arquivos chamados `<session>/jobs/*.log` nos diretórios de saída registrados por este plugin; não apaga sessões, configurações, skills ou outros diretórios.
- Logs ativos são registrados via `registerActiveLog` e ignorados durante a limpeza.
- `/freehand-like-settings/clear-logs` rejeita requisições entre sites.

## Verificação de desenvolvimento

```bash
find . -path ./node_modules -prune -o -path ./logs -prune -o \
  \( -name '*.js' -o -name '*.mjs' \) -print0 | xargs -0 -n1 node --check
```

## License

MIT

