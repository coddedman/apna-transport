// Advances still owed back by an owner as of `through`: everything given on or before that date,
// minus what earlier settlements already recovered. Advances dated after the period are left for later.
export function unrecoveredAdvance(advances: { date: Date; amount: number }[], through: Date, alreadyDeducted: number) {
  const given = advances.filter(a => a.date <= through).reduce((s, a) => s + a.amount, 0)
  return Math.max(0, given - alreadyDeducted)
}
