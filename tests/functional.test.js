const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

// 1. Dossier temporaire : base de données et log de test, séparés des vrais fichiers
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'supportdesk-test-'))
process.env.DB_PATH = path.join(tmp, 'test.db')
process.env.LOG_FILE = path.join(tmp, 'app.log')
process.env.LOG_STDOUT = 'false'

// 2. On charge l'appli APRÈS avoir réglé les variables ci-dessus
const app = require('../app')

let server, base

// 3. Avant les tests : on démarre l'appli sur un port libre (0 = le système choisit)
test.before(async () => {
  await new Promise(resolve => { server = app.listen(0, resolve) })
  base = `http://127.0.0.1:${server.address().port}`
})

// 4. Après les tests : on arrête tout et on supprime le dossier temporaire
test.after(() => {
  server.close()
  // Sous Windows, la base SQLite reste ouverte et le dossier ne peut pas être supprimé.
  // Ce n'est pas grave : c'est un dossier temporaire, Windows le nettoiera.
  try {
    fs.rmSync(tmp, { recursive: true, force: true })
  } catch (_) {}
})
// ---------- Fonctions d'aide ----------

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// Envoie un POST de formulaire, sans suivre les redirections (on veut voir le 302 lui-même)
async function post (url, fields, cookie) {
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' }
  if (cookie) headers.Cookie = cookie
  return fetch(base + url, {
    method: 'POST',
    headers,
    body: new URLSearchParams(fields).toString(),
    redirect: 'manual'
  })
}

// Lit toutes les lignes du log de test, sous forme d'objets
async function readLogs () {
  await sleep(100) // le log s'écrit juste APRÈS l'envoi de la réponse : on lui laisse le temps
  return fs.readFileSync(process.env.LOG_FILE, 'utf8')
    .trim().split('\n').map(line => JSON.parse(line))
}
// Se connecte et renvoie le cookie de session
async function loginAs (email, password) {
  const res = await post('/login', { email, password })
  return res.headers.getSetCookie()[0].split(';')[0]
}

// Envoie un GET, avec un cookie de session si on en donne un
async function get (url, cookie) {
  return fetch(base + url, {
    headers: cookie ? { Cookie: cookie } : {},
    redirect: 'manual'
  })
}
// ---------- Les tests ----------

test('GET /login affiche la page de connexion', async () => {
  const res = await fetch(base + '/login')
  assert.equal(res.status, 200)
})
test('POST /login raté : 302 vers /login?error=1, mais loggé auth_failure avec le code 401', async () => {
  const res = await post('/login', { email: 'admin@supportdesk.local', password: 'mauvais' })
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), '/login?error=1')

  const logs = await readLogs()
  const entry = logs.filter(l => l.event_type === 'auth_failure').pop()
  assert.equal(entry.level, 'WARN')
  assert.equal(entry.status_code, 401)
  assert.equal(entry.user, 'admin@supportdesk.local')
  assert.equal(entry.endpoint, '/login')
})

test('POST /login réussi : 302 vers /dashboard, loggé auth_success, sans mot de passe dans le log', async () => {
  const res = await post('/login', { email: 'jdupont@supportdesk.local', password: 'User_123' })
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), '/dashboard')

  const logs = await readLogs()
  const entry = logs.filter(l => l.event_type === 'auth_success').pop()
  assert.equal(entry.level, 'INFO')
  assert.equal(entry.user, 'jdupont')
  assert.match(entry.body, /password=\[REDACTED\]/)

  // Le mot de passe en clair ne doit apparaître NULLE PART dans le fichier de log
  const fichier = fs.readFileSync(process.env.LOG_FILE, 'utf8')
  assert.ok(!fichier.includes('User_123'), 'le mot de passe ne doit jamais être dans les logs')
})
test('page protégée sans session : 302 vers /login, loggé unauthenticated_access', async () => {
  const res = await get('/dashboard')
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), '/login')

  const entry = (await readLogs()).filter(l => l.event_type === 'unauthenticated_access').pop()
  assert.equal(entry.user, 'anonymous')
  assert.equal(entry.endpoint, '/dashboard')
})

test('page inexistante : 404, loggé not_found', async () => {
  const cookie = await loginAs('jdupont@supportdesk.local', 'User_123')
  const res = await get('/nimportequoi', cookie)
  assert.equal(res.status, 404)

  const entry = (await readLogs()).filter(l => l.event_type === 'not_found').pop()
  assert.equal(entry.endpoint, '/nimportequoi')
  assert.equal(entry.level, 'WARN')
})

