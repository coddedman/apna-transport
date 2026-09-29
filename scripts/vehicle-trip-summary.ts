// Total trips (and freight/weight totals) for one vehicle, matched by plate number or suffix.
// Usage: npx tsx scripts/vehicle-trip-summary.ts 5709
//        npx tsx scripts/vehicle-trip-summary.ts BR01GN0351
//        npx tsx scripts/vehicle-trip-summary.ts 5709 2026-04-01 2026-06-30
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const ymd = (d: Date) => d.toISOString().slice(0, 10)

async function main() {
  const [query, fromArg, toArg] = process.argv.slice(2)

  if (!query) {
    console.error('Usage: npx tsx scripts/vehicle-trip-summary.ts <plateNo or suffix> [fromDate] [toDate]')
    process.exit(1)
  }

  const dateFilter: { gte?: Date; lte?: Date } = {}
  if (fromArg) dateFilter.gte = new Date(fromArg)
  if (toArg) dateFilter.lte = new Date(`${toArg}T23:59:59`)
  const tripWhere = fromArg || toArg ? { date: dateFilter } : {}

  // Match on the fragment the user typed, so "5709" finds BR01GN5709.
  const vehicles = await prisma.vehicle.findMany({
    where: { plateNo: { contains: query, mode: 'insensitive' } },
    include: {
      owner: { select: { ownerName: true } },
      project: { select: { projectName: true } },
      trips: { where: tripWhere, orderBy: { date: 'asc' } },
    },
    orderBy: { plateNo: 'asc' },
  })

  if (vehicles.length === 0) {
    const all = await prisma.vehicle.findMany({ select: { plateNo: true }, orderBy: { plateNo: 'asc' } })
    console.log(`No vehicle matches "${query}".`)
    console.log(`Known plates (${all.length}): ${all.map(v => v.plateNo).join(', ')}`)
    return
  }

  if (vehicles.length > 1) {
    console.log(`"${query}" matches ${vehicles.length} vehicles — reporting each.\n`)
  }

  const range = fromArg || toArg ? ` (${fromArg ?? 'start'} to ${toArg ?? 'today'})` : ' (all time)'

  for (const v of vehicles) {
    const trips = v.trips
    const totalWeight = trips.reduce((a, t) => a + t.weight, 0)
    // Matches src/app/dashboard/vehicles/page.tsx: partyFreightAmount is revenue,
    // ownerFreightAmount is what the vehicle owner is paid.
    const totalRevenue = trips.reduce((a, t) => a + t.partyFreightAmount, 0)
    const totalOwnerPayout = trips.reduce((a, t) => a + t.ownerFreightAmount, 0)

    console.log('='.repeat(60))
    console.log(`${v.plateNo}  —  owner: ${v.owner.ownerName}  |  project: ${v.project?.projectName ?? 'unassigned'}`)
    console.log('='.repeat(60))
    console.log(`TOTAL TRIPS${range}: ${trips.length}`)

    if (trips.length === 0) {
      console.log('')
      continue
    }

    console.log(`First trip:        ${ymd(trips[0].date)}`)
    console.log(`Last trip:         ${ymd(trips[trips.length - 1].date)}`)
    console.log(`Total weight:      ${totalWeight.toFixed(2)} MT`)
    console.log(`Avg weight/trip:   ${(totalWeight / trips.length).toFixed(2)} MT`)
    console.log(`Total revenue:     ${inr(totalRevenue)}`)
    console.log(`Total owner payout:${inr(totalOwnerPayout)}`)
    console.log(`Avg revenue/trip:  ${inr(totalRevenue / trips.length)}`)

    // Month-by-month trip counts
    const byMonth = new Map<string, { count: number; weight: number }>()
    for (const t of trips) {
      const key = ymd(t.date).slice(0, 7)
      const row = byMonth.get(key) ?? { count: 0, weight: 0 }
      row.count += 1
      row.weight += t.weight
      byMonth.set(key, row)
    }

    console.log('\nMonth      Trips   Weight (MT)')
    for (const [month, row] of [...byMonth.entries()].sort()) {
      console.log(`${month}    ${String(row.count).padStart(5)}   ${row.weight.toFixed(2).padStart(10)}`)
    }
    console.log('')
  }
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect())
