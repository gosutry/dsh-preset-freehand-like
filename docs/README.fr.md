# dsh-preset-freehand-like

[简体中文](../README.md) | [English](README.en.md) | [日本語](README.ja.md) | [Deutsch](README.de.md) | [Español](README.es.md) | **Français** | [Português](README.pt.md) | [Русский](README.ru.md)

Plugin de preset d'agent minimal pour DeepSeek Harness (DSH). Une fois activé, les nouvelles sessions ajoutent deux options au sélecteur de presets d'agent :

- **Mode Freehand-like** (`freehand-like`) : utilise directement le shell de la plateforme, les jobs en arrière-plan et `read_image`.
- **Mode Freehand-like PTC** (`freehand-like-ptc`) : n'expose que `run_code` et appelle les mêmes capacités dans des programmes.

Les deux presets incluent un prompt système contrôlé, un catalogue de skills, un compteur de tokens, des journaux complets de sortie des outils, une compaction par élagage du contexte (CONTEXT PRUNING), une page de configuration de la compaction et un nettoyage des journaux.

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

> Source d’inspiration : <https://github.com/microsoft/FreeHand>

Nécessite DSH : `>=0.3.0-rc.2 <1.0.0-0`.

## Installation et activation

Installez ce répertoire/dépôt depuis la page des plugins DSH ou ajoutez-le à un profil via la CLI :

```bash
dsh plugin --profile <profile> add <répertoire-du-plugin-ou-dépôt>
```

Vous pouvez aussi l'installer directement depuis npm par son nom de paquet (sans indiquer de version, la dernière version est installée) :

