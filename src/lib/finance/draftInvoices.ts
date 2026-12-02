import { prisma } from '@/lib/db'
import { financeTransaction } from './transaction'
import { eligibleTrips } from './eligibleTrips'
import { summarizeTrips } from './tripBilling'
import { istToday, lastClosedPeriod } from './billingCycle'

// Draft one freight invoice per project for the last closed billing period, from its unbilled trips.
// Safe to run repeatedly: late trips are added to the existing draft for that project and period.
// Drafts hold their trips (so nothing double-bills them) but stay out of receivables until issued.
export async function draftInvoices(transporterId: string, today = istToday()) {
  const tenant = await prisma.transporter.findUniqueOrThrow({ where: { id: transporterId }, select: { billingCycle: true } })
  const period = lastClosedPeriod(tenant.billingCycle, today)
  const periodStart = new Date(period.start)
  const periodEnd = new Date(period.end)

  return financeTransaction(async tx => {
    const trips = await eligibleTrips(tx, transporterId, undefined, period)
    const byProject = new Map<string, string[]>()
    for (const trip of trips) byProject.set(trip.projectId, [...(byProject.get(trip.projectId) ?? []), trip.id])

    for (const [projectId, tripIds] of byProject) {
      const bill = await tx.partyBill.findFirst({ where: { transporterId, projectId, draft: true, periodStart, periodEnd } })
        ?? await tx.partyBill.create({
          data: { billNo: `DRAFT ${period.start}`, projectId, periodStart, periodEnd, billAmount: 0, billType: 'FREIGHT', tripLinked: true, draft: true, transporterId },
        })
      await tx.trip.updateMany({ where: { id: { in: tripIds }, partyBillId: null }, data: { partyBillId: bill.id } })
      const linked = await tx.trip.findMany({ where: { partyBillId: bill.id }, select: { weight: true, partyFreightAmount: true } })
      await tx.partyBill.update({ where: { id: bill.id }, data: summarizeTrips(linked) })
    }

    return { period, projects: byProject.size, trips: trips.length }
  })
}
