import { createHmac, timingSafeEqual } from 'node:crypto'

// WhatsApp Business Cloud API (Meta). Env:
//   WHATSAPP_TOKEN            permanent system-user access token
//   WHATSAPP_PHONE_NUMBER_ID  the business number's id (Meta app → WhatsApp → API setup)
//   WHATSAPP_APP_SECRET       app secret, used to verify webhook signatures
//   WHATSAPP_VERIFY_TOKEN     any string you choose; enter the same one when registering the webhook
//   WHATSAPP_GRAPH_VERSION    optional Graph API version, e.g. v23.0
const graph = () => `https://graph.facebook.com/${process.env.WHATSAPP_GRAPH_VERSION || 'v23.0'}`
const auth = () => ({ Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` })

// Meta signs every webhook body with the app secret: X-Hub-Signature-256: sha256=<hex>.
export function validSignature(rawBody: string, header: string | null, secret: string) {
  if (!header?.startsWith('sha256=')) return false
  const expected = Buffer.from(createHmac('sha256', secret).update(rawBody).digest('hex'))
  const given = Buffer.from(header.slice(7))
  return expected.length === given.length && timingSafeEqual(expected, given)
}

export interface IncomingMessage { id: string; from: string; text?: string; imageId?: string }

interface WebhookPayload {
  entry?: { changes?: { value?: { messages?: { id: string; from: string; type: string; text?: { body?: string }; image?: { id?: string; caption?: string } }[] } }[] }[]
}

// Pull text and image messages out of a webhook payload; statuses and other types are ignored.
export function incomingMessages(payload: unknown): IncomingMessage[] {
  const out: IncomingMessage[] = []
  for (const entry of (payload as WebhookPayload | null)?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      for (const m of change?.value?.messages ?? []) {
        if (m.type === 'text') out.push({ id: m.id, from: m.from, text: m.text?.body })
        else if (m.type === 'image') out.push({ id: m.id, from: m.from, text: m.image?.caption, imageId: m.image?.id })
        else out.push({ id: m.id, from: m.from })
      }
    }
  }
  return out
}

export async function downloadMedia(mediaId: string) {
  const meta = await fetch(`${graph()}/${mediaId}`, { headers: auth() })
  if (!meta.ok) throw new Error(`WhatsApp media lookup failed (${meta.status})`)
  const { url, mime_type } = await meta.json()
  const file = await fetch(url, { headers: auth() })
  if (!file.ok) throw new Error(`WhatsApp media download failed (${file.status})`)
  return { base64: Buffer.from(await file.arrayBuffer()).toString('base64'), mime: String(mime_type || 'image/jpeg') }
}

export async function sendText(to: string, body: string) {
  const res = await fetch(`${graph()}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { ...auth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: body.slice(0, 4000) } }),
  })
  if (!res.ok) console.error('WhatsApp reply failed', res.status, await res.text())
}

// Store numbers the way WhatsApp sends them: digits with country code, no "+". Bare 10-digit numbers are Indian.
export function normalizePhone(input: string) {
  const digits = input.replace(/\D/g, '').replace(/^0+/, '')
  const full = digits.length === 10 ? '91' + digits : digits
  return /^\d{11,15}$/.test(full) ? full : null
}
