'use server'

import bcrypt from 'bcryptjs'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { requireTenant } from '@/lib/tenant'
import { revalidateDashboard } from '@/lib/actions/revalidate'
import { normalizePhone } from '@/lib/whatsapp'
import { AI_EXPENSE_TYPES, type DraftItem } from '@/lib/ai/expenseExtraction'
import { UserError } from '@/lib/user-error'

export async function getPendingExpenseDrafts() {
  const { transporterId } = await requireTenant('FIELD_MANAGER')
  const [drafts, vehicles] = await Promise.all([
    prisma.expenseDraft.findMany({ where: { transporterId, status: 'PENDING' }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.vehicle.findMany({ where: { owner: { transporterId } }, select: { id: true, plateNo: true }, orderBy: { plateNo: 'asc' } }),
  ])
  const senders = await prisma.user.findMany({ where: { id: { in: drafts.map(d => d.userId!).filter(Boolean) } }, select: { id: true, email: true } })
  const email = new Map(senders.map(s => [s.id, s.email]))
  return {
    vehicles,
    drafts: drafts.map(d => ({ id: d.id, createdAt: d.createdAt, text: d.text, note: d.note, from: email.get(d.userId ?? '') ?? d.fromPhone, items: d.items as unknown as DraftItem[] })),
  }
}

// The reviewer may correct items before approving; everything is re-validated here.
export async function approveExpenseDraft(draftId: string, items: DraftItem[]) {
  const { transporterId } = await requireTenant('FIELD_MANAGER')
  if (!items.length) throw new UserError('Nothing to approve')
  const vehicles = await prisma.vehicle.findMany({
    where: { id: { in: items.map(i => i.vehicleId ?? '') }, owner: { transporterId } },
    select: { id: true, projectId: true },
  })
  const project = new Map(vehicles.map(v => [v.id, v.projectId]))
  const rows = items.map(i => {
    if (!i.vehicleId || !project.has(i.vehicleId)) throw new UserError('Choose a vehicle for every entry')
    if (!AI_EXPENSE_TYPES.includes(i.type)) throw new UserError('Invalid expense type')
    if (!Number.isFinite(i.amount) || i.amount <= 0) throw new UserError('Amounts must be positive')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(i.date) || Number.isNaN(Date.parse(i.date))) throw new UserError('Invalid date')
    return {
      vehicleId: i.vehicleId, projectId: project.get(i.vehicleId) ?? null, type: i.type, amount: Math.round(i.amount * 100) / 100,
      date: new Date(i.date + 'T00:00:00'), remarks: [i.remarks, 'via WhatsApp'].filter(Boolean).join(' · ').slice(0, 250),
    }
  })

  await prisma.$transaction(async tx => {
    const claimed = await tx.expenseDraft.updateMany({
      where: { id: draftId, transporterId, status: 'PENDING' },
      data: { status: 'APPROVED', reviewedAt: new Date(), items: items as unknown as Prisma.InputJsonValue },
    })
    if (claimed.count !== 1) throw new UserError('This draft was already reviewed')
    await tx.expense.createMany({ data: rows })
  })
  revalidateDashboard()
}

export async function rejectExpenseDraft(draftId: string) {
  const { transporterId } = await requireTenant('FIELD_MANAGER')
  await prisma.expenseDraft.updateMany({ where: { id: draftId, transporterId, status: 'PENDING' }, data: { status: 'REJECTED', reviewedAt: new Date() } })
  revalidateDashboard()
}

// ========================
// Team logins & WhatsApp numbers (admins only)
// ========================

export async function getTeam() {
  const { transporterId } = await requireTenant()
  return prisma.user.findMany({
    where: { transporterId, role: { in: ['ORG_ADMIN', 'FIELD_MANAGER'] } },
    select: { id: true, email: true, role: true, phone: true },
    orderBy: { email: 'asc' },
  })
}

export async function setUserPhone(userId: string, phoneInput: string) {
  const { transporterId } = await requireTenant()
  const phone = phoneInput.trim() ? normalizePhone(phoneInput) : null
  if (phoneInput.trim() && !phone) throw new UserError('Enter a mobile number with country code, e.g. 9198xxxxxxxx')
  try {
    const updated = await prisma.user.updateMany({ where: { id: userId, transporterId, role: { in: ['ORG_ADMIN', 'FIELD_MANAGER'] } }, data: { phone } })
    if (!updated.count) throw new UserError('User not found')
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new UserError('This number is already registered to another login')
    throw error
  }
  revalidateDashboard()
}

export async function createFieldManager(formData: FormData) {
  const { transporterId } = await requireTenant()
  const email = ((formData.get('email') as string) || '').trim().toLowerCase()
  const password = (formData.get('password') as string) || ''
  const phoneInput = ((formData.get('phone') as string) || '').trim()
  const phone = phoneInput ? normalizePhone(phoneInput) : null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError('Enter a valid email')
  if (password.length < 8) throw new UserError('Password must be at least 8 characters')
  if (phoneInput && !phone) throw new UserError('Enter a mobile number with country code, e.g. 9198xxxxxxxx')
  try {
    await prisma.user.create({
      data: { email, password: await bcrypt.hash(password, 10), role: 'FIELD_MANAGER', mustChangePassword: true, phone, transporterId },
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new UserError('That email or number is already registered')
    throw error
  }
  revalidateDashboard()
}
