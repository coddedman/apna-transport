import type { Role } from '@prisma/client'
import { auth, passwordVersion } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { tenantBlocked } from '@/lib/access'
import { UserError } from '@/lib/user-error'

// The signed-in user as the database sees them now, not as the 30-day session token remembers.
// Null when the user was deleted or their password changed after this session was issued.
export async function currentUser() {
  const session = (await auth())?.user
  if (!session?.id) return null
  const user = await prisma.user.findUnique({
    where: { id: session.id },
    select: {
      id: true, role: true, transporterId: true, mustChangePassword: true, password: true,
      transporter: { select: { active: true, trialEndsAt: true } },
    },
  })
  if (!user || passwordVersion(user.password) !== session.pwv) return null
  const { password: _, ...rest } = user
  return rest
}

// The one gate every tenant server action goes through. Defaults to admins only;
// pass 'FIELD_MANAGER' explicitly for field-work actions. Owners and super admins never pass.
export async function requireTenant(...extraRoles: Role[]) {
  const user = await currentUser()
  const allowed: Role[] = ['ORG_ADMIN', ...extraRoles]
  if (!user?.transporterId || !user.transporter || !allowed.includes(user.role) || user.mustChangePassword) {
    throw new UserError('Unauthorized')
  }
  if (tenantBlocked(user.transporter)) throw new UserError('Your free trial has ended. Contact support to activate your account.')

  return { transporterId: user.transporterId, userId: user.id, role: user.role }
}
