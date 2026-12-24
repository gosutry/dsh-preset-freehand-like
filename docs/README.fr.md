# dsh-preset-freehand-like

[简体中文](../README.md) | [English](README.en.md) | [日本語](README.ja.md) | [Deutsch](README.de.md) | [Español](README.es.md) | **Français** | [Português](README.pt.md) | [Русский](README.ru.md)

Suite de presets d’Agent « Freehand-like » pour DSH, proposant deux modes :

| Mode | id | Mode d’appel |
| --- | --- | --- |
| Mode Freehand-like | `freehand-like` | Appel direct natif des outils |
| Mode Freehand-like PTC | `freehand-like-ptc` | Le modèle n’appelle directement que `run_code`, puis invoque les outils via `tools.*` à l’intérieur des programmes |

Les deux modes partagent le même Shell, les jobs en arrière-plan, `read_image`, le chargeur MCP à la demande, les skills, le contrôle du prompt, le compteur de tokens, les journaux de sortie complets et les réglages de compaction.

## Fonctionnalités

- **Mode natif `freehand-like`** : outils shell natifs (comme `bash` / `pwsh`, identifiés par leur nom réellement enregistré), tâches en arrière-plan, `job_output` / `job_list` / `job_kill`, `read_image`, skills du système de fichiers, instructions d’agent et contexte temporel. Le champ `description` des définitions d’outils est déplacé dans `<tool-contract>` (les déclarations enveloppées par un hôte retrouvent la définition d’origine via la chaîne `origin` ou un contrôle même nom + structure des paramètres et y réinjectent les descriptions ; en cas d’échec, un avertissement est émis une fois) ; `default` / `examples` restent dans le schéma natif des paramètres et ne sont pas dupliqués dans le contrat.
- **Mode PTC `freehand-like-ptc`** : remplace le registre racine par le registre PTC compact du plugin. La seule entrée que le modèle voit directement est `run_code` ; les programmes appellent les mêmes outils via les déclarations `tools.*` générées. La section `tools:sdk` du prompt système ne conserve que le cadre d’appel (signatures/types), tandis que les annotations d’outils et de paramètres sont portées par le message de contexte `<tool-contract>`.
- **Prompt contrôlé** : lit par défaut le préfixe de persona du preset minimal officiel, ou peut être remplacé par `prompt.basePrompt`. Le contexte d’exécution de l’hôte est désactivé ; ne restent que la section de persona, les sections de guidage des outils MCP et le cadre d’appel compact `tools:sdk` généré par le plugin. Les annotations d’outils/paramètres sont rendues depuis le même instantané de bindings dans un message de contexte durable `<tool-contract>` : en cas de changement, elles suivent la formulation de remplacement du prompt système ; après masquage par compaction, elles sont reconstruites depuis l’instantané courant.
- **Filtre d’outils** : les racines native et PTC utilisent la même liste d’autorisation (outils de base, outils shell enregistrés dans la portée du preset courant et chargeur MCP à la demande). En PTC, le filtre restreint les bindings `tools.*` dans les programmes.
- **Skills** : injecte automatiquement le catalogue des skills disponibles et ne le met à jour qu’en cas de changement ; l’indication du catalogue donne l’appel réel selon le mode (natif `skill({ name: "<name>" })` ; PTC `await tools.skill({ name: "<name>" })` dans `run_code`) ; prend en charge l’expansion par barre oblique `/skill-name` et fournit un outil de chargement `skill({ name })` (suivant la définition et la sémantique d’appel de l’outil officiel `dsh-tool-skill` ; son catalogue de skills et son traitement `/name` ne sont pas chargés, le catalogue restant géré par ce plugin).
- **Compteur de tokens** : ajoute une ligne `[dsh-meter]` après les messages utilisateur, le contexte temporel ou le contexte d’exécution. Une seule ligne est injectée par lot, et les catalogues de skills, invocations de skills et instructions d’agent en double sont supprimés.
- **Journaux de sortie complets** : les jobs shell sont écrits dans `$DSH_HOME/freehand-like/logs/<session>/jobs/<job>.log`, les fichiers spill sont copiés et le chemin est indiqué dans le résultat. Les sous-appels PTC sont associés par `subCallId` ; seul un `run_code` autonome avec sortie écrit en plus `run_code-*.log`.
- **Réglages de compaction** : la page de réglages permet de configurer l’activation de la compaction automatique, le ratio de déclenchement, la marge de sécurité, la politique de rétention, le modèle de résumé et les remplacements par modèle. Les deux modes partagent la même configuration.
- **Page de réglages et nettoyage** : la page web de réglages visualise le budget de contexte ; l’API de nettoyage ne traite que les fichiers `<session>/jobs/*.log` dans les répertoires de sortie enregistrés par le plugin et ignore les fichiers encore en cours d’écriture.

