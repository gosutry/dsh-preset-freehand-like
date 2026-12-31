# dsh-preset-freehand-like

[简体中文](../README.md) | [English](README.en.md) | [日本語](README.ja.md) | **Deutsch** | [Español](README.es.md) | [Français](README.fr.md) | [Português](README.pt.md) | [Русский](README.ru.md)

Ein minimales Agent-Preset-Plugin für DeepSeek Harness (DSH). Nach der Aktivierung bietet die Agent-Preset-Auswahl für neue Sitzungen zwei Optionen:

- **Freehand-ähnlicher Modus** (`freehand-like`): nutzt die Plattform-Shell, Hintergrundjobs und `read_image` direkt.
- **Freehand-ähnlicher PTC-Modus** (`freehand-like-ptc`): stellt nur `run_code` bereit und ruft dieselben Fähigkeiten innerhalb von Programmen auf.

Beide Presets enthalten einen kontrollierten System-Prompt, einen Skill-Katalog, einen Token-Meter, vollständige Werkzeug-Ausgabeprotokolle, Komprimierung durch Kontext-Pruning (CONTEXT PRUNING), eine Einstellungsseite für die Komprimierung und eine Protokollbereinigung.

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

> Inspirationsquelle: <https://github.com/microsoft/FreeHand>

Erfordert DSH: `>=0.3.0-rc.2 <1.0.0-0`.

## Installation und Aktivierung

Installieren Sie dieses Verzeichnis/dieses Repository über die DSH-Plugin-Seite oder fügen Sie es per CLI einem Profil hinzu:

```bash
dsh plugin --profile <profile> add <Plugin-Verzeichnis-oder-Repository>
```

Alternativ können Sie das Plugin direkt von npm über den Paketnamen installieren (ohne Versionsangabe wird die neueste Version installiert):

