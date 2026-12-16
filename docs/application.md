# SupportDesk — documentation de l'application

> Partie « instrumentation » du projet SentinelX : rendre l'application observable
> (logs JSON, métriques Prometheus, tableau de bord Grafana).
> Les décisions techniques (format des logs, métriques, ports) sont dans [`CONTRACT.md`](../CONTRACT.md).

## 1. Présentation

SupportDesk est un gestionnaire de tickets d'assistance interne, écrit en Node.js
(Express, EJS) avec une base SQLite (`better-sqlite3`). Il est **volontairement vulnérable** :
il sert de cible aux scénarios d'attaque du projet.

Ce qui a été ajouté pour le rendre observable :

| Ajout | Fichier |
|---|---|
| Journalisation structurée (une ligne JSON par requête) | `middleware/logger.js` |
| Métriques au format Prometheus | `lib/metrics.js`, route `/metrics` dans `app.js` |
| Déclaration des échecs de connexion | `routes/auth.js` |
| Propriétaire du ticket dans les exports | `routes/tickets.js` |
| Suite de tests fonctionnels | `tests/functional.test.js` |
| Prometheus et Grafana | `monitoring/` |

## 2. Lancer l'application

### Prérequis

- Node.js 20 ou plus (testé avec Node 24).
- npm.
- Docker Desktop, uniquement pour Prometheus et Grafana.

### Installation et démarrage

```powershell
cd supportdesk
npm install
node app.js
```

L'application écoute sur http://localhost:3000. Au démarrage, la base `supportdesk.db`
est créée et remplie avec des données de test.

### Comptes de test

Ce sont des comptes de laboratoire, à ne jamais réutiliser ailleurs.

| Email | Mot de passe | Rôle |
|---|---|---|
| `admin@supportdesk.local` | `Admin_123` | admin |
| `helpdesk@supportdesk.local` | `Help_123` | admin |
| `jdupont@supportdesk.local` | `User_123` | utilisateur (idem `mmartin`, `kwhite`, `tchamberlain`, `rlee`, `aperez`, `sbrown`, `nlindqvist`) |

### Problème connu : `better-sqlite3` sous Windows

L'archive fournie contient un dossier `node_modules` **compilé pour Linux**. Sous Windows,
`node app.js` échoue avec `better_sqlite3.node is not a valid Win32 application`.

Un simple `npm install` ne suffit pas, car la bibliothèque n'est pas recompilée. Avec Node 24,
la version `^9` demandée par le projet n'a pas de binaire prêt à l'emploi, et la compilation
exige Visual Studio. La solution retenue :

```powershell
Remove-Item -Recurse -Force node_modules
npm install
npm install better-sqlite3@latest
```

Les versions récentes fournissent un binaire pour Node 24, donc aucune compilation n'est nécessaire.
Dans Docker (image Node 20), le problème n'existe pas.

## 3. Cartographie des routes

Les formulaires sont envoyés en `application/x-www-form-urlencoded`. L'authentification
repose sur une session (cookie `connect.sid`).

| Méthode | Route | Connexion | Rôle | Remarque / faille visée |
|---|---|---|---|---|
| GET | `/` | non | — | redirige vers `/login` |
| GET | `/login` | non | — | |
| POST | `/login` | non | — | brute force. Champs `email`, `password`. Un échec renvoie un **302** vers `/login?error=1` |
| GET | `/logout` | oui | — | |
| GET | `/dashboard` | oui | — | |
| GET | `/tickets` | oui | — | filtres `status`, `priority`, `sort`, `dir` |
| POST | `/tickets/search` | oui | — | **injection SQL** : le champ `search` est collé dans la requête |
| GET | `/tickets/:id` | oui | — | |
| GET | `/tickets/:id/export` | oui | — | **IDOR** : aucun contrôle de propriétaire |
| POST | `/tickets/:id/comment` | oui | — | champ `content` obligatoire (sinon erreur 500) |
| GET | `/profile` | oui | — | |
| POST | `/profile` | oui | — | `display_name`, `theme` |
| GET | `/kb/` | oui | — | `/kb` est redirigé en `301` vers `/kb/` par `express.static` |
| GET | `/kb/view?doc=` | oui | — | **path traversal** : le paramètre `doc` n'est pas contrôlé |
| GET | `/admin` | oui | admin | un non-admin reçoit 403 |
| POST | `/admin/fetch` | oui | admin | **SSRF** : l'URL saisie est appelée par le serveur |
| GET | `/metrics` | non | — | ajouté pour Prometheus |

## 4. Les logs

### Où et comment

