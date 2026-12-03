'use server'

import { prisma } from '@/lib/db'
import { auth } from '@/lib/auth'
import { revalidateDashboard } from '@/lib/actions/revalidate'
import { unrecoveredAdvance } from '@/lib/finance/settlement'

// ========================
// Rate Override Management
// ========================

export async function setVehicleRateOverride(vehicleId: string, ownerRateOverride: number | null) {
  const session = await auth()
  const transporterId = (session?.user as any)?.transporterId
  if (!transporterId) throw new Error('Unauthorized')
  const vehicle = await prisma.vehicle.findFirst({ where: { id: vehicleId, owner: { transporterId } } })
  if (!vehicle) throw new Error('Vehicle not found')
  await prisma.vehicle.update({ where: { id: vehicleId }, data: { ownerRateOverride } })
  revalidateDashboard()
  return { success: true }
}

export async function setOwnerRateOverride(ownerId: string, ownerRateOverride: number | null) {
  const session = await auth()
  const transporterId = (session?.user as any)?.transporterId
  if (!transporterId) throw new Error('Unauthorized')
  const owner = await prisma.owner.findFirst({ where: { id: ownerId, transporterId } })
  if (!owner) throw new Error('Owner not found')
  await prisma.owner.update({ where: { id: ownerId }, data: { ownerRateOverride } })
  revalidateDashboard()
  return { success: true }
}

// ========================
// Bill Generation
// ========================

export interface BillPeriod {
  type: 'weekly' | 'monthly' | 'custom' | 'till_date'
  startDate: string
  endDate: string
}

export interface DeductionItem {
  type: string; label: string; date: string; amount: number; note?: string
}
export interface PaidItem {
  type: string; label: string; date: string; amount: number; note?: string
}

export interface VehicleBillLine {
  plateNo: string; vehicleId: string; ownerName: string; ownerId: string
  ownerRateOverride: number | null; ownerOwnerRateOverride: number | null
  effectiveOwnerRate: number; effectiveRateSource: 'vehicle' | 'owner' | 'project' | 'default'
  trips: { id: string; date: string; invoiceNo: string | null; lrNo: string | null; weight: number; appliedOwnerRate: number; ownerFreightAmount: number; ownerPayout: number }[]
  totalTrips: number; totalWeight: number; grossPayout: number
  deductions: { fuel: number; toll: number; maintenance: number; driverAdvance: number; ownerAdvance: number; other: number; total: number; items: DeductionItem[] }
  netSettlement: number; previouslyPaid: number; paidItems: PaidItem[]; balanceDue: number
}

export interface OwnerBillSummary {
  ownerId: string; ownerName: string; vehicles: VehicleBillLine[]
  totalGross: number; totalDeductions: number; totalNet: number
  ownerAdvanceTotal: number; ownerAdvanceItems: PaidItem[]
  carryForwardBalance: number
  totalBalanceDue: number
}

export interface BillSummary {
  period: { start: string; end: string; label: string; isTillDate: boolean }
  vehicles: VehicleBillLine[]; ownerSummaries: OwnerBillSummary[]
  grandTotal: { trips: number; weight: number; grossPayout: number; totalDeductions: number; netSettlement: number; totalAdvancesPaid: number; totalCarryForward: number; totalBalanceDue: number }
}

