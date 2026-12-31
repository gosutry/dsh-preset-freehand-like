# dsh-preset-freehand-like

[简体中文](../README.md) | [English](README.en.md) | [日本語](README.ja.md) | [Deutsch](README.de.md) | **Español** | [Français](README.fr.md) | [Português](README.pt.md) | [Русский](README.ru.md)

Plugin de preset de agente mínimo para DeepSeek Harness (DSH). Al activarlo, las sesiones nuevas añaden dos opciones al selector de presets de agente:

- **Modo Freehand-like** (`freehand-like`): usa directamente el shell de la plataforma, los trabajos en segundo plano y `read_image`.
- **Modo Freehand-like PTC** (`freehand-like-ptc`): expone solo `run_code` y llama a las mismas capacidades dentro de programas.

Ambos presets incluyen un prompt de sistema controlado, catálogo de skills, medidor de tokens, registros completos de salida de herramientas, compactación por poda de contexto (CONTEXT PRUNING), una página de configuración de compactación y limpieza de registros.

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

> Fuente de inspiración: <https://github.com/microsoft/FreeHand>

Requiere DSH: `>=0.3.0-rc.2 <1.0.0-0`.

## Instalación y activación

Instala este directorio/repositorio desde la página de plugins de DSH o añádelo a un perfil mediante CLI:

```bash
dsh plugin --profile <profile> add <directorio-del-plugin-o-repositorio>
```

También puedes instalarlo directamente desde npm por su nombre de paquete (sin indicar una versión se instala la última):

```bash
dsh plugin --profile <profile> add dsh-preset-freehand-like
```

`<profile>` es, por ejemplo, `desktop` o `web`. Tras instalar y activar, reinicia o actualiza DSH y, en una sesión nueva, selecciona **Modo Freehand-like** o **Modo Freehand-like PTC** como preset de agente. El plugin no modifica otros presets.

## Comportamiento real

### Presets y herramientas disponibles

| Capacidad | Modo Freehand-like | Modo Freehand-like PTC |
| --- | --- | --- |
| Herramientas directas | Shell de la plataforma (Windows: `pwsh`, otros: `bash`), `read_image`, `job_output`, `job_list`, `job_kill`, cargadores MCP que coincidan | Solo `run_code` |
| Shell | Llamada directa | Llamar a `tools.pwsh` o `tools.bash` dentro del programa |
| Lectura de imágenes | `read_image` | `tools.read_image` |
| Trabajos en segundo plano | `job_output` / `job_list` / `job_kill` | `tools.job_output` / `tools.job_list` / `tools.job_kill` |
| Carga de skills | Sin herramienta `skill`; el catálogo indica la ubicación de la skill y los archivos de texto se leen con shell | `tools.skill({ name })` |
| Dependencias de ejecución | No se ofrece | `tools.load_workspace_dependencies` (solo se monta en perfil de escritorio y si existe `DSH_PRIMARY_RUNTIME`) |
| Inspección de API de ejecución | No se ofrece | `tools.cordis_inspect` (solo lectura) |
| MCP | Se permite según los dos interruptores de la página de ajustes: los servidores eager y los servidores on-demand se activan por separado y por defecto ambos están permitidos; al desactivar on-demand también se retiran las herramientas ya cargadas | El mismo cargador y las herramientas cargadas pueden llamarse dentro de programas |
| Lectura/escritura/edición de archivos | Sin `read` / `write` / `edit` / `apply_patch`; las operaciones de texto pasan por shell | Igual |

Notas:

- Ambos modos activan solo `readImage` en `tool-fs`, por lo que las imágenes se pueden leer, pero los archivos de texto deben leerse y escribirse a través del shell.
- Las herramientas shell registradas en el perfil de nivel superior y en el ámbito actual del preset se reconocen por su nombre real de registro y se fusionan en la lista blanca.
- En modo PTC, el modelo solo ve `run_code`; las demás capacidades aparecen solo como enlaces `tools.*` dentro de programas.

### Prompt de sistema

- Por defecto, lee el prefijo de persona del preset minimal oficial de DSH (`@deepseek-ai/dsh-web-app/presets/minimal.patch.yml` o `@deepseek-ai/dsh-sdk-preset/presets/minimal.patch.yml`).
- Se puede sobrescribir con texto fijo mediante `prompt.basePrompt`.
- Desactiva la inyección predeterminada de la sección de sistema runtime-context del host.
- Al ensamblar el prompt de sistema, solo conserva: prefijo de persona (una vez), `behavior:progress-updates` (cuando el host proporciona ese plugin), `tools:sdk` (firmas de herramientas PTC), `ui:deliverable-file-references` (solo PTC, se quitan las frases que mencionan present). Las secciones adicionales de prompt de sistema van a `<tool-contract>`.

### Contrato de herramientas `<tool-contract>`

