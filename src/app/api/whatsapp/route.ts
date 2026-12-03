import { after } from 'next/server'
import { incomingMessages, validSignature } from '@/lib/whatsapp'
import { handleWhatsAppMessage } from '@/lib/ai/whatsappExpenses'

// Room for media download + AI extraction, which run after the 200 is sent to Meta.
export const maxDuration = 60

// Meta's one-time webhook verification handshake.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const token = process.env.WHATSAPP_VERIFY_TOKEN
  if (token && params.get('hub.mode') === 'subscribe' && params.get('hub.verify_token') === token) {
    return new Response(params.get('hub.challenge') ?? '')
  }
  return new Response('Forbidden', { status: 403 })
}

export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_APP_SECRET
  const raw = await request.text()
  if (!secret || !validSignature(raw, request.headers.get('x-hub-signature-256'), secret)) {
    return new Response('Invalid signature', { status: 401 })
  }

  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch {
    return new Response('Bad request', { status: 400 })
  }

  // Acknowledge immediately: Meta retries slow webhooks. Processing is idempotent per message id.
  after(async () => {
    for (const msg of incomingMessages(payload)) {
      await handleWhatsAppMessage(msg).catch(error => console.error('WhatsApp message failed', msg.id, error))
    }
  })
  return new Response('OK')
}
