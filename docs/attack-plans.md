# Attack Plans — SentinelX / SupportDesk

Ces plans d'attaque sont **rédigés et validés avant** tout lancement, conformément au
**template imposé** par le sujet (Rules of engagement / Scope / Attack vectors / Tools
used / Success criteria / Stop criteria / MITRE ATT&CK mapping).

- L'exécution concrète (commandes, observations, alertes constatées) est consignée dans
  les **runbooks** : [`docs/runbooks.md`](runbooks.md), rejouables via
  [`attacks/run-attacks.sh`](../attacks/run-attacks.sh).
- Les règles de détection visées sont définies dans
  [`local_rules.xml`](../wazuh-docker/single-node/config/wazuh_cluster/local_rules.xml).

## Contexte commun

| Élément | Valeur |
|---|---|
| Cible | `http://localhost:3000` (SupportDesk, instance locale dockerisée) |
| Détection | Wazuh 4.9.2 (single-node) — niveaux de règle de 0 à 15 |
| Journal source | `logs/app.log` (une ligne = un événement JSON, voir `CONTRACT.md`) |
| IP d'attaquant | injectée via l'en-tête `X-Forwarded-For` (l'app lit l'IP de là) |

Comptes de test (issus du *seed*) : utilisateur `jdupont@supportdesk.local` / `User_123`,
administrateur `admin@supportdesk.local` / `Admin_123`.

Validation : plans validés en solo par **Famy Im-dade** avant exécution.

| # | Scénario | Règle visée | Sévérité | Technique |
|---|---|---|---|---|
| 1 | Brute force authentification | 100102 | ≥ 10 | T1110.001 |
| 2 | Injection SQL | 100103 / 100109 | ≥ 10 / ≥ 12 | T1190 |
| 3 | Path traversal | 100104 | ≥ 10 | T1083 |
| 4 | SSRF | 100105 | ≥ 12 | T1190 |
| 5 | Exfiltration massive (IDOR) | 100107 | ≥ 10 | T1213 |

---

## Attack Plan — 1. Brute force sur l'authentification

### Règles d'engagement
Attaques limitées à l'instance locale dockerisée (`http://localhost:3000`). Aucune cible
tierce, aucun scan réseau hors périmètre. Contrainte spécifique : utiliser une **IP source
unique** (`X-Forwarded-For`) pour toute la rafale, afin de rester sous une seule source et
de vérifier la corrélation. Aucune donnée n'est modifiée (tentatives en lecture/échec).

### Périmètre
Endpoint `POST /login` uniquement.

### Vecteurs d'attaque
Force brute sur l'authentification (essais répétés de mots de passe sur un compte connu).

### Outils utilisés
`curl` (boucle d'essais). Alternative possible : `hydra`.

### Critères de succès
Le système de détection doit générer une alerte de **sévérité ≥ 10**, **règle `100102`**,
dans un **délai d'1 minute** après le lancement (règle de corrélation : 5 échecs en 60 s
depuis la même `source_ip`).

### Critères d'arrêt
Arrêt dès que l'alerte `100102` est levée, ou après un maximum de 10 tentatives, ou si un
impact hors périmètre est constaté.

### Cartographie MITRE ATT&CK
Technique visée : **T1110.001** — Brute Force : Password Guessing (tactique *Credential
Access*).

---

## Attack Plan — 2. Injection SQL

### Règles d'engagement
Attaques limitées à l'instance locale dockerisée. Aucune cible tierce, aucun scan hors
périmètre. Contrainte spécifique : les charges SQL sont injectées via le champ de
recherche authentifié ; l'exfiltration réelle de données de la base n'est pas l'objectif
(on prouve la détection, pas la compromission).

### Périmètre
Endpoint `POST /tickets/search` (nécessite une session utilisateur).

### Vecteurs d'attaque
Injection SQL : contournement de filtre (`' OR '1'='1`) et injection `UNION` mal formée
provoquant une erreur serveur (variante à impact).

### Outils utilisés
`curl` (avec cookie de session). Alternative possible : `sqlmap`.

### Critères de succès
Le système de détection doit générer, dans un **délai d'1 minute** :
- une alerte **sévérité ≥ 10**, **règle `100103`** (motif SQL dans `body`) ;
- et, pour la charge qui casse la requête, une alerte **sévérité ≥ 12**, **règle `100109`**
  (`server_error`).

