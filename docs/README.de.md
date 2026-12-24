# dsh-preset-freehand-like

[简体中文](../README.md) | [English](README.en.md) | [日本語](README.ja.md) | **Deutsch** | [Español](README.es.md) | [Français](README.fr.md) | [Português](README.pt.md) | [Русский](README.ru.md)

Die „Freehand-like“-Agent-Preset-Suite für DSH mit zwei Modi:

| Modus | id | Aufrufart |
| --- | --- | --- |
| Freehand-like-Modus | `freehand-like` | Native direkte Werkzeugaufrufe |
| Freehand-like-PTC-Modus | `freehand-like-ptc` | Das Modell ruft direkt nur `run_code` auf und innerhalb von Programmen Werkzeuge über `tools.*` |

Beide Modi teilen sich Shell, Hintergrund-Jobs, `read_image`, den On-Demand-MCP-Lader, Skills, Prompt-Steuerung, Token-Meter, vollständige Ausgabeprotokolle und Kompaktierungseinstellungen.

## Funktionen

- **Nativmodus `freehand-like`**: native Shell-Werkzeuge (z. B. `bash` / `pwsh`, erkannt an den tatsächlich registrierten Namen), Hintergrund-Jobs, `job_output` / `job_list` / `job_kill`, `read_image`, Dateisystem-Skills, Agent-Anweisungen und Zeitkontext. Das `description`-Feld in Werkzeugdefinitionen wird in `<tool-contract>` ausgelagert (von einem Host umhüllte Deklarationen finden die Originaldefinition über die `origin`-Kette oder eine Gleichnamigkeits- + Parameterstruktur-Prüfung und füllen Beschreibungen nach; ein fehlgeschlagener Treffer warnt einmal); `default` / `examples` bleiben im nativen Parameterschema und werden im Contract nicht doppelt eingefügt.
- **PTC-Modus `freehand-like-ptc`**: ersetzt die Root-Registry durch die kompakte PTC-Registry des Plugins. Der einzige Einstieg, den das Modell direkt sieht, ist `run_code`; Programme rufen dieselben Werkzeuge über die generierten `tools.*`-Deklarationen auf. Der Systemprompt-Abschnitt `tools:sdk` enthält nur das Aufrufgerüst (Signaturen/Typen); Werkzeug- und Parameterbeschreibungen werden in der `<tool-contract>`-Kontextnachricht geführt.
- **Kontrollierter Prompt**: liest standardmäßig den Persona-Prefix des offiziellen minimal Presets und kann mit `prompt.basePrompt` überschrieben werden. Der Runtime-Kontext des Hosts wird deaktiviert; erhalten bleiben nur der Persona-Abschnitt, MCP-Werkzeughinweise und das kompakte `tools:sdk`-Aufrufgerüst dieses Plugins. Werkzeug-/Parameterbeschreibungen werden aus demselben Bindings-Snapshot in eine dauerhafte `<tool-contract>`-Kontextnachricht gerendert: Bei Änderungen folgen sie der Ersetzungsformulierung des Systemprompts; nach dem Verbergen durch Kompaktierung werden sie aus dem aktuellen Snapshot neu aufgebaut.
- **Werkzeug-Gate**: Native und PTC-Roots nutzen dieselbe Allowlist (Basiswerkzeuge, im aktuellen Preset-Scope registrierte Shell-Werkzeuge und der On-Demand-MCP-Lader). Unter PTC beschränkt das Gate die `tools.*`-Bindings innerhalb von Programmen.
- **Skills**: fügt den Katalog verfügbarer Skills automatisch ein und aktualisiert ihn nur bei Änderungen; der Kataloghinweis nennt den tatsächlichen Aufruf für den aktuellen Modus (nativ `skill({ name: "<name>" })`; PTC `await tools.skill({ name: "<name>" })` in `run_code`); unterstützt die Slash-Erweiterung `/skill-name` und stellt ein `skill({ name })`-Ladewerkzeug bereit (nach der offiziellen `dsh-tool-skill`-Werkzeugdefinition und Aufrufsemantik; dessen Skill-Katalog und `/name`-Behandlung werden nicht geladen, der Katalog bleibt beim Plugin).
- **Token-Meter**: fügt nach Benutzernachrichten, Zeitkontext oder Runtime-Kontext eine `[dsh-meter]`-Zeile hinzu. Pro Batch wird nur eine Zeile eingefügt; doppelte Skill-Kataloge, Skill-Aufrufe und Agent-Anweisungen werden entfernt.
- **Vollständige Ausgabeprotokolle**: Shell-Jobs werden nach `$DSH_HOME/freehand-like/logs/<session>/jobs/<job>.log` geschrieben, Spill-Dateien werden kopiert und Pfade im Ergebnis mitgeteilt. PTC-Unteraufrufe werden über `subCallId` verknüpft; nur ein eigenständiges `run_code` mit Ausgabe schreibt zusätzlich `run_code-*.log`.
- **Kompaktierungseinstellungen**: Die Einstellungsseite konfiguriert automatische Kompaktierung, Auslöseanteil, Sicherheitsreserve, Aufbewahrungsrichtlinie, Zusammenfassungsmodell und Modell-Overrides. Beide Modi teilen sich dieselbe Konfiguration.
- **Einstellungsseite und Bereinigung**: Die Webeinstellungsseite visualisiert das Kontextbudget; die Bereinigungs-API verarbeitet nur `<session>/jobs/*.log` in vom Plugin registrierten Ausgabeverzeichnissen und überspringt Dateien, die noch geschrieben werden.

