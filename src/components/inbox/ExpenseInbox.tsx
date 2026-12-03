'use client'

import { useState, useTransition } from 'react'
import toast from 'react-hot-toast'
import { approveExpenseDraft, rejectExpenseDraft } from '@/lib/actions/expenseDrafts'
import type { DraftItem } from '@/lib/ai/expenseExtraction'
import { errorMessage } from '@/lib/user-error'

const TYPES = [
  { value: 'FUEL', label: 'Fuel' },
  { value: 'TOLL', label: 'Toll' },
  { value: 'MAINTENANCE', label: 'Repair / maintenance' },
  { value: 'DRIVER_ADVANCE', label: 'Driver advance' },
  { value: 'CASH_PAYMENT', label: 'Cash payment' },
] as const

interface Draft { id: string; createdAt: Date | string; text: string | null; note: string | null; from: string; items: DraftItem[] }

function DraftCard({ draft, vehicles }: { draft: Draft; vehicles: { id: string; plateNo: string }[] }) {
  const [items, setItems] = useState(draft.items)
  const [pending, startTransition] = useTransition()
  const edit = (i: number, patch: Partial<DraftItem>) => setItems(items.map((it, j) => (j === i ? { ...it, ...patch } : it)))

  const run = (work: () => Promise<unknown>, done: string) => startTransition(async () => {
    try {
      await work()
      toast.success(done)
    } catch (err) {
      toast.error(errorMessage(err, 'Something went wrong'))
    }
  })

  return (
    <div className="card" style={{ padding: 16, marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', fontSize: 12, color: 'var(--color-text-muted)' }}>
        <span>From {draft.from} · {new Date(draft.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
        {draft.text && <span style={{ fontStyle: 'italic' }}>“{draft.text}”</span>}
      </div>
      {draft.note && <p style={{ fontSize: 12, color: 'var(--color-warning)', marginTop: 6 }}>⚠️ {draft.note}</p>}

      <div style={{ overflowX: 'auto', marginTop: 12 }}>
        <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
          <thead>
            <tr><th style={{ textAlign: 'left' }}>Vehicle</th><th style={{ textAlign: 'left' }}>Type</th><th style={{ textAlign: 'left' }}>Amount ₹</th><th style={{ textAlign: 'left' }}>Date</th><th style={{ textAlign: 'left' }}>Remarks</th><th /></tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i}>
                <td>
                  <select className="form-select" aria-label="Vehicle" value={it.vehicleId ?? ''} onChange={e => edit(i, { vehicleId: e.target.value || null })}
                    style={!it.vehicleId ? { borderColor: 'var(--color-danger)' } : undefined}>
                    <option value="">{it.plateNo ? `“${it.plateNo}” — choose` : 'Choose vehicle'}</option>
                    {vehicles.map(v => <option key={v.id} value={v.id}>{v.plateNo}</option>)}
                  </select>
                </td>
                <td>
                  <select className="form-select" aria-label="Type" value={it.type} onChange={e => edit(i, { type: e.target.value as DraftItem['type'] })}>
                    {TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </td>
                <td><input className="form-input" aria-label="Amount" type="number" min={0} step="0.01" value={it.amount} onChange={e => edit(i, { amount: Number(e.target.value) })} style={{ width: 110 }} /></td>
                <td><input className="form-input" aria-label="Date" type="date" value={it.date} onChange={e => edit(i, { date: e.target.value })} /></td>
                <td><input className="form-input" aria-label="Remarks" value={it.remarks} onChange={e => edit(i, { remarks: e.target.value })} /></td>
                <td><button className="btn btn-secondary btn-sm" aria-label="Remove entry" onClick={() => setItems(items.filter((_, j) => j !== i))}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button className="btn btn-primary btn-sm" disabled={pending || !items.length} onClick={() => run(() => approveExpenseDraft(draft.id, items), `${items.length} expense${items.length === 1 ? '' : 's'} logged`)}>
          Approve {items.length}
        </button>
        <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => run(() => rejectExpenseDraft(draft.id), 'Draft rejected')}>Reject</button>
      </div>
    </div>
  )
}

export default function ExpenseInbox({ drafts, vehicles }: { drafts: Draft[]; vehicles: { id: string; plateNo: string }[] }) {
  if (!drafts.length) {
    return <div className="card" style={{ padding: 24, textAlign: 'center', color: 'var(--color-text-muted)', fontSize: 13 }}>No expenses waiting for approval.</div>
  }
  return <>{drafts.map(d => <DraftCard key={d.id} draft={d} vehicles={vehicles} />)}</>
}