```bash
dsh plugin --profile <profile> add dsh-preset-freehand-like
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
| MCP | Zulassung über die beiden Schalter der Einstellungsseite: Eager-Server und On-Demand-Server lassen sich getrennt schalten, standardmäßig beide zugelassen; beim Ausschalten von On-Demand werden auch bereits geladene Werkzeuge zurückgenommen | Derselbe Loader und geladene Werkzeuge sind im Programm aufrufbar |
| Datei lesen/schreiben/bearbeiten | Kein `read` / `write` / `edit` / `apply_patch`; Textdateioperationen laufen über die Shell | Ebenso |

Hinweise:

- In beiden Modi ist in `tool-fs` nur `readImage` aktiviert; Bilder können gelesen werden, Textdateien müssen über die Shell gelesen und geschrieben werden.
- Shell-Werkzeuge, die im Top-Level-Profil und im aktuellen Preset-Scope registriert sind, werden anhand ihres tatsächlichen Registrierungsnamens erkannt und in die Whitelist übernommen.
- Im PTC-Modus sieht das Modell nur `run_code`; andere Fähigkeiten erscheinen nur als `tools.*`-Bindings in Programmen.

### System-Prompt

- Standardmäßig wird das Persona-Präfix aus dem offiziellen DSH-Minimal-Preset gelesen (`@deepseek-ai/dsh-web-app/presets/minimal.patch.yml` oder `@deepseek-ai/dsh-sdk-preset/presets/minimal.patch.yml`).
- Kann über `prompt.basePrompt` mit festem Text überschrieben werden.
- Deaktiviert die standardmäßige Injektion des runtime-context-Systemabschnitts des Hosts.
- Beim Zusammenbau des System-Prompts bleiben nur erhalten: Persona-Präfix (einmal), `behavior:progress-updates` (wenn der Host dieses Plugin bereitstellt), `tools:sdk` (PTC-Werkzeugsignaturen), `ui:deliverable-file-references` (nur PTC, Sätze mit present entfernt). Weitere zusätzliche System-Prompt-Abschnitte gehen in `<tool-contract>`.

### Werkzeugvertrag `<tool-contract>`

- Nativer Modus: In modellsichtbaren Werkzeugdefinitionen wird `description` entfernt, das übrige Schema bleibt erhalten; Werkzeug- und Parameterbeschreibungen sowie Verhaltenshinweise liefert `<tool-contract>`.
- PTC-Modus: `tools:sdk` enthält nur die offizielle feste Einleitung und kompakte `declare const tools`-Typsignaturen; die `description` von `run_code` und seine Parameterbeschreibungen sind leer; Werkzeugbeschreibungen, Parameterbeschreibungen, Standardwerte, Beispiele und Verhaltenshinweise stehen in `<tool-contract>`.
- Im eingeschränkten PTC-Modus (`confine`) legen die inneren `tools.*`-Bindings keine Sandbox-Eskalationsparameter pro Aufruf offen (`sandbox_permissions`, `justification` usw.); Eskalationsfelder und gleichnamige `required`-Einträge werden aus dem Binding-Schema entfernt.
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
- Verbietet der Host den Wechsel des Ausführungs-Hosts und ist ein aktueller Host bekannt, behält der Skill-Katalog nur Skills ohne Ort, mit URL oder auf dem aktuellen Host; Skill-Orte tragen kein hostübergreifendes `host`. Ist der Wechsel erlaubt, wird ein fehlendes `host` mit dem lokalen Alias gefüllt.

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

- **Bereich und Eingabe**: von der ersten Nicht-System-Nachricht bis vor den aufbewahrten jüngsten Rest; die anfängliche Systemnachricht ist nie enthalten, der Bereich trennt kein Werkzeugaufruf/Ergebnis-Paar und behält mindestens die neueste Nachricht. Eingabe sind die Systemnachricht, die Werkzeugdefinitionen der Anfrage und die ursprünglichen Nachrichten im Bereich, gefolgt von der Kürzungsanweisung.
- **Listenformat**: `#0` ist `Session start [system]` (mit `<text>`, wenn Text vorhanden ist; auswählbar, aber wird nicht in den behaltenen Verlauf geschrieben); die übrigen Einträge werden in Inhaltsreihenfolge ab `#1` durchnummeriert und mit `Turn x Step y` beschriftet, ohne Nachrichtentext. Rollen verwenden `[system]`, `[user]`, `[assistant]`, `[tool]`; weitere Systemnachrichten werden weiter nummeriert und mit `[system]` beschriftet, ihr Turn/Step ist `Turn ? Step ?`, und wenn sie behalten werden, werden sie als `<|System|>`-Segment in `<session-history>` geschrieben. Typen verwenden `<text>`, `<image>`, `<file>`, `<unknown>` oder einen anderen Typnamen; leerer Text erzeugt kein `<text>`; ein leerer Assistant verwendet `<assistant>`; ein User-Eintrag mit einem `source.kind` außer `user` hängt `<kind:<source.kind>>` an (z. B. `<kind:agent-instructions>`, `<kind:freehand-like-meter>`).
- **Eintragsaufteilung**: Ein Assistant mit Text ist ein eigener `[assistant] <text>`-Eintrag; ein Werkzeugaufruf und sein Ergebnis bilden einen eigenen `[tool]`-Eintrag; bei einem Assistant ohne Text lautet der Werkzeugeintrag `<assistant> [tool]`. Assistant-Text- und Werkzeugeinträge werden getrennt ausgewählt und behalten oder gelöscht.
- **Prompt-Hinweise**: IDs sind nur Nummern der auswählbaren Einträge; Turn/Step ordnet sie dem Nachrichtenschritt zu. Gelöscht werden nur veraltete, wiederholte oder ersetzte Inhalte; weiterhin relevante Werkzeugergebnisse sollten behalten werden, lange davon können mit `summary` komprimiert werden.
- **Plan und Ersetzung**: Das Modell liefert nur einen JSON-Behaltplan; `summary` ist nur für Tool-Einträge und User-Einträge mit `<kind:compact-checkpoint>` erlaubt; Plan- und Wiederholungsregeln bleiben unverändert. Der behaltene Verlauf wird in ursprünglicher Reihenfolge zusammengesetzt und als eine Nutzernachricht in `<session-history>` gehüllt, die den ursprünglichen Bereich ersetzt. Beispiel:
  ```text
  Session start #0 [system] <text>
  Turn 1 Step 1 #1 [user] <image> <text>
  Turn 1 Step 1 #2 [user] <text> <kind:agent-instructions>
  Turn 1 Step 1 #3 [user] <text> <kind:freehand-like-meter>
  Turn 1 Step 1 #4 [assistant] <text>
  Turn 1 Step 1 #5 [tool]
  Turn 1 Step 2 #6 <assistant> [tool]
  ```