- Modo nativo: en las definiciones de herramientas visibles para el modelo se elimina `description`, el resto del schema se conserva; las descripciones de herramientas y parámetros y las indicaciones de comportamiento las proporciona `<tool-contract>`.
- Modo PTC: `tools:sdk` conserva solo el preámbulo fijo oficial y las firmas de tipo compactas de `declare const tools`; la `description` de `run_code` y las descripciones de sus parámetros están vacías; las descripciones de herramientas y parámetros, los valores predeterminados, los ejemplos y las indicaciones de comportamiento van en `<tool-contract>`.
- En modo PTC restringido (`confine`), los bindings internos `tools.*` no exponen parámetros de escalada de sandbox por llamada (`sandbox_permissions`, `justification`, etc.); los campos de escalada y las entradas `required` con el mismo nombre se eliminan del schema de binding.
- Cuando cambia el conjunto de herramientas, el mensaje de contrato se republica con un aviso de reemplazo; cuando se eliminan herramientas, se publica un aviso de retirada; si la compactación oculta el mensaje de contrato antiguo, se reconstruye con el snapshot actual de herramientas en el siguiente paso.
- El contenido del contrato se deduplica mediante un digest SHA-256; si no cambia, no se vuelve a inyectar.

### Medidor de tokens

Una vez por turno, cuando lo activa un mensaje de usuario, un contexto temporal o un contexto de ejecución, se inyecta un `<system-reminder>`, por ejemplo:

```text
<system-reminder>
[dsh-meter] turn 1 step 1 | context ~12,345 / 128,000 tokens | in 900 (cached 500) out 120
</system-reminder>
```

- Muestra turn/step, tokens estimados de contexto, ventana de contexto (opcional), tokens de entrada (incluidas lecturas de caché; escrituras de caché opcionales) y tokens de salida.
- Solo se inyecta un medidor por lote; se eliminan invocaciones de skill duplicadas e instrucciones `AGENTS.md` idénticas.
- Los mensajes de expansión de invocaciones de skill se mueven después del medidor.
- No incluye campos de coste ni tiempo transcurrido.
- La presión de contexto procede de `sessionProjections`; si no está disponible, recurre a `tokenMeter.measure()`.

### Catálogo de skills y `/skill-name`

- Cada agente gestionado obtiene las skills disponibles en el pre-step; solo cuando cambia la lista se inyecta o actualiza un catálogo `<system-reminder>`, con entradas con formato `- nombre: descripción (ubicación)` y descripción truncada a 500 caracteres por defecto.
- El modo nativo solo conserva skills en directorios del sistema de archivos (excluye las que están dentro de archivos `.asar`); el modo PTC conserva todas las skills invocables por el modelo.
- `/skill-name` en mensajes de usuario (letras minúsculas, dígitos, guiones) se expande a las instrucciones completas de la skill; la skill debe ser invocable por el usuario y el mismo nombre y forma solo se expanden una vez.
- En modo PTC, `tools.skill({ name })` carga el texto completo de la skill bajo demanda; el modo nativo no expone la herramienta `skill` y el catálogo indica la ruta de `SKILL.md`, que el modelo lee con el shell.
- Cuando el host prohíbe cambiar de host de ejecución y se conoce el host actual, el catálogo de skills solo conserva skills sin ubicación, con URL o ubicadas en el host actual; las ubicaciones de skill no llevan `host` entre máquinas. Si se permite cambiar, un `host` ausente se completa con el alias local.

### Registros completos de salida

Directorio predeterminado: `$DSH_HOME/freehand-like/logs` (o `~/.dsh/freehand-like/logs` si `DSH_HOME` no está definido).

- Registro de trabajo en segundo plano: `<directorio-de-salida>/<sessionId>/jobs/<jobId>.log`
  - La cabecera registra `job_id`, `session_id`, `kind`, `started_at`, `tool_call_id` y el comando.
  - El cuerpo escribe continuamente la salida completa según el cursor.
  - El pie registra `status`, `finished_at`, `exit_code`, `detail`, `cause` y las rutas de los sidecars spill.
- Cuando el búfer circular en memoria pierde datos, copia automáticamente los archivos spill del host a sidecars en el mismo directorio:
  - `<jobId>.stdout.log`
  - `<jobId>.stderr.log`
  - `<jobId>.stream-N.log` cuando hay varios flujos
- La salida pura de `run_code` con salida real y sin llamadas a subherramientas se escribe en `<directorio-de-salida>/<sessionId>/jobs/run_code-<callId>.log`, con description, código y salida.
- Antes del primer bloque de texto del resultado de la herramienta se inserta un aviso de registro:
  - En ejecución: `[freehand-like live output: <path>]`
  - Completo: `[freehand-like full output: <path>]`
  - Registro principal parcial pero hay sidecar: `[freehand-like full output: <sidecar>]` más `[freehand-like main log (partial): <main>]`
  - Incompleto y sin archivo spill: `[freehand-like output log (incomplete; no spill file): <path>]`
- Los archivos de registro se crean con permisos `0600`; los archivos activos en escritura se omiten durante la limpieza.

### Compactación por poda de contexto (CONTEXT PRUNING)

