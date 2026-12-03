'use server'

import { prisma } from '@/lib/db'
import { requireTenant } from '@/lib/tenant'
import { revalidateDashboard } from '@/lib/actions/revalidate'
import { UserError } from '@/lib/user-error'

export async function getVehicles() {
  const { transporterId } = await requireTenant('FIELD_MANAGER')

  return await prisma.vehicle.findMany({
    where: {
      owner: {
        transporterId: transporterId
      }
    },
    include: {
      owner: true,
      project: true,
      trips: {
        include: { project: true }
      },
      expenses: {
        include: { project: true }
      }
    },
    orderBy: {
      plateNo: 'asc'
    }
  })
}

export async function createVehicle(formData: FormData) {
  const { transporterId } = await requireTenant()

  const plateNo = formData.get('plateNo') as string
  const ownerId = formData.get('ownerId') as string
  const projectId = formData.get('projectId') as string

  if (!plateNo || !ownerId) {
    throw new UserError('Missing required fields')
  }

  // Check for duplicate plate number within the same transporter
  const existing = await prisma.vehicle.findFirst({
    where: {
      plateNo: plateNo.toUpperCase(),
      owner: { transporterId }
    }
  })
  if (existing) {
    throw new UserError(`Vehicle with plate ${plateNo.toUpperCase()} already exists`)
  }

  const vehicle = await prisma.vehicle.create({
    data: {
      plateNo: plateNo.toUpperCase(),
      ownerId: ownerId,
      projectId: projectId || null,
    }
  })

  revalidateDashboard()
  return vehicle
}

export async function updateVehicle(vehicleId: string, formData: FormData) {
  const { transporterId } = await requireTenant()

  const ownerId = formData.get('ownerId') as string
  const projectId = formData.get('projectId') as string

  // Verify vehicle belongs to this transporter
  const vehicle = await prisma.vehicle.findFirst({
    where: { id: vehicleId, owner: { transporterId } }
  })
  if (!vehicle) throw new UserError('Vehicle not found')

  await prisma.vehicle.update({
    where: { id: vehicleId },
    data: {
      ...(ownerId ? { ownerId } : {}),
      projectId: projectId || null,
    }
  })

  revalidateDashboard()
}

export async function deleteVehicle(vehicleId: string) {
  const { transporterId } = await requireTenant()

  const vehicle = await prisma.vehicle.findFirst({
    where: { id: vehicleId, owner: { transporterId } },
    include: { _count: { select: { trips: true, expenses: true } } }
  })

  if (!vehicle) throw new UserError('Vehicle not found')

  if (vehicle._count.trips > 0 || vehicle._count.expenses > 0) {
    throw new UserError(`Cannot delete: ${vehicle._count.trips} trip(s) and ${vehicle._count.expenses} expense(s) exist`)
  }

  await prisma.vehicle.delete({ where: { id: vehicleId } })

  revalidateDashboard()
}