export async function generateBill(
  period: BillPeriod,
  vehicleIds?: string[],
  deductibleExpenseTypes: string[] = ['TOLL', 'OWNER_ADVANCE']
): Promise<BillSummary> {
  const session = await auth()
  const transporterId = (session?.user as any)?.transporterId
  if (!transporterId) throw new Error('Unauthorized')

  const isTillDate = period.type === 'till_date'
  const rawStartDate = isTillDate ? new Date('2000-01-01') : new Date(period.startDate)
  const endDate = new Date(period.endDate)
  endDate.setHours(23, 59, 59, 999)

  // Find previous settlement per owner to prevent double-counting already-settled periods/advances
  const lastSettlements = await prisma.settlement.findMany({
    where: { owner: { transporterId } },
    orderBy: { periodEnd: 'desc' },
  })
  const lastSettlementDateByOwner = new Map<string, Date>()
  for (const s of lastSettlements) {
    if (!lastSettlementDateByOwner.has(s.ownerId)) {
      lastSettlementDateByOwner.set(s.ownerId, s.periodEnd)
    }
  }

  // For till_date with no previous settlement, find earliest activity across all owners
  let globalEarliestDate: Date | null = null
  if (isTillDate) {
    const [earliestTrip, earliestExpense, earliestAdvance] = await Promise.all([
      prisma.trip.findFirst({
        where: { vehicle: { owner: { transporterId } } },
        orderBy: { date: 'asc' },
        select: { date: true }
      }),
      prisma.expense.findFirst({
        where: { vehicle: { owner: { transporterId } } },
        orderBy: { date: 'asc' },
        select: { date: true }
      }),
      prisma.ownerAdvance.findFirst({
        where: { owner: { transporterId } },
        orderBy: { date: 'asc' },
        select: { date: true }
      }),
    ])
    const dates = [earliestTrip?.date, earliestExpense?.date, earliestAdvance?.date].filter(Boolean) as Date[]
    if (dates.length > 0) {
      globalEarliestDate = new Date(Math.min(...dates.map(d => d.getTime())))
    }
  }

  // Compute actual start date per owner (used for filtering)
  function getOwnerStartDate(ownerId: string): Date {
    if (!isTillDate) return rawStartDate
    const lastEnd = lastSettlementDateByOwner.get(ownerId)
    if (lastEnd) return new Date(lastEnd.getTime() + 1)
    if (globalEarliestDate) return globalEarliestDate
    return rawStartDate
  }

  const vehicles = await prisma.vehicle.findMany({
    where: { owner: { transporterId }, ...(vehicleIds?.length ? { id: { in: vehicleIds } } : {}) },
    include: {
      owner: true, project: true,
      trips: { where: { date: { gte: rawStartDate, lte: endDate } }, orderBy: { date: 'asc' } },
      expenses: { where: { date: { gte: rawStartDate, lte: endDate } } }
    }
  })

  // Fetch all owner advances
  const ownerAdvances = await prisma.ownerAdvance.findMany({
    where: { owner: { transporterId } },
    include: { owner: true }
  })

  const project = await prisma.project.findFirst({ where: { transporterId }, orderBy: { id: 'desc' } })
  const projectOwnerRate = project?.ownerRate || 125

  const processedOwnersWithAdvances = new Set<string>()

  const vehicleBills: VehicleBillLine[] = vehicles
    .filter(v => {
      const vStartDate = getOwnerStartDate(v.ownerId)
      const activeTrips = v.trips.filter(t => t.date >= vStartDate)
      const activeExp = v.expenses.filter(e => e.date >= vStartDate)
      if (activeTrips.length > 0 || activeExp.length > 0) return true
      if (ownerAdvances.some(a => a.ownerId === v.ownerId && a.date >= vStartDate) && !processedOwnersWithAdvances.has(v.ownerId)) {
        processedOwnersWithAdvances.add(v.ownerId); return true
      }
      return false
    })
    .map(v => {
      const vStartDate = getOwnerStartDate(v.ownerId)

      // overrideRate wins when set; otherwise each trip uses its own frozen rate (already correct for
      // whatever RatePeriod covered that trip's date) instead of the project's current rate.
      const overrideRate = v.ownerRateOverride ?? (v.owner as any).ownerRateOverride ?? null
      const effectiveOwnerRate = overrideRate ?? v.project?.ownerRate ?? projectOwnerRate
      const effectiveRateSource = v.ownerRateOverride != null ? 'vehicle' : (v.owner as any).ownerRateOverride != null ? 'owner' : v.project?.ownerRate != null ? 'project' : 'default'

      const activeTrips = v.trips.filter(t => t.date >= vStartDate)
      const activeExp = v.expenses.filter(e => e.date >= vStartDate)

      const tripLines = activeTrips.map(t => {
        const appliedOwnerRate = overrideRate ?? t.ownerRate
        return {
          id: t.id, date: t.date.toISOString().split('T')[0],
          invoiceNo: t.invoiceNo, lrNo: t.lrNo, weight: t.weight,
          appliedOwnerRate, ownerFreightAmount: t.ownerFreightAmount,
          ownerPayout: t.weight * appliedOwnerRate,
        }
      })
      const grossPayout = tripLines.reduce((a, t) => a + t.ownerPayout, 0)

      const expByType = (type: string) => activeExp.filter(e => e.type === type).reduce((a, e) => a + e.amount, 0)

      // Owner advances are handled at the owner level, not per vehicle

      // Operational deductions only (fuel, toll, maintenance, driver advance, cash payment)
      // Owner advances are ALWAYS "Already Paid" — they are cash given to the owner, not operational costs
      const deductionMap = {
        fuel: expByType('FUEL'), toll: expByType('TOLL'), maintenance: expByType('MAINTENANCE'),
        driverAdvance: expByType('DRIVER_ADVANCE'),
        ownerAdvance: 0, // Owner advances never reduce netSettlement — they reduce balanceDue
        other: expByType('CASH_PAYMENT'),
      }

      const deductTotal = Object.entries(deductionMap).reduce((sum, [key, val]) => {
        const expKey = key === 'driverAdvance' ? 'DRIVER_ADVANCE' : key === 'other' ? 'CASH_PAYMENT' : key.toUpperCase()
        // ownerAdvance is always 0 here, skip it
        if (key === 'ownerAdvance') return sum
        return deductibleExpenseTypes.includes(expKey) ? sum + val : sum
      }, 0)

      // Deduction items: only operational expenses
      const deductionItems: DeductionItem[] = activeExp
        .filter(e => e.type !== 'OWNER_ADVANCE' && deductibleExpenseTypes.includes(e.type))
        .map(e => ({
          type: e.type,
          label: ({ FUEL: '⛽ Fuel', TOLL: '🛣️ Toll', MAINTENANCE: '🔧 Maintenance', DRIVER_ADVANCE: '👤 Driver Advance', CASH_PAYMENT: '💵 Cash Payment' } as any)[e.type] ?? e.type,
          date: e.date.toISOString().split('T')[0], amount: e.amount, note: e.remarks ?? undefined,
        }))
        .sort((a, b) => a.date.localeCompare(b.date))

      // Per-vehicle paid items (cash payments only — advances are at owner level)
      const paidItems: PaidItem[] = activeExp
        .filter(e => e.type === 'CASH_PAYMENT' && !deductibleExpenseTypes.includes(e.type))
        .map(e => ({ type: e.type, label: '💵 Cash Payment', date: e.date.toISOString().split('T')[0], amount: e.amount, note: e.remarks ?? undefined }))
        .sort((a, b) => a.date.localeCompare(b.date))
      const previouslyPaid = paidItems.reduce((s, p) => s + p.amount, 0)

      return {
        plateNo: v.plateNo, vehicleId: v.id, ownerName: v.owner.ownerName, ownerId: v.ownerId,
        ownerRateOverride: v.ownerRateOverride, ownerOwnerRateOverride: (v.owner as any).ownerRateOverride ?? null,
        effectiveOwnerRate, effectiveRateSource, trips: tripLines,
        totalTrips: tripLines.length, totalWeight: tripLines.reduce((a, t) => a + t.weight, 0),
        grossPayout,
        deductions: { ...deductionMap, total: deductTotal, items: deductionItems },
        netSettlement: grossPayout - deductTotal,
        previouslyPaid, paidItems,
        balanceDue: grossPayout - deductTotal - previouslyPaid,
      }
    })

  // Build owner summaries — advances calculated from all-time cumulative unrecovered advances + prior carryForward balance
  const ownerMap = new Map<string, OwnerBillSummary>()
  for (const vb of vehicleBills) {
    if (!ownerMap.has(vb.ownerId)) {
      const allAdvItems = ownerAdvances.filter(a => a.ownerId === vb.ownerId && a.date <= endDate)

      const prevSettlements = lastSettlements.filter(s => s.ownerId === vb.ownerId)
      const alreadyDeductedAdv = prevSettlements.reduce((s, st) => s + (st.totalAdvances || 0), 0)
      const priorCarryForward = prevSettlements[0]?.carryForward || 0

      const availableAdv = unrecoveredAdvance(allAdvItems, endDate, alreadyDeductedAdv)

      ownerMap.set(vb.ownerId, {
        ownerId: vb.ownerId, ownerName: vb.ownerName, vehicles: [],
        totalGross: 0, totalDeductions: 0, totalNet: 0,
        ownerAdvanceTotal: availableAdv,
        ownerAdvanceItems: allAdvItems.map(a => ({ type: 'OWNER_ADVANCE', label: '🏦 Owner Advance', date: a.date.toISOString().split('T')[0], amount: a.amount, note: a.remarks ?? undefined })).sort((a, b) => a.date.localeCompare(b.date)),
        carryForwardBalance: priorCarryForward,
        totalBalanceDue: 0,
      })
    }
    const os = ownerMap.get(vb.ownerId)!
    os.vehicles.push(vb)
    os.totalGross += vb.grossPayout
    os.totalDeductions += vb.deductions.total
    os.totalNet += vb.netSettlement
  }
  // Calculate balance due at owner level: Net - Advances + CarryForwardBalance
  for (const os of ownerMap.values()) {
    os.totalBalanceDue = os.totalNet - os.ownerAdvanceTotal + os.carryForwardBalance
  }

  const ownerSums = [...ownerMap.values()]
  const grandTotal = {
    trips: vehicleBills.reduce((a, v) => a + v.totalTrips, 0),
    weight: vehicleBills.reduce((a, v) => a + v.totalWeight, 0),
    grossPayout: ownerSums.reduce((a, o) => a + o.totalGross, 0),
    totalDeductions: ownerSums.reduce((a, o) => a + o.totalDeductions, 0),
    netSettlement: ownerSums.reduce((a, o) => a + o.totalNet, 0),
    totalAdvancesPaid: ownerSums.reduce((a, o) => a + o.ownerAdvanceTotal, 0),
    totalCarryForward: ownerSums.reduce((a, o) => a + o.carryForwardBalance, 0),
    totalBalanceDue: ownerSums.reduce((a, o) => a + o.totalBalanceDue, 0),
  }

  // Compute the actual display start date for the period label
  const fmtD = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  let actualStartDate = rawStartDate
  if (isTillDate) {
    // Use the earliest owner start date across all owners in this bill
    const ownerStartDates = ownerSums.map(o => getOwnerStartDate(o.ownerId))
    if (ownerStartDates.length > 0) {
      actualStartDate = new Date(Math.min(...ownerStartDates.map(d => d.getTime())))
    } else if (globalEarliestDate) {
      actualStartDate = globalEarliestDate
    }
  }

  const periodLabel = isTillDate
    ? `${fmtD(actualStartDate)} – ${fmtD(endDate)}`
    : period.type === 'weekly' ? `Week of ${fmtD(rawStartDate)}`
    : period.type === 'monthly' ? rawStartDate.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
    : `${fmtD(rawStartDate)} – ${fmtD(endDate)}`

  return {
    period: { start: isTillDate ? actualStartDate.toISOString().split('T')[0] : period.startDate, end: period.endDate, label: periodLabel, isTillDate },
    vehicles: vehicleBills, ownerSummaries: ownerSums, grandTotal,
  }
}

