# dsh-preset-freehand-like

[简体中文](../README.md) | [English](README.en.md) | [日本語](README.ja.md) | [Deutsch](README.de.md) | [Español](README.es.md) | **Français** | [Português](README.pt.md) | [Русский](README.ru.md)

Plugin de preset d'agent minimal pour DeepSeek Harness (DSH). Une fois activé, les nouvelles sessions ajoutent deux options au sélecteur de presets d'agent :

- **Mode Freehand-like** (`freehand-like`) : utilise directement le shell de la plateforme, les jobs en arrière-plan et `read_image`.
- **Mode Freehand-like PTC** (`freehand-like-ptc`) : n'expose que `run_code` et appelle les mêmes capacités dans des programmes.

Les deux presets incluent un prompt système contrôlé, un catalogue de skills, un compteur de tokens, des journaux complets de sortie des outils, une page de configuration de la compaction et un nettoyage des journaux.

Nécessite DSH : `>=0.3.0-rc.2 <1.0.0-0`.

## Installation et activation

Installez ce répertoire/dépôt depuis la page des plugins DSH ou ajoutez-le à un profil via la CLI :

```bash
dsh plugin --profile <profile> add <répertoire-du-plugin-ou-dépôt>
```

`<profile>` est par exemple `desktop` ou `web`. Après installation et activation, redémarrez ou actualisez DSH, puis, dans une nouvelle session, sélectionnez **Mode Freehand-like** ou **Mode Freehand-like PTC** comme preset d'agent. Le plugin ne modifie pas les autres presets.

## Comportement réel

### Presets et outils disponibles

| Capacité | Mode Freehand-like | Mode Freehand-like PTC |
| --- | --- | --- |
| Outils directs | Shell de la plateforme (Windows : `pwsh`, autres : `bash`), `read_image`, `job_output`, `job_list`, `job_kill`, chargeurs MCP correspondants | `run_code` uniquement |
| Shell | Appel direct | Appeler `tools.pwsh` ou `tools.bash` dans le programme |
| Lecture d'images | `read_image` | `tools.read_image` |
| Jobs en arrière-plan | `job_output` / `job_list` / `job_kill` | `tools.job_output` / `tools.job_list` / `tools.job_kill` |
| Chargement de skills | Pas d'outil `skill` ; le catalogue indique l'emplacement de la skill et les fichiers texte sont lus via le shell | `tools.skill({ name })` |
| Dépendances d'exécution | Non fournies | `tools.load_workspace_dependencies` (monté uniquement sur le profil desktop et si `DSH_PRIMARY_RUNTIME` existe) |
| Inspection de l'API d'exécution | Non fournie | `tools.cordis_inspect` (lecture seule) |
| MCP | N'autorise que les chargeurs à la demande correspondant à `mcp__<server>__load_tools` | Le même chargeur est appelable dans les programmes |
| Lecture/écriture/édition de fichiers | Pas de `read` / `write` / `edit` / `apply_patch` ; les opérations sur fichiers texte passent par le shell | Idem |

Remarques :

- Les deux modes n'activent que `readImage` dans `tool-fs` ; les images sont lisibles, mais la lecture et l'écriture de fichiers texte doivent passer par le shell.
- Les outils shell déjà enregistrés dans le profil de niveau supérieur sont reconnus par leur nom d'enregistrement réel et fusionnés dans la liste blanche ; aucun nom d'outil n'est codé en dur.
- En mode PTC, le modèle ne voit que `run_code` ; les autres capacités n'apparaissent que sous forme de bindings `tools.*` dans les programmes.

### Prompt système

