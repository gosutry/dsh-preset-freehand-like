# dsh-preset-freehand-like

[简体中文](../README.md) | [English](README.en.md) | [日本語](README.ja.md) | **Deutsch** | [Español](README.es.md) | [Français](README.fr.md) | [Português](README.pt.md) | [Русский](README.ru.md)

Ein minimales Agent-Preset-Plugin für DeepSeek Harness (DSH). Nach der Aktivierung bietet die Agent-Preset-Auswahl für neue Sitzungen zwei Optionen:

- **Freehand-ähnlicher Modus** (`freehand-like`): nutzt die Plattform-Shell, Hintergrundjobs und `read_image` direkt.
- **Freehand-ähnlicher PTC-Modus** (`freehand-like-ptc`): stellt nur `run_code` bereit und ruft dieselben Fähigkeiten innerhalb von Programmen auf.

Beide Presets enthalten einen kontrollierten System-Prompt, einen Skill-Katalog, einen Token-Meter, vollständige Werkzeug-Ausgabeprotokolle, Komprimierung durch Kontext-Pruning (CONTEXT PRUNING), eine Einstellungsseite für die Komprimierung und eine Protokollbereinigung.

Erfordert DSH: `>=0.3.0-rc.2 <1.0.0-0`.

## Installation und Aktivierung

Installieren Sie dieses Verzeichnis/dieses Repository über die DSH-Plugin-Seite oder fügen Sie es per CLI einem Profil hinzu:

```bash
dsh plugin --profile <profile> add <Plugin-Verzeichnis-oder-Repository>
```

`<profile>` ist z. B. `desktop` oder `web`. Nach Installation und Aktivierung DSH neu starten oder aktualisieren und in einer neuen Sitzung als Agent-Preset **Freehand-ähnlicher Modus** oder **Freehand-ähnlicher PTC-Modus** wählen. Andere Presets werden nicht verändert.

## Tatsächliches Verhalten

### Presets und verfügbare Werkzeuge

| Fähigkeit | Freehand-ähnlicher Modus | Freehand-ähnlicher PTC-Modus |
| --- | --- | --- |
| Direkte Werkzeuge | Plattform-Shell (Windows: `pwsh`, sonst: `bash`), `read_image`, `job_output`, `job_list`, `job_kill`, passende MCP-Loader | Nur `run_code` |
| Shell | Direkter Aufruf | `tools.pwsh` oder `tools.bash` im Programm aufrufen |
| Bildlesen | `read_image` | `tools.read_image` |
| Hintergrundjobs | `job_output` / `job_list` / `job_kill` | `tools.job_output` / `tools.job_list` / `tools.job_kill` |
| Skill-Laden | Kein `skill`-Werkzeug; der Katalog nennt Skill-Pfade, Textdateien werden per Shell gelesen | `tools.skill({ name })` |
| Laufzeitabhängigkeiten | Nicht verfügbar | `tools.load_workspace_dependencies` (nur im Desktop-Profil gemountet, wenn `DSH_PRIMARY_RUNTIME` existiert) |
| Laufzeit-API-Inspektion | Nicht verfügbar | `tools.cordis_inspect` (schreibgeschützt) |
| MCP | Nur bedarfsgesteuerte Loader passend zu `mcp__<server>__load_tools` werden zugelassen | Derselbe Loader ist im Programm aufrufbar |
| Datei lesen/schreiben/bearbeiten | Kein `read` / `write` / `edit` / `apply_patch`; Textdateioperationen laufen über die Shell | Ebenso |

Hinweise:

- In beiden Modi ist in `tool-fs` nur `readImage` aktiviert; Bilder können gelesen werden, Textdateien müssen über die Shell gelesen und geschrieben werden.
- Shell-Werkzeuge, die bereits im Top-Level-Profil registriert sind, werden anhand ihres tatsächlichen Registrierungsnamens erkannt und in die Whitelist übernommen; Werkzeugnamen werden nicht fest verdrahtet.
- Im PTC-Modus sieht das Modell nur `run_code`; andere Fähigkeiten erscheinen nur als `tools.*`-Bindings in Programmen.

### System-Prompt

- Standardmäßig wird das Persona-Präfix aus dem offiziellen DSH-Minimal-Preset gelesen (`@deepseek-ai/dsh-web-app/presets/minimal.patch.yml` oder `@deepseek-ai/dsh-sdk-preset/presets/minimal.patch.yml`).
- Kann über `prompt.basePrompt` mit festem Text überschrieben werden.
- Deaktiviert die standardmäßige Injektion des runtime-context-Systemabschnitts des Hosts.
- Beim Zusammenbau des System-Prompts bleiben nur erhalten: Persona-Präfix (einmal), `behavior:progress-updates` (wenn der Host dieses Plugin bereitstellt), `tools:sdk` (PTC-Werkzeugsignaturen), `ui:deliverable-file-references` (nur PTC, Sätze mit present entfernt) und `mcp:<server>:tools` (bedarfsgesteuerte MCP-Hinweise). Zusätzliche von anderen Plugins injizierte System-Prompt-Abschnitte werden verworfen, einschließlich eigenständiger Guidance-Abschnitte wie `tool:bash` und `tool:jobs` der Host-Werkzeuge.

### Werkzeugvertrag `<tool-contract>`

