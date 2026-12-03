'use client'

import { useTransition } from 'react'
import toast from 'react-hot-toast'
import { draftInvoicesNow, issueDraftInvoice, deletePartyBill, updateBillingSettings } from '@/lib/actions/receivables'
import { errorMessage } from '@/lib/user-error'

interface Draft {
  id: string
  periodStart: Date | string
  periodEnd: Date | string
  totalTrips: number
  totalWeight: number
  billAmount: number
  project: { projectName: string }
}

const fmt = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`
const fmtDate = (d: Date | string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })

interface Settings { billingCycle: string; paymentTermsDays: number; invoicePrefix: string; nextInvoiceNo: number }

export default function DraftInvoices({ drafts, settings }: { drafts: Draft[]; settings: Settings }) {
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
    <section className="card" style={{ padding: 20, marginBottom: 24 }} aria-label="Draft invoices">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <h2 style={{ fontSize: 14, fontWeight: 700 }}>Draft Invoices</h2>
          <p style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
            Drafted automatically every morning for the last closed billing period. Review, then issue to assign an invoice number and due date.
          </p>
        </div>
        <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => run(async () => {
          const r = await draftInvoicesNow()
          if (!r.trips) throw new Error(`No unbilled trips for ${r.period.start} to ${r.period.end}`)
        }, 'Draft invoices updated')}>
          {pending ? 'Working…' : 'Draft now'}
        </button>
      </div>

      <details style={{ marginTop: 12, fontSize: 12 }}>
        <summary style={{ cursor: 'pointer', color: 'var(--color-text-secondary)' }}>
          Billing settings · {settings.billingCycle === 'MONTHLY' ? 'Monthly' : 'Fortnightly'} · {settings.paymentTermsDays}-day terms · next {settings.invoicePrefix}-{String(settings.nextInvoiceNo).padStart(4, '0')}
        </summary>
        <form
          action={formData => run(() => updateBillingSettings(formData), 'Billing settings saved')}
          style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 12 }}
        >
          <label className="form-group">
            <span className="form-label">Billing cycle</span>
            <select name="billingCycle" className="form-select" defaultValue={settings.billingCycle}>
              <option value="FORTNIGHTLY">Fortnightly (1–15, 16–end)</option>
              <option value="MONTHLY">Monthly</option>
            </select>
          </label>
          <label className="form-group">
            <span className="form-label">Payment terms (days)</span>
            <input name="paymentTermsDays" type="number" min={0} max={365} className="form-input" defaultValue={settings.paymentTermsDays} required />
          </label>
          <label className="form-group">
            <span className="form-label">Invoice prefix</span>
            <input name="invoicePrefix" className="form-input" defaultValue={settings.invoicePrefix} maxLength={16} required />
          </label>
          <label className="form-group">
            <span className="form-label">Next invoice no.</span>
            <input name="nextInvoiceNo" type="number" min={1} className="form-input" defaultValue={settings.nextInvoiceNo} required />
          </label>
          <button className="btn btn-primary btn-sm" disabled={pending}>Save</button>
        </form>
      </details>

      {drafts.length > 0 && (
        <div style={{ overflowX: 'auto', marginTop: 16 }}>
          <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
            <thead>
              <tr><th style={{ textAlign: 'left' }}>Project</th><th>Period</th><th>Trips</th><th>Weight (MT)</th><th>Freight</th><th>Action</th></tr>
            </thead>
            <tbody>
              {drafts.map(d => (
                <tr key={d.id} style={{ borderTop: '1px solid var(--color-border)' }}>
                  <td style={{ padding: '12px 0' }}>{d.project.projectName}</td>
                  <td style={{ textAlign: 'center' }}>{fmtDate(d.periodStart)} – {fmtDate(d.periodEnd)}</td>
                  <td style={{ textAlign: 'center' }}>{d.totalTrips}</td>
                  <td style={{ textAlign: 'center' }}>{d.totalWeight}</td>
                  <td style={{ textAlign: 'center' }}>{fmt(d.billAmount)}</td>
                  <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                    <button className="btn btn-primary btn-sm" disabled={pending} onClick={() => run(() => issueDraftInvoice(d.id), 'Invoice issued')}>Issue</button>{' '}
                    <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => {
                      if (confirm('Discard this draft? Its trips go back to unbilled work.')) run(() => deletePartyBill(d.id), 'Draft discarded')
                    }}>Discard</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
