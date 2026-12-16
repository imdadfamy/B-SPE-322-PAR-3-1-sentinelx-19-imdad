# SentinelX — SupportDesk observable

> Observer. Détecter. Défendre.

Projet : rendre l'application SupportDesk (volontairement vulnérable) observable avec des logs JSON,
Prometheus et Grafana, puis détecter les attaques avec Wazuh.

## Démarrage rapide

```powershell
# Application
cd supportdesk
npm install
node app.js                 # http://localhost:3000

# Tests
npm test
npm run test:coverage

# Prometheus et Grafana (dans un autre terminal, avec l'application lancée)
cd monitoring
docker compose up -d
```

| Service | Adresse |
|---|---|
| SupportDesk | http://localhost:3000 |
| Métriques | http://localhost:3000/metrics |
| Prometheus | http://localhost:9090 |
| Grafana | http://localhost:3001 (`admin` / `admin`) |

Sous Windows avec Node 24, si `better-sqlite3` pose problème, voir `docs/application.md`.

## Stack complète (tout-en-un)

Pour lancer **tous les composants** (application + Prometheus + Grafana + Wazuh) en une
seule commande, via le compose final qui agrège les trois stacks :

```powershell
docker compose -f docker-compose.final.yml up -d
docker compose -f docker-compose.final.yml down   # pour tout arrêter
```

| Service | Adresse |
|---|---|
| SupportDesk | http://localhost:3000 |
| Prometheus | http://localhost:9090 |
| Grafana | http://localhost:3001 (`admin` / `admin`) |
| Wazuh (dashboard) | https://localhost (`admin` / `SecretPassword`) |

⚠️ Wazuh demande ~4-6 Go de RAM et peut mettre 5 à 15 min à démarrer complètement.

## Documentation

| Document | Contenu |
|---|---|
| [`CONTRACT.md`](CONTRACT.md) | décisions techniques : format des logs, métriques, ports |
| [`docs/application.md`](docs/application.md) | l'application, ses routes, ses logs et métriques, le monitoring |
| [`docs/tests.md`](docs/tests.md) | les tests, la couverture, les problèmes rencontrés |
| [`docs/detection.md`](docs/detection.md) | l'outil de détection Wazuh : déploiement, règles, usage |
| [`docs/dashboard.md`](docs/dashboard.md) | configurer les filtres du dashboard Wazuh (et les versionner) |
| [`docs/attack-plans.md`](docs/attack-plans.md) | les plans d'attaque (template imposé) |
| [`docs/runbooks.md`](docs/runbooks.md) | les runbooks d'exécution : commandes, observations, alertes |
| [`docs/alert-qualification.md`](docs/alert-qualification.md) | qualification des alertes et taux de faux positifs |

## Structure

```
.
├── CONTRACT.md
├── README.md
├── docs/
├── supportdesk/          application instrumentée
│   ├── app.js
│   ├── lib/metrics.js
│   ├── middleware/logger.js
│   ├── routes/
│   └── tests/functional.test.js
└── monitoring/           Prometheus et Grafana
```