- Nativer Modus: In modellsichtbaren Werkzeugdefinitionen werden die oberste `description` und `description`-Annotationen in Parametern entfernt; Typen, `required`, `enum`, `const`, `default` und `examples` bleiben erhalten. Werkzeug- und Parameterbeschreibungen liefert stattdessen eine `<tool-contract>`-Benutzernachricht; diese Nachricht dupliziert `default`/`examples` nicht.
- PTC-Modus: `tools:sdk` enthält nur die offizielle feste Einleitung und kompakte `declare const tools`-Typsignaturen (die offiziellen Deklarationen `ToolArgsMap`/`ToolOutputMap`/`Image`/`ToolCallError` werden nicht übernommen; die Laufzeit hängt nicht von diesen Typen ab); die `description` von `run_code` und seine Parameterbeschreibungen sind leer; Werkzeugbeschreibungen, Parameterbeschreibungen, Standardwerte und Beispiele stehen in der `<tool-contract>`-Nachricht.
- Ändert sich die Werkzeugmenge, wird die Vertragsnachricht mit Ersetzungshinweis neu veröffentlicht; werden Werkzeuge entfernt, wird ein Ungültigkeitshinweis veröffentlicht; blendet die Komprimierung die alte Vertragsnachricht aus, wird sie im nächsten Schritt aus dem aktuellen Werkzeug-Snapshot neu aufgebaut.
- Vertragsinhalte werden per SHA-256-Digest dedupliziert; unveränderte Inhalte werden nicht erneut injiziert.

### Token-Meter

Pro Runde wird bei Auslösung durch eine Benutzernachricht, einen Zeitkontext oder einen Laufzeitkontext ein `<system-reminder>` injiziert, zum Beispiel:

```text
<system-reminder>
[dsh-meter] turn 1 step 1 | context ~12,345 / 128,000 tokens | in 900 (cached 500) out 120
</system-reminder>
```

- Zeigt Turn/Step, geschätzte Kontext-Tokens, Kontextfenster (optional), Eingabe-Tokens (inkl. Cache-Lesevorgängen; Cache-Schreibvorgänge optional) und Ausgabe-Tokens.
- Pro Batch wird nur ein Meter injiziert; doppelte Skill-Aufrufe und identische `AGENTS.md`-Anweisungen werden entfernt.
- Nachrichten zur Skill-Aufrufexpansion werden hinter das Meter verschoben.
- Enthält keine Kosten- oder Laufzeitfelder.
- Der Kontextdruck stammt aus `sessionProjections`; bei Fehlern wird auf `tokenMeter.measure()` zurückgefallen.

### Skill-Katalog und `/skill-name`

- Jeder verwaltete Agent ruft im Pre-Step verfügbare Skills ab; nur bei Änderung der Skill-Liste wird ein `<system-reminder>`-Katalog injiziert oder aktualisiert. Einträge haben das Format `- Name: Beschreibung (Ort)`, Beschreibungen werden standardmäßig auf 500 Zeichen gekürzt.
- Der native Modus behält nur Skills in Dateisystemverzeichnissen (Skills in `.asar`-Archiven werden ausgeschlossen); der PTC-Modus behält alle modellaufrufbaren Skills.
- `/skill-name` in Benutzernachrichten (Kleinbuchstaben, Ziffern, Bindestriche) wird in die vollständige Skill-Anweisung expandiert; der Skill muss benutzeraufrufbar sein, gleicher Name und gleiche Form werden nur einmal expandiert.
- Im PTC-Modus lädt `tools.skill({ name })` den vollständigen Skill-Text bedarfsgesteuert; der native Modus stellt das `skill`-Werkzeug nicht bereit, der Katalog nennt den `SKILL.md`-Pfad, den das Modell mit der Shell liest.

### Vollständige Ausgabeprotokolle

Standardverzeichnis: `$DSH_HOME/freehand-like/logs` (oder `~/.dsh/freehand-like/logs`, wenn `DSH_HOME` nicht gesetzt ist).

- Hintergrundjob-Protokoll: `<Ausgabeverzeichnis>/<sessionId>/jobs/<jobId>.log`
  - Kopfzeile enthält `job_id`, `session_id`, `kind`, `started_at`, `tool_call_id` und den Befehl.
  - Der Body schreibt die vollständige Ausgabe fortlaufend per Cursor.
  - Fußzeile enthält `status`, `finished_at`, `exit_code`, `detail`, `cause` und Spill-Sidecar-Pfade.
- Geht der In-Memory-Ringpuffer verloren, werden Host-Spill-Dateien automatisch als Sidecars im selben Verzeichnis kopiert:
  - `<jobId>.stdout.log`
  - `<jobId>.stderr.log`
  - `<jobId>.stream-N.log` bei mehreren Streams
- Reine `run_code`-Ausgaben mit tatsächlicher Ausgabe und ohne Unterwerkzeugaufrufe werden nach `<Ausgabeverzeichnis>/<sessionId>/jobs/run_code-<callId>.log` geschrieben, inklusive Beschreibung, Code und Ausgabe.
- Vor dem ersten Textblock des Werkzeugergebnisses wird ein Protokollhinweis eingefügt:
  - Laufend: `[freehand-like live output: <path>]`
  - Vollständig: `[freehand-like full output: <path>]`
  - Hauptprotokoll unvollständig, aber Sidecar vorhanden: `[freehand-like full output: <sidecar>]` plus `[freehand-like main log (partial): <main>]`
  - Unvollständig und keine Spill-Datei: `[freehand-like output log (incomplete; no spill file): <path>]`
