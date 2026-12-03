'use server'

import { prisma } from '@/lib/db'
import { requireTenant } from '@/lib/tenant'
import { revalidateDashboard } from '@/lib/actions/revalidate'
import bcrypt from 'bcryptjs'
import { UserError } from '@/lib/user-error'

export async function getOwners() {
  const { transporterId } = await requireTenant()

  return await prisma.owner.findMany({
    where: { transporterId },
    include: {
      vehicles: true,
      user: { select: { email: true } },
    },
    orderBy: {
      ownerName: 'asc'
    }
  })
}

export async function createOwner(formData: FormData) {
  const { transporterId } = await requireTenant()

  const ownerName = (formData.get('ownerName') as string)?.trim()
  const phone = (formData.get('phone') as string)?.trim()
  const email = (formData.get('email') as string)?.trim().toLowerCase()
  const password = (formData.get('password') as string)?.trim()

  if (!ownerName || !phone) {
    throw new UserError('Owner name and phone are required')
  }
  if (password && password.length < 8) throw new UserError('Password must be at least 8 characters')

  let userId: string | undefined

  if (email && password) {
    const existing = await prisma.user.findUnique({ where: { email } })
    if (existing) {
      throw new UserError('This email is already registered')
    }

    const hashedPassword = await bcrypt.hash(password, 10)

    const user = await prisma.user.create({
      data: {
        email,
        password: hashedPassword,
        role: 'OWNER',
        mustChangePassword: true,
        transporterId,
      }
    })
    userId = user.id
  }

  const owner = await prisma.owner.create({
    data: {
      ownerName,
      phone,
      transporterId,
      userId: userId || null,
      defaultPassword: null, // Never store plaintext passwords
    }
  })

  revalidateDashboard()
  return owner
}

export async function updateOwner(formData: FormData) {
  const { transporterId } = await requireTenant()

  const ownerId = formData.get('ownerId') as string
  const ownerName = formData.get('ownerName') as string
  const phone = formData.get('phone') as string
  const email = (formData.get('email') as string)?.trim().toLowerCase()
  const resetPassword = formData.get('resetPassword') as string

  if (!ownerId || !ownerName || !phone) {
    throw new UserError('Owner name and phone are required')
  }
  if (resetPassword && resetPassword.length < 8) throw new UserError('Password must be at least 8 characters')

  // Get existing owner
  const existing = await prisma.owner.findUnique({
    where: { id: ownerId },
    include: { user: true }
  })

  if (!existing || existing.transporterId !== transporterId) {
    throw new UserError('Owner not found')
  }

  // If owner has a linked user account, update email
  if (existing.userId && existing.user) {
    const updateData: any = {}

    if (email && email !== existing.user.email) {
      // Check if new email is taken
      const emailTaken = await prisma.user.findUnique({ where: { email } })
      if (emailTaken && emailTaken.id !== existing.userId) {
        throw new UserError('This email is already registered')
      }
      updateData.email = email
    }

    // If resetting password
    if (resetPassword) {
      updateData.password = await bcrypt.hash(resetPassword, 10)
      updateData.mustChangePassword = true
    }

    if (Object.keys(updateData).length > 0) {
      await prisma.user.update({
        where: { id: existing.userId },
        data: updateData,
      })
    }
  }

  // If no user exists but email+resetPassword provided, create one
  if (!existing.userId && email && resetPassword) {
    const emailTaken = await prisma.user.findUnique({ where: { email } })
    if (emailTaken) throw new UserError('This email is already registered')

    const hashedPassword = await bcrypt.hash(resetPassword, 10)
    const newUser = await prisma.user.create({
      data: {
        email,
        password: hashedPassword,
        role: 'OWNER',
        mustChangePassword: true,
        transporterId,
      }
    })

    await prisma.owner.update({
      where: { id: ownerId },
      data: {
        ownerName,
        phone,
        userId: newUser.id,
        defaultPassword: resetPassword,
      }
    })

    revalidateDashboard()
    return
  }

  // Update owner record
  await prisma.owner.update({
    where: { id: ownerId },
    data: {
      ownerName,
      phone,
      ...(resetPassword ? { defaultPassword: null } : {}), // Never store plaintext passwords
    }
  })

  revalidateDashboard()
}

export async function deleteOwner(ownerId: string) {
  const { transporterId } = await requireTenant()

  const owner = await prisma.owner.findUnique({
    where: { id: ownerId },
    include: { vehicles: true }
  })

  if (!owner || owner.transporterId !== transporterId) {
    throw new UserError('Owner not found')
  }

  if (owner.vehicles.length > 0) {
    throw new UserError(`Cannot delete: ${owner.ownerName} has ${owner.vehicles.length} vehicle(s) linked. Remove them first.`)
  }

  // Delete linked user account if exists — use transaction to prevent orphaned records
  await prisma.$transaction(async (tx) => {
    // Clean up financial records first
    await tx.ownerAdvance.deleteMany({ where: { ownerId } })
    await tx.settlement.deleteMany({ where: { ownerId } })
    // Delete owner
    await tx.owner.delete({ where: { id: ownerId } })
    // Delete linked user account
    if (owner.userId) {
      await tx.user.delete({ where: { id: owner.userId } })
    }
  })

  revalidateDashboard()
}