test('un non-admin ouvre /admin : 403, loggé access_denied', async () => {
  const cookie = await loginAs('jdupont@supportdesk.local', 'User_123')
  const res = await get('/admin', cookie)
  assert.equal(res.status, 403)

  const entry = (await readLogs()).filter(l => l.event_type === 'access_denied').pop()
  assert.equal(entry.user, 'jdupont')
  assert.equal(entry.status_code, 403)
})
test("recherche : une injection SQL passe (faille) et le payload est visible en clair dans le log", async () => {
  const cookie = await loginAs('jdupont@supportdesk.local', 'User_123')
  const payload = "' OR 1=1--"
  const res = await post('/tickets/search', { search: payload }, cookie)
  assert.equal(res.status, 200)

  const entry = (await readLogs()).filter(l => l.event_type === 'ticket_search').pop()
  assert.equal(entry.body, 'search=' + payload)
})

test("recherche : une quote suivie d'une parenthèse casse la requête SQL, loggé server_error (500)", async () => {
  const cookie = await loginAs('jdupont@supportdesk.local', 'User_123')
  const res = await post('/tickets/search', { search: "')" }, cookie)
  assert.equal(res.status, 500)

  const entry = (await readLogs()).filter(l => l.event_type === 'server_error').pop()
  assert.equal(entry.level, 'ERROR')
  assert.equal(entry.endpoint, '/tickets/search')
})
test("export de ticket : jdupont peut exporter le ticket d'un autre (IDOR), visible grâce à ticket_owner", async () => {
  const cookie = await loginAs('jdupont@supportdesk.local', 'User_123')

  // On exporte les tickets 1, 2, 3... jusqu'à en trouver un qui appartient à quelqu'un d'autre
  let autreProprietaire = null
  for (let id = 1; id <= 15 && !autreProprietaire; id++) {
    const res = await get(`/tickets/${id}/export`, cookie)
    if (res.status !== 200) continue
    const entry = (await readLogs()).filter(l => l.event_type === 'ticket_export' && l.ticket_id === id).pop()
    if (entry.ticket_owner !== 'jdupont') autreProprietaire = entry
  }

  assert.ok(autreProprietaire, "jdupont devrait pouvoir exporter le ticket de quelqu'un d'autre")
  assert.equal(autreProprietaire.user, 'jdupont')
  assert.notEqual(autreProprietaire.ticket_owner, autreProprietaire.user)
})

test('base de connaissances : un path traversal est loggé kb_view avec le chemin demandé', async () => {
  const cookie = await loginAs('jdupont@supportdesk.local', 'User_123')

  // Un document légitime : tout va bien
  const ok = await get('/kb/view?doc=vpn-guide.html', cookie)
  assert.equal(ok.status, 200)

  // Une tentative de sortir du dossier : le fichier n'existe pas, mais l'intention est loggée
  const attaque = await get('/kb/view?doc=../../etc/passwd', cookie)
  assert.equal(attaque.status, 404)

  const entry = (await readLogs()).filter(l => l.event_type === 'kb_view' && l.query === 'doc=../../etc/passwd').pop()
  assert.ok(entry, "la tentative de traversal doit être visible dans le log")
  assert.equal(entry.user, 'jdupont')
})
test("admin : le SSRF fonctionne (l'appli visite une URL interne) et l'URL cible est loggée", async () => {
  const cookie = await loginAs('admin@supportdesk.local', 'Admin_123')
  const cible = base + '/metrics'   // l'appli se "visite" elle-même : c'est le principe du SSRF
  const res = await post('/admin/fetch', { url: cible }, cookie)
  assert.equal(res.status, 200)
  assert.match(await res.text(), /supportdesk_login_attempts_total/)

  const entry = (await readLogs()).filter(l => l.event_type === 'admin_fetch').pop()
  assert.equal(entry.level, 'WARN')
  assert.equal(entry.body, 'url=' + cible)
})