## Voraussetzungen

- DSH `>=0.3.0-rc.2 <1.0.0-0`
- Node 22 (Entwicklung/Paketierung)
- Das Plugin installiert keine Host-Pakete; `@deepseek-ai/*` wird von DSH bereitgestellt, nur der optionale Peer `@deepseek-ai/dsh` wird deklariert.

## Installation

Nach der Veröffentlichung auf npm oder einer privaten Registry:

```bash
dsh plugin --profile web add dsh-preset-freehand-like
```

Lokale Paketierung aus dem Quellcode:

```bash
pnpm pack
# Anschließend die erzeugte tgz mit dsh plugin --profile web add <Datei> installieren
```

## Konfiguration

`cordis.patch.yml` fügt zwei Komponentenzeilen ein:

- `freehand-like-settings`: stellt nur die Weboberfläche der Einstellungsseite bereit
- `preset-freehand-like`: stellt den Einstellungsdienst und die HTTP-API bereit und registriert beide Agent-Presets

`config.plugins` von `preset-freehand-like` ist die Plugin-Liste für den Nativmodus. `lib/preset.js` registriert `freehand-like` und verwendet dieselbe Liste erneut, wobei nur `tool-registry-native` durch die plugin-eigene PTC-Registry (`lib/ptc-registry.js`) ersetzt wird, um `freehand-like-ptc` zu registrieren. Das Deaktivieren von `freehand-like-settings` blendet nur die Einstellungsseite aus; beide Modi lesen ihre Konfiguration weiterhin.

Das `freehand-like`-Preset deklariert `tool-bash` / `tool-pwsh` je nach Plattform: Unter Windows ist `tool-pwsh` standardmäßig aktiv, auf anderen Plattformen `tool-bash`. DSH führt sie mit den global aktivierten Shell-Werkzeugen zusammen; `shell-registry` erfasst die tatsächlich registrierten Werkzeugnamen, und Gate sowie Output-Log verwenden diese Namen.

```yaml
# Prompt
freehand-like-prompt:
  basePrompt: null          # null bedeutet: Persona-Prefix des offiziellen minimal Presets lesen

# Werkzeug-Gate
freehand-like-gate:
  allowLoadTools: true
  loaderPattern: '^mcp__[A-Za-z0-9_-]+__load_tools$'

# Token-Meter
freehand-like-meter:
  enabled: true
  includeContextWindow: true
  includeCacheWrite: false

# Skill-Katalog und Slash-Aufruf
freehand-like-skills:
  enabled: true
  maxDescriptionChars: 500
  slashInvocation: true

# Vollständige Ausgabeprotokolle
freehand-like-output-log:
  enabled: true
  # Ohne outputDir wird $DSH_HOME/freehand-like/logs verwendet
  # Relative Pfade werden relativ zum Paket-Root aufgelöst
```

Kompaktierungsparameter werden auf der Einstellungsseite konfiguriert und schließlich von der offiziellen `BasicCompactionEngine` validiert und mit Standardwerten ergänzt:

| Feld | Beschreibung |
| --- | --- |
| `auto` | Ob automatische Kompaktierung aktiv ist; manuelles `/compact` bleibt unberührt |
| `thresholdRatio` | Auslöseanteil des Kontextfensters, `(0, 1]` |
| `headroomTokens` | Sicherheitsreserve, nicht-negative Ganzzahl |
| `retainRatio` / `retainTokens` | Aufbewahrungsrichtlinie für Originaltext, eines von beiden |
| `maxTokens` | Obergrenze der Zusammenfassung, positive Ganzzahl |
| `summarizationProvider` / `summarizationModel` | Zusammenfassungsmodell, paarweise angeben |
| `compactionRetries` | Wiederholungen, wenn das Ziel nicht erreicht wurde |
| `maxOverflowRetries` | Wiederherstellungen nach tatsächlicher Überschreitung |
| `modelPolicies` | Überschreibt die obigen Felder je `provider + model` |

## HTTP API

Die Einstellungsseite verwendet folgende Same-Origin-Endpunkte:

| Methode | Pfad | Beschreibung |
| --- | --- | --- |
| `GET` | `/freehand-like-settings/state` | Modellkatalog, Standardmodell, Protokollstatistik, offizielle Kompaktierungsstandardwerte |
| `GET` | `/freehand-like-settings/model-info?provider=&model=` | Kontextfenster und standardmäßige maximale Ausgabe eines Modells |
| `POST` | `/freehand-like-settings/clear-logs` | Löscht von diesem Plugin erzeugte Protokolle; Cross-Site-Anfragen erhalten 403 |

## Dateistruktur

