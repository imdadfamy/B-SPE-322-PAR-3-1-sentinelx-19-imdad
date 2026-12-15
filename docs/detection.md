# Outil de détection — Wazuh

Documentation de la brique de **détection** du projet SentinelX : déploiement de Wazuh,
connexion aux logs de l'application, décodage, règles personnalisées, test et exploitation.

## 1. Vue d'ensemble

Wazuh analyse en temps réel les logs JSON de SupportDesk et lève des alertes quand une
règle correspond à un motif d'attaque. Le pipeline :

```
app.log (JSON)                     Wazuh manager
  │                        ┌───────────────────────────────┐
  │   volume partagé       │ logcollector → analysisd       │      filebeat
  └──────────────────────► │   (décodage JSON + règles)     │ ───────────────►  indexer
      ./logs:ro            │        │                        │                 (OpenSearch)
                           │        └──► alerts.json          │                     │
                           └───────────────────────────────┘                     ▼
                                                                              dashboard
```

- **logcollector** lit `app.log` ligne par ligne.
- **analysisd** décode le JSON puis évalue les règles ; une correspondance écrit une alerte
  dans `/var/ossec/logs/alerts/alerts.json`.
- **filebeat** pousse les alertes vers l'**indexer** (OpenSearch).
- le **dashboard** affiche et filtre les alertes.

## 2. Déploiement

Wazuh single-node (3 conteneurs) via Docker :

```powershell
cd supportdesk/wazuh-docker/single-node
docker compose up -d
```

Ou dans la **stack complète** (voir `README.md`) :

```powershell
docker compose -f docker-compose.final.yml up -d
```

| Élément | Valeur |
|---|---|
| Version | Wazuh 4.9.2 |
| Conteneurs | `wazuh.manager`, `wazuh.indexer`, `wazuh.dashboard` |
| Dashboard | https://localhost (`admin` / `SecretPassword`) |
| API manager | port `55200` (55000 interne ; 55000 est réservé par Windows) |
| Ressources | ~4-6 Go de RAM ; 5 à 15 min au premier démarrage |

> Les services Wazuh sont gérés par **s6-overlay** : `wazuh-control status` peut être
> trompeur. Pour vérifier qu'analysisd tourne : `ps aux | grep wazuh-analysisd`.

## 3. Connexion aux logs de l'application

Le fichier `logs/app.log` est monté **en lecture seule** dans le manager et déclaré comme
source `localfile` au format JSON.

- Montage (compose Wazuh) : `../../logs:/var/log/supportdesk:ro`
- Déclaration (`config/wazuh_cluster/wazuh_manager.conf`) :

```xml
<localfile>
  <log_format>json</log_format>
  <location>/var/log/supportdesk/app.log</location>
</localfile>
```

Vérifier que le fichier est bien analysé :

```bash
docker exec single-node-wazuh.manager-1 \
  grep "Analyzing file" /var/ossec/logs/ossec.log
# -> INFO: Analyzing file: '/var/log/supportdesk/app.log'.
```

`logall_json` est activé (`<logall_json>yes</logall_json>`) : tous les événements, alertés
ou non, sont aussi archivés dans `/var/ossec/logs/archives/archives.json` (utile pour
déboguer un champ non reconnu).

## 4. Décodage JSON et rattachement des règles

Chaque ligne de log est un **objet JSON plat** (cf. `CONTRACT.md`). Le décodeur JSON natif
de Wazuh expose chaque clé comme un champ (`data.event_type`, `data.source_ip`, `data.body`…).

**Point technique important :** dans cette image Wazuh, la règle de base JSON est occupée
par la règle Suricata `86600`. Les règles personnalisées écrites avec
`<decoded_as>json</decoded_as>` ne sont **jamais atteintes**. On les rattache donc à `86600`
avec `<if_sid>86600</if_sid>` : `86600` correspond à tout événement JSON ayant les champs
`timestamp` + `event_type`, ce qui est le cas de tous les logs SupportDesk.

**Corrélation :** le décodeur produit le champ `source_ip` (avec un underscore). La balise
native `<same_source_ip/>` cherche le champ Wazuh `srcip` et ne fonctionne donc pas ici. On
regroupe les événements d'une même source avec `<same_field>source_ip</same_field>`.

## 5. Règles de détection

Fichier : `wazuh-docker/single-node/config/wazuh_cluster/local_rules.xml`
(monté sur `/var/ossec/etc/rules/local_rules.xml`). Les ID personnalisés sont ≥ 100000.

