'use client'

import { useParams } from 'next/navigation'
import { PlanFormPage } from '@/components/features/plans/plan-form-page'

export default function EditPlanPage() {
  const { id } = useParams<{ id: string }>()
  return <PlanFormPage planId={id} />
}
