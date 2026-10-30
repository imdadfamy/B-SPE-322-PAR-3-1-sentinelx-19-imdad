const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const metrics = require('../lib/metrics')
const LOG_FILE = process.env.LOG_FILE || path.join(__dirname, '..', 'logs', 'app.log')
fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true })
const MAX_LEN = parseInt(process.env.LOG_MAX_FIELD_LEN || '1024', 10)

function truncate (texte) {
  texte = String(texte)
  return texte.length > MAX_LEN ? texte.slice(0, MAX_LEN) + '…[truncated]' : texte
}
function logger (req, res, next) {
  const start = Date.now()
  const requestId = crypto.randomUUID()
  res.setHeader('X-Request-Id', requestId)
  const userAtStart = req.session?.username // on mémorise l'utilisateur dès l'arrivée (utile pour /logout)

  res.on('finish', () => { 
    
    const forwarded = req.headers['x-forwarded-for']
const rawIp = forwarded ? forwarded.split(',')[0].trim() : req.ip
const sourceIp = (rawIp || '-').replace('::ffff:', '')
const original = req.originalUrl
const qIndex = original.indexOf('?')
const endpoint = qIndex === -1 ? original : original.slice(0, qIndex)
const query = qIndex === -1 ? '-' : original.slice(qIndex + 1)
let body = '-'
if (req.body && Object.keys(req.body).length > 0) {
  body = Object.entries(req.body)
    .map(([key, value]) => key === 'password' ? 'password=[REDACTED]' : `${key}=${value}`)
    .join('&')
}
const eventByRoute = {
  'POST /tickets/search': 'ticket_search',
  'GET /kb/view': 'kb_view',
  'POST /admin/fetch': 'admin_fetch',
  'GET /logout': 'logout',
  'POST /profile': 'profile_update'
}
let routeEvent = eventByRoute[`${req.method} ${endpoint}`]
if (req.method === 'GET' && /^\/tickets\/\d+\/export$/.test(endpoint)) routeEvent = 'ticket_export'

let eventType = res.locals.event_type
if (!eventType) {
  if (res.statusCode >= 500) eventType = 'server_error'
  else if (res.statusCode === 403) eventType = 'access_denied'
  else if (!userAtStart && res.statusCode === 302 && res.getHeader('Location') === '/login' && endpoint !== '/') eventType = 'unauthenticated_access'
  else if (routeEvent) eventType = routeEvent
  else if (res.statusCode === 404) eventType = 'not_found'
  else eventType = 'http_request'
}

const levels = { auth_failure: 'WARN', access_denied: 'WARN', not_found: 'WARN', unauthenticated_access: 'WARN', admin_fetch: 'WARN', server_error: 'ERROR' }
const level = levels[eventType] || 'INFO'
const messages = {
  auth_failure: 'Invalid credentials',
  auth_success: 'Login successful',
  http_request: 'HTTP request',
  ticket_search: 'Ticket search',
  ticket_export: 'Ticket exported',
  kb_view: 'Knowledge base document viewed',
  admin_fetch: 'Server-side fetch requested by admin',
  logout: 'User logged out',
  profile_update: 'Profile updated',
  access_denied: 'Access denied',
  not_found: 'Resource not found',
  server_error: 'Internal server error',
  unauthenticated_access: 'Access to protected route without session',
}
const entry = {
 
  timestamp: new Date().toISOString(),
  level: level,
  event_type: eventType,
  source_ip: sourceIp,
user: req.session?.username || userAtStart || (eventType === 'auth_failure' && req.body?.email) || 'anonymous',
  method: req.method,
 endpoint: endpoint,
 query: truncate(query),
body: truncate(body),
 status_code: eventType === 'auth_failure' ? 401 : res.statusCode,
message: messages[eventType],
duration_ms: Date.now() - start,
request_id: requestId,
 ...res.locals.logExtra
}
       const line = JSON.stringify(entry)
    fs.appendFileSync(LOG_FILE, line + '\n')
    if (process.env.LOG_STDOUT !== 'false') console.log(line)

    metrics.securityEvents.inc(eventType)
     if (eventType === 'auth_success') metrics.loginAttempts.inc('success')
    if (eventType === 'auth_failure') metrics.loginAttempts.inc('failure')
  })
  next()
}

module.exports = logger