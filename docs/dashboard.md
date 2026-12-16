# Configuration du dashboard Wazuh

Objectif : une vue des alertes **filtrable par sévérité, source, type d'événement et dans le
temps**, sauvegardée puis **exportée** pour être versionnée (livrable « dashboard configuré »
+ « éléments de détection versionnés »).

## Accès

- URL : **https://localhost** — identifiants `admin` / `SecretPassword`.
- Le certificat est auto-signé : accepter l'avertissement du navigateur (« Continuer vers le
  site »). C'est pour cette raison que la configuration se fait dans **ton** navigateur, pas
  depuis un outil.

## 1. Ouvrir la vue des alertes

Menu ☰ → **Threat Hunting** (ou *Modules → Security events*) → onglet **Events**.
Vérifier que l'index est **`wazuh-alerts-*`**. En haut à droite, régler la **période**
(sélecteur de temps) sur *Last 24 hours* pour voir les attaques récentes.

## 2. Choisir les colonnes utiles

Dans la liste **Available fields** (à gauche), survoler chaque champ et cliquer **Add** pour
l'ajouter en colonne :

- `rule.level` (sévérité)
- `rule.id`
- `rule.description`
- `data.source_ip` (source)
- `data.event_type` (type)

La colonne `Time` (timestamp) est déjà présente en premier.

## 3. Les 4 filtres demandés

On utilise la **barre de recherche DQL** (haut de page) et/ou le bouton **+ Add filter**.

| Dimension | Comment | Exemple |
|---|---|---|
| **Sévérité** | DQL `rule.level >= 10` (alertes actionnables) ou *Add filter → rule.level → is between 10..15* | `rule.level >= 10` |
| **Source** | *Add filter → data.source_ip → is* ; ou cliquer une valeur dans la colonne | `data.source_ip: "203.0.113.80"` |
| **Type d'événement** | *Add filter → data.event_type → is* | `data.event_type: "ticket_search"` |
| **Timeline** | le sélecteur de **période** en haut à droite ; l'**histogramme** affiche la chronologie | *Last 15 minutes* |

Les conditions se combinent : `rule.level >= 10 and data.source_ip: "203.0.113.80"`.

### Filtres pratiques pour la démo

| But | Requête DQL |
|---|---|
| Toutes les alertes du projet | `rule.groups: "supportdesk"` |
| Uniquement les attaques (hors bruit niveau 5) | `rule.level >= 10` |
| Attaques critiques | `rule.level >= 12` |
| Brute force | `rule.id: 100102` |
| Une source précise | `data.source_ip: "198.51.100.7"` |

## 4. Sauvegarder la vue

Bouton **Save** (en haut) → nom par ex. **« SentinelX — alertes actionnables »** → *Save*.
Les colonnes, le tri et les filtres sont mémorisés dans cet objet.

## 5. Exporter pour versionner

☰ → **Dashboard Management** (*Stack Management*) → **Saved Objects** :

1. Rechercher la recherche sauvegardée (« SentinelX … »).
2. La cocher → **Export** → cocher **« Include related objects »** (pour embarquer
   l'index-pattern `wazuh-alerts-*`).
3. On obtient un fichier **`.ndjson`**.

Déposer ce fichier dans le dépôt, puis le committer :

```
wazuh-docker/single-node/config/wazuh_dashboard/sentinelx-saved-objects.ndjson
```

**Ré-import (reproductibilité)** : *Saved Objects → Import* → sélectionner le `.ndjson`.
Ainsi n'importe qui peut recharger la vue configurée sur une installation neuve.

Le fichier exporté est versionné dans le dépôt :
[`wazuh-docker/single-node/config/wazuh_dashboard/sentinelx-saved-objects.ndjson`](../wazuh-docker/single-node/config/wazuh_dashboard/sentinelx-saved-objects.ndjson).
Il contient la requête sauvegardée avec le filtre `rule.id >= 100101 and rule.id <= 100109`
(toutes les règles maison du projet).

## Vérification

La vue doit montrer, filtrée sur `rule.level >= 10`, les alertes des attaques
(`100102`, `100103`, `100104`, `100105`, `100107`, `100109`) avec leur source et leur type,
et **aucune** alerte sur le trafic normal (cf. `docs/alert-qualification.md`).

## Captures (preuves de fonctionnement)

Captures prises après l'exécution du scénario d'attaques (`attacks/run-attacks.sh`), filtre
`rule.id >= 100101 and rule.id <= 100109` sur *Last 24 hours*.

**Vue d'ensemble (onglet Dashboard)** — 45 alertes au total, l'histogramme « Alert level
evolution » (niveaux 5, 10, 12) et le donut **MITRE ATT&CK** (Brute Force, Exploit
Public-Facing Application, Data from Information Repositories, File and Directory Discovery,
Password Guessing).

![Vue d'ensemble du dashboard Threat Hunting Wazuh](images/wazuh-dashboard-overview.webp)

**Détail des alertes (onglet Events)** — tableau des 45 alertes avec les colonnes
`rule.description`, `rule.level` et `rule.id` : on retrouve toutes les règles maison
(100101 échec de connexion, 100102 brute force, 100103 SQLi, 100104 path traversal,
100105 SSRF, 100106 export, 100107 exfiltration IDOR, 100109 erreur serveur).

![Tableau des événements/alertes SupportDesk dans Wazuh](images/wazuh-events-table.webp)
