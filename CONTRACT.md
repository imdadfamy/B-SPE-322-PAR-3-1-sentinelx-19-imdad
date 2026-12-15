# CONTRACT.md — SentinelX

Ce document fixe les décisions techniques du projet : format des logs, métriques, ports, réseau et variables d'environnement. Il décrit ce que l'application SupportDesk produit réellement.

## 1. Réalisation

Projet réalisé seul par **Famy Im-dade**, couvrant l'ensemble du périmètre :

| Partie | Contenu |
|---|---|
| Instrumentation | logs JSON, endpoint `/metrics`, Prometheus et Grafana, tests fonctionnels, documentation de l'application et des tests |
| Détection (Wazuh) | déploiement de Wazuh, décodeur et règles de détection, connexion de Wazuh aux logs de l'application, test des règles, documentation de l'outil de détection |

## 2. Ports, réseau et accès aux logs

| Service | Port |
|---|---|
| SupportDesk | 3000 |
| Prometheus | 9090 |
| Grafana | 3001 |
| Wazuh | 443 (dashboard web), 55200 (API) |

- L'application tourne sur la machine hôte. Depuis un conteneur Docker, on la joint avec `host.docker.internal:3000` (et non `localhost`).
- Les logs sont écrits dans `logs/app.log`. Wazuh les lit via un volume Docker monté en lecture seule dans le conteneur manager (`../../logs:/var/log/supportdesk:ro`), déclaré comme `localfile` JSON dans `ossec.conf`.

## 3. Variables d'environnement de l'application

| Variable | Valeur par défaut | Rôle |
|---|---|---|
| `PORT` | `3000` | port d'écoute |
| `SESSION_SECRET` | `dev-secret` | secret de session (laboratoire seulement) |
| `LOG_FILE` | `./logs/app.log` | fichier de log |
| `LOG_STDOUT` | actif | `false` coupe l'affichage des logs dans la console |
| `LOG_MAX_FIELD_LEN` | `1024` | longueur maximale de `query` et `body` |
| `DB_PATH` | `./supportdesk.db` | base de données |

## 4. Format des logs

- **Une ligne = un objet JSON**, sur une seule ligne, dans `logs/app.log`.
- Objet **plat** (aucun objet ni tableau à l'intérieur, aucune valeur `null`), pour rester compatible avec le décodeur JSON de Wazuh.
- Le log est écrit à la fin de chaque requête.
- Le mot de passe n'est jamais écrit : `password=[REDACTED]`.

### Champs

| Champ | Description | Exemple |
|---|---|---|
| `timestamp` | date et heure, ISO 8601 UTC | `2026-10-30T18:27:21.040Z` |
| `level` | `INFO`, `WARN` ou `ERROR` | `WARN` |
| `event_type` | type d'événement (liste plus bas) | `auth_failure` |
| `source_ip` | IP du client : premier élément de `X-Forwarded-For`, sinon l'IP de la connexion | `203.0.113.42` |
| `user` | utilisateur connecté ; pour un échec de connexion, l'email tenté ; sinon `anonymous` | `jdupont` |
| `method` | méthode HTTP | `POST` |
| `endpoint` | chemin sans les paramètres | `/kb/view` |
| `query` | paramètres de l'URL (`-` s'il n'y en a pas) | `doc=../../etc/passwd` |
| `body` | corps du formulaire, mot de passe masqué (`-` s'il est vide) | `email=a@b.c&password=[REDACTED]` |
| `status_code` | code HTTP (**401** pour `auth_failure`) | `200` |
| `message` | phrase courte | `Ticket exported` |
| `duration_ms` | durée de traitement en millisecondes | `3` |
| `request_id` | identifiant unique de la requête (aussi dans l'en-tête `X-Request-Id`) | `9b2f6a1e-…` |
| `ticket_id` | numéro du ticket (seulement pour `ticket_export`) | `42` |
| `ticket_owner` | propriétaire du ticket (seulement pour `ticket_export`) | `kwhite` |

`query` et `body` sont coupés à 1024 caractères (`…[truncated]`).

Pour `auth_failure`, le client reçoit en réalité un code 302, mais le log indique 401 : c'est la valeur à utiliser dans les règles.

### Types d'événements

| `event_type` | `level` | Quand |
|---|---|---|
| `auth_success` | INFO | connexion réussie |
| `auth_failure` | WARN | connexion ratée |
| `logout` | INFO | déconnexion |
| `unauthenticated_access` | WARN | page protégée demandée sans être connecté |
| `access_denied` | WARN | accès refusé (403) |
| `ticket_search` | INFO | recherche de tickets (le texte cherché est dans `body`) |
| `ticket_export` | INFO | export d'un ticket |
| `kb_view` | INFO | lecture d'un document, même s'il n'existe pas (le nom est dans `query`) |
| `admin_fetch` | WARN | appel d'une URL par le serveur, à la demande d'un admin |
| `profile_update` | INFO | modification du profil |
| `not_found` | WARN | page introuvable (404) |
| `server_error` | ERROR | erreur du serveur (500) |
| `http_request` | INFO | toute autre requête |

### Exemple

```json
{"timestamp":"2026-10-30T18:27:21.040Z","level":"WARN","event_type":"auth_failure","source_ip":"203.0.113.42","user":"admin@supportdesk.local","method":"POST","endpoint":"/login","query":"-","body":"email=admin@supportdesk.local&password=[REDACTED]","status_code":401,"message":"Invalid credentials","duration_ms":1,"request_id":"9b2f6a1e-4c1d-4a55-9b0e-1f7c5e0b2a11"}
```

### À savoir pour écrire les règles

- Les attaques (injection SQL, traversal, URL SSRF) sont écrites **en clair et telles que reçues** dans `query` et `body`. Une règle sur `' OR` doit aussi couvrir `%27%20OR`.
- `X-Forwarded-For` peut être falsifié par l'attaquant : il peut choisir l'IP qui apparaît dans le log.
- Une injection SQL qui casse la requête donne un `server_error` ; le texte envoyé est dans `body`.

## 5. Métriques

Endpoint : `GET /metrics`, au format texte de Prometheus.

| Métrique | Type | Label | Description |
|---|---|---|---|
| `supportdesk_login_attempts_total` | compteur | `result` = `success` ou `failure` | tentatives de connexion |
| `supportdesk_security_events_total` | compteur | `event_type` | nombre d'événements par type |

Les compteurs repartent à 0 quand l'application redémarre. Pour voir une attaque, on utilise `rate(...)` et non la valeur brute.

## 6. Validation

Le projet est désormais réalisé en solo ; ce document sert de référence technique.

| Nom | Date | Accord |
|---|---|---|
| Famy Im-dade | | validé |
