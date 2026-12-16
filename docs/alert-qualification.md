# Rapport de qualification des alertes — SentinelX / SupportDesk

Ce rapport classe les alertes Wazuh en **vrais / faux positifs** et mesure le **taux de
faux positifs** de la détection sur un trafic normal de référence.

## 1. Objectif

Vérifier que les règles de détection (`100101`–`100109`) :
- se déclenchent bien sur les attaques (vrais positifs) — voir [`runbooks.md`](runbooks.md) ;
- **ne se déclenchent pas** sur un trafic légitime (absence de faux positifs).

## 2. Méthode de mesure

| Paramètre | Valeur |
|---|---|
| Outil | `traffic/traffic.js` (trafic normal, sans aucune attaque) |
| Volume mesuré | **1 492 événements** (~2,5 évén./s) |
| Durée | **600 s (10 min)** — fenêtre figée du sujet |
| Graine | `SEED=42` (exécution reproductible) |
| Utilisateurs | 5, chacun avec sa propre IP (`192.168.10.11` à `.15`) |
| Détection | Wazuh 4.9.2, règles `local_rules.xml` |

Le script est **figé** avant la mesure (cf. [`traffic/README.md`](../traffic/README.md)).
La fenêtre n'est valide que si le script n'est pas modifié pendant la mesure.

## 3. Profil du trafic normal observé

| `event_type` | Nombre |
|---|---|
| `http_request` | 1 020 |
| `ticket_search` | 202 |
| `auth_success` | 131 |
| `logout` | 131 |
| `auth_failure` | 8 |

Aucun `ticket_export`, `admin_fetch`, `server_error`, `not_found`, `access_denied` ni
`unauthenticated_access` : le trafic est propre, conforme à la référence.

## 4. Alertes générées sur le trafic normal

| Règle | Niveau | Déclenchements | Source |
|---|---|---|---|
| `100101` — échec de connexion | 5 | **8** | IP normales `192.168.10.x` |
| `100102` — brute force | 10 | **0** | — |
| `100103` — injection SQL | 10 | **0** | — |
| `100104` — path traversal | 10 | **0** | — |
| `100105` — SSRF | 12 | **0** | — |
| `100106` — export de ticket | 5 | **0** | — |
| `100107` — exfiltration (IDOR) | 10 | **0** | — |
| `100109` — erreur serveur | 12 | **0** | — |

Détail des `auth_failure` par IP : `.11`=1, `.12`=3, `.14`=2, `.15`=2 (soit 8). **Aucune IP
n'atteint 5 échecs en 60 s.**

## 5. Classification vrais / faux positifs

| Alerte | Classification | Justification |
|---|---|---|
| `100101` (×8) | **Vrai positif, non actionnable** | Un échec de connexion sur faute de frappe **est réellement** un échec de connexion. La règle décrit exactement l'événement. Niveau 5 = informationnel ; c'est la **brique de base** qui alimente la corrélation anti-brute-force, pas une assertion d'attaque. |
| `100102` à `100109` | — | **Aucun déclenchement** sur le trafic normal. |

**Faux positifs = 0.** Aucune activité légitime n'a été qualifiée à tort d'attaque par une
règle de niveau ≥ 10.

### Pourquoi `100101` se déclenche sans que `100102` le fasse

C'est le comportement **recherché** : chaque échec isolé est journalisé (niveau 5), mais
l'**alerte d'attaque** (`100102`, niveau 10) n'est levée que sur une **rafale** (5 échecs en
60 s depuis la même source). Sur le trafic normal, les fautes de frappe sont rares et
dispersées (au plus 3 par IP sur 10 min) : le seuil n'est jamais franchi. Le design du
seuil sépare donc correctement le bruit normal de l'attaque.

## 6. Taux de faux positifs

| Indicateur | Valeur |
|---|---|
| Fenêtre de mesure | 600 s |
| Événements analysés | 1 492 |
| Alertes d'attaque (niveau ≥ 10) sur trafic normal | **0** |
| **Taux de faux positifs (actionnable)** | **0,0 %** |

## 7. Vrais positifs (côté attaques)

Les 5 scénarios des [plans d'attaque](attack-plans.md), exécutés via
[`attacks/run-attacks.sh`](../attacks/run-attacks.sh), déclenchent **tous** leur règle
attendue en moins d'1 minute (cf. [`runbooks.md`](runbooks.md)) :

| Scénario | Règle | Déclenchée |
|---|---|---|
| Brute force | `100102` | ✅ |
| Injection SQL | `100103` / `100109` | ✅ |
| Path traversal | `100104` | ✅ |
| SSRF | `100105` | ✅ |
| Exfiltration (IDOR) | `100107` | ✅ |

Détection : **5 / 5 scénarios**. Faux négatifs observés : 0.

## 8. Conclusion et recommandation

- **0 faux positif** au niveau actionnable sur 1 492 événements de trafic légitime.
- **100 % des scénarios d'attaque détectés.**
- Recommandation d'exploitation : dans le dashboard Wazuh, **filtrer sur `rule.level >= 10`**
  pour ne garder que les alertes actionnables et écarter le bruit informationnel `100101`
  (utile pour la corrélation, mais pas à remonter comme incident).

**Limite :** mesure sur une seule fenêtre de 600 s et une seule graine (42). Pour renforcer,
rejouer avec d'autres graines et des durées plus longues donnerait un intervalle de confiance.
