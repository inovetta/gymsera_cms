import { Users2 } from 'lucide-react'
import { EmptyState } from '@/components/features/empty-state'

/** A bare 404 on a family route: the server does not have it yet. A calm empty state, never an error screen. */
export function NotAvailableYet({ title }: { title: string }) {
  return <EmptyState icon={Users2} title={title} description="This part of family memberships is still being added on the server. Nothing is wrong with your account." />
}