- **Rango y entrada**: desde el primer mensaje que no es de sistema hasta antes de la cola reciente conservada; el mensaje de sistema inicial nunca se incluye, el rango no parte una pareja llamada/resultado y conserva al menos el mensaje más reciente. La entrada es el mensaje de sistema, las definiciones de herramientas de la petición y los mensajes originales del rango, seguidos de la instrucción de poda.
- **Formato de lista**: `#0` es `Session start [system]` (con `<text>` si tiene texto; seleccionable pero no se escribe en el historial conservado); el resto se numera de forma consecutiva desde `#1` en orden de contenido y se etiqueta `Turn x Step y`, sin texto del mensaje. Los roles usan `[system]`, `[user]`, `[assistant]`, `[tool]`; los demás mensajes de sistema continúan la numeración y se etiquetan `[system]`, con turno/paso `Turn ? Step ?`, y si se conservan se escriben como un segmento `<|System|>` dentro de `<session-history>`. Los tipos usan `<text>`, `<image>`, `<file>`, `<unknown>` u otro nombre de tipo; el texto vacío no emite `<text>`; un asistente vacío usa `<assistant>`; un elemento User con un `source.kind` distinto de `user` añade `<kind:<source.kind>>` al final (por ejemplo `<kind:agent-instructions>`, `<kind:freehand-like-meter>`).
- **Separación de elementos**: un asistente con texto es un elemento `[assistant] <text>` aparte; una llamada a herramienta y su resultado forman un elemento `[tool]` aparte; si el asistente no tiene texto, el elemento de herramienta es `<assistant> [tool]`. El texto del asistente y los elementos de herramienta se seleccionan y conservan o eliminan por separado.
- **Indicaciones del prompt**: los ids son solo números de elementos seleccionables, con Turn/Step correspondiendo al paso del mensaje; se elimina solo contenido obsoleto, repetido o sustituido; los resultados de herramientas aún relevantes deben conservarse, y los largos pueden comprimirse con `summary`.
- **Plan y reemplazo**: el modelo solo devuelve un plan JSON de retención; `summary` solo se permite en elementos Tool y elementos User etiquetados `<kind:compact-checkpoint>`; las reglas de plan y reintento no cambian. Se vuelve a montar el historial conservado en orden original y se envuelve en `<session-history>` como un mensaje de usuario que reemplaza el rango original. Ejemplo:
  ```text
  Session start #0 [system] <text>
  Turn 1 Step 1 #1 [user] <image> <text>
  Turn 1 Step 1 #2 [user] <text> <kind:agent-instructions>
  Turn 1 Step 1 #3 [user] <text> <kind:freehand-like-meter>
  Turn 1 Step 1 #4 [assistant] <text>
  Turn 1 Step 1 #5 [tool]
  Turn 1 Step 2 #6 <assistant> [tool]
  ```

### Compactación y página de configuración

La página de configuración se registra en el área de configuración como **Modo Freehand-like**, orden 60. Desactivar la fila de UI de la página solo oculta la página; no afecta a la configuración guardada ni al preset.

- **Compactación automática**: activada por defecto. Cuando está desactivada, no se realiza compactación automática por presión ni recuperación por desbordamiento; `/compact` manual siempre funciona; cuando una petición termina por truncado `max-tokens` y hay historial compactable, se reenvía (limitado por `maxOverflowRetries`) sin ejecutar compactación antes del reenvío. El interruptor principal surte efecto en cuanto se cambia; no se envía con «Guardar ajustes» ni afecta a los demás ajustes de compactación.
- **Acceso a herramientas MCP**: dos interruptores que surten efecto en cuanto se cambian (ambos activados por defecto, no se envían con «Guardar ajustes»). Permitir servidores eager controla si las herramientas de un servidor eager entran directamente en la lista de herramientas; Permitir servidores on-demand controla si el cargador de un servidor on-demand puede usarse; al desactivarlo también se retiran el cargador y las herramientas ya cargadas.
- **Parámetros predeterminados**: proporción de disparo 100 %, margen de seguridad `max(0, ventana − 2×reserva de salida)`, retención 0 y 1 para reintentos por resultado demasiado grande, por desbordamiento de la solicitud de compactación y del plan de compactación; si el límite de salida del resumen no se indica explícitamente, se usa primero el margen de seguridad indicado explícitamente en el mismo nivel o a nivel global; solo si tampoco existe se usa la reserva de salida del modelo de la sesión actual (o la salida máxima predeterminada del modelo de resumen si se configura uno aparte).
- **Reserva de salida O**: prioriza `maxTokens` de la cabecera de la solicitud; si no existe, el `defaultMaxTokens` del modelo; si O falta o es 0, el motor usa `floor(ventana / 3)` y exige `0 < O < ventana`.
- **Disparador y retención**: proporción de disparo (%), margen de seguridad (tokens), proporción de retención literal (%) o retención fija (tokens), límite de salida del resumen (tokens).
- **Resumen y reintentos**: modelo de resumen (provider/model elegidos en pareja; si se deja vacío en una tarjeta por modelo, se usa el modelo seleccionado en esa tarjeta; si no hay tarjeta correspondiente, se usa el ajuste global explícito y, si también está vacío, el modelo de la sesión actual), reintentos por resultado demasiado grande, reintentos por desbordamiento de la solicitud de compactación y reintentos del plan de compactación.
- **Anulaciones por modelo**: una tarjeta de esquema de compactación por modelo; añadir, editar o eliminar; si el modelo de resumen está vacío se usa directamente el modelo seleccionado en la tarjeta, mientras que los demás campos vacíos heredan primero los valores globales explícitos y, si no, los valores predeterminados del propio modelo; si el límite de salida del resumen queda vacío, se usa primero el margen de seguridad explícito de la misma tarjeta de modelo o global, y luego se recurre a la reserva de salida del modelo.
- **Vista previa del presupuesto de contexto**: según el modelo de la sesión actual (o el modelo predeterminado del catálogo si no está disponible), dibuja el límite de ventana, la salida máxima del modelo, el margen de seguridad, la línea de proporción de disparo, el punto de disparo real, la retención literal y el límite del resumen.
  - Presupuesto de mensajes = ventana de contexto − salida máxima del modelo
  - Presupuesto de presión = presupuesto de mensajes − margen de seguridad
  - Punto de disparo real = `min(floor(ventana × proporción de disparo), presupuesto de presión)`
  - La retención literal es tokens fijos o `floor(punto de disparo real × proporción de retención)`
  - Muestra advertencia cuando la retención literal no es menor que el punto de disparo real.
