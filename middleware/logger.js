const fs = require('fs')
const path = require('path')

const LOG_FILE = path.join(__dirname, '..', 'logs', 'app.log')

function logger (req, res, next) {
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
const eventType = res.locals.event_type || 'http_request'
const level = eventType === 'auth_failure' ? 'WARN' : 'INFO'
const messages = {
  auth_failure: 'Invalid credentials',
  auth_success: 'Login successful',
  http_request: 'HTTP request'
}
const entry = {
  timestamp: new Date().toISOString(),
  level: level,
  event_type: eventType,
  source_ip: sourceIp,
user: req.session?.username || (eventType === 'auth_failure' && req.body?.email) || 'anonymous',
  method: req.method,
 endpoint: endpoint,
query: query,
body: body,
 status_code: eventType === 'auth_failure' ? 401 : res.statusCode,
message: messages[eventType],
}
    fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n')
  })
  next()
}

module.exports = logger