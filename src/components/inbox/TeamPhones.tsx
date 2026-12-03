'use client'

import { useTransition } from 'react'
import toast from 'react-hot-toast'
import { createFieldManager, setUserPhone } from '@/lib/actions/expenseDrafts'
import { errorMessage } from '@/lib/user-error'

interface Member { id: string; email: string; role: string; phone: string | null }

export default function TeamPhones({ team }: { team: Member[] }) {
  const [pending, startTransition] = useTransition()
  const run = (work: () => Promise<unknown>, done: string) => startTransition(async () => {
    try {
      await work()
      toast.success(done)
    } catch (err) {
      toast.error(errorMessage(err, 'Something went wrong'))
    }
  })

  return (
    <section className="card" style={{ padding: 20, marginTop: 24 }} aria-label="WhatsApp numbers">
      <h2 style={{ fontSize: 14, fontWeight: 700 }}>WhatsApp numbers</h2>
      <p style={{ fontSize: 12, color: 'var(--color-text-muted)', margin: '6px 0 16px' }}>
        Only these numbers can send expenses to your company&apos;s WhatsApp. Messages from other numbers are ignored.
      </p>

      {team.map(m => (
        <form key={m.id} action={fd => run(() => setUserPhone(m.id, fd.get('phone') as string), 'Number saved')}
          style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8, fontSize: 13 }}>
          <span style={{ minWidth: 220 }}>{m.email} <span style={{ color: 'var(--color-text-muted)' }}>· {m.role === 'ORG_ADMIN' ? 'Admin' : 'Field manager'}</span></span>
          <input name="phone" className="form-input" aria-label={`WhatsApp number for ${m.email}`} placeholder="98xxxxxxxx" defaultValue={m.phone ?? ''} style={{ width: 170 }} />
          <button className="btn btn-secondary btn-sm" disabled={pending}>Save</button>
        </form>
      ))}

      <details style={{ marginTop: 16, fontSize: 13 }}>
        <summary style={{ cursor: 'pointer', color: 'var(--color-text-secondary)' }}>Add a field manager login</summary>
        <form action={fd => run(() => createFieldManager(fd), 'Field manager added. They must change the password at first login.')}
          style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 12 }}>
          <label className="form-group"><span className="form-label">Email</span><input name="email" type="email" className="form-input" required /></label>
          <label className="form-group"><span className="form-label">Temporary password</span><input name="password" type="password" minLength={8} className="form-input" required /></label>
          <label className="form-group"><span className="form-label">WhatsApp number</span><input name="phone" className="form-input" placeholder="98xxxxxxxx" /></label>
          <button className="btn btn-primary btn-sm" disabled={pending}>Add</button>
        </form>
      </details>
    </section>
  )
}