- **Comportamiento de guardado**: solo los campos rellenados explícitamente se escriben en la configuración; los campos vacíos usan `unset` para borrar anulaciones y heredar valores predeterminados; antes de guardar se validan las entradas y la unicidad de las anulaciones por modelo; un conflicto de revisión de configuración rechaza el guardado y pide reintentar.
- **Restablecer valores predeterminados / Descartar cambios / Guardar configuración**: borran todas las anulaciones, vuelven al último snapshot guardado y envían los cambios del formulario, respectivamente.
- **Limpiar caché**: muestra el número de archivos de registro de este plugin, el tamaño total, los archivos activos y los directorios de registros; actualiza las estadísticas; tras confirmar, elimina solo los registros generados por este plugin, omite los registros activos e intenta eliminar directorios `jobs/` y de sesión vacíos; no toca sesiones, configuración, skills ni cachés de otros plugins.

APIs de backend de la página de configuración:

| Método | Ruta | Propósito |
| --- | --- | --- |
| `GET` | `/freehand-like-settings/state` | Devuelve catálogo de modelos, modelo predeterminado, estadísticas de registros, valores predeterminados de compactación calculados para el modelo predeterminado y errores |
| `GET` | `/freehand-like-settings/model-info?provider=&model=` | Consulta la ventana de contexto y la salida máxima predeterminada de un modelo |
| `POST` | `/freehand-like-settings/clear-logs` | Limpia registros en solicitudes del mismo origen y devuelve estadísticas actualizadas |

## Configuración

Estos ajustes viven en las filas de plugin correspondientes de `cordis.patch.yml`; los parámetros de compactación se gestionan desde la página de configuración.

| Ruta de configuración | Valor predeterminado | Efecto |
| --- | --- | --- |
| `prompt.basePrompt` | `null` | Con `null`, lee el prefijo de persona minimal oficial; una cadena no vacía lo sobrescribe |
| `gate.allowLoadTools` | `true` | Interruptor maestro de MCP: desactivado no se permite ninguna de las dos categorías de herramientas MCP; los dos interruptores de la página de configuración solo surten efecto mientras está activado |
| `gate.loaderPattern` | `^mcp__[A-Za-z0-9_-]+__load_tools$` | Regex de nombres de herramientas de cargador MCP (respaldo para detectar servidores on-demand cuando la configuración no está disponible) |
| `skills.enabled` | `true` | Registra la herramienta skill, la inyección de catálogo y la expansión con barra |
| `skills.slashInvocation` | `true` | Si se expande `/skill-name` |
| `skills.maxDescriptionChars` | `500` | Máximo de caracteres de descripción en el catálogo de skills (mínimo 3) |
| `meter.enabled` | `true` | Si se inyecta el medidor de tokens |
| `meter.includeContextWindow` | `true` | Si el medidor muestra `/ ventana de contexto` |
| `meter.includeCacheWrite` | `false` | Si el medidor muestra `cache write` |
| `output-log.enabled` | `true` | Si se escriben registros completos de salida |
| `output-log.outputDir` | `$DSH_HOME/freehand-like/logs` | Raíz de registros; las rutas relativas se resuelven respecto a la raíz del paquete |

Los campos de compactación de la fila `freehand-like-settings` (`auto`, `thresholdRatio`, `headroomTokens`, `retainRatio`, `retainTokens`, `maxTokens`, `planRetries`, `summarizationProvider`, `summarizationModel`, `compactionRetries`, `maxOverflowRetries`, `modelPolicies`) los escribe la página de configuración y no aparecen en la tabla de valores predeterminados fijos anterior; `auto` es `true` por defecto. La fila también contiene los campos de acceso MCP (`mcpAllowEager`, `mcpAllowOnDemand`), escritos al instante por los dos interruptores de la página de configuración y con valor `true` por defecto.

## Compatibilidad y limitaciones

