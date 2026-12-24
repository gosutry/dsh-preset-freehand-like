# dsh-preset-freehand-like

[简体中文](../README.md) | [English](README.en.md) | [日本語](README.ja.md) | [Deutsch](README.de.md) | **Español** | [Français](README.fr.md) | [Português](README.pt.md) | [Русский](README.ru.md)

Suite de presets de Agent «Freehand-like» para DSH, con dos modos:

| Modo | id | Forma de llamada |
| --- | --- | --- |
| Modo Freehand-like | `freehand-like` | Llamada nativa directa a herramientas |
| Modo Freehand-like PTC | `freehand-like-ptc` | El modelo solo llama directamente a `run_code` y dentro de los programas invoca herramientas mediante `tools.*` |

Ambos modos comparten Shell, jobs en segundo plano, `read_image`, cargador MCP bajo demanda, skills, control del prompt, medidor de tokens, registro completo de salida y ajustes de compactación.

## Funciones

- **Modo nativo `freehand-like`**: herramientas nativas de shell (como `bash` / `pwsh`, identificadas por su nombre real registrado), trabajos en segundo plano, `job_output` / `job_list` / `job_kill`, `read_image`, skills del sistema de archivos, instrucciones del agente y contexto temporal. El campo `description` de las definiciones de herramientas se traslada a `<tool-contract>` (las declaraciones envueltas por un host recuperan la definición original mediante la cadena `origin` o una comprobación de mismo nombre + estructura de parámetros y rellenan las descripciones; si no la encuentran, avisan una vez); `default` / `examples` permanecen en el esquema nativo de parámetros y no se inyectan de nuevo en el contrato.
- **Modo PTC `freehand-like-ptc`**: sustituye el registro raíz por el registro PTC compacto del plugin. La única entrada que el modelo ve directamente es `run_code`; los programas llaman a las mismas herramientas mediante las declaraciones `tools.*` generadas. La sección `tools:sdk` del prompt del sistema conserva solo el marco de llamada (firmas/tipos), mientras que las anotaciones de herramientas y parámetros pasan al mensaje de contexto `<tool-contract>`.
- **Prompt controlado**: lee por defecto el prefijo de persona del preset minimal oficial y puede sobrescribirse con `prompt.basePrompt`. Se desactiva el contexto de ejecución del host y solo quedan la sección de persona, las secciones de guía de herramientas MCP y el marco compacto de llamada `tools:sdk` generado por este plugin. Las anotaciones de herramientas/parámetros se renderizan desde la misma instantánea de bindings en un mensaje de contexto persistente `<tool-contract>`: al cambiar siguen la redacción de reemplazo del prompt del sistema; tras quedar ocultas por la compactación se reconstruyen desde la instantánea actual.
- **Compuerta de herramientas**: los raíces nativo y PTC usan la misma lista de permisos (herramientas base, herramientas de shell registradas en el ámbito del preset actual y cargador MCP bajo demanda). En PTC, la compuerta restringe los bindings `tools.*` dentro de los programas.
- **Skills**: inyecta automáticamente el catálogo de skills disponibles y solo lo actualiza cuando cambia; la pista del catálogo indica la llamada real según el modo (nativo `skill({ name: "<name>" })`; PTC `await tools.skill({ name: "<name>" })` dentro de `run_code`); admite la expansión con barra `/skill-name` y ofrece una herramienta de carga `skill({ name })` (siguiendo la definición y semántica de llamada de la herramienta oficial `dsh-tool-skill`; no se cargan su catálogo de skills ni el tratamiento de `/name`, y el catálogo sigue siendo mantenido por este plugin).
- **Medidor de tokens**: añade una línea `[dsh-meter]` después de mensajes de usuario, contexto temporal o contexto de ejecución. Solo se inyecta una línea por lote y se eliminan catálogos de skills, invocaciones de skills e instrucciones de agente duplicados.
- **Registro completo de salida**: los trabajos de shell se escriben en `$DSH_HOME/freehand-like/logs/<session>/jobs/<job>.log`, se copian los archivos spill y se incluye la ruta en el resultado. Las subllamadas PTC se relacionan mediante `subCallId`; solo un `run_code` independiente y con salida escribe además `run_code-*.log`.
- **Ajustes de compactación**: la página de ajustes permite configurar el interruptor de compactación automática, la proporción de disparo, el margen de seguridad, la política de retención, el modelo de resumen y las sobrescrituras por modelo. Ambos modos comparten la misma configuración.
- **Página de ajustes y limpieza**: la página web de ajustes visualiza el presupuesto de contexto; la API de limpieza solo trata archivos `<session>/jobs/*.log` en directorios de salida registrados por el plugin y omite los archivos que aún se están escribiendo.

