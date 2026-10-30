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