- Requiere DSH `>=0.3.0-rc.2 <1.0.0-0`.
- Sin `dependencies` npm adicionales; los paquetes del host se declaran como `peerDependencies` opcionales y los proporciona el host de DSH.
- Ninguno de los modos ofrece herramientas de lectura/escritura/edición de archivos de texto; la E/S de archivos debe pasar por el shell.
- El modo nativo no expone `skill`, `load_workspace_dependencies` ni `cordis_inspect`; los dos últimos solo se montan en modo PTC.
- `load_workspace_dependencies` solo se monta en perfil de escritorio cuando existe la variable de entorno de tiempo de ejecución principal de DSH `DSH_PRIMARY_RUNTIME`.
- Las herramientas MCP siguen los dos interruptores de la página de configuración: los servidores eager y on-demand se activan por separado y ambos están permitidos por defecto; desactivar on-demand retira también el cargador y las herramientas ya cargadas; cuando la configuración no está disponible, se usa la herramienta de cargador para detectar on-demand.
- La compactación automática está activada por defecto; desactívala en la página de configuración cuando no sea necesaria.
- La compactación por poda de contexto reescribe el historial: los hechos, restricciones, resultados de herramientas y razonamientos que el modelo elimina dejan de ser visibles, y los resultados de herramientas también pueden acortarse, resumirse o reescribirse, por lo que pueden perderse detalles importantes; las restricciones que deben persistir deben escribirse en archivos del espacio de trabajo como `AGENTS.md`.
- El mensaje podado debe ser estrictamente menor que el contenido reemplazado; de lo contrario la compactación falla y no se escribe el reemplazo. La compactación automática también da error si el contexto sigue por encima del punto de disparo tras agotar los reintentos.
- Si la salida de poda se trunca en `maxTokens` (`MAX_TOKENS`) o contiene imágenes, la compactación falla y no se escribe un historial a medias.
- Si el plan de poda sigue siendo inválido tras `planRetries` reintentos, la compactación falla y no se escribe ningún reemplazo; se conserva el historial original. Cada intento fallido registra su uso (tokens de entrada/salida/lectura y escritura de caché), y el error final incluye un resumen de uso.
- La proporción de retención literal `retainRatio` debe ser menor que 1, y la retención fija no debe alcanzar el punto de disparo; si el margen de seguridad y la reserva de salida agotan la ventana (no queda presupuesto de presión), se rechaza la configuración de compactación de ese modelo.
- El `/compact` manual requiere un agent inactivo; se rechaza si hay un turno abierto o trabajo en cola pendiente.
- Los registros de salida siguen ocupando disco; límpialos manualmente en la página de configuración; los registros activos no se pueden eliminar.
- Cuando `prompt.basePrompt` es `null`, el plugin depende del preset minimal oficial; si el host carece de `@deepseek-ai/dsh-web-app` o `@deepseek-ai/dsh-sdk-preset` y `basePrompt` no se configura explícitamente, la carga del plugin falla.
- El modo PTC depende de la estructura de entrada del `PtcToolRegistry` oficial; si cambia aguas arriba, el plugin falla al activarse en lugar de degradarse silenciosamente.
- Las indicaciones de comportamiento independientes de las herramientas del host van a `<tool-contract>`.
- La vista previa del presupuesto usa el `defaultMaxTokens` del modelo; el motor reserva salida priorizando el `maxTokens` de la cabecera de la petición, por lo que los puntos de disparo difieren cuando ambos no coinciden.
- La página de configuración envía mediante el esquema Schemastery y el runtime del plugin revalida con reglas más estrictas; si un patch manual escribe una combinación inválida, `/state` no informa del `validationError` del runtime, la página puede mostrar guardado mientras el motor mantiene la configuración anterior.
- Si falla la actualización de la compuerta en `tools/change`, primero se libera la restricción anterior y solo se registra una advertencia; si el host o un plugin personalizado provoca el fallo, ese agente puede quedar temporalmente sin la restricción de la lista blanca.
- Tras recargar el servicio `jobs`, el `disposed` de la closure de output-log no se reinicia; los registros posteriores pueden detenerse. Recarga el plugin o reinicia el host para recuperarlo.
- Los registros completos de salida graban comandos y salida sin procesar y pueden contener información sensible; solo están protegidos por permisos `0600` y deben limpiarse manualmente desde la página de configuración.

## Implementación técnica

### Filas de plugin y registro de presets

- `cordis.patch.yml` inserta dos filas: `preset-freehand-like` (servicio de configuración, rutas HTTP, registro de presets nativo/PTC) y `freehand-like-settings` (solo transporta la política de la fila UI de la página de configuración web).
- `FreehandLikePreset` en `lib/preset.js`, al inicializarse:
  1. instala el observador de registro de shell y el observador de secciones del prompt de sistema;
  2. monta el servicio de configuración;
  3. registra el preset nativo;
  4. mediante `derivePtcPlugins`, sustituye el registro raíz nativo de la tabla base de plugins por `ptc-registry` y añade plugins exclusivos de PTC (`workspace-dependencies`, `tool-cordis`);
  5. registra el preset PTC;
  6. libera ambos presets al descargar.
- Aunque la fila de configuración esté desactivada, la fila de preset sigue leyendo la configuración desde la entrada del Loader, por lo que los ajustes siguen aplicándose.

### Control del prompt