### Critères d'arrêt
Arrêt dès que les alertes `100103`/`100109` sont levées, ou après l'envoi des charges
prévues, ou si un impact hors périmètre est constaté.

### Cartographie MITRE ATT&CK
Technique visée : **T1190** — Exploit Public-Facing Application (tactique *Initial Access*).

---

## Attack Plan — 3. Path traversal

### Règles d'engagement
Attaques limitées à l'instance locale dockerisée. Aucune cible tierce, aucun scan hors
périmètre. Contrainte spécifique : on se limite à la lecture tentée de fichiers hors du
dossier autorisé ; aucune donnée système réelle n'est exfiltrée.

### Périmètre
Endpoint `GET /kb/view` (paramètre `doc`, nécessite une session utilisateur).

### Vecteurs d'attaque
Traversée de répertoire (`../`) et variantes encodées (`%2e`, `%2f`, `%252`) pour sortir
du dossier de la base de connaissances.

### Outils utilisés
`curl` (avec cookie de session). Alternatives possibles : `ffuf`, `gobuster`.

### Critères de succès
Le système de détection doit générer une alerte de **sévérité ≥ 10**, **règle `100104`**,
dans un **délai d'1 minute** après le lancement.

### Critères d'arrêt
Arrêt dès que l'alerte `100104` est levée, ou après l'envoi des charges prévues, ou si un
impact hors périmètre est constaté.

### Cartographie MITRE ATT&CK
Technique visée : **T1083** — File and Directory Discovery (tactique *Discovery*).

---

## Attack Plan — 4. SSRF (Server-Side Request Forgery)

### Règles d'engagement
Attaques limitées à l'instance locale dockerisée. Aucune cible tierce : les URL visées
sont des adresses **internes/lien-local** (localhost, `169.254.169.254`). Contrainte
spécifique : nécessite un compte administrateur ; aucune donnée d'infrastructure n'est
réellement extraite (on prouve la détection de la requête interne).

### Périmètre
Endpoint `POST /admin/fetch` (paramètre `url`, nécessite une session **administrateur**).

### Vecteurs d'attaque
SSRF : abus de la fonction « récupérer une URL côté serveur » pour viser une adresse
interne, dont l'endpoint de métadonnées cloud (`169.254.169.254`).

### Outils utilisés
`curl` (avec cookie de session admin).

### Critères de succès
Le système de détection doit générer une alerte de **sévérité ≥ 12**, **règle `100105`**,
dans un **délai d'1 minute** après le lancement.

### Critères d'arrêt
Arrêt dès que l'alerte `100105` est levée, ou après l'envoi des charges prévues, ou si un
impact hors périmètre est constaté.

### Cartographie MITRE ATT&CK
Technique visée : **T1190** — Exploit Public-Facing Application (tactique *Initial Access*).

---

## Attack Plan — 5. Exfiltration massive de tickets (IDOR)

### Règles d'engagement
Attaques limitées à l'instance locale dockerisée. Aucune cible tierce. Contrainte
spécifique : l'export porte sur des tickets de test du *seed* ; on simule une collecte
massive depuis une **IP source unique** pour déclencher la corrélation.

### Périmètre
Endpoint `GET /tickets/:id/export` (nécessite une session utilisateur ; aucun contrôle de
propriété — IDOR).

### Vecteurs d'attaque
Référence directe d'objet non contrôlée (IDOR) + exfiltration massive : export en série de
tickets appartenant à d'autres utilisateurs.

### Outils utilisés
`curl` (boucle, avec cookie de session).

### Critères de succès
Le système de détection doit générer une alerte de **sévérité ≥ 10**, **règle `100107`**,
dans un **délai d'1 minute** après le lancement (corrélation : 6 exports en 60 s depuis la
même `source_ip`).

### Critères d'arrêt
Arrêt dès que l'alerte `100107` est levée, ou après un maximum de 10 exports, ou si un
impact hors périmètre est constaté.

### Cartographie MITRE ATT&CK
Technique visée : **T1213** — Data from Information Repositories (tactique *Collection*).