```bash
dsh plugin --profile <profile> add dsh-preset-freehand-like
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
| MCP | Autorise selon les deux interrupteurs de la page de réglages : les serveurs eager et les serveurs on-demand peuvent être activés séparément, tous deux autorisés par défaut ; désactiver on-demand retire aussi les outils déjà chargés | Le même chargeur et les outils chargés sont appelables dans les programmes |
| Lecture/écriture/édition de fichiers | Pas de `read` / `write` / `edit` / `apply_patch` ; les opérations sur fichiers texte passent par le shell | Idem |

Remarques :

- Les deux modes n'activent que `readImage` dans `tool-fs` ; les images sont lisibles, mais la lecture et l'écriture de fichiers texte doivent passer par le shell.
- Les outils shell enregistrés dans le profil de niveau supérieur et dans la portée actuelle du preset sont reconnus par leur nom d'enregistrement réel et fusionnés dans la liste blanche.
- En mode PTC, le modèle ne voit que `run_code` ; les autres capacités n'apparaissent que sous forme de bindings `tools.*` dans les programmes.

### Prompt système

- Par défaut, lit le préfixe de persona du preset minimal officiel de DSH (`@deepseek-ai/dsh-web-app/presets/minimal.patch.yml` ou `@deepseek-ai/dsh-sdk-preset/presets/minimal.patch.yml`).
- Peut être remplacé par un texte fixe via `prompt.basePrompt`.
- Désactive l'injection par défaut de la section système runtime-context de l'hôte.
- Lors de l'assemblage du prompt système, ne conserve que : préfixe de persona (une fois), `behavior:progress-updates` (si l'hôte fournit ce plugin), `tools:sdk` (signatures d'outils PTC), `ui:deliverable-file-references` (PTC uniquement, phrases mentionnant present supprimées). Les autres sections système supplémentaires vont dans `<tool-contract>`.

### Contrat d'outils `<tool-contract>`

- Mode natif : dans les définitions d'outils visibles par le modèle, `description` est retirée, le reste du schéma est conservé ; les descriptions d'outils et de paramètres et les consignes de comportement sont fournies par `<tool-contract>`.
- Mode PTC : `tools:sdk` ne conserve que le préambule fixe officiel et les signatures de type compactes `declare const tools` ; la `description` de `run_code` et les descriptions de ses paramètres sont vides ; les descriptions d'outils et de paramètres, les valeurs par défaut, les exemples et les consignes de comportement vont dans `<tool-contract>`.
- En mode PTC restreint (`confine`), les bindings internes `tools.*` n'exposent pas de paramètres d'escalade de sandbox par appel (`sandbox_permissions`, `justification`, etc.) ; les champs d'escalade et les entrées `required` de même nom sont retirés du schéma de binding.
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
- Lorsque l'hôte interdit de changer d'hôte d'exécution et qu'un hôte courant est connu, le catalogue de skills ne conserve que les skills sans emplacement, avec URL ou sur l'hôte courant ; les emplacements de skill ne portent pas de `host` inter-hôtes. Si le changement est autorisé, un `host` manquant est complété par l'alias local.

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

### Compaction par élagage du contexte (CONTEXT PRUNING)

- **Plage et entrée** : du premier message non système jusqu'avant la queue récente conservée ; le message système initial n'est jamais inclus, la plage ne coupe pas une paire appel/résultat et conserve au moins le message le plus récent. L'entrée est le message système, les définitions d'outils de la requête et les messages d'origine de la plage, suivis de l'instruction d'élagage.
- **Format de liste** : `#0` est `Session start [system]` (avec `<text>` s'il a du texte ; sélectionnable mais n'est pas écrit dans l'historique conservé) ; les autres éléments sont numérotés consécutivement à partir de `#1` dans l'ordre du contenu et étiquetés `Turn x Step y`, sans le texte du message. Les rôles utilisent `[system]`, `[user]`, `[assistant]`, `[tool]` ; les autres messages système poursuivent la numérotation et sont étiquetés `[system]`, avec `Turn ? Step ?` comme tour/étape, et lorsqu'ils sont conservés ils sont écrits comme un segment `<|System|>` dans `<session-history>`. Les types utilisent `<text>`, `<image>`, `<file>`, `<unknown>` ou un autre nom de type ; un texte vide n'émet pas `<text>` ; un assistant vide utilise `<assistant>` ; un élément User dont le `source.kind` n'est pas `user` ajoute `<kind:<source.kind>>` à la fin (par exemple `<kind:agent-instructions>`, `<kind:freehand-like-meter>`).
- **Découpage des éléments** : un assistant avec texte est un élément `[assistant] <text>` distinct ; un appel d'outil et son résultat forment un élément `[tool]` distinct ; sans texte pour l'assistant, l'élément d'outil est `<assistant> [tool]`. Les éléments de texte d'assistant et d'outil sont sélectionnés et conservés ou supprimés séparément.
- **Indications du prompt** : les ids ne sont que des numéros d'éléments sélectionnables, Turn/Step correspondant à l'étape du message ; la suppression se limite au contenu obsolète, répété ou remplacé ; les résultats d'outils encore pertinents doivent être conservés, les longs pouvant être compressés avec `summary`.
- **Plan et remplacement** : le modèle renvoie uniquement un plan JSON de rétention ; `summary` n'est autorisé que pour les éléments Tool et les éléments User étiquetés `<kind:compact-checkpoint>` ; les règles de plan et de nouvelle tentative sont inchangées. L'historique conservé est réassemblé dans l'ordre d'origine et enveloppé dans `<session-history>` comme un message utilisateur remplaçant la plage d'origine. Exemple :
  ```text
  Session start #0 [system] <text>
  Turn 1 Step 1 #1 [user] <image> <text>
  Turn 1 Step 1 #2 [user] <text> <kind:agent-instructions>
  Turn 1 Step 1 #3 [user] <text> <kind:freehand-like-meter>
  Turn 1 Step 1 #4 [assistant] <text>
  Turn 1 Step 1 #5 [tool]
  Turn 1 Step 2 #6 <assistant> [tool]
  ```

### Compaction et page de configuration

La page de configuration est enregistrée dans la zone de configuration sous le nom **Mode Freehand-like**, ordre 60. Désactiver la ligne UI de la page ne fait que masquer la page ; cela n'affecte ni les paramètres enregistrés ni le preset lui-même.