test('/metrics : les compteurs de connexion reflètent les tentatives', async () => {
  // Lit la valeur d'un compteur dans le texte de /metrics
  const lire = async (ligne) => {
    const texte = await (await get('/metrics')).text()
    const m = texte.match(new RegExp(ligne.replace(/[{}"]/g, '\\$&') + ' (\\d+)'))
    return Number(m[1])
  }

  const echecsAvant = await lire('supportdesk_login_attempts_total{result="failure"}')
  const succesAvant = await lire('supportdesk_login_attempts_total{result="success"}')

  await post('/login', { email: 'admin@supportdesk.local', password: 'faux1' })
  await post('/login', { email: 'admin@supportdesk.local', password: 'faux2' })
  await post('/login', { email: 'admin@supportdesk.local', password: 'Admin_123' })
  await sleep(100)

  assert.equal(await lire('supportdesk_login_attempts_total{result="failure"}') - echecsAvant, 2)
  assert.equal(await lire('supportdesk_login_attempts_total{result="success"}') - succesAvant, 1)
})
test('déconnexion : 302 vers /login, loggé logout avec le bon utilisateur', async () => {
  const cookie = await loginAs('jdupont@supportdesk.local', 'User_123')
  const res = await get('/logout', cookie)
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), '/login')

  const entry = (await readLogs()).filter(l => l.event_type === 'logout').pop()
  assert.equal(entry.user, 'jdupont')
})

test('profil : la mise à jour redirige vers /profile et est loggée profile_update', async () => {
  const cookie = await loginAs('jdupont@supportdesk.local', 'User_123')
  const res = await post('/profile', { display_name: 'J. Dupont', theme: 'dark' }, cookie)
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), '/profile')

  const entry = (await readLogs()).filter(l => l.event_type === 'profile_update').pop()
  assert.match(entry.body, /display_name=J\. Dupont/)
})

test('pages principales : 200 quand on est connecté ; commentaire sans contenu => 500 loggé server_error', async () => {
  const cookie = await loginAs('jdupont@supportdesk.local', 'User_123')
  for (const page of ['/dashboard', '/tickets', '/tickets/1', '/profile', '/kb/']) {
    const res = await get(page, cookie)
    assert.equal(res.status, 200, page)
  }

  const ok = await post('/tickets/1/comment', { content: 'test' }, cookie)
  assert.equal(ok.status, 302)

  const ko = await post('/tickets/1/comment', {}, cookie)
  assert.equal(ko.status, 500)
  const entry = (await readLogs()).filter(l => l.event_type === 'server_error').pop()
  assert.equal(entry.endpoint, '/tickets/1/comment')
})
test('X-Forwarded-For : source_ip reprend la première IP de l\'en-tête', async () => {
  await fetch(base + '/login', { headers: { 'X-Forwarded-For': '203.0.113.42, 10.0.0.1' } })

  const entry = (await readLogs()).filter(l => l.source_ip === '203.0.113.42').pop()
  assert.ok(entry, 'une ligne avec source_ip 203.0.113.42 est attendue')
  assert.equal(entry.endpoint, '/login')
})

test("X-Request-Id renvoyé à l'appelant = request_id du log (corrélation)", async () => {
  const res = await fetch(base + '/login')
  const id = res.headers.get('x-request-id')
  assert.ok(id, "l'en-tête X-Request-Id doit être présent")

  const entry = (await readLogs()).filter(l => l.request_id === id).pop()
  assert.ok(entry, 'une ligne de log avec ce request_id est attendue')
  assert.equal(entry.endpoint, '/login')
})

test('chaque ligne de log est un JSON plat avec les champs obligatoires du contrat', async () => {
  const obligatoires = ['timestamp', 'level', 'event_type', 'source_ip', 'user', 'method',
    'endpoint', 'query', 'body', 'status_code', 'message', 'duration_ms', 'request_id']
  const logs = await readLogs()
  assert.ok(logs.length > 10)

  for (const ligne of logs) {
    for (const champ of obligatoires) {
      assert.ok(champ in ligne, `champ manquant : ${champ} dans ${JSON.stringify(ligne)}`)
    }
    for (const [cle, valeur] of Object.entries(ligne)) {
      assert.ok(valeur !== null && typeof valeur !== 'object', `${cle} doit être une valeur simple (pas null, objet ou tableau)`)
    }
    assert.ok(['INFO', 'WARN', 'ERROR'].includes(ligne.level), `niveau inconnu : ${ligne.level}`)
  }
})
test('un corps de requête trop long est tronqué dans le log', async () => {
  const cookie = await loginAs('jdupont@supportdesk.local', 'User_123')
  await post('/tickets/search', { search: 'A'.repeat(5000) }, cookie)

  const entry = (await readLogs()).filter(l => l.event_type === 'ticket_search' && l.body.endsWith('[truncated]')).pop()
  assert.ok(entry, 'le body doit être tronqué')
  assert.ok(entry.body.length < 1100, `body trop long : ${entry.body.length} caractères`)
})