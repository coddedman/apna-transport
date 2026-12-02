// Billing periods are calendar dates (YYYY-MM-DD) in India time, matching how invoice periods are stored.

export function istToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

const iso = (y: number, monthIndex: number, day: number) => new Date(Date.UTC(y, monthIndex, day)).toISOString().slice(0, 10)

// The most recent billing period that has fully ended before `today`.
// FORTNIGHTLY: 1st–15th and 16th–month end. MONTHLY: the previous calendar month.
export function lastClosedPeriod(cycle: string, today: string) {
  const [y, m, d] = today.split('-').map(Number)
  const prevMonthEnd = iso(y, m - 1, 0)
  if (cycle === 'MONTHLY') return { start: iso(y, m - 2, 1), end: prevMonthEnd }
  if (d > 15) return { start: iso(y, m - 1, 1), end: iso(y, m - 1, 15) }
  return { start: iso(y, m - 2, 16), end: prevMonthEnd }
}

export function invoiceNumber(prefix: string, n: number) {
  return `${prefix}-${String(n).padStart(4, '0')}`
}

export function addDays(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86400000)
}
