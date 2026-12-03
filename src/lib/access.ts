// Pure access rules, shared by the proxy (page access) and requireTenant (server actions).

// Field managers do field work only: log trips and expenses, review their WhatsApp drafts.
const FIELD_PATHS = ['/dashboard/trips', '/dashboard/expenses', '/dashboard/inbox']
export const FIELD_HOME = '/dashboard/trips'

export function canVisit(role: string | undefined, path: string) {
  if (role !== 'FIELD_MANAGER') return true
  return FIELD_PATHS.some(p => path === p || path.startsWith(p + '/'))
}

// Tenants created by self-signup start inactive with a trial end date. A platform admin activates them.
export function tenantBlocked(t: { active: boolean; trialEndsAt: Date | null }, now = new Date()) {
  return !t.active && (!t.trialEndsAt || t.trialEndsAt <= now)
}

export const TRIAL_DAYS = 14

// Whole days left in a running trial, or null for active tenants.
export function trialDaysLeft(t: { active: boolean; trialEndsAt: Date | null }, now = new Date()) {
  return !t.active && t.trialEndsAt ? Math.ceil((t.trialEndsAt.getTime() - now.getTime()) / 86400000) : null
}