### Komprimierung und Einstellungsseite

Die Einstellungsseite wird im Einstellungsbereich als **Freehand-ähnlicher Modus** mit Reihenfolge 60 registriert. Das Deaktivieren der UI-Zeile blendet nur die Seite aus; gespeicherte Einstellungen und das Preset selbst bleiben unberührt.

- **Automatische Komprimierung**: standardmäßig an. Im ausgeschalteten Zustand finden keine automatische Druckkomprimierung und keine Überlaufwiederherstellung statt; manuelles `/compact` funktioniert weiterhin; endet eine Anfrage mit `max-tokens`-Abschneidung und gibt es komprimierbaren Verlauf, wird sie erneut gesendet (begrenzt durch `maxOverflowRetries`), ohne vor dem erneuten Senden zu komprimieren. Der Hauptschalter wirkt sofort beim Umschalten; er wird nicht mit „Einstellungen speichern“ gesendet und ändert die übrigen Komprimierungseinstellungen nicht.
- **MCP-Werkzeugfreigabe**: zwei Schalter, die beim Umschalten sofort wirken (standardmäßig beide an, nicht mit „Einstellungen speichern“ gesendet). Eager-Server freigeben steuert, ob die Werkzeuge eines Eager-Servers direkt in die Werkzeugliste gelangen; On-Demand-Server freigeben steuert, ob der Loader eines On-Demand-Servers nutzbar ist; beim Ausschalten werden Loader und bereits geladene Werkzeuge zurückgenommen.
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
| `gate.allowLoadTools` | `true` | Hauptschalter für MCP: ausgeschaltet werden beide MCP-Arten nicht zugelassen; die beiden Einstellungsseiten-Schalter wirken nur, solange er an ist |
| `gate.loaderPattern` | `^mcp__[A-Za-z0-9_-]+__load_tools$` | Regex für MCP-Loader-Werkzeugnamen (Rückfall, um On-Demand-Server zu erkennen, wenn die Konfiguration nicht verfügbar ist) |
| `skills.enabled` | `true` | Registriert Skill-Werkzeug, Kataloginjektion und Slash-Expansion |
| `skills.slashInvocation` | `true` | Ob `/skill-name` expandiert wird |
| `skills.maxDescriptionChars` | `500` | Maximale Zeichenzahl der Beschreibung im Skill-Katalog (Minimum 3) |
| `meter.enabled` | `true` | Ob der Token-Meter injiziert wird |
| `meter.includeContextWindow` | `true` | Ob der Meter `/ Kontextfenster` anzeigt |
| `meter.includeCacheWrite` | `false` | Ob der Meter `cache write` anzeigt |
| `output-log.enabled` | `true` | Ob vollständige Ausgabeprotokolle geschrieben werden |
| `output-log.outputDir` | `$DSH_HOME/freehand-like/logs` | Protokollwurzel; relative Pfade werden relativ zum Paketwurzelverzeichnis aufgelöst |

`freehand-like-settings`-Komprimierungsfelder (`auto`, `thresholdRatio`, `headroomTokens`, `retainRatio`, `retainTokens`, `maxTokens`, `planRetries`, `summarizationProvider`, `summarizationModel`, `compactionRetries`, `maxOverflowRetries`, `modelPolicies`) werden von der Einstellungsseite geschrieben und stehen nicht in der festen Standardwerttabelle oben; `auto` ist standardmäßig `true`. Außerdem enthält die Zeile die MCP-Freigabefelder (`mcpAllowEager`, `mcpAllowOnDemand`), die von den beiden Schaltern der Einstellungsseite sofort geschrieben werden und standardmäßig `true` sind.