- Par défaut, lit le préfixe de persona du preset minimal officiel de DSH (`@deepseek-ai/dsh-web-app/presets/minimal.patch.yml` ou `@deepseek-ai/dsh-sdk-preset/presets/minimal.patch.yml`).
- Peut être remplacé par un texte fixe via `prompt.basePrompt`.
- Désactive l'injection par défaut de la section système runtime-context de l'hôte.
- Lors de l'assemblage du prompt système, ne conserve que : préfixe de persona (une fois), `behavior:progress-updates` (si l'hôte fournit ce plugin), `tools:sdk` (signatures d'outils PTC), `ui:deliverable-file-references` (PTC uniquement, phrases mentionnant present supprimées) et `mcp:<server>:tools` (indications MCP à la demande). Les sections système supplémentaires injectées par d'autres plugins sont supprimées, y compris les sections de guidance autonomes des outils de l'hôte comme `tool:bash` et `tool:jobs`.

### Contrat d'outils `<tool-contract>`

- Mode natif : dans les définitions d'outils visibles par le modèle, la `description` de premier niveau et les annotations `description` des paramètres sont supprimées ; les types, `required`, `enum`, `const`, `default` et `examples` sont conservés. Les descriptions d'outils et de paramètres sont fournies par un message utilisateur `<tool-contract>` ; ce message ne duplique pas `default`/`examples`.
- Mode PTC : `tools:sdk` ne conserve que le préambule fixe officiel et les signatures de type compactes `declare const tools` (les déclarations officielles `ToolArgsMap`/`ToolOutputMap`/`Image`/`ToolCallError` ne sont pas conservées ; le runtime ne dépend pas de ces types) ; la `description` de `run_code` et les descriptions de ses paramètres sont vides ; les descriptions d'outils et de paramètres, les valeurs par défaut et les exemples vivent dans le message `<tool-contract>`.
- Lorsque l'ensemble d'outils change, le message de contrat est republié avec un avis de remplacement ; lorsque des outils sont supprimés, un avis de retrait est publié ; si la compaction masque l'ancien message de contrat, il est reconstruit à partir de l'instantané actuel des outils à l'étape suivante.
- Le contenu du contrat est dédupliqué par empreinte SHA-256 ; il n'est pas réinjecté s'il est inchangé.

### Compteur de tokens

Une fois par tour, lorsqu'il est déclenché par un message utilisateur, un contexte temporel ou un contexte d'exécution, un `<system-reminder>` est injecté, par exemple :

```text
<system-reminder>
[dsh-meter] turn 1 step 1 | context ~12,345 / 128,000 tokens | in 900 (cached 500) out 120
</system-reminder>
```

- Affiche turn/step, les tokens de contexte estimés, la fenêtre de contexte (optionnelle), les tokens d'entrée (y compris les lectures de cache ; écritures de cache optionnelles) et les tokens de sortie.
- Un seul compteur est injecté par lot ; les invocations de skill en double et les instructions `AGENTS.md` identiques sont supprimées.
- Les messages d'expansion d'invocation de skill sont déplacés après le compteur.
- Ne contient aucun champ de coût ni de temps écoulé.
- La pression de contexte provient de `sessionProjections` ; en cas d'échec, retour à `tokenMeter.measure()`.

### Catalogue de skills et `/skill-name`

- Chaque agent géré récupère les skills disponibles au pre-step ; le catalogue `<system-reminder>` n'est injecté ou mis à jour que lorsque la liste change, avec des entrées au format `- nom: description (emplacement)` et une description tronquée à 500 caractères par défaut.
- Le mode natif ne conserve que les skills dans des répertoires du système de fichiers (exclut les skills dans les archives `.asar`) ; le mode PTC conserve toutes les skills invocables par le modèle.
- `/skill-name` dans les messages utilisateur (lettres minuscules, chiffres, tirets) est développé en instructions complètes de la skill ; la skill doit être invocable par l'utilisateur et le même nom et la même forme ne sont développés qu'une fois.
- En mode PTC, `tools.skill({ name })` charge le texte complet de la skill à la demande ; le mode natif n'expose pas l'outil `skill` et le catalogue indique le chemin `SKILL.md`, que le modèle lit avec le shell.

### Journaux complets de sortie

Répertoire par défaut : `$DSH_HOME/freehand-like/logs` (ou `~/.dsh/freehand-like/logs` si `DSH_HOME` n'est pas défini).

- Journal d'un job en arrière-plan : `<répertoire-de-sortie>/<sessionId>/jobs/<jobId>.log`
  - L'en-tête enregistre `job_id`, `session_id`, `kind`, `started_at`, `tool_call_id` et la commande.
  - Le corps écrit en continu la sortie complète selon le curseur.
  - Le pied enregistre `status`, `finished_at`, `exit_code`, `detail`, `cause` et les chemins des fichiers sidecar spill.
- Lorsque le tampon circulaire en mémoire perd des données, les fichiers spill de l'hôte sont automatiquement copiés dans des sidecars du même répertoire :
  - `<jobId>.stdout.log`
  - `<jobId>.stderr.log`
  - `<jobId>.stream-N.log` en cas de flux multiples
- La sortie pure de `run_code` avec sortie réelle et sans appels de sous-outils est écrite dans `<répertoire-de-sortie>/<sessionId>/jobs/run_code-<callId>.log`, avec description, code et sortie.
- Un avis de journal est inséré avant le premier bloc de texte du résultat d'outil :
  - En cours : `[freehand-like live output: <path>]`
  - Complet : `[freehand-like full output: <path>]`
  - Journal principal partiel mais sidecar présent : `[freehand-like full output: <sidecar>]` plus `[freehand-like main log (partial): <main>]`
  - Incomplet sans fichier spill : `[freehand-like output log (incomplete; no spill file): <path>]`
- Les fichiers de journal sont créés avec les permissions `0600` ; les fichiers actifs en cours d'écriture sont ignorés lors du nettoyage.

### Compaction et page de configuration

La page de configuration est enregistrée dans la zone de configuration sous le nom **Mode Freehand-like**, ordre 60. Désactiver la ligne UI de la page ne fait que masquer la page ; cela n'affecte ni les paramètres enregistrés ni le preset lui-même.

- **Compaction automatique** : désactivée par défaut. Lorsqu'elle est désactivée, aucune compaction automatique par pression, par changement de modèle ni récupération de dépassement n'est effectuée ; `/compact` manuel fonctionne toujours.
- **Paramètres par défaut** : ratio de déclenchement 100 %, marge de sécurité `max(0, fenêtre − 2×réserve de sortie)`, limite de sortie du résumé égale à la réserve de sortie, rétention 0, et 1 chacun pour les tentatives de compaction insuffisante et la récupération de dépassement.
- **Réserve de sortie O** : privilégie `maxTokens` de l'en-tête de requête, sinon le `defaultMaxTokens` du modèle ; si O est absent ou vaut 0, le moteur retombe sur `floor(fenêtre / 3)` et exige `0 < O < fenêtre`.
- **Déclenchement et rétention** : ratio de déclenchement (%), marge de sécurité (tokens), ratio de rétention verbatim (%) ou rétention fixe (tokens), limite de sortie du résumé (tokens).
- **Résumé et tentatives** : modèle de résumé (provider/model choisis par paire), tentatives de compaction insuffisante, tentatives de récupération de dépassement réel.
- **Surcharges par modèle** : une carte de schéma de compaction par modèle ; ajouter, modifier, supprimer ; les champs vides héritent des valeurs globales.
- **Aperçu du budget de contexte** : basé sur le modèle de la session en cours (ou le modèle par défaut du catalogue), dessine la limite de fenêtre, la sortie maximale du modèle, la marge de sécurité, la ligne de ratio de déclenchement, le point de déclenchement réel, la rétention verbatim et la limite de résumé.
  - Budget de messages = fenêtre de contexte − sortie maximale du modèle
  - Budget de pression = budget de messages − marge de sécurité
  - Point de déclenchement réel = `min(floor(fenêtre × ratio de déclenchement), budget de pression)`
  - La rétention verbatim est un nombre fixe de tokens ou `floor(point de déclenchement réel × ratio de rétention)`
  - Affiche un avertissement lorsque la rétention verbatim n'est pas inférieure au point de déclenchement réel.
- **Comportement d'enregistrement** : seuls les champs explicitement remplis sont écrits dans la configuration ; les champs vides utilisent `unset` pour effacer les surcharges et hériter des valeurs par défaut ; les entrées et l'unicité des surcharges par modèle sont validées avant l'enregistrement ; un conflit de révision de configuration refuse l'enregistrement et demande de réessayer.
- **Réinitialiser par défaut / Abandonner les modifications / Enregistrer les paramètres** : effacent toutes les surcharges, reviennent au dernier instantané enregistré et soumettent les modifications du formulaire, respectivement.
- **Vider le cache** : affiche le nombre de fichiers journaux, la taille totale, les fichiers actifs et les répertoires de journaux de ce plugin ; actualise les statistiques ; après confirmation, supprime uniquement les journaux générés par ce plugin, ignore les journaux actifs et tente de supprimer les répertoires `jobs/` et de session vides ; ne touche pas aux sessions, paramètres, skills ou caches d'autres plugins.

API backend de la page de configuration :

| Méthode | Chemin | Rôle |
| --- | --- | --- |
| `GET` | `/freehand-like-settings/state` | Renvoie le catalogue de modèles, le modèle par défaut, les statistiques de journaux, les valeurs par défaut de compaction calculées pour le modèle par défaut et les erreurs |
| `GET` | `/freehand-like-settings/model-info?provider=&model=` | Interroge la fenêtre de contexte et la sortie maximale par défaut d'un modèle |
| `POST` | `/freehand-like-settings/clear-logs` | Nettoie les journaux sur les requêtes de même origine et renvoie les statistiques mises à jour |

## Configuration

Ces paramètres résident sur les lignes de plugin correspondantes dans `cordis.patch.yml` ; les paramètres de compaction sont gérés par la page de configuration.

| Chemin de configuration | Défaut | Effet |
| --- | --- | --- |
| `prompt.basePrompt` | `null` | Avec `null`, lit le préfixe de persona minimal officiel ; une chaîne non vide le remplace |
| `gate.allowLoadTools` | `true` | Autorise ou non les chargeurs MCP à la demande correspondant au motif |
| `gate.loaderPattern` | `^mcp__[A-Za-z0-9_-]+__load_tools$` | Regex des noms d'outils de chargeur MCP |
| `skills.enabled` | `true` | Enregistre l'outil skill, l'injection du catalogue et l'expansion par barre oblique |
| `skills.slashInvocation` | `true` | Développe ou non `/skill-name` |
| `skills.maxDescriptionChars` | `500` | Nombre maximal de caractères de description dans le catalogue de skills (minimum 3) |
| `meter.enabled` | `true` | Injecte ou non le compteur de tokens |
| `meter.includeContextWindow` | `true` | Le compteur affiche-t-il `/ fenêtre de contexte` |
| `meter.includeCacheWrite` | `false` | Le compteur affiche-t-il `cache write` |
| `output-log.enabled` | `true` | Écrit ou non les journaux complets de sortie |
| `output-log.outputDir` | `$DSH_HOME/freehand-like/logs` | Racine des journaux ; les chemins relatifs sont résolus depuis la racine du paquet |

Les champs de compaction de la ligne `freehand-like-settings` (`auto`, `thresholdRatio`, `headroomTokens`, `retainRatio`, `retainTokens`, `maxTokens`, `summarizationProvider`, `summarizationModel`, `compactionRetries`, `maxOverflowRetries`, `modelPolicies`) sont écrits par la page de configuration et ne figurent pas dans le tableau des valeurs par défaut fixes ci-dessus ; `auto` vaut `false` par défaut.

## Compatibilité et limites

- Nécessite DSH `>=0.3.0-rc.2 <1.0.0-0`.
- Aucun des deux modes ne fournit d'outils de lecture/écriture/édition de fichiers texte ; les E/S de fichiers doivent passer par le shell.
- Le mode natif n'expose pas `skill`, `load_workspace_dependencies` ni `cordis_inspect` ; les deux derniers ne sont montés qu'en mode PTC.
- `load_workspace_dependencies` n'est monté que sur le profil desktop lorsque la variable d'environnement d'exécution principale DSH `DSH_PRIMARY_RUNTIME` existe.
- MCP n'autorise que les chargeurs correspondant à `loaderPattern` ; les autres outils MCP sont bloqués par le filtre.
- La compaction automatique est désactivée par défaut ; activez-la dans la page de configuration si nécessaire.
- Les journaux de sortie continuent d'occuper le disque ; nettoyez-les manuellement dans la page de configuration ; les journaux actifs ne peuvent pas être supprimés.
- Lorsque `prompt.basePrompt` vaut `null`, le plugin dépend du preset minimal officiel ; si l'hôte ne dispose ni de `@deepseek-ai/dsh-web-app` ni de `@deepseek-ai/dsh-sdk-preset` et que `basePrompt` n'est pas configuré explicitement, le chargement du plugin échoue.
- Le mode PTC dépend de la structure d'entrée du `PtcToolRegistry` officiel ; si la structure amont change, le plugin échoue à l'activation au lieu de se dégrader silencieusement.
- La liste blanche du prompt filtre les sections de guidance autonomes des outils de l'hôte (`tool:bash`, `tool:jobs`, etc.) ; les descriptions d'outils restent fournies par les définitions compactes et `<tool-contract>`, mais les consignes de comportement correspondantes n'entrent pas dans le prompt système.
- L'aperçu du budget utilise directement `defaultMaxTokens` du modèle ; le moteur retombe sur `floor(fenêtre / 3)` si `defaultMaxTokens` est absent ou vaut 0, les points de déclenchement affichés peuvent donc différer.
- La page de configuration envoie via le schéma Schemastery et le runtime du plugin revalide avec des règles plus strictes ; si un patch manuel écrit une combinaison invalide, `/state` ne renvoie pas la `validationError` d'exécution, la page peut afficher « enregistré » alors que le moteur conserve l'ancienne configuration.
- En cas d'échec du rafraîchissement du filtre sur `tools/change`, l'ancienne restriction est d'abord libérée et seul un avertissement est journalisé ; si l'hôte ou un plugin personnalisé provoque cet échec, l'agent peut temporairement ne plus être contraint par la liste blanche.
- Après rechargement du service `jobs`, le `disposed` de la closure output-log n'est pas réinitialisé ; la journalisation suivante peut s'arrêter. Rechargez le plugin ou redémarrez l'hôte pour récupérer.
- Les journaux complets de sortie enregistrent les commandes et les sorties brutes et peuvent contenir des informations sensibles ; ils ne sont protégés que par les permissions `0600` et doivent être nettoyés manuellement depuis la page de configuration.

## Implémentation technique

### Lignes de plugin et enregistrement des presets

- `cordis.patch.yml` insère deux lignes : `preset-freehand-like` (service de configuration, routes HTTP, enregistrement des presets natif/PTC) et `freehand-like-settings` (porte uniquement la politique de ligne UI de la page de configuration Web).
- `FreehandLikePreset` dans `lib/preset.js`, à l'initialisation :
  1. installe l'observateur d'enregistrement shell ;
  2. monte le service de configuration ;
  3. enregistre le preset natif ;
  4. via `derivePtcPlugins`, remplace le registre racine natif de la table de plugins de base par `ptc-registry`, puis ajoute les plugins réservés à PTC (`workspace-dependencies`, `tool-cordis`) ;
  5. enregistre le preset PTC ;
  6. libère les deux presets au déchargement.
- Même si la ligne de configuration est désactivée, la ligne de preset lit toujours la configuration depuis l'entrée du Loader ; les paramètres restent donc actifs.

### Contrôle du prompt

- `lib/prompt.js` localise et analyse le YAML du preset minimal officiel via `createRequire` / `import.meta.resolve`, en extrayant `persona.config.prefix`.
- Appelle `systemPrompt.suppressRuntimeContext()` pour désactiver la section système runtime-context de l'hôte.
- Sur `system-prompt/assemble` avec priorité prepend, filtre les sections pour ne conserver que `deployment:persona-prefix`, `behavior:progress-updates`, `tools:sdk`, `ui:deliverable-file-references` (PTC uniquement, phrases mentionnant present supprimées) et celles correspondant à `^mcp:.+:tools$` ; conserve un seul préfixe de persona et le force au texte résolu.

### Filtre d'outils

- `lib/shell-registry.js` enveloppe `tools.register`, enregistre les noms réels d'outils enregistrés par les entrées dépendant des services `shell` / `terminals` et les groupe par portée Cordis ; fusionne les noms de niveau supérieur avec la chaîne de portées.
- `lib/gate.js` dérive les outils de base de l'arbre Loader du preset : outils de la configuration `tool-fs`, les trois outils jobs, `skill` de skills, `load_workspace_dependencies` de `workspace-dependencies` et `cordis_inspect` de `tool-cordis`.
- À chaque `agent/created` et `tools/change`, calcule la liste blanche pour les agents de la portée actuelle du preset et appelle `agent.ctx.tools.restrict({ allow })` ; échec strict avec rollback à la création, nouvelles tentatives non strictes (3) aux changements d'outils.
- Le mode natif exclut `skill`, `load_workspace_dependencies` et `cordis_inspect` via `NATIVE_BLOCKED_TOOLS`.

### Définitions d'outils compactes et contrat d'outils

- `lib/ptc-sdk.js` : prend le préambule fixe du `renderToolsSdk` officiel, coupe à la clôture de déclaration TypeScript ; rend lui-même des signatures de type JSON Schema → TypeScript compactes ; génère aussi le texte des annotations outil/paramètre.
- `lib/ptc-registry.js` : étend le `PtcToolRegistry` officiel, remplace l'entrée `run_code` visible par le modèle par une description vide et sans descriptions de paramètres ; `renderSdk` renvoie des signatures compactes et stocke les annotations du même instantané de bindings dans un instantané par agent.
- `lib/native-registry.js` : étend le `NativeToolRegistry` officiel, applique `description: ''` aux définitions visibles par le modèle et supprime récursivement `description` du schéma ; les callbacks d'exécution restent inchangés depuis la définition d'origine ; lors de la capture d'un instantané de contrat, il résout la définition d'origine via la chaîne `origin` ou une correspondance de nom + validation de structure des paramètres, puis réinjecte les descriptions.
- `lib/tool-contract.js` : lit l'instantané de la même étape à `agent/pre-step` ; si l'empreinte diffère du contrat actuellement visible, ajoute un message utilisateur `<tool-contract>` ; prend en charge les avis de remplacement et de retrait, et republie après compaction/remplacement via `session.surface.replaceGeneration`.

### Skills

- `lib/skills.js` réutilise le service `skills` de l'hôte et ne charge pas le `dsh-tool-skill` officiel, évitant les catalogues de skills en double et la logique `/name` en double.
- `lib/skill-tool.js` enregistre l'outil `skill` : valide le nom de la skill, vérifie l'invocabilité par le modèle et la disponibilité, et renvoie `name`, `provider`, `resourceBase` et `content`.
- L'injection du catalogue et l'expansion par barre oblique se font toutes deux dans `agent/pre-step` ; l'empreinte du catalogue est basée sur SHA-256 et les catalogues inchangés ne sont pas réinjectés ; les messages d'invocation de skill sont dédupliqués et déplacés à la fin par le plugin de compteur.

### Compteur de tokens

- `lib/meter.js` attache des listeners uniquement aux agents de ce preset via la portée du preset.
- Les métriques privilégient `contextPressure` / `tokenUsage` de `sessionProjections`, avec repli sur `tokenMeter.measure()` en cas d'échec.
- Les messages de compteur portent `source.kind = 'freehand-like-meter'` ; lorsque l'hôte écrit runtime-context après l'étape, un microtask ajoute un compteur tardif pour la requête suivante.
- Dans le même lot, les catalogues de skills en double, les invocations de skill en double et le texte `agent-instructions` identique sont nettoyés.

### Journaux de sortie

- `lib/output-log.js` s'abonne au flux d'événements jobs de la portée actuelle du preset.
- Associe toolCallId à jobId via `tool/call`, `tool/ptc-dispatch-start` et `job/registered` de `session/event`.
- Utilise `jobs.readAt(jobId, cursor, owner)` pour lire la sortie de façon incrémentale et écrire les journaux ; en cas de `lossy`, écrit un marqueur et copie les fichiers sidecar spill.
- À `tools/post-execute`, insère l'avis de journal avant le premier bloc de texte du résultat d'outil selon l'état du job, les sidecars et le cas `run_code` pur.
- `lib/log-cleanup.js` ne reconnaît que les noms de fichiers de la liste blanche `^[A-Za-z0-9_][A-Za-z0-9._-]*\.log$`, ne parcourt que `<root>/<session>/jobs`, ignore les fichiers actifs, puis supprime et récupère les répertoires vides.

### Compaction, configuration et internationalisation

- `lib/compaction.js` étend le `BasicCompactionEngine` officiel, enregistre les écouteurs automatiques avec `super(ctx, { auto: true })`, puis `refreshEngineConfig()` lit `auto` depuis les paramètres ; l'interrupteur de compaction automatique est contrôlé par `freehandLikeSettings.getEngineConfig().auto` ; `compactNow` n'est pas limité par l'interrupteur automatique.
- `lib/compaction-config.js` calcule le déclenchement, la marge de sécurité, la limite de résumé et la rétention par fenêtre/réserve de sortie du modèle cible et fusionne les surcharges globales/par modèle ; `lib/compaction-prompt.js`, `lib/compaction-messages.js` et `lib/compaction-transaction.js` gèrent l'instruction de compaction, l'entrée de résumé et la transaction.
- `lib/settings.js` effectue une validation stricte des champs, la validation par paire du modèle de résumé et l'unicité des surcharges par modèle, et renvoie `overrides` et `engineConfig` ; `auto` est forcé à `false` s'il n'est pas renseigné. Le plugin n'utilise pas les valeurs par défaut officielles du `BasicCompactionEngine` de l'hôte pour résoudre les paramètres de compaction.
- `lib/settings-service.js` fournit le service `freehandLikeSettings`, conserve les erreurs de validation, met en cache les requêtes de catalogue/fenêtre de modèles (5 minutes en cas de succès, 15 secondes en cas d'échec), enregistre les répertoires de journaux et les journaux actifs, et prend en charge le rechargement à chaud via `loader/volatile-update`.
- `lib/settings-route.js` monte les routes sous le préfixe `/freehand-like-settings` ; le POST clear-logs vérifie l'origine via `Sec-Fetch-Site` et `Origin`/`Host`.
- `client.js` se charge comme module `window.__ModuleLoader__` et enregistre `settings.section` ; lit/soumet la configuration via `ctx.configForms` ; utilise React ou un repli DOM natif pour rendre les barres de budget, les cartes de surcharge par modèle, les avis de validation et la boîte de confirmation de nettoyage.
- `locale/*.json`, `locale/preset/*.json`, `locale/settings/*.json` et les textes intégrés de `client.js` couvrent 8 langues : `zh`, `en`, `ja`, `de`, `fr`, `es`, `pt`, `ru`.

### Arborescence des fichiers

| Chemin | Rôle |
| --- | --- |
| `cordis.patch.yml` | Lignes de plugin, tables de plugins de preset, plugins réservés à PTC, configuration de base |
| `lib/index.js` | Entrée de ligne UI `freehand-like-settings` et désactivation du formulaire automatique |
| `lib/preset.js` | Enregistrement des presets natif/PTC et lecture de la configuration |
| `lib/preset-agents.js` | Appartenance au scope du preset et assistant d'agents vivants |
| `lib/prompt.js` | Résolution de la persona minimal officielle et filtrage du prompt système |
| `lib/gate.js` | Liste blanche d'outils et actualisation de `tools.restrict` |
| `lib/shell-registry.js` | Observe les noms réels d'outils shell/terminals enregistrés |
| `lib/native-registry.js` | Registre compact natif d'outils |
| `lib/ptc-registry.js` / `lib/ptc-sdk.js` | Registre compact PTC, signatures SDK et rendu du contrat |
| `lib/tool-contract.js` | Injection du contexte `<tool-contract>` et avis de remplacement |
| `lib/skills.js` / `lib/skill-tool.js` | Catalogue de skills, invocation par barre oblique et outil `skill` |
| `lib/meter.js` | Injection du compteur de tokens et traitement tardif de runtime-context |
| `lib/output-log.js` | Journaux complets de sortie d'outils et avis de résultat |
| `lib/log-cleanup.js` | Analyse des journaux, omission des fichiers actifs et nettoyage |
| `lib/compaction.js` | Moteur de compaction, interrupteur automatique et appel de résumé |
| `lib/compaction-config.js` | Résout les paramètres de compaction depuis la fenêtre/réserve de sortie du modèle |
| `lib/compaction-messages.js` | Reconstruction de l'entrée de résumé et suppression du reasoning |
| `lib/compaction-prompt.js` | Instruction de compaction et cadrage `<session-history>` |
| `lib/compaction-transaction.js` | Sélection, verrou, commit/rollback de transaction et flush |
| `lib/settings-schema.js` | Schéma Schemastery du formulaire de configuration |
| `lib/settings.js` / `lib/settings-service.js` / `lib/settings-route.js` | Validation de la configuration, service et routes HTTP |
| `client.js` | Page de configuration Web |
| `locale/` | Métadonnées et textes de la page de configuration en 8 langues |

## License

MIT