## Prérequis

- DSH `>=0.3.0-rc.2 <1.0.0-0`
- Node 22 (développement/empaquetage)
- Le plugin n’installe pas de paquets hôtes ; `@deepseek-ai/*` est fourni par DSH, seul le peer optionnel `@deepseek-ai/dsh` est déclaré.

## Installation

Après publication sur npm ou sur un registre privé :

```bash
dsh plugin --profile web add dsh-preset-freehand-like
```

Emballage local depuis les sources :

```bash
pnpm pack
# Puis installer le tgz généré avec : dsh plugin --profile web add <fichier>
```

## Configuration

`cordis.patch.yml` insère deux lignes de composant :

- `freehand-like-settings` : fournit uniquement l’interface web des réglages
- `preset-freehand-like` : fournit le service de réglages et l’API HTTP, et enregistre les deux presets d’Agent

Le `config.plugins` de `preset-freehand-like` est la liste de plugins du mode natif. `lib/preset.js` enregistre `freehand-like`, puis réutilise la même liste en remplaçant uniquement `tool-registry-native` par le registre PTC du plugin (`lib/ptc-registry.js`) pour enregistrer `freehand-like-ptc`. Désactiver `freehand-like-settings` masque seulement la page de réglages ; les deux modes continuent de lire leur configuration.

Le preset `freehand-like` déclare `tool-bash` / `tool-pwsh` selon la plateforme : Windows active `tool-pwsh` par défaut, les autres plateformes activent `tool-bash` par défaut. DSH le fusionne avec les outils shell activés au niveau supérieur ; `shell-registry` enregistre les noms réels des outils, et le filtre ainsi que le journal de sortie utilisent ces noms réels.

```yaml
# Prompt
freehand-like-prompt:
  basePrompt: null          # null signifie lire le préfixe de persona du preset minimal officiel

# Filtre d’outils
freehand-like-gate:
  allowLoadTools: true
  loaderPattern: '^mcp__[A-Za-z0-9_-]+__load_tools$'

# Compteur de tokens
freehand-like-meter:
  enabled: true
  includeContextWindow: true
  includeCacheWrite: false

# Catalogue de skills et invocation par barre oblique
freehand-like-skills:
  enabled: true
  maxDescriptionChars: 500
  slashInvocation: true

# Journaux de sortie complets
freehand-like-output-log:
  enabled: true
  # Si outputDir est omis, $DSH_HOME/freehand-like/logs est utilisé
  # Les chemins relatifs sont résolus par rapport à la racine du paquet
```

Les paramètres de compaction sont configurés sur la page de réglages, puis validés et complétés avec leurs valeurs par défaut par le `BasicCompactionEngine` officiel :

| Champ | Description |
| --- | --- |
| `auto` | Activer la compaction automatique ; `/compact` manuel n’est pas concerné |
| `thresholdRatio` | Ratio de déclenchement de la fenêtre de contexte, `(0, 1]` |
| `headroomTokens` | Marge de sécurité, entier non négatif |
| `retainRatio` / `retainTokens` | Politique de rétention du texte original ; choisir l’un des deux |
| `maxTokens` | Limite de sortie du résumé, entier positif |
| `summarizationProvider` / `summarizationModel` | Modèle de résumé, à indiquer par paire |
| `compactionRetries` | Nombre de tentatives si la cible n’est pas atteinte |
| `maxOverflowRetries` | Nombre de récupérations après un dépassement réel |
| `modelPolicies` | Remplace les champs ci-dessus par `provider + model` |

## API HTTP

La page de réglages utilise les points d’accès de même origine suivants :

| Méthode | Chemin | Description |
| --- | --- | --- |
| `GET` | `/freehand-like-settings/state` | Catalogue de modèles, modèle par défaut, statistiques de journaux, valeurs de compaction par défaut officielles |
| `GET` | `/freehand-like-settings/model-info?provider=&model=` | Fenêtre de contexte et sortie maximale par défaut d’un modèle |
| `POST` | `/freehand-like-settings/clear-logs` | Nettoie les journaux générés par ce plugin ; les requêtes intersites renvoient 403 |