## Requisitos

- DSH `>=0.3.0-rc.2 <1.0.0-0`
- Node 22 (desarrollo/empaquetado)
- El plugin no instala paquetes del host; `@deepseek-ai/*` lo proporciona DSH y solo se declara el peer opcional `@deepseek-ai/dsh`.

## Instalación

Tras publicarlo en npm o en un registro privado:

```bash
dsh plugin --profile web add dsh-preset-freehand-like
```

Empaquetado local desde el código fuente:

```bash
pnpm pack
# Después, instalar el tgz generado con: dsh plugin --profile web add <archivo>
```

## Configuración

`cordis.patch.yml` inserta dos filas de componente:

- `freehand-like-settings`: solo proporciona la interfaz web de ajustes
- `preset-freehand-like`: proporciona el servicio de ajustes y la API HTTP, y registra ambos presets de Agent

El `config.plugins` de `preset-freehand-like` es la lista de plugins del modo nativo. `lib/preset.js` registra `freehand-like` y luego reutiliza la misma lista sustituyendo únicamente `tool-registry-native` por el registro PTC propio del plugin (`lib/ptc-registry.js`) para registrar `freehand-like-ptc`. Desactivar `freehand-like-settings` solo oculta la página de ajustes; ambos modos siguen leyendo su configuración.

El preset `freehand-like` declara `tool-bash` / `tool-pwsh` según la plataforma: Windows activa `tool-pwsh` por defecto y otras plataformas activan `tool-bash` por defecto. DSH lo combina con las herramientas de shell activadas en el nivel superior; `shell-registry` registra los nombres reales de las herramientas, y la compuerta y el registro de salida usan esos nombres reales.

```yaml
# Prompt
freehand-like-prompt:
  basePrompt: null          # null significa leer el prefijo de persona del preset minimal oficial

# Compuerta de herramientas
freehand-like-gate:
  allowLoadTools: true
  loaderPattern: '^mcp__[A-Za-z0-9_-]+__load_tools$'

# Medidor de tokens
freehand-like-meter:
  enabled: true
  includeContextWindow: true
  includeCacheWrite: false

# Catálogo de skills e invocación con barra
freehand-like-skills:
  enabled: true
  maxDescriptionChars: 500
  slashInvocation: true

# Registro completo de salida
freehand-like-output-log:
  enabled: true
  # Si se omite outputDir se usa $DSH_HOME/freehand-like/logs
  # Las rutas relativas se resuelven respecto a la raíz del paquete
```

Los parámetros de compactación se configuran en la página de ajustes y finalmente los valida y completa con valores predeterminados el `BasicCompactionEngine` oficial:

| Campo | Descripción |
| --- | --- |
| `auto` | Si se activa la compactación automática; `/compact` manual no se ve afectado |
| `thresholdRatio` | Proporción de disparo de la ventana de contexto, `(0, 1]` |
| `headroomTokens` | Margen de seguridad, entero no negativo |
| `retainRatio` / `retainTokens` | Política de retención de texto original; elegir una |
| `maxTokens` | Límite de salida del resumen, entero positivo |
| `summarizationProvider` / `summarizationModel` | Modelo de resumen; indicar en pareja |
| `compactionRetries` | Reintentos cuando no se alcanza el objetivo |
| `maxOverflowRetries` | Recuperaciones tras un desbordamiento real |
| `modelPolicies` | Sobrescribe los campos anteriores por `provider + model` |

## HTTP API

