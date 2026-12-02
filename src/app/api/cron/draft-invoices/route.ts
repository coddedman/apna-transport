import { prisma } from '@/lib/db'
import { tenantBlocked } from '@/lib/access'
import { draftInvoices } from '@/lib/finance/draftInvoices'

// Daily (vercel.json crons): draft each tenant's invoices for its last closed billing period.
// Vercel sends `Authorization: Bearer $CRON_SECRET`.
// ponytail: all tenants in one invocation; fan out per tenant (queue) if this nears the function time limit.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('Unauthorized', { status: 401 })
  }

  const tenants = await prisma.transporter.findMany({ select: { id: true, active: true, trialEndsAt: true } })
  const results = []
  for (const tenant of tenants.filter(t => !tenantBlocked(t))) {
    try {
      results.push({ tenant: tenant.id, ...(await draftInvoices(tenant.id)) })
    } catch (error) {
      console.error('Invoice drafting failed for tenant', tenant.id, error)
      results.push({ tenant: tenant.id, error: 'failed' })
    }
  }
  return Response.json(results)
}
