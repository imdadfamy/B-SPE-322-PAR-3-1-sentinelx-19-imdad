// Métriques au format texte Prometheus.
// Règle du format : # HELP, puis # TYPE, puis les valeurs, et un retour à la ligne final.

class Counter {
  constructor (name, help, labelName) {
    this.name = name
    this.help = help
    this.labelName = labelName     // le nom du label (par exemple "result")
    this.values = new Map()        // valeur du label -> nombre
  }

  // Fait apparaître la valeur à 0 dès le démarrage
  init (labelValue) {
    if (!this.values.has(labelValue)) this.values.set(labelValue, 0)
  }

  inc (labelValue) {
    this.values.set(labelValue, (this.values.get(labelValue) || 0) + 1)
  }

  render () {
    const lines = [
      `# HELP ${this.name} ${this.help}`,
      `# TYPE ${this.name} counter`
    ]
    for (const [labelValue, count] of this.values) {
      lines.push(`${this.name}{${this.labelName}="${labelValue}"} ${count}`)
    }
    return lines.join('\n')
  }
}

const loginAttempts = new Counter('supportdesk_login_attempts_total', 'Tentatives de connexion par resultat', 'result')
const securityEvents = new Counter('supportdesk_security_events_total', 'Evenements applicatifs par type', 'event_type')

loginAttempts.init('success')
loginAttempts.init('failure')

function render () {
  return [loginAttempts.render(), securityEvents.render()].join('\n') + '\n'
}

module.exports = { loginAttempts, securityEvents, render }