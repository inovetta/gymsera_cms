'use client'

import { useParams } from 'next/navigation'
import { FamilyPlanFormPage } from '@/components/features/family/family-plan-form-page'

export default function EditFamilyPlanPage() {
  const { id } = useParams<{ id: string }>()
  return <FamilyPlanFormPage planId={id} />
}