## Kompatibilität und Einschränkungen

- Erfordert DSH `>=0.3.0-rc.2 <1.0.0-0`.
- Keine zusätzlichen npm-`dependencies`; Host-Pakete sind als optionale `peerDependencies` deklariert und werden vom DSH-Host bereitgestellt.
- Keiner der Modi bietet Werkzeuge zum Lesen/Schreiben/Bearbeiten von Textdateien; Datei-E/A muss über die Shell erfolgen.
- Der native Modus stellt `skill`, `load_workspace_dependencies` und `cordis_inspect` nicht bereit; die letzten beiden werden nur im PTC-Modus gemountet.
- `load_workspace_dependencies` wird nur im Desktop-Profil gemountet, wenn die DSH-Primärlaufzeit-Umgebungsvariable `DSH_PRIMARY_RUNTIME` existiert.
- MCP-Werkzeuge folgen den beiden Schaltern der Einstellungsseite: Eager-Server und On-Demand-Server lassen sich getrennt umschalten und sind standardmäßig beide zugelassen; wird On-Demand ausgeschaltet, werden Loader und bereits geladene Werkzeuge zurückgenommen; wenn die Konfiguration nicht verfügbar ist, dient das Loader-Werkzeug zur Erkennung von On-Demand.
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
- Eigenständige Verhaltenshinweise der Host-Werkzeuge gehen in `<tool-contract>`.
- Die Budgetvorschau verwendet das `defaultMaxTokens` des Modells; die Engine reserviert für die Ausgabe bevorzugt das `maxTokens` des Request-Headers, daher weichen die Auslösepunkte ab, wenn beide voneinander abweichen.
- Die Einstellungsseite sendet über das Schemastery-Schema, und die Plugin-Laufzeit validiert strenger nach; schreibt ein manueller Patch eine ungültige Kombination, meldet `/state` die Laufzeit-`validationError` nicht, sodass die Seite „gespeichert“ anzeigen kann, während die Engine die alte Konfiguration beibehält.
- Schlägt eine Gate-Aktualisierung bei `tools/change` fehl, wird die alte Einschränkung zuerst freigegeben und nur eine Warnung protokolliert; verursacht der Host oder ein benutzerdefiniertes Plugin den Fehler, kann der Agent vorübergehend nicht durch die Allowlist eingeschränkt sein.
- Nach einem Reload des `jobs`-Dienstes wird `disposed` in der Output-Log-Closure nicht zurückgesetzt; spätere Protokolle können ausbleiben. Plugin neu laden oder Host neu starten, um die Protokollierung wiederherzustellen.
- Vollständige Ausgabeprotokolle zeichnen Befehle und Rohausgaben auf und können sensible Informationen enthalten; sie sind nur durch Dateirechte `0600` geschützt und müssen auf der Einstellungsseite manuell bereinigt werden.

## Technische Implementierung

### Plugin-Zeilen und Preset-Registrierung

- `cordis.patch.yml` fügt zwei Zeilen ein: `preset-freehand-like` (Einstellungsdienst, HTTP-Routen, native/PTC-Preset-Registrierung) und `freehand-like-settings` (trägt nur die UI-Zeilenrichtlinie der Web-Einstellungsseite).
- `FreehandLikePreset` in `lib/preset.js` führt bei der Initialisierung aus:
  1. Shell-Registrierungsbeobachter und System-Prompt-Abschnittbeobachter installieren;
  2. Einstellungsdienst mounten;
  3. natives Preset registrieren;
  4. über `derivePtcPlugins` die native Root-Registry in der Basis-Plugin-Tabelle durch `ptc-registry` ersetzen und PTC-spezifische Plugins (`workspace-dependencies`, `tool-cordis`) anhängen;
  5. PTC-Preset registrieren;
  6. beim Entladen beide Presets freigeben.