La página de ajustes usa los siguientes endpoints del mismo origen:

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/freehand-like-settings/state` | Catálogo de modelos, modelo predeterminado, estadísticas de registros y valores oficiales de compactación |
| `GET` | `/freehand-like-settings/model-info?provider=&model=` | Ventana de contexto y salida máxima predeterminada de un modelo |
| `POST` | `/freehand-like-settings/clear-logs` | Limpia los registros generados por este plugin; las solicitudes entre sitios devuelven 403 |

## Estructura de archivos

| Archivo | Responsabilidad |
| --- | --- |
| `cordis.patch.yml` | Inserta filas de la página de ajustes, configuración base del preset y orden de plugins |
| `lib/index.js` | Fila host de la interfaz de ajustes y política automática de formularios |
| `lib/preset.js` | Registra `freehand-like` / `freehand-like-ptc`, proporciona el servicio de ajustes y la API HTTP |
| `lib/settings-service.js` | Lectura/validación de ajustes, actualización en caliente, consulta de modelos y montaje de rutas |
| `lib/prompt.js` | Prefijo de persona, filtrado del prompt del sistema y conservación de la sección PTC |
| `lib/ptc-sdk.js` | Separa los bindings reales en el marco de llamada `tools:sdk` y el texto de anotaciones `<tool-contract>` |
| `lib/ptc-registry.js` | Registro PTC raíz compacto; cachea la instantánea de bindings del mismo paso y monta la inyección del contrato de herramientas |
| `lib/native-registry.js` | Registro nativo raíz compacto; elimina descripciones, conserva `default` / `examples`; al capturar instantáneas recupera la definición original mediante la cadena `origin` o una comprobación de mismo nombre + estructura y rellena las descripciones (avisa una vez si no la encuentra), para `<tool-contract>` |
| `lib/tool-contract.js` | Inyección de contexto `<tool-contract>`, avisos de reemplazo por sección (`tools:sdk` / `tools:native`) y reconstrucción tras compactación |
| `lib/gate.js` | Lista de permisos de herramientas nativa/PTC y compuerta `tools.restrict` |
| `lib/shell-registry.js` | Registra los nombres reales de herramientas de shell por ámbito; compartido por la compuerta y el registro de salida |
| `lib/compaction.js` | Extiende el motor de compactación oficial y conecta los ajustes en tiempo real |
| `lib/official-compaction.js` | Resuelve la configuración predeterminada de compactación con el motor oficial |
| `lib/preset-agents.js` | Determina si un agente pertenece al ámbito del preset actual |
| `lib/meter.js` | Inyección del medidor de tokens y limpieza de contextos duplicados |
| `lib/skills.js` | Inyección del catálogo de skills (la pista indica la llamada según el modo), expansión de `/skill-name` y cableado de la herramienta `skill` |
| `lib/skill-tool.js` | Herramienta `skill({ name })` registrada en el plugin según la definición y semántica oficiales de `dsh-tool-skill`; reutiliza el catálogo de skills del plugin y `ctx.skills` |
| `lib/output-log.js` | Registro completo de salida para llamadas de shell y subllamadas PTC |
| `lib/log-cleanup.js` | Escaneo, limpieza y protección de archivos de registro activos |
| `lib/settings-schema.js` | Esquema Schemastery del formulario de ajustes |
| `lib/settings.js` | Lectura, validación y resolución de ajustes |
| `lib/settings-route.js` | Rutas HTTP de la página de ajustes |
| `locale/`, `locale/preset/` | Presentaciones multilingües de componentes para las filas raíz y de preset |
| `client.js` | Interfaz web de ajustes, visualización del presupuesto y diálogo de confirmación de limpieza |

## Límites de seguridad

- La compuerta solo permite herramientas base del árbol de presets (incluida `skill` cuando el componente de skills de este plugin está activo), herramientas de shell registradas realmente en el ámbito del preset actual y cargadores MCP que coincidan con `loaderPattern`. No asigna nombres de herramientas por nombre de paquete. En PTC restringe los bindings `tools.*`; `run_code` es la entrada en sí.
- Otras herramientas montadas directamente por plugins del host en el ámbito del propio agente (por ejemplo `cua_run_code` cuando `dsh-cua` está activo) quedan fuera de esta compuerta.
- La limpieza de registros solo procesa archivos con nombre `<session>/jobs/*.log` en los directorios de salida registrados por este plugin; no borra sesiones, ajustes, skills ni otros directorios.
- Los registros activos se registran con `registerActiveLog` y se omiten durante la limpieza.
- `/freehand-like-settings/clear-logs` rechaza solicitudes entre sitios.

## Comprobación de desarrollo

```bash
find . -path ./node_modules -prune -o -path ./logs -prune -o \
  \( -name '*.js' -o -name '*.mjs' \) -print0 | xargs -0 -n1 node --check
```

## License

MIT

