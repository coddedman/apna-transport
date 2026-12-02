import type { Role } from '@prisma/client'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { tenantBlocked } from '@/lib/access'

// The one gate every tenant server action goes through. Defaults to admins only;
// pass 'FIELD_MANAGER' explicitly for field-work actions. Owners and super admins never pass.
export async function requireTenant(...extraRoles: Role[]) {
  const user = (await auth())?.user
  const allowed: Role[] = ['ORG_ADMIN', ...extraRoles]
  if (!user?.transporterId || !user.role || !allowed.includes(user.role)) throw new Error('Unauthorized')

  const tenant = await prisma.transporter.findUnique({
    where: { id: user.transporterId },
    select: { active: true, trialEndsAt: true },
  })
  if (!tenant) throw new Error('Unauthorized')
  if (tenantBlocked(tenant)) throw new Error('Your free trial has ended. Contact support to activate your account.')

  return { transporterId: user.transporterId, userId: user.id, role: user.role }
}