- **Compaction automatique** : activée par défaut. Lorsqu'elle est désactivée, aucune compaction automatique par pression ni récupération de dépassement n'est effectuée ; `/compact` manuel fonctionne toujours ; lorsqu'une requête se termine par une troncature `max-tokens` et qu'un historique compactable existe, elle est renvoyée (dans la limite de `maxOverflowRetries`) sans compaction avant ce renvoi. L'interrupteur principal s'applique immédiatement au changement ; il n'est pas envoyé par « Enregistrer les paramètres » et n'affecte pas les autres réglages de compaction.
- **Accès aux outils MCP** : deux interrupteurs appliqués immédiatement (tous deux activés par défaut, non envoyés par « Enregistrer les paramètres »). Autoriser les serveurs eager contrôle si les outils d'un serveur eager entrent directement dans la liste d'outils ; Autoriser les serveurs on-demand contrôle si le chargeur d'un serveur on-demand est utilisable — le désactiver retire aussi le chargeur et les outils déjà chargés.
- **Paramètres par défaut** : ratio de déclenchement 100 %, marge de sécurité `max(0, fenêtre − 2×réserve de sortie)`, rétention 0, et 1 chacun pour les tentatives en cas de résultat trop volumineux, de dépassement de la requête de compaction et du plan de compaction ; si la limite de sortie du résumé n'est pas définie explicitement, la marge de sécurité définie explicitement au même niveau ou globalement est utilisée en priorité ; ce n'est qu'en son absence que la réserve de sortie du modèle de la session en cours est utilisée (ou la sortie maximale par défaut du modèle de résumé si un modèle distinct est configuré).
- **Réserve de sortie O** : privilégie `maxTokens` de l'en-tête de requête, sinon le `defaultMaxTokens` du modèle ; si O est absent ou vaut 0, le moteur retombe sur `floor(fenêtre / 3)` et exige `0 < O < fenêtre`.
- **Déclenchement et rétention** : ratio de déclenchement (%), marge de sécurité (tokens), ratio de rétention verbatim (%) ou rétention fixe (tokens), limite de sortie du résumé (tokens).
- **Résumé et tentatives** : modèle de résumé (provider/model choisis par paire ; laissé vide dans une carte par modèle, il utilise le modèle sélectionné dans cette carte ; sans carte correspondante, il utilise le réglage global explicite et, s'il est aussi vide, le modèle de la session en cours), tentatives en cas de résultat trop volumineux, tentatives en cas de dépassement de la requête de compaction et tentatives du plan de compaction.
- **Surcharges par modèle** : une carte de schéma de compaction par modèle ; ajouter, modifier, supprimer ; si le modèle de résumé est vide, le modèle sélectionné dans la carte est utilisé directement, tandis que les autres champs vides héritent d'abord des valeurs globales explicites, sinon des valeurs par défaut propres à ce modèle ; si la limite de sortie du résumé est vide, la marge de sécurité explicite de la même carte de modèle ou globale est utilisée d'abord, puis la réserve de sortie du modèle.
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
| `gate.allowLoadTools` | `true` | Interrupteur principal MCP : désactivé, aucune des deux catégories d'outils MCP n'est autorisée ; les deux interrupteurs de la page de configuration n'agissent que s'il est activé |
| `gate.loaderPattern` | `^mcp__[A-Za-z0-9_-]+__load_tools$` | Regex des noms d'outils de chargeur MCP (repli pour détecter les serveurs on-demand lorsque la configuration est indisponible) |
| `skills.enabled` | `true` | Enregistre l'outil skill, l'injection du catalogue et l'expansion par barre oblique |
| `skills.slashInvocation` | `true` | Développe ou non `/skill-name` |
| `skills.maxDescriptionChars` | `500` | Nombre maximal de caractères de description dans le catalogue de skills (minimum 3) |
| `meter.enabled` | `true` | Injecte ou non le compteur de tokens |
| `meter.includeContextWindow` | `true` | Le compteur affiche-t-il `/ fenêtre de contexte` |
| `meter.includeCacheWrite` | `false` | Le compteur affiche-t-il `cache write` |
| `output-log.enabled` | `true` | Écrit ou non les journaux complets de sortie |
| `output-log.outputDir` | `$DSH_HOME/freehand-like/logs` | Racine des journaux ; les chemins relatifs sont résolus depuis la racine du paquet |

Les champs de compaction de la ligne `freehand-like-settings` (`auto`, `thresholdRatio`, `headroomTokens`, `retainRatio`, `retainTokens`, `maxTokens`, `planRetries`, `summarizationProvider`, `summarizationModel`, `compactionRetries`, `maxOverflowRetries`, `modelPolicies`) sont écrits par la page de configuration et ne figurent pas dans le tableau des valeurs par défaut fixes ci-dessus ; `auto` vaut `true` par défaut. La ligne contient aussi les champs d'accès MCP (`mcpAllowEager`, `mcpAllowOnDemand`), écrits immédiatement par les deux interrupteurs de la page de configuration, tous deux à `true` par défaut.

## Compatibilité et limites

- Nécessite DSH `>=0.3.0-rc.2 <1.0.0-0`.
- Aucune `dependencies` npm supplémentaire ; les paquets de l'hôte sont déclarés comme `peerDependencies` optionnelles fournies par l'hôte DSH.
- Aucun des deux modes ne fournit d'outils de lecture/écriture/édition de fichiers texte ; les E/S de fichiers doivent passer par le shell.
- Le mode natif n'expose pas `skill`, `load_workspace_dependencies` ni `cordis_inspect` ; les deux derniers ne sont montés qu'en mode PTC.
- `load_workspace_dependencies` n'est monté que sur le profil desktop lorsque la variable d'environnement d'exécution principale DSH `DSH_PRIMARY_RUNTIME` existe.
- Les outils MCP suivent les deux interrupteurs de la page de configuration : les serveurs eager et on-demand se règlent séparément et sont autorisés par défaut ; désactiver on-demand retire aussi le chargeur et les outils déjà chargés ; lorsque la configuration est indisponible, l'outil de chargeur sert à détecter on-demand.
- La compaction automatique est activée par défaut ; désactivez-la dans la page de configuration si nécessaire.
- La compaction par élagage du contexte réécrit l'historique : les faits, contraintes, résultats d'outils et raisonnements supprimés par le modèle ne sont plus visibles, et les résultats d'outils peuvent aussi être raccourcis, résumés ou réécrits, de sorte que des détails importants peuvent être perdus ; les contraintes à conserver durablement doivent être écrites dans des fichiers de l'espace de travail comme `AGENTS.md`.
- Le message élagué doit être strictement plus petit que le contenu remplacé, sinon la compaction échoue et aucun remplacement n'est écrit ; la compaction automatique signale aussi une erreur si le contexte reste au-dessus du point de déclenchement après épuisement des tentatives.
- Si la sortie d'élagage est tronquée à `maxTokens` (`MAX_TOKENS`) ou contient une image, la compaction échoue et aucun historique partiel n'est écrit.
- Si le plan d'élagage reste invalide après `planRetries` tentatives, la compaction échoue, aucun remplacement n'est écrit et l'historique d'origine est conservé. Chaque tentative échouée journalise son usage (tokens d'entrée/sortie/lecture et écriture de cache), et l'erreur finale inclut un résumé d'usage.
- Le ratio de rétention littérale `retainRatio` doit être inférieur à 1, et la rétention fixe ne doit pas atteindre le point de déclenchement ; si la marge de sécurité et la réserve de sortie épuisent la fenêtre (plus de budget de pression), la configuration de compaction de ce modèle est rejetée.
- Le `/compact` manuel exige un agent inactif ; il est rejeté si un tour est ouvert ou si du travail en file d'attente est en attente.
- Les journaux de sortie continuent d'occuper le disque ; nettoyez-les manuellement dans la page de configuration ; les journaux actifs ne peuvent pas être supprimés.
- Lorsque `prompt.basePrompt` vaut `null`, le plugin dépend du preset minimal officiel ; si l'hôte ne dispose ni de `@deepseek-ai/dsh-web-app` ni de `@deepseek-ai/dsh-sdk-preset` et que `basePrompt` n'est pas configuré explicitement, le chargement du plugin échoue.
- Le mode PTC dépend de la structure d'entrée du `PtcToolRegistry` officiel ; si la structure amont change, le plugin échoue à l'activation au lieu de se dégrader silencieusement.
- Les consignes de comportement autonomes des outils de l'hôte vont dans `<tool-contract>`.
- L'aperçu du budget utilise le `defaultMaxTokens` du modèle ; le moteur réserve la sortie en privilégiant le `maxTokens` de l'en-tête de requête, les points de déclenchement diffèrent donc lorsque les deux divergent.
- La page de configuration envoie via le schéma Schemastery et le runtime du plugin revalide avec des règles plus strictes ; si un patch manuel écrit une combinaison invalide, `/state` ne renvoie pas la `validationError` d'exécution, la page peut afficher « enregistré » alors que le moteur conserve l'ancienne configuration.
- En cas d'échec du rafraîchissement du filtre sur `tools/change`, l'ancienne restriction est d'abord libérée et seul un avertissement est journalisé ; si l'hôte ou un plugin personnalisé provoque cet échec, l'agent peut temporairement ne plus être contraint par la liste blanche.
- Après rechargement du service `jobs`, le `disposed` de la closure output-log n'est pas réinitialisé ; la journalisation suivante peut s'arrêter. Rechargez le plugin ou redémarrez l'hôte pour récupérer.
- Les journaux complets de sortie enregistrent les commandes et les sorties brutes et peuvent contenir des informations sensibles ; ils ne sont protégés que par les permissions `0600` et doivent être nettoyés manuellement depuis la page de configuration.

## Implémentation technique

### Lignes de plugin et enregistrement des presets

- `cordis.patch.yml` insère deux lignes : `preset-freehand-like` (service de configuration, routes HTTP, enregistrement des presets natif/PTC) et `freehand-like-settings` (porte uniquement la politique de ligne UI de la page de configuration Web).
- `FreehandLikePreset` dans `lib/preset.js`, à l'initialisation :
  1. installe l'observateur d'enregistrement shell et l'observateur de sections du prompt système ;
  2. monte le service de configuration ;
  3. enregistre le preset natif ;
  4. via `derivePtcPlugins`, remplace le registre racine natif de la table de plugins de base par `ptc-registry`, puis ajoute les plugins réservés à PTC (`workspace-dependencies`, `tool-cordis`) ;
  5. enregistre le preset PTC ;
  6. libère les deux presets au déchargement.
- Même si la ligne de configuration est désactivée, la ligne de preset lit toujours la configuration depuis l'entrée du Loader ; les paramètres restent donc actifs.

### Contrôle du prompt

- `lib/prompt.js` localise et analyse le YAML du preset minimal officiel via `createRequire` / `import.meta.resolve`, en extrayant `persona.config.prefix`.
- Appelle `systemPrompt.suppressRuntimeContext()` pour désactiver la section système runtime-context de l'hôte.
- Sur `system-prompt/assemble` avec priorité prepend, filtre les sections pour ne conserver que `deployment:persona-prefix`, `behavior:progress-updates`, `tools:sdk`, `ui:deliverable-file-references` (PTC uniquement, phrases mentionnant present supprimées) ; conserve un seul préfixe de persona et le force au texte résolu.

### Filtre d'outils

- `lib/shell-registry.js` enveloppe `tools.register` et `systemPrompt.section` : enregistre les noms réels d'outils shell (groupés par portée Cordis, fusionnant les noms de niveau supérieur avec la chaîne de portées) ainsi que le propriétaire et le texte des sections de consignes de comportement `tool:*` / `mcp:<server>:tools`.
- `lib/mcp-modes.js` lit le mode eager/on-demand de chaque serveur MCP (ligne de configuration `toolLoading`, puis `mcpManager`) et les deux interrupteurs de la page de configuration ; le filtre et les registres racines natif/PTC partagent cette décision.
- `lib/gate.js` dérive les outils de base de l'arbre Loader du preset : outils de la configuration `tool-fs`, les trois outils jobs, `skill` de skills, `load_workspace_dependencies` de `workspace-dependencies` et `cordis_inspect` de `tool-cordis`.
- À chaque `agent/created` et `tools/change`, calcule la liste blanche pour les agents de la portée actuelle du preset et appelle `agent.ctx.tools.restrict({ allow })` ; échec strict avec rollback à la création, nouvelles tentatives non strictes (3) aux changements d'outils ; s'abonne aussi à `freehandLikeSettings` et recalcule lors des changements de configuration.
- Le mode natif exclut `skill`, `load_workspace_dependencies` et `cordis_inspect` via `NATIVE_BLOCKED_TOOLS`.

### Définitions d'outils compactes et contrat d'outils

- `lib/ptc-sdk.js` : prend le préambule fixe du `renderToolsSdk` officiel, coupe à la clôture de déclaration TypeScript ; rend lui-même des signatures de type JSON Schema → TypeScript compactes ; génère aussi les annotations outil/paramètre et les consignes de comportement (entrées `- guidance:`). Si l'hôte fournit `projectBindingSchema`, cet export est utilisé avec `confine` ; sinon `projectToolSchema` est utilisé, et sous `confine` les champs d'escalade et les entrées `required` de même nom sont retirés récursivement selon les `ESCALATION_SCHEMA_FIELDS` de l'hôte (repli sur `sandbox_permissions`, `justification` en cas d'échec de lecture).
- `lib/ptc-registry.js` : étend le `PtcToolRegistry` officiel, remplace l'entrée `run_code` visible par le modèle par une description vide et sans descriptions de paramètres ; `renderSdk` renvoie des signatures compactes et stocke les annotations du même instantané de bindings dans un instantané par agent ; `bindings` / `declaredBindings` filtrent selon les interrupteurs MCP, et l'instantané de contrat est reconstruit après `system-prompt/assemble` avec les sections réelles.
- `lib/native-registry.js` : étend le `NativeToolRegistry` officiel, applique `description: ''` aux définitions visibles par le modèle et supprime récursivement `description` du schéma, et filtre `get` / `getAll` selon les interrupteurs MCP ; les callbacks d'exécution restent inchangés depuis la définition d'origine, et lors de `system-prompt/assemble` il résout la définition d'origine via la chaîne `origin` ou une correspondance de nom + validation de structure des paramètres, puis génère un instantané de contrat (y compris consignes de comportement, nom de section `tools:native`).
- `lib/tool-contract.js` : lit l'instantané de la même étape à `agent/pre-step` ; si l'empreinte diffère du contrat actuellement visible, ajoute un message utilisateur `<tool-contract>` ; prend en charge les avis de remplacement et de retrait, et republie après compaction/remplacement via `session.surface.replaceGeneration` (nom de section PTC `tools:sdk`, natif `tools:native`).

### Skills

- `lib/skills.js` réutilise le service `skills` de l'hôte et ne charge pas le `dsh-tool-skill` officiel, évitant les catalogues de skills en double et la logique `/name` en double.
- `lib/skill-tool.js` enregistre l'outil `skill` : valide le nom de la skill, vérifie l'invocabilité par le modèle et la disponibilité, et renvoie `name`, `provider`, `resourceBase` et `content`.
- `lib/host-policy.js` : `canSwitchHosts` utilise `execHostPolicy.canSwitchHosts(session)` lorsqu'il existe ; sinon il lit `toolExecHosts.allowHostSwitch` ; si aucun n'existe il renvoie `true` ; en cas d'exception lors de l'appel il consigne un avertissement et renvoie `false`. `localHostAlias` prend `toolExecHosts.localAlias`, puis `execHostPolicy.localAlias`, puis `execHosts.localAlias`. `skills.js` / `skill-tool.js` partagent `usableSkill` et `locatedResourceBase` : lorsqu'un hôte courant existe et que le changement est interdit, les requêtes portent `hostIsOnlyMachine: true`, et seules sont autorisées les skills sans `resourceBase`, avec `kind: 'url'` ou dont l'hôte de répertoire égale l'hôte courant ; les emplacements de répertoire omettent `host` lorsque le changement est interdit et, lorsqu'il est autorisé, conservent l'hôte d'origine ou le complètent par l'alias local.
- L'injection du catalogue et l'expansion par barre oblique se font toutes deux dans `agent/pre-step` ; l'empreinte du catalogue est basée sur SHA-256 et les catalogues inchangés ne sont pas réinjectés ; les messages d'invocation de skill sont dédupliqués et déplacés à la fin par le plugin de compteur.

### Compteur de tokens

- `lib/meter.js` attache des listeners uniquement aux agents de ce preset via la portée du preset.
- Les métriques privilégient `contextPressure` / `tokenUsage` de `sessionProjections`, avec repli sur `tokenMeter.measure()` en cas d'échec.
- Les messages de compteur portent `source.kind = 'freehand-like-meter'` ; lorsque l'hôte écrit runtime-context après l'étape, un microtask ajoute un compteur tardif pour la requête suivante.
- Dans le même lot, le catalogue officiel de skills de l'hôte (`skill-catalog`), les invocations de skill en double et le texte `agent-instructions` identique sont supprimés ; le catalogue propre à ce plugin (`freehand-like-skill-catalog`) n'est pas nettoyé ici et est maintenu par le plugin skills selon son empreinte.

### Journaux de sortie

- `lib/output-log.js` s'abonne au flux d'événements jobs de la portée actuelle du preset.
- Associe toolCallId à jobId via `tool/call`, `tool/ptc-dispatch-start` et `job/registered` de `session/event`.
- Utilise `jobs.readAt(jobId, cursor, owner)` pour lire la sortie de façon incrémentale et écrire les journaux ; en cas de `lossy`, écrit un marqueur et copie les fichiers sidecar spill.
- À `tools/post-execute`, insère l'avis de journal avant le premier bloc de texte du résultat d'outil selon l'état du job, les sidecars et le cas `run_code` pur.
- Les tables d'association en mémoire `logRecords`, `jobPaths` et `pendingCallIds` conservent chacune au plus les 4096 dernières entrées.
- `lib/log-cleanup.js` ne reconnaît que les noms de fichiers de la liste blanche `^[A-Za-z0-9_][A-Za-z0-9._-]*\.log$`, ne parcourt que `<root>/<session>/jobs`, ignore les fichiers actifs, puis supprime et récupère les répertoires vides. Le service de configuration analyse et nettoie de façon asynchrone via `scanOwnedLogsAsync` / `clearOwnedLogsAsync`.

### Compaction, configuration et internationalisation

- lib/compaction.js définit FreehandLikeCompactionEngine, qui étend la classe de service publique officielle CompactionEngine ; lib/compaction-runtime.js enregistre les écouteurs automatiques (agent/pre-step, agent/status, session/event, agent/request-error, agent/request-finish) sans lire ni écrire le this.config privé de l'hôte ; la politique de pression, l'entrée d'élagage, l'instruction d'élagage, le cadrage de remplacement et la transaction manuelle sont pris en charge par le plugin. L'interrupteur de compaction automatique est contrôlé par `freehandLikeSettings.getEngineConfig().auto` ; `compactNow` n'est pas limité par l'interrupteur automatique.
- Le chemin automatique comporte cinq points d'écoute : `agent/pre-step` gère le changement de modèle et la compaction `pressure` normale lorsque auto est activé — en cas de changement, il effectue une compaction par pression avec l'en-tête de requête cible et, en cas d'échec, lève `MODEL_SWITCH_COMPACTION_FAILED` en conservant le modèle d'origine ; sans changement, il déclenche la compaction sur pression normale ; `agent/status` (idle) et `session/event` (`assistant/message`) vident `overflowRetries` ; `agent/request-error` gère la récupération `CONTEXT_WINDOW_EXCEEDED` lorsque auto est activé ; `agent/request-finish` gère à la fois la récupération `CONTEXT_WINDOW_EXCEEDED` et le renvoi en cas de troncature `max-tokens`, la branche de troncature ne vérifie pas l'interrupteur auto et appelle `compactIfNeeded` avant le renvoi (avec auto désactivé, elle renvoie directement `null`). Si l'hôte fournit `toolResultPruner`, les anciens résultats d'outils sont élagués puis remesurés avant le déclenchement : le chemin de pression ne sélectionne une plage que si le point de déclenchement est toujours atteint, tandis que la récupération de dépassement de contexte sélectionne directement une plage compactable. Le `/compact` manuel sélectionne toute la plage compactable (rétention 0) et s'exécute dans une transaction de maintenance.
- `lib/compaction-config.js` calcule le déclenchement, la marge de sécurité, la limite de résumé et la rétention par fenêtre/réserve de sortie du modèle cible et fusionne les surcharges globales/par modèle ; la rétention est dérivée du point de déclenchement (`floor(point de déclenchement × retainRatio)`) et doit rester inférieure au point de déclenchement. Lorsqu'une carte par modèle correspond, un modèle de résumé vide utilise le modèle de la carte ; ce n'est qu'en l'absence de carte correspondante qu'il retombe sur le modèle de résumé global explicite.
- `lib/compaction.js` construit l'index des éléments sélectionnables dans `summarize()`, valide le plan avec jusqu'à `planRetries` tentatives dans la même compaction et laisse le plugin assembler l'historique depuis les messages d'origine ; `lib/compaction-plan.js` construit l'index, analyse/valide les plans et assemble l'historique ; `lib/compaction-prompt.js` fournit l'instruction d'élagage par plan (comprenant ids d'élément/Turn-Step, conservation des résultats d'outils et guide de compression par `summary`) et l'enveloppe `<session-history>` ; `lib/compaction-messages.js` reconstruit l'entrée d'élagage et résout la cible de résumé ; `lib/compaction-transaction.js` gère la sélection, le verrou, le commit/rollback de transaction et le flush ; le message de remplacement est un message utilisateur portant `compactCheckpointSource`, et le résultat est vérifié comme strictement plus petit. La requête de compaction hérite du `reasoningEffort` du dernier en-tête de requête lorsqu'il est présent, afin de garder le préfixe de cache aligné avec les requêtes normales.
- `lib/settings.js` effectue une validation stricte des champs, la validation par paire du modèle de résumé et l'unicité des surcharges par modèle, et renvoie `overrides` et `engineConfig` ; `auto` vaut `true` par défaut s'il n'est pas renseigné. Les paramètres de compaction sont résolus par le plugin à partir de la capacité du modèle et des réglages explicites.
- `lib/settings-service.js` fournit le service `freehandLikeSettings`, conserve les erreurs de validation, met en cache les requêtes de catalogue/fenêtre de modèles (5 minutes en cas de succès, 15 secondes en cas d'échec), requête des interrupteurs MCP (`getMcpPolicy`), enregistrement des répertoires de journaux et des journaux actifs, et prend en charge le rechargement à chaud via `loader/volatile-update`.
- `lib/settings-route.js` monte les routes sous le préfixe `/freehand-like-settings` ; le POST clear-logs vérifie l'origine via `Sec-Fetch-Site` et `Origin`/`Host`.
- `client.js` se charge comme module `window.__ModuleLoader__` et enregistre `settings.section` ; lit/soumet la configuration via `ctx.configForms` ; rend les barres de budget, les cartes de surcharge par modèle, les avis de validation et la boîte de confirmation de nettoyage avec React (sans React, la page de configuration n'est pas enregistrée).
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
| `lib/mcp-modes.js` | Modes de chargement MCP et contrôle des interrupteurs |
| `lib/shell-registry.js` | Observe les noms d'outils shell et la propriété des sections de consignes de comportement |
| `lib/native-registry.js` | Registre compact natif d'outils et instantanés de contrat |
| `lib/ptc-registry.js` / `lib/ptc-sdk.js` | Registre compact PTC, signatures SDK et rendu du contrat (avec consignes de comportement) |
| `lib/tool-contract.js` | Injection du contexte `<tool-contract>` et avis de remplacement (PTC `tools:sdk` / natif `tools:native`) |
| `lib/skills.js` / `lib/skill-tool.js` | Catalogue de skills, invocation par barre oblique et outil `skill` |
| `lib/host-policy.js` | Politique d'hôte d'exécution et adaptation des emplacements de skills |
| `lib/meter.js` | Injection du compteur de tokens et traitement tardif de runtime-context |
| `lib/output-log.js` | Journaux complets de sortie d'outils et avis de résultat |
| `lib/log-cleanup.js` | Analyse des journaux, omission des fichiers actifs et nettoyage |
| `lib/compaction.js` | Moteur de compaction par élagage du contexte, interrupteur automatique et appel d'élagage |
| `lib/compaction-runtime.js` | Écouteurs de compaction automatique et budget de nouvelles tentatives |
| `lib/compaction-config.js` | Résout les paramètres de compaction depuis la fenêtre/réserve de sortie du modèle |
| `lib/compaction-messages.js` | Reconstruction de l'entrée d'élagage et résolution de la cible de résumé |
| `lib/compaction-prompt.js` | Instruction d'élagage par plan et enveloppe `<session-history>` |
| `lib/compaction-plan.js` | Index des éléments sélectionnables, validation du plan et assemblage de l'historique |
| `lib/compaction-transaction.js` | Sélection, verrou, commit/rollback de transaction et flush |
| `lib/settings-schema.js` | Schéma Schemastery du formulaire de configuration |
| `lib/settings.js` / `lib/settings-service.js` / `lib/settings-route.js` | Validation de la configuration, service et routes HTTP |
| `client.js` | Page de configuration Web |
| `locale/` | Métadonnées et textes de la page de configuration en 8 langues |

L'arborescence source contient `client-src/01-runtime.js` à `07-app.js` et `scripts/build-client.mjs`, qui génère `client.js` ; le paquet publié ne contient que `client.js`.

## License

MIT
