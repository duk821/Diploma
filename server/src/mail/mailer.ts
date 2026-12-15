// Имэйл илгээгч: production-д SMTP (Gmail/Outlook) эсвэл Resend HTTP API, локалд консол (холбоосыг хэвлэнэ), тестэд санах ой.
import nodemailer from 'nodemailer'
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

/** Gmail (smtp.gmail.com, App password) эсвэл Outlook (smtp.office365.com) — домэйн шаардахгүй. 465 = SSL, бусад нь STARTTLS. */
export function createSmtpMailer(host: string, port: number, user: string, pass: string, from: string): Mailer {
  const transport = nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } })
  return {
    async send(mail) {
      await transport.sendMail({ from, to: mail.to, subject: mail.subject, text: mail.text })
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