- Protokolldateien werden mit Rechten `0600` erstellt; aktiv beschriebene Dateien werden bei der Bereinigung übersprungen.

### Komprimierung durch Kontext-Pruning (CONTEXT PRUNING)

Die Komprimierung erzeugt keine Übergabezusammenfassung mehr. Stattdessen liefert das Modell einen Behaltplan: Die Liste der auswählbaren Einträge zeigt nur Typnamen in eckigen Klammern (keinen Nachrichtentext), und das Modell liefert nur die zu behaltenden IDs sowie optionale Tool-Zusammenfassungen; das Plugin stellt den Verlauf anhand der IDs aus dem ursprünglichen Inhalt wieder her (User/Tool-Nachrichten behalten ihre ursprünglichen Inhaltsblöcke, Assistant-Nachrichten behalten nur ihren Text; reine Werkzeugaufruf-Assistentenrunden werden automatisch gepaart, bei fehlendem Text wird ein leeres `<|Assistant|>` eingefügt) und ersetzt den ursprünglichen Bereich.

- **Bereich**: beginnt bei der ersten Nicht-System-Nachricht und endet vor dem aufbewahrten jüngsten Ende; die anfängliche Systemnachricht ist nie enthalten, der Bereich trennt kein Werkzeugaufruf/Ergebnis-Paar und behält mindestens die neueste Nachricht.
- **Eingabe**: die Systemnachricht am Sitzungsbeginn, die Werkzeugdefinitionen der aktuellen Anfrage und die ursprünglichen Nachrichten im ausgewählten Bereich, gefolgt von einer Kürzungsanweisung.
- **Kürzungsanweisung**: in `<context-pruning-task>` gehüllt; erklärt Systemwartung, keine Nutzernachricht, schreibgeschützte Daten und kein Antworten/Fortsetzen/Werkzeugaufrufe; listet die auswählbaren Eintrags-IDs und Typnamen (`[Text]`, `[File]`, `[Image]`, `[Tool]`, `[Result]`, `[Assistant]`; neue Blöcke `[<type>]`; kein Nachrichtentext und keine Vorschau; reine Werkzeugaufruf-Assistentenrunden werden nicht separat nummeriert) und verlangt vom Modell nur einen JSON-Plan `{"retain":[{"id":1},{"id":5,"summary":"..."}]}`; IDs steigen ohne Duplikate, nicht gelistete Einträge werden gelöscht, `summary` ist nur für Tool-Einträge erlaubt.
- **Ersetzung**: Das Modell liefert nur den JSON-Plan; das Plugin setzt den behaltenen Verlauf in ursprünglicher Reihenfolge zusammen: User/Tool-Nachrichten behalten ihre ursprünglichen Inhaltsblöcke, Assistant-Nachrichten nur ihre ursprünglichen Textblöcke (ohne Text bleibt ein leeres `<|Assistant|>`-Marker), und eine Tool-Zusammenfassung ersetzt nur den Text des jeweiligen Tool-Eintrags; Typnamen gelangen nie in den endgültigen Verlauf. Innerhalb einer Nachricht wird ein einzelner Zeilenumbruch verwendet, zwischen Rollenwechseln eine Leerzeile; das Ergebnis wird mit nackten `<session-history>`-Tags umschlossen und ersetzt den ursprünglichen Bereich durch eine Nutzernachricht. Eigenständige Rollenmarker- oder `<session-history>`-Zeilen im behaltenen Text werden mit einem führenden Backslash maskiert, damit sie nicht als echte Grenzen gelten.
- **Planprüfung**: Das Plugin prüft den JSON-Plan: `retain` ist nicht leer, `id`-Werte existieren in der auswählbaren Liste und steigen ohne Duplikate, `summary` ist nur für Tool-Einträge erlaubt; der behaltene Verlauf wird in ursprünglicher Reihenfolge zusammengesetzt. Ein ungültiger Plan wird innerhalb derselben Komprimierung mit Feedback bis zu `planRetries` Mal wiederholt; danach schlägt die Komprimierung fehl, keine Ersetzung wird geschrieben und der ursprüngliche Verlauf bleibt erhalten.
- **Auslöser**: Die automatische Komprimierung läuft, wenn der geschätzte Kontext den Auslösepunkt erreicht (Druck) oder tatsächlich überläuft; wenn der Host einen Werkzeugergebnis-Pruner bereitstellt, werden zuerst alte Werkzeugergebnisse gekürzt und danach neu gemessen. Manuelles `/compact` komprimiert den gesamten aktuell komprimierbaren Verlauf.

### Komprimierung und Einstellungsseite

Die Einstellungsseite wird im Einstellungsbereich als **Freehand-ähnlicher Modus** mit Reihenfolge 60 registriert. Das Deaktivieren der UI-Zeile blendet nur die Seite aus; gespeicherte Einstellungen und das Preset selbst bleiben unberührt.

