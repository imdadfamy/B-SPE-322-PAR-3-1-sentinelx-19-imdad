# Tests de SupportDesk

## 1. Lancer les tests

```powershell
cd supportdesk
npm test                  # lance les tests
npm run test:coverage     # lance les tests et affiche le taux de couverture
```

## 2. Principe

- Outil : le testeur **intégré à Node** (`node:test` et `node:assert`), sans dépendance à installer.
- L'application est démarrée **dans le processus de test**, sur un port libre choisi par le système.
  C'est possible car `app.js` exporte l'application et n'écoute que s'il est lancé directement
  (`require.main === module`).
- La base SQLite (`DB_PATH`) et le fichier de log (`LOG_FILE`) sont dans un **dossier temporaire** :
  les vraies données et le vrai `logs/app.log` ne sont jamais touchés. L'affichage console des logs
  est coupé (`LOG_STDOUT=false`).
- Chaque test envoie une vraie requête HTTP, puis vérifie **la réponse** et **la ligne de log**
  correspondante : on teste que l'instrumentation fait son travail, pas seulement que les pages répondent.
- Fonctions d'aide : `post()`, `get()`, `loginAs()` (se connecte et récupère le cookie de session),
  `readLogs()` (lit les lignes de log sous forme d'objets, après une courte attente car le log est écrit
  juste après l'envoi de la réponse).

## 3. Liste des tests (19)

| # | Test | Ce qu'il vérifie |
|---|---|---|
| 1 | `GET /login` | la page de connexion répond 200 |
| 2 | `POST /login` raté | 302 vers `/login?error=1`, log `auth_failure` niveau WARN, `status_code` 401, utilisateur = email tenté |
| 3 | `POST /login` réussi | 302 vers `/dashboard`, log `auth_success`, mot de passe masqué et absent de tout le fichier |
| 4 | Page protégée sans session | 302 vers `/login`, log `unauthenticated_access`, utilisateur `anonymous` |
| 5 | Page inexistante | 404, log `not_found` |
| 6 | Non-admin sur `/admin` | 403, log `access_denied` |
| 7 | Injection SQL (`' OR 1=1--`) | la requête passe (faille), le texte envoyé est visible en clair dans `body` |
| 8 | Recherche `')` | la requête SQL casse : 500, log `server_error` niveau ERROR |
| 9 | Export de ticket (IDOR) | un utilisateur exporte le ticket d'un autre, le log contient `user` et `ticket_owner` différents |
| 10 | Path traversal `../../etc/passwd` | 404, mais log `kb_view` avec le chemin demandé |
| 11 | SSRF sur `/admin/fetch` | le serveur appelle une URL interne, l'URL est loggée (`admin_fetch`, WARN) |
| 12 | Compteurs `/metrics` | 2 échecs et 1 succès font monter les compteurs de 2 et de 1 |
| 13 | Déconnexion | 302 vers `/login`, log `logout` avec le bon utilisateur |
| 14 | Mise à jour du profil | 302 vers `/profile`, log `profile_update` |
| 15 | Pages principales et commentaires | `/dashboard`, `/tickets`, `/tickets/1`, `/profile`, `/kb/` répondent 200. Un commentaire valide redirige, un commentaire vide donne un 500 loggé |
| 16 | `X-Forwarded-For` | `source_ip` reprend la première IP de l'en-tête |
| 17 | `X-Request-Id` | l'identifiant renvoyé au client est le `request_id` du log (corrélation) |
| 18 | Contrat de log | chaque ligne est un JSON plat avec tous les champs obligatoires, sans `null` ni objet imbriqué |
| 19 | Corps trop long | un corps de 5000 caractères est tronqué (`…[truncated]`) |

## 4. Couverture

Résultat : **19 tests réussis sur 19**.

| Fichier | Lignes | Branches | Fonctions |
|---|---|---|---|
| `app.js` | 94,94 % | 80,00 % | 60,00 % |
| `database/db.js` | 100 % | 25,00 % | 100 % |
| `database/seed.js` | 100 % | 75,00 % | 100 % |
| `lib/metrics.js` | 100 % | 100 % | 100 % |
| `middleware/auth.js` | 100 % | 100 % | 100 % |
| `middleware/logger.js` | 100 % | 93,18 % | 100 % |
| `routes/admin.js` | 80,77 % | 66,67 % | 50,00 % |
| `routes/auth.js` | 81,08 % | 72,73 % | 100 % |
| `routes/kb.js` | 100 % | 100 % | 100 % |
| `routes/profile.js` | 100 % | 37,50 % | 100 % |
| `routes/tickets.js` | 100 % | 42,86 % | 100 % |
| **Total** | **97,36 %** | **77,68 %** | **90,91 %** |

**Lecture :** l'instrumentation (`logger.js`, `metrics.js`, `auth.js`) est exécutée à 100 % par les tests.

**Ce qui n'est pas couvert, et pourquoi :**

- `app.listen` dans `app.js` : les tests démarrent l'application eux-mêmes, ce bloc ne s'exécute qu'avec `node app.js`.
- `routes/admin.js` : la page `/admin` pour un administrateur, et le message d'erreur quand l'URL appelée par le `fetch` est injoignable.
- `routes/auth.js` : `/login` quand on est déjà connecté (redirection vers le dashboard).
- Branches : chaque `a || b` ou condition ternaire compte pour deux branches. Beaucoup sont des cas rares
  (par exemple un ticket inexistant sur `/tickets/:id`), d'où un taux plus bas que celui des lignes.

## 5. Problèmes rencontrés

- **Windows et le nettoyage** : à la fin des tests, supprimer le dossier temporaire échouait avec `EPERM`,
  car SQLite garde la base ouverte et Windows refuse de supprimer un fichier ouvert. La suppression est donc
  entourée d'un `try / catch` : c'est un dossier temporaire, Windows le nettoiera.
- **Un fichier de test sans test** (seulement `test.before` et `test.after`) n'affiche rien et ne signale aucune erreur.
- **`node --test tests/`** ne fonctionne pas avec un dossier selon la version de Node : on donne le chemin du fichier.

## 6. Tests non fonctionnels 
| Performance | section 8 |
| Sécurité | section 10 |
| Disponibilité | section 9 |

| Domaine | Idée de test | Outil possible |
|---|---|---|
| Performance | latence avec 50 puis 200 requêtes simultanées, avec et sans journalisation | `autocannon`, `k6` |
| Sécurité | aucun mot de passe ni cookie dans les logs, les failles connues restent visibles dans les logs | tests existants, `Select-String` |
| Disponibilité | redémarrage de l'application : le log continue à la suite, les compteurs repartent à 0 sans casser Prometheus | arrêt et relance, Grafana |
# Trafic normal de référence

Script : `traffic.js` (Node, sans dépendance). Il simule des utilisateurs normaux de SupportDesk,
**sans aucune attaque**. Il sert à mesurer le taux de faux positifs de la détection.

## Lancer

​```powershell
$env:DURATION_S = 600      # durée en secondes
$env:SEED = 42             # graine : même graine = même suite de choix
node traffic/traffic.js
​```

L'application doit tourner sur http://localhost:3000 (`BASE_URL` pour changer).

## Paramètres figés pour la mesure

| Paramètre | Valeur |
|---|---|
| Durée | 600 s (10 min) |
| Utilisateurs | 5 (`jdupont`, `mmartin`, `kwhite`, `rlee`, `aperez`), en parallèle |
| Rythme | 1 à 4 s entre deux actions, environ 2,5 requêtes/s |
| Graine | 42 |

## Comportement simulé

Connexion, puis 5 à 14 actions au hasard : dashboard, liste des tickets, un ticket (n° 1 à 10),
recherche d'un mot courant, base de connaissances, profil. Déconnexion, puis nouvelle session.
Une connexion sur 20 commence par une faute de frappe sur le mot de passe (comportement normal).

## Résultat de référence (SEED=42, 600 s)

1 484 requêtes : 1 203 en 200, 281 en 302. Événements dans le log :

| event_type | Nombre |
|---|---|
| http_request | 1 004 |
| ticket_search | 199 |
| auth_success | 138 |
| logout | 138 |
| auth_failure | 5 |

Aucun `not_found`, `server_error`, `access_denied`, `unauthenticated_access`.
Log complet : `reference/app-trafic-normal.log`.

## À savoir pour la détection

- Un trafic normal contient quelques `auth_failure` (fautes de frappe) : le seuil anti-brute-force doit être au-dessus.
- Tous les utilisateurs ont la même `source_ip` (la machine qui lance le script).
## 8. Test de performance : coût de la journalisation

Outil : `autocannon` (`npx autocannon -c 50 -d 15 http://localhost:3000/login`).
50 connexions simultanées pendant 15 secondes sur la page `/login`, une exécution de chauffe
puis une mesure retenue. Machine de développement Windows, Node 24.

| | A : aucun journal (`LOG_FILE=NUL`, `LOG_STDOUT=false`) | C : fichier seul (`LOG_STDOUT=false`) | B : fichier + console |
|---|---|---|---|
| Latence médiane | 33 ms | 35 ms | 42 ms |
| Latence moyenne | 35,7 ms | 39,9 ms | 47,2 ms |
| 99e percentile | 94 ms | 114 ms | 109 ms |
| Requêtes/s | 1 381 | 1 237 | 1 046 |

**Lecture :**
- La journalisation coûte environ 10 ms par requête et 24 % de débit à saturation (50 connexions
  sans pause, soit environ 500 fois le trafic normal de 2,5 requêtes/s). Aucune requête n'a échoué.
- L'écriture dans le fichier seule coûte peu (+2 ms, −10 %). L'affichage console représente
  la plus grande part du surcoût : `LOG_STDOUT=false` est recommandé hors développement.
- Le 99e percentile varie d'une exécution à l'autre : une seule mesure par cas ne permet pas
  de conclure sur les valeurs extrêmes.

**Piste d'amélioration :** `fs.appendFileSync` bloque le traitement pendant l'écriture. Une écriture
asynchrone (`fs.createWriteStream` en mode ajout) réduirait le coût, au prix d'un risque de perte
de quelques lignes en cas d'arrêt brutal.
## 9. Test de disponibilité : redémarrage de l'application

| Vérification | Méthode | Résultat |
|---|---|---|
| Le log est conservé | nombre de lignes de `app.log` avant et après `Ctrl+C` puis `node app.js` | 80 818 avant, 80 818 après : rien d'effacé |
| Le log continue | une requête après le redémarrage | 80 819 : la ligne s'ajoute à la suite |
| Les compteurs repartent à 0 | 10 échecs de connexion (`failure` = 10), redémarrage, lecture de `/metrics` | `failure` = 0 |
| Prometheus et Grafana s'en remettent | courbe des tentatives de connexion pendant le redémarrage | trou pendant l'arrêt, reprise normale, aucune valeur négative |

**Lecture :** le fichier de log est ouvert en ajout (`appendFileSync`), un redémarrage ne perd donc pas
l'historique que Wazuh lit. Les compteurs Prometheus sont en mémoire : ils repartent à 0, mais `rate()`
détecte la remise à zéro et ne produit pas de valeur aberrante. Pendant l'arrêt, Prometheus marque la cible
`DOWN` et le graphique n'affiche rien.

**Limite :** les compteurs perdent leur valeur au redémarrage. Le log, lui, reste la source de vérité
pour l'historique des événements.
## 10. Test de sécurité

Log de référence du trafic normal : 1 484 lignes dont 143 connexions.

| Vérification | Résultat |
|---|---|
| Mots de passe (`User_123`, `Mauvais_123`) dans le log | 0 occurrence |
| Cookie de session (`connect.sid`, `Cookie`) dans le log | 0 occurrence |
| Secret de session (`dev-secret`) dans le log | 0 occurrence |
| Champs `password=[REDACTED]` | 143 (138 connexions réussies + 5 échecs) : tous masqués |
| Injection SQL `' OR 1=1--` | visible en clair dans `body` |
| Path traversal `../../etc/passwd` | visible dans `query`, `kb_view` malgré le 404 |
| IDOR (export du ticket d'un autre) | `user` = `jdupont`, `ticket_owner` = `mmartin` dans la même ligne |

Les secrets sont absents du log, et les attaques que Wazuh doit détecter restent visibles.