export async function getVehiclesWithRates() {
  const session = await auth()
  const transporterId = (session?.user as any)?.transporterId
  if (!transporterId) return []
  return prisma.vehicle.findMany({ where: { owner: { transporterId } }, include: { owner: true, project: true }, orderBy: { plateNo: 'asc' } })
}

export async function getOwnersWithRates() {
  const session = await auth()
  const transporterId = (session?.user as any)?.transporterId
  if (!transporterId) return []
  return prisma.owner.findMany({ where: { transporterId }, include: { vehicles: { include: { project: true } } }, orderBy: { ownerName: 'asc' } })
}

/**
 * Generate a bill from an existing settlement record.
 * Uses the settlement's EXACT financial numbers (advances, carry-forward, finalPayout)
 * but adds trip-level detail for the bill display and PDF export.
 */
export async function generateBillFromSettlement(settlementId: string): Promise<BillSummary> {
  const session = await auth()
  const transporterId = (session?.user as any)?.transporterId
  if (!transporterId) throw new Error('Unauthorized')

  const settlement = await prisma.settlement.findUnique({
    where: { id: settlementId },
    include: {
      owner: {
        include: {
          vehicles: {
            include: { project: true },
          }
        }
      }
    }
  })

  if (!settlement || settlement.owner.transporterId !== transporterId) {
    throw new Error('Settlement not found')
  }

  const periodStart = settlement.periodStart
  const periodEnd = settlement.periodEnd
  const isTillDate = periodStart.getFullYear() <= 2000

  // Fetch trips and expenses for this owner's vehicles in the settlement period
  const vehicles = await prisma.vehicle.findMany({
    where: { ownerId: settlement.ownerId },
    include: {
      owner: true,
      project: true,
      trips: {
        where: { date: { gte: periodStart, lte: periodEnd } },
        orderBy: { date: 'asc' },
      },
      expenses: {
        where: { date: { gte: periodStart, lte: periodEnd } },
      },
    },
  })

  // Fetch all owner advance items for display
  const ownerAdvanceItems = await prisma.ownerAdvance.findMany({
    where: { ownerId: settlement.ownerId, date: { lte: periodEnd } },
    orderBy: { date: 'asc' },
  })

  const project = await prisma.project.findFirst({ where: { transporterId }, orderBy: { id: 'desc' } })
  const projectOwnerRate = project?.ownerRate || 125

  // Build vehicle bill lines (trip details + per-vehicle deductions)
  const vehicleBills: VehicleBillLine[] = vehicles
    .filter(v => v.trips.length > 0 || v.expenses.length > 0)
    .map(v => {
      const overrideRate = v.ownerRateOverride ?? (v.owner as any).ownerRateOverride ?? null
      const effectiveOwnerRate = overrideRate ?? v.project?.ownerRate ?? projectOwnerRate
      const effectiveRateSource = v.ownerRateOverride != null ? 'vehicle' as const : (v.owner as any).ownerRateOverride != null ? 'owner' as const : v.project?.ownerRate != null ? 'project' as const : 'default' as const

      const tripLines = v.trips.map(t => {
        const appliedOwnerRate = overrideRate ?? t.ownerRate
        return {
          id: t.id,
          date: t.date.toISOString().split('T')[0],
          invoiceNo: t.invoiceNo,
          lrNo: t.lrNo,
          weight: t.weight,
          appliedOwnerRate,
          ownerFreightAmount: t.ownerFreightAmount,
          ownerPayout: t.weight * appliedOwnerRate,
        }
      })
      const grossPayout = tripLines.reduce((a, t) => a + t.ownerPayout, 0)

      const expByType = (type: string) => v.expenses.filter(e => e.type === type).reduce((a, e) => a + e.amount, 0)

      const deductionMap = {
        fuel: expByType('FUEL'),
        toll: expByType('TOLL'),
        maintenance: expByType('MAINTENANCE'),
        driverAdvance: expByType('DRIVER_ADVANCE'),
        ownerAdvance: 0,
        other: expByType('CASH_PAYMENT'),
      }

      // Build deduction items list matching settlement's included types
      const deductionItems: DeductionItem[] = v.expenses
        .filter(e => e.type !== 'OWNER_ADVANCE')
        .map(e => ({
          type: e.type,
          label: ({ FUEL: '⛽ Fuel', TOLL: '🛣️ Toll', MAINTENANCE: '🔧 Maintenance', DRIVER_ADVANCE: '👤 Driver Advance', CASH_PAYMENT: '💵 Cash Payment' } as any)[e.type] ?? e.type,
          date: e.date.toISOString().split('T')[0],
          amount: e.amount,
          note: e.remarks ?? undefined,
        }))
        .sort((a, b) => a.date.localeCompare(b.date))

      // Only count deductions that were actually included in the settlement
      let deductTotal = 0
      if (settlement.totalFuel > 0) deductTotal += deductionMap.fuel
      if (settlement.totalTolls > 0) deductTotal += deductionMap.toll
      if (settlement.totalMaint > 0) deductTotal += deductionMap.maintenance
      if (settlement.totalOther > 0) deductTotal += deductionMap.driverAdvance + deductionMap.other

      // Filter deduction items to match
      const activeItems = deductionItems.filter(d => {
        if (d.type === 'FUEL' && settlement.totalFuel > 0) return true
        if (d.type === 'TOLL' && settlement.totalTolls > 0) return true
        if (d.type === 'MAINTENANCE' && settlement.totalMaint > 0) return true
        if (d.type === 'DRIVER_ADVANCE' && settlement.totalOther > 0) return true
        if (d.type === 'CASH_PAYMENT' && settlement.totalOther > 0) return true
        return false
      })

      return {
        plateNo: v.plateNo,
        vehicleId: v.id,
        ownerName: v.owner.ownerName,
        ownerId: v.ownerId,
        ownerRateOverride: v.ownerRateOverride,
        ownerOwnerRateOverride: (v.owner as any).ownerRateOverride ?? null,
        effectiveOwnerRate,
        effectiveRateSource,
        trips: tripLines,
        totalTrips: tripLines.length,
        totalWeight: tripLines.reduce((a, t) => a + t.weight, 0),
        grossPayout,
        deductions: { ...deductionMap, total: deductTotal, items: activeItems },
        netSettlement: grossPayout - deductTotal,
        previouslyPaid: 0,
        paidItems: [],
        balanceDue: grossPayout - deductTotal,
      }
    })

  // Build owner summary using the SETTLEMENT's exact numbers
  const totalGross = settlement.totalRevenue
  const totalDeductions = settlement.totalFuel + settlement.totalMaint + settlement.totalTolls + settlement.totalOther
  const totalNet = totalGross - totalDeductions
  const priorCarryForward = settlement.finalPayout - (totalNet - settlement.totalAdvances)

  const ownerSummary: OwnerBillSummary = {
    ownerId: settlement.ownerId,
    ownerName: settlement.owner.ownerName,
    vehicles: vehicleBills,
    totalGross,
    totalDeductions,
    totalNet,
    ownerAdvanceTotal: settlement.totalAdvances,
    ownerAdvanceItems: ownerAdvanceItems.map(a => ({
      type: 'OWNER_ADVANCE',
      label: '🏦 Owner Advance',
      date: a.date.toISOString().split('T')[0],
      amount: a.amount,
      note: a.remarks ?? undefined,
    })),
    carryForwardBalance: priorCarryForward,
    totalBalanceDue: settlement.finalPayout,
  }

  const fmtD = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  const periodLabel = isTillDate
    ? `Till ${fmtD(periodEnd)}`
    : `${fmtD(periodStart)} – ${fmtD(periodEnd)}`

  return {
    period: {
      start: periodStart.toISOString().split('T')[0],
      end: periodEnd.toISOString().split('T')[0],
      label: periodLabel,
      isTillDate,
    },
    vehicles: vehicleBills,
    ownerSummaries: [ownerSummary],
    grandTotal: {
      trips: vehicleBills.reduce((a, v) => a + v.totalTrips, 0),
      weight: vehicleBills.reduce((a, v) => a + v.totalWeight, 0),
      grossPayout: totalGross,
      totalDeductions,
      netSettlement: totalGross - totalDeductions,
      totalAdvancesPaid: settlement.totalAdvances,
      totalCarryForward: settlement.carryForward,
      totalBalanceDue: settlement.finalPayout,
    },
  }
}