- Auch wenn die Einstellungszeile deaktiviert ist, liest die Preset-Zeile weiterhin Einstellungen aus der Loader-Entry-Konfiguration; Einstellungen bleiben daher wirksam.

### Prompt-Steuerung

- `lib/prompt.js` lokalisiert und parst das offizielle Minimal-Preset-YAML über `createRequire` / `import.meta.resolve` und extrahiert `persona.config.prefix`.
- Ruft `systemPrompt.suppressRuntimeContext()` auf, um den runtime-context-Systemabschnitt des Hosts zu deaktivieren.
- Filtert bei `system-prompt/assemble` mit Prepending-Priorität Abschnitte und behält nur `deployment:persona-prefix`, `behavior:progress-updates`, `tools:sdk`, `ui:deliverable-file-references` (nur PTC, Sätze mit present entfernt); hält genau ein Persona-Präfix und erzwingt den aufgelösten Text.

### Werkzeug-Gate

- `lib/shell-registry.js` umschließt `tools.register` und `systemPrompt.section`: zeichnet tatsächliche Shell-Werkzeugnamen auf (nach Cordis-Scope gruppiert, Top-Level-Namen mit der Scope-Kette vereinigt) sowie Zugehörigkeit und Text der Verhaltenshinweis-Abschnitte `tool:*` / `mcp:<server>:tools`.
- `lib/mcp-modes.js` liest den eager/on-demand-Modus jedes MCP-Servers (Konfigurationszeile `toolLoading`, dann `mcpManager`) und die beiden Schalter der Einstellungsseite; Gate und native/PTC-Wurzelregistries teilen diese Entscheidung.
- `lib/gate.js` leitet Basisinstrumente aus dem Preset-Loader-Baum ab: Werkzeuge aus `tool-fs`-Konfiguration, die drei Jobs-Werkzeuge, `skill` aus skills, `load_workspace_dependencies` aus `workspace-dependencies` und `cordis_inspect` aus `tool-cordis`.
- Bei jedem `agent/created` und `tools/change` wird für Agenten im aktuellen Preset-Scope die Whitelist berechnet und `agent.ctx.tools.restrict({ allow })` aufgerufen; bei Erstellung strikter Fehler-Rollback, bei Werkzeugänderungen nicht-strikte Wiederholung (3 Versuche); abonniert außerdem `freehandLikeSettings` und berechnet bei Einstellungsänderungen neu.
- Der native Modus schließt `skill`, `load_workspace_dependencies` und `cordis_inspect` über `NATIVE_BLOCKED_TOOLS` aus.

### Kompakte Werkzeugdefinitionen und Werkzeugvertrag