## Arborescence des fichiers

| Fichier | Responsabilité |
| --- | --- |
| `cordis.patch.yml` | Injecte les lignes de la page de réglages, la configuration de base du preset et l’ordre des plugins |
| `lib/index.js` | Ligne hôte de l’interface de réglages et politique automatique des formulaires |
| `lib/preset.js` | Enregistre `freehand-like` / `freehand-like-ptc`, fournit le service de réglages et l’API HTTP |
| `lib/settings-service.js` | Lecture/validation des réglages, mise à jour à chaud, requêtes de modèles et montage des routes |
| `lib/prompt.js` | Préfixe de persona, filtrage du prompt système et conservation de la section PTC |
| `lib/ptc-sdk.js` | Sépare les bindings réels en cadre d’appel `tools:sdk` et texte d’annotations `<tool-contract>` |
| `lib/ptc-registry.js` | Registre PTC racine compact ; met en cache l’instantané de bindings de la même étape et monte l’injection du contrat d’outils |
| `lib/native-registry.js` | Registre natif racine compact ; retire les descriptions, conserve `default` / `examples` ; lors de la capture d’instantanés, retrouve la définition d’origine via la chaîne `origin` ou un contrôle même nom + structure et y réinjecte les descriptions (avertit une fois en cas d’échec), pour `<tool-contract>` |
| `lib/tool-contract.js` | Injection du contexte `<tool-contract>`, avis de remplacement par section (`tools:sdk` / `tools:native`) et reconstruction après compaction |
| `lib/gate.js` | Liste d’autorisation des outils native/PTC et filtre `tools.restrict` |
| `lib/shell-registry.js` | Enregistre les noms réels des outils shell par portée ; partagé par le filtre et le journal de sortie |
| `lib/compaction.js` | Étend le moteur de compaction officiel et connecte les réglages en temps réel |
| `lib/official-compaction.js` | Résout la configuration de compaction par défaut avec le moteur officiel |
| `lib/preset-agents.js` | Détermine si un agent appartient à la portée du preset courant |
| `lib/meter.js` | Injection du compteur de tokens et nettoyage des contextes en double |
| `lib/skills.js` | Injection du catalogue de skills (l’indication donne l’appel selon le mode), expansion `/skill-name` et câblage de l’outil `skill` |
| `lib/skill-tool.js` | Outil `skill({ name })` enregistré dans le plugin selon la définition et la sémantique officielles de `dsh-tool-skill` ; réutilise le catalogue de skills du plugin et `ctx.skills` |
| `lib/output-log.js` | Journaux de sortie complets pour les appels shell et les sous-appels PTC |
| `lib/log-cleanup.js` | Analyse, nettoyage et protection des fichiers journaux actifs |
| `lib/settings-schema.js` | Schéma Schemastery du formulaire de réglages |
| `lib/settings.js` | Lecture, validation et résolution des réglages |
| `lib/settings-route.js` | Routes HTTP de la page de réglages |
| `locale/`, `locale/preset/` | Présentations multilingues des composants pour les lignes racine et preset |
| `client.js` | Interface web de réglages, visualisation du budget et boîte de confirmation du nettoyage |

## Limites de sécurité

- Le filtre n’autorise que les outils de base de l’arbre du preset (y compris `skill` lorsque le composant skills de ce plugin est actif), les outils shell réellement enregistrés dans la portée du preset courant et les chargeurs MCP correspondant à `loaderPattern`. Il n’associe pas les noms d’outils à partir du nom du paquet. En PTC, il restreint les bindings `tools.*` ; `run_code` est l’entrée elle-même.
- Les autres outils montés directement par des plugins hôtes sur la portée de l’agent (par exemple `cua_run_code` lorsque `dsh-cua` est activé) échappent à ce filtre.
- Le nettoyage des journaux ne traite que les fichiers nommés `<session>/jobs/*.log` dans les répertoires de sortie enregistrés par ce plugin ; il ne supprime ni sessions, ni réglages, ni skills, ni autres répertoires.
- Les journaux actifs sont enregistrés via `registerActiveLog` et ignorés lors du nettoyage.
- `/freehand-like-settings/clear-logs` refuse les requêtes intersites.

## Vérification de développement

```bash
find . -path ./node_modules -prune -o -path ./logs -prune -o \
  \( -name '*.js' -o -name '*.mjs' \) -print0 | xargs -0 -n1 node --check
```

## License

MIT

