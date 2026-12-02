import { auth, signOut } from '@/lib/auth'
import { prisma } from '@/lib/db'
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
  const transporterId = (await auth())?.user?.transporterId
  const tenant = transporterId
    ? await prisma.transporter.findUnique({ where: { id: transporterId }, select: { active: true, trialEndsAt: true } })
    : null

  if (tenant && tenantBlocked(tenant)) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--color-bg-primary)] text-[var(--color-text-primary)]">
        <div className="max-w-md text-center flex flex-col gap-3">
          <h1 className="text-xl font-bold">Your free trial has ended</h1>
          <p className="text-[var(--color-text-muted)]">Your data is safe. Contact support to activate your account and continue.</p>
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