- **Automatische Komprimierung**: standardmäßig an. Im ausgeschalteten Zustand finden keine automatische Druckkomprimierung und keine Überlaufwiederherstellung statt; manuelles `/compact` funktioniert weiterhin.
- **Standardparameter**: Auslöseanteil 100 %, Sicherheitsreserve `max(0, Fenster − 2×Ausgabereserve)`, Aufbewahrung 0, Wiederholungen bei zu großem Ergebnis, bei Überschreitung der Kompressionsanfrage und für den Kompressionsplan jeweils 1; ist das Zusammenfassungslimit nicht explizit gesetzt, wird zuerst die auf derselben Ebene oder global explizit gesetzte Sicherheitsreserve verwendet; nur wenn auch diese fehlt, wird die Ausgabereserve des aktuellen Sitzungsmodells verwendet (bei eigenem Zusammenfassungsmodell dessen Standard-Maximalausgabe).
- **Ausgabereserve O**: bevorzugt `maxTokens` aus dem Request-Header, sonst das Modell-`defaultMaxTokens`; fehlt O oder ist es 0, fällt die Engine auf `floor(Fenster / 3)` zurück und verlangt `0 < O < Fenster`.
- **Auslöser und Aufbewahrung**: Auslöseanteil (%), Sicherheitsreserve (Tokens), wörtlicher Aufbewahrungsanteil (%) oder feste Aufbewahrung (Tokens), Zusammenfassungslimit (Tokens).
- **Zusammenfassung und Wiederholungen**: Zusammenfassungsmodell (Provider/Modell als Paar; bei leerer Angabe in einer Modellkarte wird das in der Karte gewählte Modell verwendet; gibt es keine passende Karte, gilt die explizite globale Einstellung, und ist auch diese leer, das aktuelle Sitzungsmodell), Wiederholungen bei zu großem Ergebnis, Wiederholungen bei Überschreitung der Kompressionsanfrage und Wiederholungen für den Kompressionsplan.
- **Modellüberschreibungen**: eine Komprimierungs-Schemakarte pro Modell; hinzufügen, bearbeiten, entfernen; ist das Zusammenfassungsmodell leer, wird direkt das in der Karte gewählte Modell verwendet, während andere leere Felder zuerst explizite globale Werte und sonst die Standardwerte des jeweiligen Modells erben; bleibt das Zusammenfassungslimit leer, wird zuerst die explizit gesetzte Sicherheitsreserve derselben Modellkarte oder global verwendet und erst danach die Ausgabereserve des Modells.
- **Kontextbudget-Vorschau**: basierend auf dem aktuellen Sitzungsmodell (oder dem Standardmodell des Katalogs) werden Fensterlimit, maximale Modellausgabe, Sicherheitsreserve, Auslöseanteilslinie, tatsächlicher Auslösepunkt, wörtliche Aufbewahrung und Zusammenfassungslimit dargestellt.
  - Nachrichtenbudget = Kontextfenster − maximale Modellausgabe
  - Druckbudget = Nachrichtenbudget − Sicherheitsreserve
  - Tatsächlicher Auslösepunkt = `min(floor(Fenster × Auslöseanteil), Druckbudget)`
  - Wörtliche Aufbewahrung = feste Tokens oder `floor(tatsächlicher Auslösepunkt × Aufbewahrungsanteil)`
  - Warnung, wenn die wörtliche Aufbewahrung nicht kleiner als der tatsächliche Auslösepunkt ist.
- **Speicherverhalten**: Nur explizit ausgefüllte Felder werden in die Konfiguration geschrieben; leere Felder werden per `unset` gelöscht und erben Standardwerte; vor dem Speichern werden Eingaben und Eindeutigkeit der Modellüberschreibungen validiert; bei Konfigurationsrevisionskonflikt wird das Speichern abgelehnt und eine Wiederholung empfohlen.
- **Standard wiederherstellen / Änderungen verwerfen / Einstellungen speichern**: alle Überschreibungen löschen, zum letzten gespeicherten Snapshot zurückkehren bzw. Formularänderungen übermitteln.
- **Cache leeren**: zeigt Dateianzahl, Gesamtgröße, aktive Dateien und Protokollverzeichnisse dieses Plugins; aktualisiert Statistiken; löscht nach Bestätigung nur von diesem Plugin erzeugte Protokolle, überspringt aktive Protokolle und versucht, leere `jobs/`- und Sitzungsverzeichnisse zu entfernen; berührt keine Sitzungen, Einstellungen, Skills oder andere Plugin-Caches.

Backend-APIs der Einstellungsseite:

| Methode | Pfad | Zweck |
| --- | --- | --- |
| `GET` | `/freehand-like-settings/state` | Liefert Modellkatalog, Standardmodell, Protokollstatistik, für das Standardmodell berechnete Komprimierungs-Standardwerte und Fehler |
| `GET` | `/freehand-like-settings/model-info?provider=&model=` | Fragt Kontextfenster und standardmäßige maximale Ausgabe eines Modells ab |
| `POST` | `/freehand-like-settings/clear-logs` | Löscht Protokolle bei Same-Origin-Anfragen und liefert aktualisierte Statistiken |

## Konfiguration

Diese Einstellungen liegen auf den entsprechenden Plugin-Zeilen in `cordis.patch.yml`; Komprimierungsparameter werden über die Einstellungsseite verwaltet.

