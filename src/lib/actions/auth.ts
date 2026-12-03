'use server'

import { prisma } from '@/lib/db'
import { auth, signOut } from '@/lib/auth'
import bcrypt from 'bcryptjs'
import { TRIAL_DAYS } from '@/lib/access'
import { UserError } from '@/lib/user-error'

export async function changePassword(formData: FormData) {
  const session = await auth()
  if (!session?.user?.id) throw new UserError('Unauthorized')

  const newPassword = formData.get('newPassword') as string
  const confirmPassword = formData.get('confirmPassword') as string

  if (!newPassword || newPassword.length < 8) {
    throw new UserError('Password must be at least 8 characters')
  }

  if (newPassword !== confirmPassword) {
    throw new UserError('Passwords do not match')
  }

  const hashedPassword = await bcrypt.hash(newPassword, 10)

  await prisma.user.update({
    where: { id: session.user.id },
    data: {
      password: hashedPassword,
      mustChangePassword: false,
    }
  })

  // Clear the visible default password on the Owner record 
  // so admin sees null (meaning owner has set their own password)
  await prisma.owner.updateMany({
    where: { userId: session.user.id },
    data: { defaultPassword: null }
  })

  // The new password invalidates every existing session (see currentUser), including this one.
  await signOut({ redirect: false })
  return { success: true }
}

// Returns { error } instead of throwing: production hides thrown server-action messages,
// and a new customer needs to see why signup failed.
export async function registerTransporter(formData: FormData): Promise<{ error?: string }> {
  const name = (formData.get('name') as string)?.trim()
  const email = (formData.get('email') as string)?.trim().toLowerCase()
  const password = formData.get('password') as string
  const registration = (formData.get('registration') as string)?.trim() || null

  if (!name || !email || !password) return { error: 'Company name, email and password are required' }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Enter a valid email address' }
  if (password.length < 8) return { error: 'Password must be at least 8 characters' }
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) return { error: 'An account with this email already exists' }

  const hashedPassword = await bcrypt.hash(password, 10)

  // ponytail: no email verification or signup rate limit; add both before advertising the signup page widely.
  await prisma.$transaction(async (tx) => {
    const transporter = await tx.transporter.create({
      data: {
        name,
        registration,
        active: false,
        trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 86400000),
      }
    })

    await tx.user.create({
      data: {
        email,
        password: hashedPassword,
        role: 'ORG_ADMIN',
        transporterId: transporter.id,
      }
    })

  })
  return {}
}