- `lib/prompt.js` localiza y analiza el YAML del preset minimal oficial mediante `createRequire` / `import.meta.resolve`, extrayendo `persona.config.prefix`.
- Llama a `systemPrompt.suppressRuntimeContext()` para desactivar la sección de sistema runtime-context del host.
- En `system-prompt/assemble` con prioridad prepend, filtra secciones y conserva solo `deployment:persona-prefix`, `behavior:progress-updates`, `tools:sdk`, `ui:deliverable-file-references` (solo PTC, se quitan las frases que mencionan present); mantiene un único prefijo de persona y lo fuerza al texto resuelto.

### Compuerta de herramientas

- `lib/shell-registry.js` envuelve `tools.register` y `systemPrompt.section`: registra los nombres reales de herramientas shell (agrupados por ámbito de Cordis, uniendo nombres de nivel superior con la cadena de ámbitos) y la propiedad y texto de las secciones de indicaciones de comportamiento `tool:*` / `mcp:<server>:tools`.
- `lib/mcp-modes.js` lee el modo eager/on-demand de cada servidor MCP (fila de configuración `toolLoading`, después `mcpManager`) y los dos interruptores de la página de configuración; la compuerta y los registros raíz nativo/PTC comparten esta decisión.
- `lib/gate.js` deriva herramientas base del árbol Loader del preset: herramientas de la configuración de `tool-fs`, las tres herramientas de jobs, `skill` de skills, `load_workspace_dependencies` de `workspace-dependencies` y `cordis_inspect` de `tool-cordis`.
- En cada `agent/created` y `tools/change`, calcula la lista blanca para los agentes del ámbito actual del preset y llama a `agent.ctx.tools.restrict({ allow })`; rollback estricto ante fallo en la creación, reintentos no estrictos (3) en cambios de herramientas; además se suscribe a `freehandLikeSettings` y recalcula al cambiar la configuración.
- El modo nativo excluye `skill`, `load_workspace_dependencies` y `cordis_inspect` mediante `NATIVE_BLOCKED_TOOLS`.

### Definiciones compactas de herramientas y contrato de herramientas

- `lib/ptc-sdk.js`: toma el preámbulo fijo del `renderToolsSdk` oficial, corta en la valla de declaración TypeScript; renderiza por sí mismo firmas de tipo JSON Schema → TypeScript compactas; también genera anotaciones de herramienta/parámetro e indicaciones de comportamiento (entradas `- guidance:`). Si el host proporciona `projectBindingSchema`, se usa esa exportación con `confine`; en caso contrario se usa `projectToolSchema` y, bajo `confine`, se eliminan recursivamente los campos de escalada y las entradas `required` del mismo nombre según `ESCALATION_SCHEMA_FIELDS` del host (con `sandbox_permissions`, `justification` como respaldo si no se puede leer).
- `lib/ptc-registry.js`: extiende el `PtcToolRegistry` oficial, sustituye la entrada `run_code` visible para el modelo por descripción vacía y sin descripciones de parámetros; `renderSdk` devuelve firmas compactas y guarda las anotaciones del mismo snapshot de bindings en un snapshot por agente; `bindings` / `declaredBindings` filtran según los interruptores MCP, y el snapshot de contrato se reconstruye tras `system-prompt/assemble` con las sections reales.
- `lib/native-registry.js`: extiende el `NativeToolRegistry` oficial, aplica `description: ''` a las definiciones visibles para el modelo y elimina recursivamente `description` del schema, y filtra `get` / `getAll` según los interruptores MCP; los callbacks de ejecución permanecen sin cambios desde la definición original, y durante `system-prompt/assemble` resuelve la definición original mediante la cadena `origin` o coincidencia de nombre + validación de estructura de parámetros y genera un snapshot de contrato (incluidas indicaciones de comportamiento, nombre de section `tools:native`).
- `lib/tool-contract.js`: en `agent/pre-step` lee el snapshot del mismo paso; si el digest difiere del contrato actualmente visible, añade un mensaje de usuario `<tool-contract>`; admite avisos de reemplazo y retirada, y republica tras compactación/reemplazo usando `session.surface.replaceGeneration` (nombre de section PTC `tools:sdk`, nativo `tools:native`).

### Skills

- `lib/skills.js` reutiliza el servicio `skills` del host y no carga el `dsh-tool-skill` oficial, evitando catálogos de skills duplicados y lógica `/name` duplicada.
- `lib/skill-tool.js` registra la herramienta `skill`: valida el nombre de la skill, comprueba invocabilidad por el modelo y disponibilidad, y devuelve `name`, `provider`, `resourceBase` y `content`.
- `lib/host-policy.js`: `canSwitchHosts` usa `execHostPolicy.canSwitchHosts(session)` cuando existe; si no, lee `toolExecHosts.allowHostSwitch`; si ninguno existe, devuelve `true`; si la llamada lanza una excepción, registra un aviso y devuelve `false`. `localHostAlias` toma `toolExecHosts.localAlias`, luego `execHostPolicy.localAlias`, luego `execHosts.localAlias`. `skills.js` / `skill-tool.js` comparten `usableSkill` y `locatedResourceBase`: cuando hay un host actual y el cambio está prohibido, las consultas llevan `hostIsOnlyMachine: true`, y solo se permiten skills sin `resourceBase`, con `kind: 'url'` o con un host de directorio igual al actual; las ubicaciones de directorio omiten `host` cuando el cambio está prohibido y, cuando está permitido, conservan el host original o lo completan con el alias local.
- La inyección del catálogo y la expansión con barra ocurren en `agent/pre-step`; el digest del catálogo se basa en SHA-256 y los catálogos sin cambios no se vuelven a inyectar; el plugin de medidor deduplica los mensajes de invocación de skill y los mueve al final.

