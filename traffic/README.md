# Trafic normal de référence

Script : `traffic.js` (Node, sans dépendance). Il simule des utilisateurs normaux de SupportDesk,
**sans aucune attaque**. Il sert à mesurer le taux de faux positifs de la détection.

## Lancer

L'application doit tourner (dans Docker : `docker compose up -d` depuis `supportdesk/`).
Pour que le log ne contienne que ce trafic, le vider avant le lancement.

```powershell
cd supportdesk
Clear-Content logs\app.log
cd ..
$env:DURATION_S = 600      # durée en secondes
$env:SEED = 42             # graine
node traffic/traffic.js
```

Variables : `DURATION_S` (défaut 600), `SEED` (défaut 42), `BASE_URL` (défaut `http://localhost:3000`).

## Paramètres figés pour la mesure

| Paramètre | Valeur |
|---|---|
| Durée | 600 s (10 min) |
| Utilisateurs | 5, en parallèle : `jdupont`, `mmartin`, `kwhite`, `rlee`, `aperez` |
| IP simulées | une par utilisateur, via `X-Forwarded-For` : `192.168.10.11` à `192.168.10.15` |
| Rythme | 1 à 4 s entre deux actions, environ 2,4 requêtes/s |
| Graine | 42 (un générateur aléatoire par utilisateur : même suite de choix à chaque lancement) |

Le script est figé : ne pas le modifier avant la mesure du taux de faux positifs.

## Comportement simulé

Chaque utilisateur se connecte, effectue 5 à 14 actions au hasard, se déconnecte, puis recommence
jusqu'à la fin de la durée.

| Action | Requête |
|---|---|
| Dashboard | `GET /dashboard` |
| Liste des tickets | `GET /tickets` |
| Détail d'un ticket (n° 1 à 10) | `GET /tickets/:id` |
| Recherche d'un mot courant (`imprimante`, `vpn`, `wifi`...) | `POST /tickets/search` |
| Base de connaissances | `GET /kb/` |
| Profil | `GET /profile` |

Une connexion sur 20 commence par une faute de frappe sur le mot de passe (comportement normal),
puis l'utilisateur réessaie.

## Résultat de référence (SEED=42, 600 s, application dans Docker)

1 440 événements dans le log :

| event_type | Nombre |
|---|---|
| http_request | 986 |
| ticket_search | 199 |
| auth_success | 124 |
| logout | 124 |
| auth_failure | 7 |

Chaque IP émet environ 280 à 297 requêtes et 1 à 2 échecs de connexion.
Aucun `not_found`, `server_error`, `access_denied` ni `unauthenticated_access`.

Log complet : `reference/app-trafic-normal.log`.

## À savoir pour la détection

- Un trafic normal contient quelques `auth_failure` (fautes de frappe), 1 à 2 par IP en 10 minutes :
  le seuil anti-brute-force doit être au-dessus.
- Chaque utilisateur a sa propre IP (en-tête `X-Forwarded-For`). Les attaques doivent utiliser une IP
  différente (par exemple `203.0.113.42`).
- Aucune requête du script ne contient de caractère d'injection (`'`, `--`, `../`) ni d'URL externe.
- Sur le log de référence, **aucune alerte** ne doit être levée par les règles.