| ID | Détection | Niveau | Déclencheur | MITRE |
|---|---|---|---|---|
| 100101 | Échec de connexion (brique de base) | 5 | `event_type=auth_failure` | T1110 |
| 100102 | Brute force (corrélation) | 10 | 5× `100101` en 60 s, même `source_ip` | T1110.001 |
| 100103 | Injection SQL | 10 | motif SQL dans `body` (`ticket_search`) | T1190 |
| 100104 | Path traversal | 10 | motif `../`/encodé dans `query` (`kb_view`) | T1083 |
| 100105 | SSRF | 12 | adresse interne dans `body` (`admin_fetch`) | T1190 |
| 100106 | Export de ticket (brique de base) | 5 | `event_type=ticket_export` | — |
| 100107 | Exfiltration / IDOR (corrélation) | 10 | 6× `100106` en 60 s, même `source_ip` | T1213 |
| 100109 | Erreur serveur (attaque à impact) | 12 | `event_type=server_error` | T1190 |

Niveaux Wazuh : 0 = pas d'alerte, 3-6 = info, 7-10 = attaque, 12+ = critique.
Après toute modification du fichier : `docker restart single-node-wazuh.manager-1`.

## 6. Tester une règle

**a) Test unitaire hors ligne** (`wazuh-logtest`) — coller une ligne de log et voir la règle
qui matche :

```bash
docker exec -it single-node-wazuh.manager-1 /var/ossec/bin/wazuh-logtest
# puis coller une ligne JSON de app.log ; la sortie indique id et level de la règle
```

**b) Test de bout en bout** — lancer les attaques et vérifier les alertes :

```bash
bash attacks/run-attacks.sh
docker exec single-node-wazuh.manager-1 \
  grep '"id":"1001' /var/ossec/logs/alerts/alerts.json | tail
```

**c) Dry-run** (une seule ligne) — ajouter une ligne d'attaque à `app.log` et vérifier
qu'une alerte apparaît dans le dashboard, avec la bonne sévérité et la bonne source.

## 7. Exploiter le dashboard

> Guide pas-à-pas pour configurer et **versionner** les filtres : [`docs/dashboard.md`](dashboard.md).

- Accès : https://localhost (`admin` / `SecretPassword`).
- Recherche des alertes du projet : filtre `rule.id:1001*`, période *Last 15 minutes*.
- Pour ne garder que les alertes **actionnables** et écarter le bruit informationnel
  (`100101`), filtrer `rule.level >= 10` (cf. `docs/alert-qualification.md`).
- Champs utiles pour filtrer/trier : `rule.level` (sévérité), `data.source_ip` (source),
  `data.event_type` (type), `timestamp` (timeline).

## 8. Dépannage

| Symptôme | Cause / solution |
|---|---|
| Règle custom jamais déclenchée (seul `86600` matche) | Utiliser `<if_sid>86600</if_sid>` au lieu de `<decoded_as>json</decoded_as>`. |
| Corrélation (`100102`/`100107`) ne se déclenche pas | Utiliser `<same_field>source_ip</same_field>` (pas `<same_source_ip/>`). |
| `app.log` non analysé | Vérifier le chemin absolu `/var/log/supportdesk/app.log` (slash initial) dans `wazuh_manager.conf`. |
| Changement de `local_rules.xml` sans effet | `docker restart single-node-wazuh.manager-1` (fichier bind-monté, rechargé au redémarrage). |
| Changement d'`ossec.conf` sans effet | Recréer le conteneur (`docker compose up -d`) : l'entrypoint recopie la config montée. |
| Port 55000 refusé au démarrage | Plage réservée par Windows ; on expose `55200:55000`. |
| Chemins mélangés sous Git Bash (`docker exec`) | `export MSYS_NO_PATHCONV=1` avant la commande. |
| `analysisd` semble à l'arrêt | Géré par s6 ; vérifier avec `ps aux | grep wazuh-analysisd`, config valide via `wazuh-analysisd -t`. |

## 9. Fichiers de référence

| Fichier | Rôle |
|---|---|
| `wazuh-docker/single-node/docker-compose.yml` | déploiement des 3 conteneurs Wazuh |
| `wazuh-docker/single-node/config/wazuh_cluster/wazuh_manager.conf` | `ossec.conf` : source `localfile` JSON, `logall_json` |
| `wazuh-docker/single-node/config/wazuh_cluster/local_rules.xml` | les 8 règles de détection |
| `docs/attack-plans.md` / `docs/runbooks.md` | scénarios d'attaque et exécution |
| `docs/alert-qualification.md` | vrais/faux positifs et taux de FP |
