import { auth } from '@/lib/auth'
import PageHeader from '@/components/PageHeader'
import ExpenseInbox from '@/components/inbox/ExpenseInbox'
import TeamPhones from '@/components/inbox/TeamPhones'
import { getPendingExpenseDrafts, getTeam } from '@/lib/actions/expenseDrafts'

export const metadata = { title: 'Inbox — Apna Transport' }

export default async function InboxPage() {
  const isAdmin = (await auth())?.user?.role === 'ORG_ADMIN'
  const [{ drafts, vehicles }, team] = await Promise.all([getPendingExpenseDrafts(), isAdmin ? getTeam() : null])

  return (
    <div className="page-container">
      <PageHeader title="Inbox" subtitle="Expenses sent on WhatsApp, read by AI — check and approve" />
      <div className="page-body">
        <ExpenseInbox drafts={drafts} vehicles={vehicles} />
        {team && <TeamPhones team={team} />}
      </div>
    </div>
  )
}
