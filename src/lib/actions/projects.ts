'use server'

import { prisma } from '@/lib/db'
import { requireTenant } from '@/lib/tenant'
import { revalidateDashboard } from '@/lib/actions/revalidate'
import { UserError } from '@/lib/user-error'

export async function getProjects() {
  const { transporterId } = await requireTenant('FIELD_MANAGER')

  return await prisma.project.findMany({
    where: { transporterId },
    include: {
      trips: true
    },
    orderBy: {
      projectName: 'asc'
    }
  })
}

export async function createProject(formData: FormData) {
  const { transporterId } = await requireTenant()

  const projectName = formData.get('projectName') as string
  const location = formData.get('location') as string
  const ownerRate = parseFloat(formData.get('ownerRate') as string) || 0

  if (!projectName || !location) {
    throw new UserError('Missing required fields')
  }

  const project = await prisma.project.create({
    data: {
      projectName,
      location,
      ownerRate,
      transporterId
    }
  })

  revalidateDashboard()
  return project
}

export async function updateProject(projectId: string, formData: FormData) {
  const { transporterId } = await requireTenant()

  const projectName = formData.get('projectName') as string
  const location = formData.get('location') as string
  const ownerRate = parseFloat(formData.get('ownerRate') as string) || 0

  if (!projectName || !location) {
    throw new UserError('Missing required fields')
  }

  const project = await prisma.project.update({
    where: { 
      id: projectId,
      transporterId: transporterId // Security check
    },
    data: {
      projectName,
      location,
      ownerRate,
    }
  })

  revalidateDashboard()
  return project
}

export async function deleteProject(projectId: string) {
  const { transporterId } = await requireTenant()

  const project = await prisma.project.findFirst({
    where: { id: projectId, transporterId },
    include: { _count: { select: { trips: true, vehicles: true } } }
  })

  if (!project) throw new UserError('Project not found')

  if (project._count.trips > 0) {
    throw new UserError(`Cannot delete: ${project._count.trips} trip(s) are linked to this project`)
  }

  if (project._count.vehicles > 0) {
    throw new UserError(`Cannot delete: ${project._count.vehicles} vehicle(s) are assigned to this project`)
  }

  await prisma.project.delete({ where: { id: projectId } })

  revalidateDashboard()
}