- `lib/ptc-sdk.js`: übernimmt die feste Einleitung des offiziellen `renderToolsSdk`, schneidet am TypeScript-Deklarationszaun ab; rendert kompakte JSON-Schema-→-TypeScript-Typsignaturen selbst; erzeugt zugleich Werkzeug-/Parameter-Annotationen und Verhaltenshinweise (`- guidance:`-Einträge). Stellt der Host `projectBindingSchema` bereit, wird dieser Export mit `confine` verwendet; andernfalls wird `projectToolSchema` verwendet und unter `confine` werden Eskalationsfelder sowie gleichnamige `required`-Einträge gemäß den `ESCALATION_SCHEMA_FIELDS` des Hosts rekursiv entfernt (bei Fehlschlag des Lesens mit `sandbox_permissions`, `justification` als Rückfall).
- `lib/ptc-registry.js`: erbt vom offiziellen `PtcToolRegistry`, ersetzt den modellsichtbaren `run_code`-Eintrag durch eine leere Beschreibung und keine Parameterbeschreibungen; `renderSdk` liefert kompakte Signaturen und speichert Annotationen desselben Bindings-Snapshots in einem Per-Agent-Snapshot; `bindings` / `declaredBindings` filtern nach den MCP-Schaltern, und der Vertrags-Snapshot wird nach `system-prompt/assemble` mit den tatsächlichen sections neu aufgebaut.
- `lib/native-registry.js`: erbt vom offiziellen `NativeToolRegistry`, setzt `description: ''` für modellsichtbare Definitionen und entfernt schemaweite `description` rekursiv, und filtert `get` / `getAll` nach den MCP-Schaltern; Ausführungs-Callbacks bleiben unverändert aus der Originaldefinition, und während `system-prompt/assemble` wird die Originaldefinition über die `origin`-Kette oder Namensgleichheit + Parameterstrukturprüfung aufgelöst und ein Vertrags-Snapshot erzeugt (inkl. Verhaltenshinweise, Section-Name `tools:native`).
- `lib/tool-contract.js`: liest im `agent/pre-step` den Snapshot desselben Schritts; unterscheidet sich der Digest vom aktuell sichtbaren Vertrag, wird eine `<tool-contract>`-Benutzernachricht angehängt; unterstützt Ersetzungs- und Ungültigkeitshinweise und veröffentlicht nach Komprimierung/Ersetzung über `session.surface.replaceGeneration` neu (PTC-Section-Name `tools:sdk`, nativ `tools:native`).

### Skills

- `lib/skills.js` nutzt den Host-`skills`-Dienst und lädt das offizielle `dsh-tool-skill` nicht, um doppelte Skill-Kataloge und doppelte `/name`-Logik zu vermeiden.
- `lib/skill-tool.js` registriert das `skill`-Werkzeug: validiert Skill-Namen, prüft Modellaufrufbarkeit und Verfügbarkeit, liefert `name`, `provider`, `resourceBase` und `content`.
- `lib/host-policy.js`: `canSwitchHosts` verwendet `execHostPolicy.canSwitchHosts(session)`, wenn vorhanden; andernfalls liest es `toolExecHosts.allowHostSwitch`; ist beides nicht vorhanden, gibt es `true` zurück; bei einer Ausnahme im Aufruf wird eine Warnung protokolliert und `false` zurückgegeben. `localHostAlias` nimmt `toolExecHosts.localAlias`, dann `execHostPolicy.localAlias`, dann `execHosts.localAlias`. `skills.js` / `skill-tool.js` teilen `usableSkill` und `locatedResourceBase`: ist ein aktueller Host bekannt und Wechsel verboten, tragen Abfragen `hostIsOnlyMachine: true`, und nur Skills ohne `resourceBase`, mit `kind: 'url'` oder mit einem Verzeichnis-Host gleich dem aktuellen Host werden zugelassen; Verzeichnisorte lassen `host` bei verbotenem Wechsel weg und behalten bei erlaubtem Wechsel den ursprünglichen Host oder füllen ihn aus dem lokalen Alias.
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
- Die In-Memory-Zuordnungstabellen `logRecords`, `jobPaths` und `pendingCallIds` behalten jeweils höchstens die letzten 4096 Einträge.
- `lib/log-cleanup.js` erkennt nur Whitelist-Dateinamen `^[A-Za-z0-9_][A-Za-z0-9._-]*\.log$`, durchläuft nur `<root>/<session>/jobs`, überspringt aktive Dateien und löscht danach, wobei leere Verzeichnisse zurückgewonnen werden. Der Einstellungsdienst scannt und bereinigt asynchron über `scanOwnedLogsAsync` / `clearOwnedLogsAsync`.

### Komprimierung, Einstellungen und Internationalisierung

