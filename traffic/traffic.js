// Simule des utilisateurs normaux de SupportDesk (pas d'attaque).
// Usage :  node traffic/traffic.js

const BASE = process.env.BASE_URL || 'http://localhost:3000'

// Les utilisateurs simulés (comptes de test de l'application)
const USERS = [
  { email: 'jdupont@supportdesk.local', password: 'User_123' },
  { email: 'mmartin@supportdesk.local', password: 'User_123' },
  { email: 'kwhite@supportdesk.local', password: 'User_123' },
  { email: 'rlee@supportdesk.local', password: 'User_123' },
  { email: 'aperez@supportdesk.local', password: 'User_123' }
]
// Générateur aléatoire à graine : même SEED = même suite de choix
function mulberry32 (a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = mulberry32(parseInt(process.env.SEED || '42', 10))
const pick = (arr) => arr[Math.floor(rand() * arr.length)]
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

// Paramètres (modifiables par variables d'environnement)
const DURATION_S = parseInt(process.env.DURATION_S || '600', 10)

// Une session = un utilisateur avec son cookie, comme un navigateur
class Session {
  constructor (user) {
    this.user = user
    this.cookie = null
  }

  // Envoie une requête et renvoie le code HTTP
  async request (method, path, form) {
    const headers = {}
    if (this.cookie) headers.Cookie = this.cookie
    let body
    if (form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded'
      body = new URLSearchParams(form).toString()
    }
    const res = await fetch(BASE + path, { method, headers, body, redirect: 'manual' })
    const setCookie = res.headers.getSetCookie()[0]
    if (setCookie) this.cookie = setCookie.split(';')[0]
    return res.status
  }

  async login (password = this.user.password) {
    return this.request('POST', '/login', { email: this.user.email, password })
  }
}
// ---------- Actions d'un utilisateur normal ----------

// Mots qu'un utilisateur normal tape dans la recherche de tickets
const SEARCH_TERMS = ['imprimante', 'vpn', 'mot de passe', 'wifi', 'écran', 'messagerie']

const actions = {
  dashboard: (s) => s.request('GET', '/dashboard'),
  listTickets: (s) => s.request('GET', '/tickets'),
  viewTicket: (s) => s.request('GET', '/tickets/' + (1 + Math.floor(rand() * 10))),
  searchTicket: (s) => s.request('POST', '/tickets/search', { search: pick(SEARCH_TERMS) }),
  knowledgeBase: (s) => s.request('GET', '/kb/'),
  profile: (s) => s.request('GET', '/profile')
}

// ---------- Test rapide de cette première étape ----------
const stats = {}
const count = (code) => { stats[code] = (stats[code] || 0) + 1 }

// Un utilisateur : se connecte, fait quelques actions avec des pauses, se déconnecte, recommence
async function userLoop (user, endAt) {
  const s = new Session(user)
  while (Date.now() < endAt) {
    // 1 fois sur 20 : faute de frappe sur le mot de passe, puis il réessaie
    if (rand() < 0.05) count(await s.login('Mauvais_123'))
    count(await s.login())

    const nb = 5 + Math.floor(rand() * 10)
    for (let i = 0; i < nb && Date.now() < endAt; i++) {
      count(await pick(Object.values(actions))(s))
      await sleep(1000 + rand() * 3000) // pause de 1 à 4 secondes
    }
    count(await s.request('GET', '/logout'))
  }
}

async function main () {
  const endAt = Date.now() + DURATION_S * 1000
  console.log(`Trafic normal : ${USERS.length} utilisateurs pendant ${DURATION_S} s (SEED=${process.env.SEED || 42})`)
  await Promise.all(USERS.map(u => userLoop(u, endAt)))
  console.log('Terminé. Codes HTTP obtenus :', stats)
}

main()