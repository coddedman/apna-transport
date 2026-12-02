import { signOut } from '@/lib/auth'
import { currentUser } from '@/lib/tenant'
import { tenantBlocked, trialDaysLeft } from '@/lib/access'
import DashboardClientLayout from '@/components/DashboardClientLayout'

export const metadata = {
  title: 'Dashboard — Apna Transport',
}

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const user = await currentUser()
  const tenant = user?.transporter ?? null
  // Deleted user, changed password, or expired trial: the session token alone is not enough.
  const notice = !user
    ? { title: 'Your session has ended', body: 'Your password was changed or your access was removed. Please sign in again.' }
    : tenant && tenantBlocked(tenant)
      ? { title: 'Your free trial has ended', body: 'Your data is safe. Contact support to activate your account and continue.' }
      : null

  if (notice) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--color-bg-primary)] text-[var(--color-text-primary)]">
        <div className="max-w-md text-center flex flex-col gap-3">
          <h1 className="text-xl font-bold">{notice.title}</h1>
          <p className="text-[var(--color-text-muted)]">{notice.body}</p>
          <form action={async () => { 'use server'; await signOut({ redirectTo: '/login' }) }} className="self-center">
            <button className="btn btn-secondary">Sign out</button>
          </form>
        </div>
      </div>
    )
  }

  const daysLeft = tenant ? trialDaysLeft(tenant) : null

  return (
    <DashboardClientLayout>
      {daysLeft !== null && (
        <div className="px-4 py-2 text-[13px] text-center bg-[var(--color-accent-subtle)] text-[var(--color-accent)]">
          Free trial: {daysLeft} day{daysLeft === 1 ? '' : 's'} left. Contact support to activate your account.
        </div>
      )}
      {children}
    </DashboardClientLayout>
  )
}
