'use server'

import { prisma } from '@/lib/db'
import { requireTenant } from '@/lib/tenant'
import { revalidateDashboard } from '@/lib/actions/revalidate'
import { UserError } from '@/lib/user-error'

export async function createOwnerAdvance(formData: FormData) {
  const { transporterId } = await requireTenant()

  const ownerId   = formData.get('ownerId') as string
  const amount    = parseFloat(formData.get('amount') as string)
  const remarks   = formData.get('remarks') as string
  const projectId = formData.get('projectId') as string
  const dateStr   = formData.get('date') as string

  if (!ownerId || isNaN(amount) || amount <= 0) {
    throw new UserError('Owner and a valid amount are required')
  }

  const owner = await prisma.owner.findFirst({ where: { id: ownerId, transporterId } })
  if (!owner) throw new UserError('Owner not found')

  const advanceDate = dateStr ? new Date(dateStr + 'T00:00:00') : new Date()

  await prisma.ownerAdvance.create({
    data: { ownerId, amount, remarks: remarks || null, projectId: projectId || null, date: advanceDate }
  })

  revalidateDashboard()
}

export async function updateOwnerAdvance(formData: FormData) {
  const { transporterId } = await requireTenant()

  const advanceId = formData.get('advanceId') as string
  const amount    = parseFloat(formData.get('amount') as string)
  const remarks   = formData.get('remarks') as string
  const projectId = formData.get('projectId') as string
  const dateStr   = formData.get('date') as string

  if (!advanceId || isNaN(amount) || amount <= 0) {
    throw new UserError('Valid advance ID and amount are required')
  }

  const advance = await prisma.ownerAdvance.findFirst({
    where: { id: advanceId },
    include: { owner: true }
  })
  if (!advance || advance.owner.transporterId !== transporterId) {
    throw new UserError('Advance not found')
  }

  const advanceDate = dateStr ? new Date(dateStr + 'T00:00:00') : advance.date

  await prisma.ownerAdvance.update({
    where: { id: advanceId },
    data: { amount, remarks: remarks || null, projectId: projectId || null, date: advanceDate }
  })

  revalidateDashboard()
}

export async function deleteOwnerAdvance(advanceId: string) {
  const { transporterId } = await requireTenant()

  const advance = await prisma.ownerAdvance.findFirst({
    where: { id: advanceId },
    include: { owner: true }
  })
  if (!advance || advance.owner.transporterId !== transporterId) {
    throw new UserError('Advance not found')
  }

  await prisma.ownerAdvance.delete({ where: { id: advanceId } })

  revalidateDashboard()
}