### Medidor de tokens

- `lib/meter.js` adjunta listeners solo a agentes de este preset mediante el ámbito del preset.
- Las métricas prefieren `contextPressure` / `tokenUsage` de `sessionProjections` y recurren a `tokenMeter.measure()` en caso de fallo.
- Los mensajes del medidor llevan `source.kind = 'freehand-like-meter'`; si el host escribe runtime-context después del step, un microtask añade un medidor tardío para la siguiente solicitud.
- En el mismo lote se eliminan el catálogo oficial de skills del host (`skill-catalog`), las invocaciones de skill duplicadas y el texto `agent-instructions` idéntico; el catálogo propio de este plugin (`freehand-like-skill-catalog`) no se limpia aquí y lo mantiene el plugin skills según su resumen.

### Registros de salida

- `lib/output-log.js` se suscribe al flujo de eventos de jobs del ámbito actual del preset.
- Asocia toolCallId con jobId mediante `tool/call`, `tool/ptc-dispatch-start` y `job/registered` en `session/event`.
- Usa `jobs.readAt(jobId, cursor, owner)` para leer la salida de forma incremental y escribir registros; en `lossy` escribe un marcador y copia archivos sidecar spill.
- En `tools/post-execute` inserta el aviso de registro antes del primer bloque de texto del resultado de la herramienta según el estado del job, los sidecars y el caso de `run_code` puro.
- Los mapas de asociación en memoria `logRecords`, `jobPaths` y `pendingCallIds` conservan como máximo las últimas 4096 entradas cada uno.
- `lib/log-cleanup.js` solo reconoce nombres de archivo de la lista blanca `^[A-Za-z0-9_][A-Za-z0-9._-]*\.log$`, solo recorre `<root>/<session>/jobs`, omite archivos activos y luego elimina y recupera directorios vacíos. El servicio de configuración escanea y limpia de forma asíncrona mediante `scanOwnedLogsAsync` / `clearOwnedLogsAsync`.

### Compactación, configuración e internacionalización

- lib/compaction.js define FreehandLikeCompactionEngine, que extiende la clase de servicio pública oficial CompactionEngine; lib/compaction-runtime.js registra los listeners automáticos (agent/pre-step, agent/status, session/event, agent/request-error, agent/request-finish) sin leer ni escribir el this.config privado del host; la política de presión, la entrada de poda, la instrucción de poda, el encuadre de reemplazo y la transacción manual son asumidos por el plugin. El interruptor de compactación automática lo controla `freehandLikeSettings.getEngineConfig().auto`; `compactNow` no está restringido por el interruptor automático.
- La ruta automática consta de cinco puntos de escucha: `agent/pre-step` gestiona el cambio de modelo y la compactación normal por `pressure` cuando auto está activado — al cambiar, realiza compactación por presión con el encabezado de la petición de destino y, si falla, lanza `MODEL_SWITCH_COMPACTION_FAILED` conservando el modelo original; si no hay cambio, dispara la compactación por presión normal; `agent/status` (idle) y `session/event` (`assistant/message`) limpian `overflowRetries`; `agent/request-error` gestiona la recuperación de `CONTEXT_WINDOW_EXCEEDED` cuando auto está activado; `agent/request-finish` gestiona tanto la recuperación de `CONTEXT_WINDOW_EXCEEDED` como el reenvío por truncado `max-tokens`, la rama de truncado no comprueba el interruptor auto y llama a `compactIfNeeded` antes de reenviar (con auto desactivado devuelve `null` directamente). Si el host proporciona `toolResultPruner`, antes de disparar se podan los resultados antiguos de herramientas y se vuelven a medir: la ruta de presión solo selecciona un rango si aún se alcanza el punto de disparo, mientras que la recuperación por desbordamiento de contexto selecciona directamente un rango compactable. El `/compact` manual selecciona todo el rango compactable (retención 0) y se ejecuta en una transacción de mantenimiento.
- `lib/compaction-config.js` calcula el disparo, margen de seguridad, límite de resumen y retención predeterminados según la ventana/reserva de salida del modelo objetivo y fusiona anulaciones globales/por modelo; la retención se deriva del punto de disparo (`floor(punto de disparo × retainRatio)`) y debe ser menor que el punto de disparo. Cuando coincide una tarjeta por modelo, un modelo de resumen vacío usa el modelo de la tarjeta; solo cuando no coincide ninguna tarjeta se recurre al modelo de resumen global explícito.
- `lib/compaction.js` construye el índice de elementos seleccionables dentro de `summarize()`, valida el plan con hasta `planRetries` reintentos dentro de la misma compactación y deja que el plugin ensamble el historial desde los mensajes originales; `lib/compaction-plan.js` construye el índice, analiza/valida planes y ensambla el historial; `lib/compaction-prompt.js` aporta la instrucción de poda por plan (con ids de elemento/Turn-Step, retención de resultados de herramientas y guía de compresión con `summary`) y el envoltorio `<session-history>`; `lib/compaction-messages.js` reconstruye la entrada de poda y resuelve el destino del resumen; `lib/compaction-transaction.js` gestiona selección, bloqueo, commit/rollback de transacción y flush; el mensaje de reemplazo es un mensaje de usuario con `compactCheckpointSource`, y se verifica que el resultado sea estrictamente más pequeño. La petición de compactación hereda el `reasoningEffort` del encabezado de la última petición cuando existe, manteniendo alineado el prefijo de caché con las peticiones normales.
- `lib/settings.js` realiza validación estricta de campos, validación en pareja del modelo de resumen y unicidad de anulaciones por modelo, devolviendo `overrides` y `engineConfig`; `auto` es `true` por defecto cuando no se indica. El plugin resuelve los parámetros de compactación a partir de la capacidad del modelo y de los ajustes explícitos.
- `lib/settings-service.js` ofrece el servicio `freehandLikeSettings`, retención de errores de validación, cachés de consulta de catálogo/ventana de modelos (5 minutos en éxito, 15 segundos en error), consulta de interruptores MCP (`getMcpPolicy`), registro de directorios de registros y registros activos, y recarga en caliente con `loader/volatile-update`.
- `lib/settings-route.js` monta rutas bajo el prefijo `/freehand-like-settings`; el POST clear-logs comprueba mismo origen mediante `Sec-Fetch-Site` y `Origin`/`Host`.
- `client.js` se carga como módulo `window.__ModuleLoader__` y registra `settings.section`; lee/envía configuración mediante `ctx.configForms`; renderiza las barras de presupuesto, las tarjetas de anulación por modelo, los avisos de validación y el diálogo de confirmación de limpieza con React (sin React no se registra la página de configuración).
- `locale/*.json`, `locale/preset/*.json`, `locale/settings/*.json` y los textos integrados de `client.js` cubren 8 idiomas: `zh`, `en`, `ja`, `de`, `fr`, `es`, `pt`, `ru`.