| Konfigurationspfad | Standard | Wirkung |
| --- | --- | --- |
| `prompt.basePrompt` | `null` | Bei `null` wird das offizielle Minimal-Persona-Präfix gelesen; eine nicht leere Zeichenkette überschreibt es |
| `gate.allowLoadTools` | `true` | Ob MCP-Bedarfslader mit passendem Muster zugelassen werden |
| `gate.loaderPattern` | `^mcp__[A-Za-z0-9_-]+__load_tools$` | Regex für MCP-Loader-Werkzeugnamen |
| `skills.enabled` | `true` | Registriert Skill-Werkzeug, Kataloginjektion und Slash-Expansion |
| `skills.slashInvocation` | `true` | Ob `/skill-name` expandiert wird |
| `skills.maxDescriptionChars` | `500` | Maximale Zeichenzahl der Beschreibung im Skill-Katalog (Minimum 3) |
| `meter.enabled` | `true` | Ob der Token-Meter injiziert wird |
| `meter.includeContextWindow` | `true` | Ob der Meter `/ Kontextfenster` anzeigt |
| `meter.includeCacheWrite` | `false` | Ob der Meter `cache write` anzeigt |
| `output-log.enabled` | `true` | Ob vollständige Ausgabeprotokolle geschrieben werden |
| `output-log.outputDir` | `$DSH_HOME/freehand-like/logs` | Protokollwurzel; relative Pfade werden relativ zum Paketwurzelverzeichnis aufgelöst |

`freehand-like-settings`-Komprimierungsfelder (`auto`, `thresholdRatio`, `headroomTokens`, `retainRatio`, `retainTokens`, `maxTokens`, `planRetries`, `summarizationProvider`, `summarizationModel`, `compactionRetries`, `maxOverflowRetries`, `modelPolicies`) werden von der Einstellungsseite geschrieben und stehen nicht in der festen Standardwerttabelle oben; `auto` ist standardmäßig `true`.

## Kompatibilität und Einschränkungen

- Erfordert DSH `>=0.3.0-rc.2 <1.0.0-0`.
- Keiner der Modi bietet Werkzeuge zum Lesen/Schreiben/Bearbeiten von Textdateien; Datei-E/A muss über die Shell erfolgen.
- Der native Modus stellt `skill`, `load_workspace_dependencies` und `cordis_inspect` nicht bereit; die letzten beiden werden nur im PTC-Modus gemountet.
- `load_workspace_dependencies` wird nur im Desktop-Profil gemountet, wenn die DSH-Primärlaufzeit-Umgebungsvariable `DSH_PRIMARY_RUNTIME` existiert.
- MCP lässt nur Loader passend zu `loaderPattern` zu; andere MCP-Werkzeuge werden vom Gate blockiert.
- Automatische Komprimierung ist standardmäßig an; bei Bedarf auf der Einstellungsseite deaktivieren.
- Die Komprimierung durch Kontext-Pruning schreibt den Verlauf um: Vom Modell gelöschte Fakten, Einschränkungen, Werkzeugergebnisse und Denkprozesse sind nicht mehr sichtbar, und Werkzeugergebnisse können auch gekürzt, zusammengefasst oder umgeschrieben werden, sodass wichtige Details verloren gehen können; Einschränkungen, die dauerhaft bleiben müssen, gehören in Arbeitsbereichsdateien wie `AGENTS.md`.
- Die gekürzte Nachricht muss strikt kleiner als der ersetzte Inhalt sein, sonst schlägt die Komprimierung fehl und es wird keine Ersetzung geschrieben; auch nach Ausschöpfen der Wiederholungen meldet die automatische Komprimierung einen Fehler, wenn der Kontext weiter über dem Auslösepunkt liegt.
- Wird die Kürzungsausgabe bei `maxTokens` abgeschnitten (`MAX_TOKENS`) oder enthält sie Bildausgabe, schlägt die Komprimierung fehl und es wird kein halber Verlauf geschrieben.
- Ist der Kürzungsplan nach `planRetries` Wiederholungen noch ungültig, schlägt die Komprimierung fehl und es wird keine Ersetzung geschrieben; der ursprüngliche Verlauf bleibt erhalten. Jeder fehlgeschlagene Versuch protokolliert seine Nutzung (Input/Output/Cache-Lese-/Cache-Schreib-Tokens), und der endgültige Fehler enthält eine Nutzungszusammenfassung.
- Der wörtliche Aufbewahrungsanteil `retainRatio` muss kleiner als 1 sein, und die feste Aufbewahrung darf den Auslösepunkt nicht erreichen; wenn Sicherheitsreserve und Ausgabereserve das Fenster ausschöpfen (kein Druckbudget übrig), wird die Komprimierungskonfiguration dieses Modells abgelehnt.
- Manuelles `/compact` erfordert ein inaktives Agent; bei offenem Turn oder ausstehender Warteschlangenarbeit wird es abgelehnt.
- Ausgabeprotokolle belegen weiter Speicherplatz; manuell auf der Einstellungsseite bereinigen; aktive Protokolle können nicht gelöscht werden.
- Ist `prompt.basePrompt` gleich `null`, hängt das Plugin vom offiziellen Minimal-Preset ab; fehlen dem Host `@deepseek-ai/dsh-web-app` oder `@deepseek-ai/dsh-sdk-preset` und ist `basePrompt` nicht explizit gesetzt, schlägt das Laden des Plugins fehl.
- Der PTC-Modus hängt von der Eintragsstruktur des offiziellen `PtcToolRegistry` ab; ändert sich die Upstream-Struktur, schlägt das Plugin bei der Aktivierung fehl, statt still zu degradieren.
- Die Prompt-Whitelist filtert eigenständige Guidance-Abschnitte der Host-Werkzeuge (`tool:bash`, `tool:jobs` usw.); Werkzeugbeschreibungen stammen weiterhin aus kompakten Definitionen und `<tool-contract>`, die zugehörigen Verhaltenshinweise gelangen jedoch nicht in den System-Prompt.
- Die Budgetvorschau verwendet direkt das `defaultMaxTokens` des Modells; die Engine fällt bei fehlendem oder 0-Wert auf `floor(Fenster / 3)` zurück, daher können die angezeigten Auslösepunkte abweichen.
- Die Einstellungsseite sendet über das Schemastery-Schema, und die Plugin-Laufzeit validiert strenger nach; schreibt ein manueller Patch eine ungültige Kombination, meldet `/state` die Laufzeit-`validationError` nicht, sodass die Seite „gespeichert“ anzeigen kann, während die Engine die alte Konfiguration beibehält.
- Schlägt eine Gate-Aktualisierung bei `tools/change` fehl, wird die alte Einschränkung zuerst freigegeben und nur eine Warnung protokolliert; verursacht der Host oder ein benutzerdefiniertes Plugin den Fehler, kann der Agent vorübergehend nicht durch die Allowlist eingeschränkt sein.
- Nach einem Reload des `jobs`-Dienstes wird `disposed` in der Output-Log-Closure nicht zurückgesetzt; spätere Protokolle können ausbleiben. Plugin neu laden oder Host neu starten, um die Protokollierung wiederherzustellen.
- Vollständige Ausgabeprotokolle zeichnen Befehle und Rohausgaben auf und können sensible Informationen enthalten; sie sind nur durch Dateirechte `0600` geschützt und müssen auf der Einstellungsseite manuell bereinigt werden.

