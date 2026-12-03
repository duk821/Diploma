// Имэйл илгээгч: production-д Resend HTTP API, локалд консол (холбоосыг хэвлэнэ), тестэд санах ой.
export interface Mail {
  to: string
  subject: string
  text: string
}

export interface Mailer {
  send(mail: Mail): Promise<void>
}

export function createResendMailer(apiKey: string, from: string): Mailer {
  return {
    async send(mail) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [mail.to], subject: mail.subject, text: mail.text }),
      })
      if (!res.ok) throw new Error(`Resend: ${res.status} ${await res.text()}`)
    },
  }
}

export function createConsoleMailer(): Mailer {
  return {
    async send(mail) {
      console.log(`[mail] ${mail.to} — ${mail.subject}\n${mail.text}`)
    },
  }
}

export function createMemoryMailer(): Mailer & { sent: Mail[] } {
  const sent: Mail[] = []
  return {
    sent,
    async send(mail) {
      sent.push(mail)
    },
  }
}