| Datei | Aufgabe |
| --- | --- |
| `cordis.patch.yml` | Fügt Einstellungsseiten-Zeilen, Basis-Preset-Konfiguration und Plugin-Reihenfolge ein |
| `lib/index.js` | Host-Zeile für die Einstellungsseiten-UI und automatische Formularrichtlinie |
| `lib/preset.js` | Registriert `freehand-like` / `freehand-like-ptc` und stellt Einstellungsdienst sowie HTTP-API bereit |
| `lib/settings-service.js` | Lesen/Validieren der Einstellungen, Hot-Updates, Modellabfragen und Routenmontage |
| `lib/prompt.js` | Persona-Prefix, Filterung des Systemprompts und Erhalt des PTC-Prompt-Abschnitts |
| `lib/ptc-sdk.js` | Trennt tatsächliche Bindings in `tools:sdk`-Aufrufgerüst und `<tool-contract>`-Beschreibungstext |
| `lib/ptc-registry.js` | Kompakte PTC-Root-Registry; cached den Bindings-Snapshot desselben Schritts und registriert die Tool-Contract-Injektion |
| `lib/native-registry.js` | Native Compact-Root-Registry; entfernt Beschreibungen, behält `default` / `examples`; beim Erfassen von Snapshots wird die Originaldefinition über die `origin`-Kette oder eine Gleichnamigkeits- + Strukturprüfung gefunden und Beschreibungen nachgefüllt (bei Fehlschlag einmalige Warnung), für `<tool-contract>` |
| `lib/tool-contract.js` | `<tool-contract>`-Kontextinjektion, Ersetzungshinweise je Abschnitt (`tools:sdk` / `tools:native`) und Wiederaufbau nach Kompaktierung |
| `lib/gate.js` | Native/PTC-Werkzeug-Allowlist und `tools.restrict`-Gate |
| `lib/shell-registry.js` | Erfasst tatsächlich registrierte Shell-Werkzeugnamen je Scope; von Gate und Output-Log gemeinsam genutzt |
| `lib/compaction.js` | Erweitert die offizielle Kompaktierungsengine und bindet Live-Einstellungen ein |
| `lib/official-compaction.js` | Löst die Standard-Kompaktierungskonfiguration mit der offiziellen Engine auf |
| `lib/preset-agents.js` | Prüft, ob ein Agent zum aktuellen Preset-Scope gehört |
| `lib/meter.js` | Token-Meter-Injektion und Bereinigung doppelter Kontexte |
| `lib/skills.js` | Skill-Kataloginjektion (Hinweis nennt den modusabhängigen Aufruf), `/skill-name`-Erweiterung und `skill`-Werkzeug-Verdrahtung |
| `lib/skill-tool.js` | Im Plugin registriertes `skill({ name })`-Werkzeug nach der offiziellen `dsh-tool-skill`-Definition und -Semantik; nutzt den Skill-Katalog und `ctx.skills` dieses Plugins |
| `lib/output-log.js` | Vollständige Ausgabeprotokolle für Shell- und PTC-Unteraufrufe |
| `lib/log-cleanup.js` | Protokoll-Scan, Bereinigung und Schutz aktiver Dateien |
| `lib/settings-schema.js` | Schemastery-Schema für das Einstellungsformular |
| `lib/settings.js` | Lesen, Validieren und Auflösen der Einstellungen |
| `lib/settings-route.js` | HTTP-Routen der Einstellungsseite |
| `locale/`, `locale/preset/` | Mehrsprachige Komponentenbeschreibungen für Root- und Preset-Zeilen |
| `client.js` | Web-UI der Einstellungsseite, Budgetvisualisierung und Bestätigungsdialog der Bereinigung |

## Sicherheitsgrenzen

- Das Werkzeug-Gate erlaubt nur Basiswerkzeuge des Preset-Baums (einschließlich `skill`, wenn die Skills-Komponente dieses Plugins aktiv ist), tatsächlich im aktuellen Preset-Scope registrierte Shell-Werkzeuge und MCP-Lader, die `loaderPattern` entsprechen. Werkzeugnamen werden nicht nach Paketnamen zugeordnet. Unter PTC beschränkt es die `tools.*`-Bindings; `run_code` ist der Einstieg selbst.
- Andere Werkzeuge, die Host-Plugins direkt am Scope des Agenten montieren (z. B. `cua_run_code` bei aktivem `dsh-cua`), liegen außerhalb dieses Gates.
- Die Protokollbereinigung verarbeitet nur Dateien mit dem Namen `<session>/jobs/*.log` in den vom Plugin registrierten Ausgabeverzeichnissen; Sessions, Einstellungen, Skills oder andere Verzeichnisse werden nicht gelöscht.
- Aktive Protokolle werden über `registerActiveLog` registriert und bei der Bereinigung übersprungen.
- `/freehand-like-settings/clear-logs` lehnt Cross-Site-Anfragen ab.

## Entwicklungsprüfung

```bash
find . -path ./node_modules -prune -o -path ./logs -prune -o \
  \( -name '*.js' -o -name '*.mjs' \) -print0 | xargs -0 -n1 node --check
```

## License

MIT

