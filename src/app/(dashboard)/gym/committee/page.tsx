'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PiggyBank, Plus } from 'lucide-react'
import { Header } from '@/components/layout/header'
import { PageHeader } from '@/components/features/page-header'
import { EmptyState } from '@/components/features/empty-state'
import { ErrorState } from '@/components/features/error-state'
import { NoAccess } from '@/components/features/no-access'
import { CommitteeFormDialog } from '@/components/features/committee/committee-form-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Committee, CommitteeInput, committeesApi } from '@/lib/api/committees'
import { describeRequestError } from '@/lib/api/request-errors'
import { frequencyLabel, money, netText, nextDueText, progressPercent } from '@/lib/committee/view'
import { useCommitteeAccess } from '@/hooks/use-committee-access'
import { useToast } from '@/hooks/use-toast'

const INTRO = 'Track your own money in a committee (BC or kisht) that someone else runs: what you paid, your payout and what is left.'

function CommitteeCard({ committee }: { committee: Committee }) {
  const { summary } = committee
  return (
    <Card data-testid={`committee-${committee.id}`}>
      <CardContent className="space-y-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link href={`/gym/committee/${committee.id}`} className="block truncate font-semibold text-primary hover:underline">
              {committee.name}
            </Link>
            <p className="text-sm text-muted-foreground">
              {money(committee, committee.amountPerRound)} · {frequencyLabel(committee.frequency)}
            </p>
          </div>
          <div className="flex shrink-0 gap-1">
            {summary.overdueRounds > 0 && committee.status === 'ACTIVE' && (
              <Badge variant="destructive">{summary.overdueRounds} overdue</Badge>
            )}
            {committee.status !== 'ACTIVE' && (
              <Badge variant="secondary">{committee.status === 'COMPLETED' ? 'Completed' : 'Archived'}</Badge>
            )}
          </div>
        </div>
        <div className="space-y-1">
          <Progress value={progressPercent(committee)} className="h-2" aria-label={`${committee.name} progress`} />
          <p className="text-xs text-muted-foreground">
            {summary.paidRounds} of {summary.totalRounds} rounds paid
          </p>
        </div>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Next due</dt>
            <dd className="text-right font-medium">{committee.status === 'ARCHIVED' ? '—' : nextDueText(committee)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Net position</dt>
            <dd className="text-right font-medium">{netText(committee)}</dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  )
}

export default function MyCommitteePage() {
  const router = useRouter()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { allowed, checking, organizationId } = useCommitteeAccess()
  const [showArchived, setShowArchived] = useState(false)
  const [formOpen, setFormOpen] = useState(false)

  const query = useQuery({
    queryKey: ['committees', organizationId, showArchived],
    queryFn: () => committeesApi.list(showArchived),
    enabled: allowed,
  })

  const create = useMutation({
    mutationFn: (body: CommitteeInput) => committeesApi.create(body),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['committees'] })
      setFormOpen(false)
      toast({ title: 'Committee added' })
      const id = res.data?.committee?.id
      if (id) router.push(`/gym/committee/${id}`)
    },
  })

  const openForm = () => {
    create.reset()
    setFormOpen(true)
  }

  const all = query.data?.data?.committees ?? []
  const committees = showArchived ? all : all.filter((c) => c.status !== 'ARCHIVED')
  const addButton = (
    <Button onClick={openForm}>
      <Plus className="mr-2 h-4 w-4" />
      Add committee
    </Button>
  )

  return (
    <>
      <Header title="My Committee" description="Your own money. Not part of your gym's accounts." />
      <div className="p-6 animate-fade-in">
        {checking ? (
          <Skeleton className="h-40 rounded-lg" />
        ) : !allowed ? (
          <NoAccess what="My Committee" needs="My Committee" />
        ) : (
          <>
            <PageHeader title="My Committee" description={INTRO} action={addButton} />
            <label className="mb-4 flex w-fit items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" className="accent-primary" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              Show archived
            </label>
            {query.isLoading ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((i) => <Skeleton key={i} className="h-48 rounded-lg" />)}
              </div>
            ) : query.error ? (
              <ErrorState error={query.error} what="your committees" onRetry={() => query.refetch()} />
            ) : committees.length === 0 ? (
              <EmptyState icon={PiggyBank} title="No committees yet" description={INTRO} action={addButton} />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {committees.map((c) => <CommitteeCard key={c.id} committee={c} />)}
              </div>
            )}
            <CommitteeFormDialog
              open={formOpen}
              onOpenChange={setFormOpen}
              saving={create.isPending}
              error={create.error ? describeRequestError(create.error, 'The committee could not be added.') : null}
              onCreate={(body) => create.mutate(body)}
            />
          </>
        )}
      </div>
    </>
  )
}