## Technische Implementierung

### Plugin-Zeilen und Preset-Registrierung

- `cordis.patch.yml` fügt zwei Zeilen ein: `preset-freehand-like` (Einstellungsdienst, HTTP-Routen, native/PTC-Preset-Registrierung) und `freehand-like-settings` (trägt nur die UI-Zeilenrichtlinie der Web-Einstellungsseite).
- `FreehandLikePreset` in `lib/preset.js` führt bei der Initialisierung aus:
  1. Shell-Registrierungsbeobachter installieren;
  2. Einstellungsdienst mounten;
  3. natives Preset registrieren;
  4. über `derivePtcPlugins` die native Root-Registry in der Basis-Plugin-Tabelle durch `ptc-registry` ersetzen und PTC-spezifische Plugins (`workspace-dependencies`, `tool-cordis`) anhängen;
  5. PTC-Preset registrieren;
  6. beim Entladen beide Presets freigeben.
- Auch wenn die Einstellungszeile deaktiviert ist, liest die Preset-Zeile weiterhin Einstellungen aus der Loader-Entry-Konfiguration; Einstellungen bleiben daher wirksam.

### Prompt-Steuerung

- `lib/prompt.js` lokalisiert und parst das offizielle Minimal-Preset-YAML über `createRequire` / `import.meta.resolve` und extrahiert `persona.config.prefix`.
- Ruft `systemPrompt.suppressRuntimeContext()` auf, um den runtime-context-Systemabschnitt des Hosts zu deaktivieren.
- Filtert bei `system-prompt/assemble` mit Prepending-Priorität Abschnitte und behält nur `deployment:persona-prefix`, `behavior:progress-updates`, `tools:sdk`, `ui:deliverable-file-references` (nur PTC, Sätze mit present entfernt) und Abschnitte passend zu `^mcp:.+:tools$`; hält genau ein Persona-Präfix und erzwingt den aufgelösten Text.

### Werkzeug-Gate

- `lib/shell-registry.js` umschließt `tools.register`, zeichnet tatsächliche Werkzeugnamen von Einträgen auf, die von `shell` / `terminals`-Diensten abhängen, und gruppiert sie nach Cordis-Scope; Top-Level-Namen und Scope-Kette werden vereinigt.
- `lib/gate.js` leitet Basisinstrumente aus dem Preset-Loader-Baum ab: Werkzeuge aus `tool-fs`-Konfiguration, die drei Jobs-Werkzeuge, `skill` aus skills, `load_workspace_dependencies` aus `workspace-dependencies` und `cordis_inspect` aus `tool-cordis`.
- Bei jedem `agent/created` und `tools/change` wird für Agenten im aktuellen Preset-Scope die Whitelist berechnet und `agent.ctx.tools.restrict({ allow })` aufgerufen; bei Erstellung strikter Fehler-Rollback, bei Werkzeugänderungen nicht-strikte Wiederholung (3 Versuche).
- Der native Modus schließt `skill`, `load_workspace_dependencies` und `cordis_inspect` über `NATIVE_BLOCKED_TOOLS` aus.

### Kompakte Werkzeugdefinitionen und Werkzeugvertrag

- `lib/ptc-sdk.js`: übernimmt die feste Einleitung des offiziellen `renderToolsSdk`, schneidet am TypeScript-Deklarationszaun ab; rendert kompakte JSON-Schema-→-TypeScript-Typsignaturen selbst; erzeugt zugleich Werkzeug-/Parameter-Annotationstexte.
- `lib/ptc-registry.js`: erbt vom offiziellen `PtcToolRegistry`, ersetzt den modellsichtbaren `run_code`-Eintrag durch eine leere Beschreibung und keine Parameterbeschreibungen; `renderSdk` liefert kompakte Signaturen und speichert Annotationen desselben Bindings-Snapshots in einem Per-Agent-Snapshot.
- `lib/native-registry.js`: erbt vom offiziellen `NativeToolRegistry`, setzt `description: ''` für modellsichtbare Definitionen und entfernt schemaweite `description` rekursiv; Ausführungs-Callbacks bleiben unverändert aus der Originaldefinition, und beim Erstellen eines Vertrags-Snapshots wird die Originaldefinition über die `origin`-Kette oder Namensgleichheit + Parameterstrukturprüfung aufgelöst und Beschreibungen werden wieder ergänzt.
- `lib/tool-contract.js`: liest im `agent/pre-step` den Snapshot desselben Schritts; unterscheidet sich der Digest vom aktuell sichtbaren Vertrag, wird eine `<tool-contract>`-Benutzernachricht angehängt; unterstützt Ersetzungs- und Ungültigkeitshinweise und veröffentlicht nach Komprimierung/Ersetzung über `session.surface.replaceGeneration` neu.

