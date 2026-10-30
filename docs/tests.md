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

## 6. Tests non fonctionnels (à compléter à l'étape 2)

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