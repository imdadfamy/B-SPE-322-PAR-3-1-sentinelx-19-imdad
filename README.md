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

## Documentation

| Document | Contenu |
|---|---|
| [`CONTRACT.md`](CONTRACT.md) | décisions techniques : format des logs, métriques, ports |
| [`docs/application.md`](docs/application.md) | l'application, ses routes, ses logs et métriques, le monitoring |
| [`docs/tests.md`](docs/tests.md) | les tests, la couverture, les problèmes rencontrés |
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