- Fichier : `logs/app.log` (variable `LOG_FILE` pour en changer).
- Une ligne = un objet JSON, **plat** (rien d'imbriqué), compatible avec le décodeur JSON de Wazuh.
- Copie sur la sortie standard, sauf si `LOG_STDOUT=false`.
- Écriture à la **fin** de chaque requête (événement `finish`), pour connaître le code de réponse et la durée.
- `/metrics` et les fichiers statiques (`/bootstrap/...`) ne sont pas journalisés.

### Champs

| Champ | Description | Exemple |
|---|---|---|
| `timestamp` | Instant, ISO 8601 UTC | `2026-10-30T18:27:21.040Z` |
| `level` | `INFO`, `WARN` ou `ERROR` | `WARN` |
| `event_type` | Type d'événement (liste ci-dessous) | `auth_failure` |
| `source_ip` | IP du client : premier élément de `X-Forwarded-For`, sinon l'IP de la connexion, sans préfixe `::ffff:` | `203.0.113.42` |
| `user` | Utilisateur connecté, sinon l'email tenté (échec de connexion), sinon `anonymous` | `jdupont` |
| `method` | Méthode HTTP | `POST` |
| `endpoint` | Chemin, sans les paramètres | `/kb/view` |
| `query` | Paramètres de l'URL, bruts (`-` si aucun) | `doc=../../etc/passwd` |
| `body` | Corps du formulaire, le champ `password` est masqué (`-` si vide) | `email=a@b.c&password=[REDACTED]` |
| `status_code` | Code HTTP. **401** pour `auth_failure` | `200` |
| `message` | Phrase courte | `Ticket exported` |
| `duration_ms` | Durée de traitement | `3` |
| `request_id` | UUID unique, aussi renvoyé dans l'en-tête `X-Request-Id` | `9b2f6a1e-…` |
| `ticket_id`, `ticket_owner` | Uniquement pour `ticket_export` | `42`, `kwhite` |

`query` et `body` sont **tronqués à 1024 caractères** (variable `LOG_MAX_FIELD_LEN`),
suivis de `…[truncated]`.

### Types d'événements

| `event_type` | Niveau | Quand |
|---|---|---|
| `auth_success` | INFO | connexion réussie |
| `auth_failure` | WARN | connexion ratée |
| `logout` | INFO | déconnexion |
| `unauthenticated_access` | WARN | page protégée demandée sans session |
| `access_denied` | WARN | réponse 403 |
| `ticket_search` | INFO | recherche de tickets |
| `ticket_export` | INFO | export d'un ticket (avec `ticket_owner`) |
| `kb_view` | INFO | lecture d'un document, **même en 404** |
| `admin_fetch` | WARN | appel d'URL côté serveur par un admin |
| `profile_update` | INFO | modification du profil |
| `not_found` | WARN | réponse 404 sur une route sans événement dédié |
| `server_error` | ERROR | réponse 500 |
| `http_request` | INFO | toute autre requête |

Quand plusieurs cas s'appliquent, le premier de cette liste gagne : événement déclaré par la route
(connexion) > `server_error` > `access_denied` > `unauthenticated_access` > événement propre à la route
> `not_found` > `http_request`.

### Exemple

```json
{"timestamp":"2026-10-30T18:29:43.788Z","level":"INFO","event_type":"ticket_export","source_ip":"::1","user":"jdupont","method":"GET","endpoint":"/tickets/42/export","query":"-","body":"-","status_code":200,"message":"Ticket exported","duration_ms":2,"request_id":"…","ticket_id":42,"ticket_owner":"kwhite"}
```

Ici `jdupont` a exporté un ticket qui appartient à `kwhite` : l'IDOR est visible dans une seule ligne.

## 5. Les métriques

Endpoint : `GET /metrics`, format texte Prometheus (`text/plain; version=0.0.4`).

| Métrique | Type | Label | Signification |
|---|---|---|---|
| `supportdesk_login_attempts_total` | compteur | `result` = `success` ou `failure` | tentatives de connexion |
| `supportdesk_security_events_total` | compteur | `event_type` | nombre d'événements par type |

Les compteurs repartent à 0 au redémarrage de l'application. Pour détecter une attaque, on utilise
`rate()` (vitesse) et non la valeur brute.

## 6. Monitoring : Prometheus et Grafana

Fichiers dans `monitoring/` :

- `prometheus.yml` : lit `host.docker.internal:3000/metrics` toutes les 5 secondes.
- `docker-compose.yml` : Prometheus (port 9090) et Grafana (port 3001).

```powershell
cd monitoring
docker compose up -d
```

1. Vérifier la cible : http://localhost:9090/targets doit afficher `supportdesk` en **UP**.
2. Grafana : http://localhost:3001 (`admin` / `admin`). Source de données Prometheus, URL `http://prometheus:9090`.
3. Requête du panneau principal : `rate(supportdesk_login_attempts_total[1m]) * 60`.

### Pièges rencontrés

| Symptôme | Cause | Solution |
|---|---|---|
| Cible DOWN, `connection refused` | L'application est arrêtée, ou n'écoute pas sur toutes les adresses | Relancer `node app.js`. Écouter sur `0.0.0.0` dans `app.listen` |
| Grafana : « Une erreur inattendue s'est produite » (`insertBefore`) | Traduction automatique du navigateur | Désactiver la traduction pour `localhost:3001` |
| `localhost` ne marche pas dans Prometheus | `localhost` désigne le conteneur lui-même | Utiliser `host.docker.internal` |
| Grafana : « Pas de données » + `parse "" : empty URL` | La source de données Prometheus n'a pas d'URL renseignée | Connexions → Sources de données → Prometheus → URL `http://prometheus:9090` → **Enregistrer et tester** |

### Test de la rafale

```powershell
1..50 | ForEach-Object { curl.exe -s -o NUL -X POST http://localhost:3000/login -d "email=admin@supportdesk.local&password=wrong$_" }
```

- La valeur brute du compteur monte en escalier et ne redescend jamais.
- `rate(...)` fait un pic pendant la rafale puis retombe : c'est ce qui révèle une attaque en cours.

### Captures Grafana (preuves de fonctionnement)

Captures prises après l'exécution du scénario d'attaques (`attacks/run-attacks.sh`), source de
données Grafana = Prometheus (`http://prometheus:9090`).

**Tentatives de connexion — `supportdesk_login_attempts_total`**

Les deux compteurs `success` et `failure` montent en escalier. Le bond de `failure` (14 → 20)
correspond aux 6 échecs du brute force.

![Tentatives de connexion success/failure dans Grafana](images/grafana-login-attempts.webp)

**Pic de brute force — `rate(supportdesk_login_attempts_total{result="failure"}[1m])`**

C'est la métrique de détection : un pic net pendant la rafale, puis retour à zéro. La valeur brute
ne redescend jamais, mais le `rate()` révèle *l'attaque en cours*.

![Pic du taux d'échecs de login (brute force) dans Grafana](images/grafana-bruteforce-rate.webp)

**Exfiltration — `supportdesk_security_events_total{event_type="ticket_export"}`**

Les exports de tickets passent de 8 à 16 (+8), traces de l'exfiltration / IDOR.

![Compteur d'exports de tickets dans Grafana](images/grafana-ticket-export.webp)

**Vue d'ensemble — `sum by (event_type) (supportdesk_security_events_total)`**

Tous les types d'événements regroupés : `http_request` domine (~1000), puis `auth_success`,
`ticket_search`, et les événements d'attaque (`auth_failure`, `ticket_export`, `admin_fetch`,
`kb_view`, `server_error`).

![Événements de sécurité regroupés par type dans Grafana](images/grafana-events-by-type.webp)

## 7. Choix techniques

| Choix | Justification |
|---|---|
| Journaliser à la fin de la requête | on connaît alors le code de réponse et la durée |
| `auth_failure` déclaré par la route de connexion | un échec renvoie un 302, comme un succès : le seul code HTTP ne les distingue pas |
| `status_code` = 401 pour `auth_failure` | le client reçoit toujours un 302, mais l'événement a une signification claire pour les règles |
| Mot de passe masqué (`[REDACTED]`) | un mot de passe ne doit jamais se retrouver dans un log |
| Payloads d'attaque en clair dans `query` et `body` | sinon aucune règle de détection ne peut les voir |
| `ticket_owner` dans l'export | l'IDOR ne se voit qu'en comparant `user` et `ticket_owner`, un 200 ne suffit pas |
| `kb_view` prioritaire sur le 404 | une tentative de path traversal ratée reste visible |
| `/metrics` monté avant le logger | évite qu'un scrape toutes les 5 s remplisse le fichier de logs |
| Métriques écrites à la main | pas de dépendance, et le format strict de Prometheus est maîtrisé et testé |
| Troncature à 1024 caractères | un corps de requête énorme ne doit pas remplir le disque |

## 8. Limites connues

- `X-Forwarded-For` est **falsifiable** : un attaquant peut choisir l'IP qui apparaît dans le log
  (scénario de contournement des règles).
- `query` et `body` sont stockés **tels que reçus** (encodés) : une règle sur `' OR` doit aussi
  couvrir `%27%20OR`.
- Dans Docker, sans `X-Forwarded-For`, `source_ip` peut afficher l'IP du pont réseau.
- Pas encore de métriques de latence ni d'erreurs 5xx, ni de champ `route` : ils pourront être ajoutés
  si la détection en a besoin.