### Skills

- `lib/skills.js` nutzt den Host-`skills`-Dienst und lädt das offizielle `dsh-tool-skill` nicht, um doppelte Skill-Kataloge und doppelte `/name`-Logik zu vermeiden.
- `lib/skill-tool.js` registriert das `skill`-Werkzeug: validiert Skill-Namen, prüft Modellaufrufbarkeit und Verfügbarkeit, liefert `name`, `provider`, `resourceBase` und `content`.
- Kataloginjektion und Slash-Expansion erfolgen beide im `agent/pre-step`; der Katalog-Digest basiert auf SHA-256 und unveränderte Kataloge werden nicht erneut injiziert; Skill-Aufrufnachrichten werden vom Meter-Plugin dedupliziert und ans Ende verschoben.

### Token-Meter

- `lib/meter.js` hängt über den Preset-Scope Listener nur an Agenten dieses Presets.
- Metriken lesen bevorzugt `contextPressure` / `tokenUsage` aus `sessionProjections` und fallen bei Fehlern auf `tokenMeter.measure()` zurück.
- Meter-Nachrichten tragen `source.kind = 'freehand-like-meter'`; wenn der Host nach dem Step runtime-context schreibt, hängt ein Microtask ein spätes Meter für die nächste Anfrage an.
- Im selben Batch werden der offizielle Host-Skill-Katalog (`skill-catalog`), doppelte Skill-Aufrufe und identischer `agent-instructions`-Text entfernt; der eigene Skill-Katalog dieses Plugins (`freehand-like-skill-catalog`) wird hier nicht bereinigt, sondern vom skills-Plugin per Digest gepflegt.

### Ausgabeprotokolle

- `lib/output-log.js` abonniert den Jobs-Ereignisstrom für den aktuellen Preset-Scope.
- Ordnet toolCallId über `session/event` mit `tool/call`, `tool/ptc-dispatch-start` und `job/registered` der jobId zu.
- Liest Ausgabe über `jobs.readAt(jobId, cursor, owner)` inkrementell und schreibt sie ins Protokoll; bei `lossy` wird eine Markierung geschrieben und Spill-Sidecar-Dateien kopiert.
- Fügt im `tools/post-execute` anhand von Job-Status, Sidecars und reinem `run_code`-Fall den Protokollhinweis vor dem ersten Textblock des Werkzeugergebnisses ein.
- `lib/log-cleanup.js` erkennt nur Whitelist-Dateinamen `^[A-Za-z0-9_][A-Za-z0-9._-]*\.log$`, durchläuft nur `<root>/<session>/jobs`, überspringt aktive Dateien und löscht danach, wobei leere Verzeichnisse zurückgewonnen werden.

### Komprimierung, Einstellungen und Internationalisierung

