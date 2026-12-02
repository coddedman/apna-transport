import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { tenantBlocked } from '@/lib/access'
import { istToday } from '@/lib/finance/billingCycle'
import { downloadMedia, sendText, type IncomingMessage } from '@/lib/whatsapp'
import { extractExpenses, normalizeItems, type DraftItem } from './expenseExtraction'

const TYPE_LABEL: Record<string, string> = { FUEL: 'Fuel', TOLL: 'Toll', MAINTENANCE: 'Repair', DRIVER_ADVANCE: 'Driver advance', CASH_PAYMENT: 'Cash' }

export function draftSummary(items: DraftItem[], note: string | null) {
  const lines = items.map(i => `• ${i.plateNo || '❓ vehicle'} · ${TYPE_LABEL[i.type]} · ₹${i.amount.toLocaleString('en-IN')} · ${i.date}`)
  return [`✅ ${items.length} expense${items.length === 1 ? '' : 's'} sent for approval:`, ...lines, note ? `⚠️ ${note}` : ''].filter(Boolean).join('\n')
}

// One WhatsApp message → one ExpenseDraft awaiting approval in the dashboard Inbox.
export async function handleWhatsAppMessage(msg: IncomingMessage) {
  // Meta retries webhooks; the message id makes processing idempotent.
  if (await prisma.expenseDraft.findUnique({ where: { messageId: msg.id }, select: { id: true } })) return

  const user = await prisma.user.findUnique({
    where: { phone: msg.from },
    select: { id: true, role: true, transporterId: true, transporter: { select: { active: true, trialEndsAt: true } } },
  })
  if (!user?.transporterId || !user.transporter || !['ORG_ADMIN', 'FIELD_MANAGER'].includes(user.role) || tenantBlocked(user.transporter)) {
    await sendText(msg.from, 'This number is not registered with Apna Transport. Ask your admin to add it in the app under Inbox → WhatsApp numbers.')
    return
  }
  if (!msg.text && !msg.imageId) {
    await sendText(msg.from, 'Send a photo of the bill, or type the expense, e.g. "HR55AB1234 diesel 4500, toll 320".')
    return
  }

  const today = istToday()
  const vehicles = await prisma.vehicle.findMany({ where: { owner: { transporterId: user.transporterId } }, select: { id: true, plateNo: true } })

  let result: ReturnType<typeof normalizeItems>
  try {
    const image = msg.imageId ? await downloadMedia(msg.imageId) : undefined
    const raw = await extractExpenses({ text: msg.text, image }, vehicles.map(v => v.plateNo), today)
    result = normalizeItems(raw, vehicles, today)
  } catch (error) {
    console.error('WhatsApp expense extraction failed', msg.id, error)
    await sendText(msg.from, 'Sorry, I could not read that right now. Please try again in a minute, or enter it in the app.')
    return
  }

  if (!result.items.length) {
    await sendText(msg.from, `I could not find an expense in that message.${result.note ? ' ' + result.note : ''}`)
    return
  }

  try {
    await prisma.expenseDraft.create({
      data: {
        transporterId: user.transporterId, userId: user.id, fromPhone: msg.from, messageId: msg.id,
        text: msg.text ?? null, items: result.items as unknown as Prisma.InputJsonValue, note: result.note,
      },
    })
  } catch (error) {
    // A concurrent retry of the same message already saved it.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return
    throw error
  }
  await sendText(msg.from, draftSummary(result.items, result.note))
}
