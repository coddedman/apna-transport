'use server'

import { revalidatePath } from 'next/cache'

/**
 * Centralized revalidation helper.
 * Revalidates all common dashboard paths after any data mutation.
 * This prevents the fragile pattern of manually listing paths in every action.
 */
export async function revalidateDashboard() {
  revalidatePath('/dashboard')
  revalidatePath('/dashboard/trips')
  revalidatePath('/dashboard/expenses')
  revalidatePath('/dashboard/vehicles')
  revalidatePath('/dashboard/owners')
  revalidatePath('/dashboard/projects')
  revalidatePath('/dashboard/settlements')
  revalidatePath('/dashboard/billing')
  revalidatePath('/dashboard/bills')
  revalidatePath('/dashboard/reports')
  revalidatePath('/dashboard/transactions')
  revalidatePath('/dashboard/partners')
  revalidatePath('/dashboard/inbox')
}