- lib/compaction.js definiert FreehandLikeCompactionEngine, die von der offiziellen öffentlichen Service-Basisklasse CompactionEngine erbt; lib/compaction-runtime.js registriert die automatischen Listener (agent/pre-step, agent/status, session/event, agent/request-error, agent/request-finish), ohne das private this.config des Hosts zu lesen oder zu schreiben; Druckrichtlinie, Kürzungseingabe, Kürzungsanweisung, Ersetzungsrahmen und manuelle Transaktion werden vollständig vom Plugin übernommen. Der Auto-Komprimierungsschalter wird über `freehandLikeSettings.getEngineConfig().auto` gesteuert; `compactNow` ist nicht vom Auto-Schalter eingeschränkt.
- Der automatische Pfad besteht aus fünf Listener-Einstiegspunkten: `agent/pre-step` behandelt bei aktiviertem Auto Modellwechsel und reguläre `pressure`-Komprimierung — bei einem Wechsel führt es Druckkomprimierung anhand des Ziel-Request-Headers aus und wirft bei Fehlschlag `MODEL_SWITCH_COMPACTION_FAILED` unter Beibehaltung des ursprünglichen Modells, ohne Wechsel löst es Komprimierung beim regulären Druck aus; `agent/status` (idle) und `session/event` (`assistant/message`) leeren `overflowRetries`; `agent/request-error` behandelt bei aktiviertem Auto die `CONTEXT_WINDOW_EXCEEDED`-Wiederherstellung; `agent/request-finish` behandelt sowohl die `CONTEXT_WINDOW_EXCEEDED`-Wiederherstellung als auch das erneute Senden bei `max-tokens`-Abschneidung, der Abschneidungszweig prüft den Auto-Schalter nicht und ruft vor dem erneuten Senden `compactIfNeeded` auf (bei ausgeschaltetem Auto direkt `null`). Stellt der Host `toolResultPruner` bereit, werden vor dem Auslösen alte Werkzeugergebnisse gekürzt und neu gemessen: Der Druckpfad wählt einen Bereich nur, wenn der Auslösepunkt weiterhin erreicht ist, während die Kontextüberlauf-Wiederherstellung direkt einen komprimierbaren Bereich wählt. Manuelles `/compact` wählt den gesamten komprimierbaren Bereich (Aufbewahrung 0) und läuft in einer Wartungstransaktion.
- `lib/compaction-config.js` berechnet Standardauslöser, Sicherheitsreserve, Zusammenfassungslimit und Aufbewahrung pro Zielmodellfenster/-Ausgabereserve und mischt globale/modellspezifische Überschreibungen; die Aufbewahrung wird aus dem Auslösepunkt abgeleitet (`floor(Auslösepunkt × retainRatio)`) und muss unter dem Auslösepunkt liegen. Passt eine Modellkarte, verwendet ein leeres Zusammenfassungsmodell das Modell der Karte; nur ohne passende Karte wird auf das explizite globale Zusammenfassungsmodell zurückgefallen.
- `lib/compaction.js` baut in `summarize()` den Index der auswählbaren Einträge auf, prüft den Plan mit bis zu `planRetries` Wiederholungen innerhalb derselben Komprimierung und lässt das Plugin die Geschichte aus Originalnachrichten zusammensetzen; `lib/compaction-plan.js` erstellt den Elementindex, parst/validiert Pläne und setzt die Geschichte zusammen; `lib/compaction-prompt.js` liefert die Plan-Kürzungsanweisung (mit Element-IDs/Turn-Step, Behalten von Werkzeugergebnissen und `summary`-Komprimierungshinweisen) und die `<session-history>`-Umschließung; `lib/compaction-messages.js` baut die Kürzungseingabe neu auf und bestimmt das Zusammenfassungsziel; `lib/compaction-transaction.js` übernimmt Auswahl, Sperren, Transaktions-Commit/Rollback und Flush; die Ersetzungsnachricht ist eine Nutzernachricht mit `compactCheckpointSource`, und das Ergebnis wird auf strikte Verkleinerung geprüft. Die Komprimierungsanfrage übernimmt `reasoningEffort` aus dem neuesten Request-Header, sofern vorhanden, damit der Cache-Prefix mit normalen Anfragen übereinstimmt.
- `lib/settings.js` führt strikte Feldvalidierung, paarweise Zusammenfassungsmodell-Validierung und Eindeutigkeitsprüfung von Modellüberschreibungen durch und liefert `overrides` und `engineConfig`; `auto` ist bei fehlender Angabe standardmäßig `true`. Die Komprimierungsparameter werden vom Plugin anhand von Modellkapazität und expliziten Einstellungen aufgelöst.
- `lib/settings-service.js` stellt den `freehandLikeSettings`-Dienst bereit, behält Validierungsfehler, cached Modellkatalog-/Fensterabfragen (5 Minuten bei Erfolg, 15 Sekunden bei Fehler), MCP-Schalterabfrage (`getMcpPolicy`), registriert Protokollverzeichnisse und aktive Protokolle und unterstützt `loader/volatile-update`-Hot-Reload.
- `lib/settings-route.js` mountet Routen unter `/freehand-like-settings`; POST clear-logs prüft `Sec-Fetch-Site` sowie `Origin`/`Host` auf Same-Origin.
- `client.js` wird als `window.__ModuleLoader__`-Modul geladen und registriert `settings.section`; liest/schreibt Konfiguration über `ctx.configForms`; rendert Budgetbalken, Modellüberschreibungskarten, Validierungshinweise und den Bereinigungsbestätigungsdialog mit React (ohne React wird die Einstellungsseite nicht registriert).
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
| `lib/mcp-modes.js` | MCP-Lademodi und Freigabeschalter-Prüfung |
| `lib/shell-registry.js` | Beobachtet Shell-Werkzeugnamen und Zugehörigkeit von Verhaltenshinweis-Abschnitten |
| `lib/native-registry.js` | Native kompakte Werkzeug-Registry und Vertrags-Snapshots |
| `lib/ptc-registry.js` / `lib/ptc-sdk.js` | PTC-kompakte Registry, SDK-Signaturen und Vertragsrendering (inkl. Verhaltenshinweise) |
| `lib/tool-contract.js` | `<tool-contract>`-Kontextinjektion und Ersetzungshinweise (PTC `tools:sdk` / nativ `tools:native`) |
| `lib/skills.js` / `lib/skill-tool.js` | Skill-Katalog, Slash-Aufruf und `skill`-Werkzeug |
| `lib/host-policy.js` | Ausführungs-Host-Richtlinie und Anpassung von Skill-Orten |
| `lib/meter.js` | Token-Meter-Injektion und späte runtime-context-Behandlung |
| `lib/output-log.js` | Vollständige Werkzeug-Ausgabeprotokolle und Ergebnis-Hinweise |
| `lib/log-cleanup.js` | Protokoll-Scan, Überspringen aktiver Dateien und Bereinigung |
| `lib/compaction.js` | Komprimierungs-Engine mit Kontext-Pruning, Auto-Schalter und Kürzungsaufruf |
| `lib/compaction-runtime.js` | Automatische Komprimierungs-Listener und Wiederholungsbudget |
| `lib/compaction-config.js` | Löst Komprimierungsparameter aus Modellfenster/Ausgabereserve auf |
| `lib/compaction-messages.js` | Wiederaufbau der Kürzungseingabe und Bestimmung des Zusammenfassungsziels |
| `lib/compaction-prompt.js` | Plan-Kürzungsanweisung und `<session-history>`-Umschließung |
| `lib/compaction-plan.js` | Index auswählbarer Einträge, Planprüfung und Verlaufszusammensetzung |
| `lib/compaction-transaction.js` | Auswahl, Sperre, Transaktions-Commit/Rollback und Flush |
| `lib/settings-schema.js` | Schemastery-Schema für das Einstellungsformular |
| `lib/settings.js` / `lib/settings-service.js` / `lib/settings-route.js` | Einstellungsvalidierung, Dienst und HTTP-Routen |
| `client.js` | Web-Einstellungsseite |
| `locale/` | Metadaten und Einstellungsseitentexte für 8 Sprachen |

Der Quellbaum enthält `client-src/01-runtime.js` bis `07-app.js` und `scripts/build-client.mjs`, womit `client.js` gebaut wird; das veröffentlichte Paket enthält nur `client.js`.

## License

MIT