### Estructura de archivos

| Ruta | Propósito |
| --- | --- |
| `cordis.patch.yml` | Filas de plugin, tablas de plugins de preset, plugins exclusivos de PTC, configuración base |
| `lib/index.js` | Entrada de fila UI `freehand-like-settings` y desactivación automática del formulario |
| `lib/preset.js` | Registro de presets nativo/PTC y lectura de configuración |
| `lib/preset-agents.js` | Pertenencia al scope del preset y auxiliar de agentes vivos |
| `lib/prompt.js` | Resolución de persona minimal oficial y filtrado del prompt de sistema |
| `lib/gate.js` | Lista blanca de herramientas y actualización de `tools.restrict` |
| `lib/mcp-modes.js` | Modos de carga MCP y comprobación de interruptores |
| `lib/shell-registry.js` | Observa nombres de herramientas shell y propiedad de secciones de indicaciones de comportamiento |
| `lib/native-registry.js` | Registro compacto nativo de herramientas y snapshots de contrato |
| `lib/ptc-registry.js` / `lib/ptc-sdk.js` | Registro compacto PTC, firmas SDK y renderizado de contrato (con indicaciones de comportamiento) |
| `lib/tool-contract.js` | Inyección de contexto `<tool-contract>` y avisos de reemplazo (PTC `tools:sdk` / nativo `tools:native`) |
| `lib/skills.js` / `lib/skill-tool.js` | Catálogo de skills, invocación con barra y herramienta `skill` |
| `lib/host-policy.js` | Política de host de ejecución y adaptación de ubicaciones de skills |
| `lib/meter.js` | Inyección del medidor de tokens y manejo tardío de runtime-context |
| `lib/output-log.js` | Registros completos de salida de herramientas y avisos de resultado |
| `lib/log-cleanup.js` | Escaneo de registros, omisión de archivos activos y limpieza |
| `lib/compaction.js` | Motor de compactación por poda de contexto, interruptor automático y llamada de poda |
| `lib/compaction-runtime.js` | Listeners de compactación automática y presupuesto de reintentos |
| `lib/compaction-config.js` | Resuelve parámetros de compactación desde ventana/reserva de salida del modelo |
| `lib/compaction-messages.js` | Reconstrucción de la entrada de poda y resolución del destino del resumen |
| `lib/compaction-prompt.js` | Instrucción de poda por plan y envoltorio `<session-history>` |
| `lib/compaction-plan.js` | Índice de elementos seleccionables, validación de plan y ensamblado del historial |
| `lib/compaction-transaction.js` | Selección, bloqueo, commit/rollback de transacción y flush |
| `lib/settings-schema.js` | Esquema Schemastery del formulario de configuración |
| `lib/settings.js` / `lib/settings-service.js` / `lib/settings-route.js` | Validación de configuración, servicio y rutas HTTP |
| `client.js` | Página de configuración web |
| `locale/` | Metadatos y textos de la página de configuración en 8 idiomas |

El árbol de código fuente contiene `client-src/01-runtime.js` hasta `07-app.js` y `scripts/build-client.mjs`, que genera `client.js`; el paquete publicado solo contiene `client.js`.

## License

MIT