- `lib/compaction.js` erbt vom offiziellen `BasicCompactionEngine` und nutzt `super(ctx, { auto: true })` nur zur Registrierung der automatischen Listener; Druckrichtlinie, Kürzungseingabe, Kürzungsanweisung, Ersetzungsrahmen und manuelle Transaktion werden vollständig vom Plugin übernommen. Der Auto-Komprimierungsschalter wird über `freehandLikeSettings.getEngineConfig().auto` gesteuert; `compactNow` ist nicht vom Auto-Schalter eingeschränkt.
- Der automatische Pfad behandelt nur die Auslöser `pressure` und `context-overflow`; vor dem Auslösen werden, falls der Host `toolResultPruner` bereitstellt, alte Werkzeugergebnisse gekürzt und neu gemessen; ein Bereich wird nur gewählt, wenn der Auslösepunkt weiterhin erreicht ist. Manuelles `/compact` wählt den gesamten komprimierbaren Bereich (Aufbewahrung 0) und läuft in einer Wartungstransaktion.
- `lib/compaction-config.js` berechnet Standardauslöser, Sicherheitsreserve, Zusammenfassungslimit und Aufbewahrung pro Zielmodellfenster/-Ausgabereserve und mischt globale/modellspezifische Überschreibungen; die Aufbewahrung wird aus dem Auslösepunkt abgeleitet (`floor(Auslösepunkt × retainRatio)`) und muss unter dem Auslösepunkt liegen. Passt eine Modellkarte, verwendet ein leeres Zusammenfassungsmodell das Modell der Karte; nur ohne passende Karte wird auf das explizite globale Zusammenfassungsmodell zurückgefallen.
- `lib/compaction.js` baut in `summarize()` den Index der auswählbaren Einträge auf, prüft den Plan mit bis zu `planRetries` Wiederholungen innerhalb derselben Komprimierung und lässt das Plugin die Geschichte aus Originalnachrichten zusammensetzen; `lib/compaction-plan.js` erstellt den Elementindex, parst/validiert Pläne und setzt die Geschichte zusammen; `lib/compaction-prompt.js` liefert die Plan-Kürzungsanweisung und die `<session-history>`-Umschließung; `lib/compaction-messages.js` baut die Kürzungseingabe neu auf und bestimmt das Zusammenfassungsziel; `lib/compaction-transaction.js` übernimmt Auswahl, Sperren, Transaktions-Commit/Rollback und Flush; die Ersetzungsnachricht ist eine Nutzernachricht mit `compactCheckpointSource`, und das Ergebnis wird auf strikte Verkleinerung geprüft. Die Komprimierungsanfrage übernimmt `reasoningEffort` aus dem neuesten Request-Header, sofern vorhanden, damit der Cache-Prefix mit normalen Anfragen übereinstimmt.
- `lib/settings.js` führt strikte Feldvalidierung, paarweise Zusammenfassungsmodell-Validierung und Eindeutigkeitsprüfung von Modellüberschreibungen durch und liefert `overrides` und `engineConfig`; `auto` ist bei fehlender Angabe standardmäßig `true`. Das Plugin nutzt nicht mehr die Standardwerte `0.8 / 65536 / 0.16` des Host-`BasicCompactionEngine` zur Auflösung der Komprimierungsparameter.
- `lib/settings-service.js` stellt den `freehandLikeSettings`-Dienst bereit, behält Validierungsfehler, cached Modellkatalog-/Fensterabfragen (5 Minuten bei Erfolg, 15 Sekunden bei Fehler), registriert Protokollverzeichnisse und aktive Protokolle und unterstützt `loader/volatile-update`-Hot-Reload.
- `lib/settings-route.js` mountet Routen unter `/freehand-like-settings`; POST clear-logs prüft `Sec-Fetch-Site` sowie `Origin`/`Host` auf Same-Origin.
- `client.js` wird als `window.__ModuleLoader__`-Modul geladen und registriert `settings.section`; liest/schreibt Konfiguration über `ctx.configForms`; rendert Budgetbalken, Modellüberschreibungskarten, Validierungshinweise und den Bereinigungsbestätigungsdialog mit React oder nativem DOM-Fallback.
- `locale/*.json`, `locale/preset/*.json`, `locale/settings/*.json` und integrierte `client.js`-Texte decken 8 Sprachen ab: `zh`, `en`, `ja`, `de`, `fr`, `es`, `pt`, `ru`.

### Dateistruktur

| Pfad | Zweck |
| --- | --- |
| `cordis.patch.yml` | Plugin-Zeilen, Preset-Plugin-Tabellen, PTC-spezifische Plugins, Basiskonfiguration |
| `lib/index.js` | UI-Zeileneinstieg `freehand-like-settings` und automatisches Formular-Deaktivieren |
| `lib/preset.js` | Native/PTC-Preset-Registrierung und Einstellungslesen |
| `lib/preset-agents.js` | Preset-Scope-Zuordnung und Hilfsfunktionen für lebende Agenten |
| `lib/prompt.js` | Auflösung des offiziellen Minimal-Persona und System-Prompt-Filter |
| `lib/gate.js` | Werkzeug-Whitelist und `tools.restrict`-Aktualisierung |
| `lib/shell-registry.js` | Beobachtet tatsächlich registrierte shell/terminals-Werkzeugnamen |
| `lib/native-registry.js` | Native kompakte Werkzeug-Registry |
| `lib/ptc-registry.js` / `lib/ptc-sdk.js` | PTC-kompakte Registry, SDK-Signaturen und Vertragsrendering |
| `lib/tool-contract.js` | `<tool-contract>`-Kontextinjektion und Ersetzungshinweise |
| `lib/skills.js` / `lib/skill-tool.js` | Skill-Katalog, Slash-Aufruf und `skill`-Werkzeug |
| `lib/meter.js` | Token-Meter-Injektion und späte runtime-context-Behandlung |
| `lib/output-log.js` | Vollständige Werkzeug-Ausgabeprotokolle und Ergebnis-Hinweise |
| `lib/log-cleanup.js` | Protokoll-Scan, Überspringen aktiver Dateien und Bereinigung |
| `lib/compaction.js` | Komprimierungs-Engine mit Kontext-Pruning, Auto-Schalter und Kürzungsaufruf |
| `lib/compaction-config.js` | Löst Komprimierungsparameter aus Modellfenster/Ausgabereserve auf |
| `lib/compaction-messages.js` | Wiederaufbau der Kürzungseingabe und Bestimmung des Zusammenfassungsziels |
| `lib/compaction-prompt.js` | Plan-Kürzungsanweisung und `<session-history>`-Umschließung |
| `lib/compaction-plan.js` | Index auswählbarer Einträge, Planprüfung und Verlaufszusammensetzung |
| `lib/compaction-transaction.js` | Auswahl, Sperre, Transaktions-Commit/Rollback und Flush |
| `lib/settings-schema.js` | Schemastery-Schema für das Einstellungsformular |
| `lib/settings.js` / `lib/settings-service.js` / `lib/settings-route.js` | Einstellungsvalidierung, Dienst und HTTP-Routen |
| `client.js` | Web-Einstellungsseite |
| `locale/` | Metadaten und Einstellungsseitentexte für 8 Sprachen |

## License

MIT


