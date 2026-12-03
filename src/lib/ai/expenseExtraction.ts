// Turn a WhatsApp message (text and/or a receipt photo) into draft expense items, using any
// OpenAI-compatible chat API. Default is Google Gemini's free tier; switch providers with env only:
//   AI_API_KEY   provider key (Gemini: from aistudio.google.com)
//   AI_MODEL     a vision-capable model id available on your plan, e.g. a Gemini Flash model
//   AI_BASE_URL  optional, defaults to Gemini's OpenAI-compatible endpoint

export const AI_EXPENSE_TYPES = ['FUEL', 'TOLL', 'MAINTENANCE', 'DRIVER_ADVANCE', 'CASH_PAYMENT'] as const
export type AiExpenseType = (typeof AI_EXPENSE_TYPES)[number]

export interface DraftItem {
  vehicleId: string | null
  plateNo: string
  type: AiExpenseType
  amount: number
  date: string // YYYY-MM-DD
  remarks: string
}

const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai'

const SCHEMA = {
  type: 'object',
  properties: {
    expenses: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          plateNo: { type: 'string', description: 'Vehicle number exactly as in the known list, or "" if unclear' },
          type: { type: 'string', enum: [...AI_EXPENSE_TYPES] },
          amount: { type: 'number', description: 'Rupees' },
          date: { type: 'string', description: 'YYYY-MM-DD, or "" if not stated' },
          remarks: { type: 'string' },
        },
        required: ['plateNo', 'type', 'amount', 'date', 'remarks'],
        additionalProperties: false,
      },
    },
    note: { type: 'string', description: 'Anything unclear or missing, in one short sentence, or ""' },
  },
  required: ['expenses', 'note'],
  additionalProperties: false,
}

function instructions(plates: string[], today: string) {
  return `You record expenses for an Indian truck transport company from WhatsApp messages sent by field staff.
Messages may be in English, Hindi or Hinglish, and may include a photo of a fuel slip, toll receipt, repair bill or handwritten note.
Extract every expense. Types: FUEL (diesel/petrol/CNG/AdBlue), TOLL (toll/FASTag/parking/entry tax), MAINTENANCE (repair, tyre, puncture, service, parts), DRIVER_ADVANCE (cash/kharcha given to a driver), CASH_PAYMENT (any other cash paid for the vehicle).
Use the total payable amount in rupees. Today is ${today}; resolve words like "aaj"/"today"/"kal"/"yesterday" from it; leave date "" if no date is given or shown.
Match the vehicle to one of these numbers, ignoring spaces, dashes and case: ${plates.join(', ') || '(none)'}. If one vehicle is named for several expenses, use it for all of them. If none matches, use "".
Never invent amounts. If the message is not about expenses, return an empty list and explain in note.`
}

export async function extractExpenses(input: { text?: string; image?: { base64: string; mime: string } }, plates: string[], today: string) {
  const apiKey = process.env.AI_API_KEY
  const model = process.env.AI_MODEL
  if (!apiKey || !model) throw new Error('AI is not configured: set AI_API_KEY and AI_MODEL')

  const content: object[] = [{ type: 'text', text: input.text?.trim() || '(no text, see image)' }]
  if (input.image) content.push({ type: 'image_url', image_url: { url: `data:${input.image.mime};base64,${input.image.base64}` } })

  const res = await fetch(`${(process.env.AI_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      messages: [{ role: 'system', content: instructions(plates, today) }, { role: 'user', content }],
      response_format: { type: 'json_schema', json_schema: { name: 'expenses', schema: SCHEMA, strict: true } },
    }),
    signal: AbortSignal.timeout(45000),
  })
  if (!res.ok) throw new Error(`AI request failed (${res.status}): ${(await res.text()).slice(0, 300)}`)
  const body = await res.json()
  const raw = body?.choices?.[0]?.message?.content
  // Some models wrap JSON in a code fence despite response_format.
  return JSON.parse(String(raw ?? '').replace(/^```(?:json)?\s*|\s*```$/g, '')) as unknown
}

const plateKey = (s: string) => s.replace(/[^a-z0-9]/gi, '').toUpperCase()

// Model output is untrusted: keep only well-formed items, map plates to this tenant's vehicles,
// and default missing dates to today. Unmatched vehicles stay in the draft for a human to fix.
export function normalizeItems(raw: unknown, vehicles: { id: string; plateNo: string }[], today: string) {
  const byPlate = new Map(vehicles.map(v => [plateKey(v.plateNo), v]))
  const data = (raw ?? {}) as { expenses?: unknown; note?: unknown }
  const problems: string[] = typeof data.note === 'string' && data.note.trim() ? [data.note.trim()] : []
  const items: DraftItem[] = []

  for (const e of Array.isArray(data.expenses) ? data.expenses : []) {
    const amount = Number(e?.amount)
    if (!AI_EXPENSE_TYPES.includes(e?.type) || !Number.isFinite(amount) || amount <= 0) continue
    const vehicle = byPlate.get(plateKey(String(e.plateNo ?? '')))
    const date = typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && !Number.isNaN(Date.parse(e.date)) && e.date <= today ? e.date : today
    items.push({
      vehicleId: vehicle?.id ?? null,
      plateNo: vehicle?.plateNo ?? String(e.plateNo ?? ''),
      type: e.type,
      amount: Math.round(amount * 100) / 100,
      date,
      remarks: String(e.remarks ?? '').slice(0, 200),
    })
  }
  if (items.some(i => !i.vehicleId)) problems.push('Vehicle not recognised for some entries')
  return { items, note: problems.join('. ') || null }
}
