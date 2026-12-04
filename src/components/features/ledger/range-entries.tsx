'use client'

import { ReactNode, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { LedgerPayment, ledgerApi } from '@/lib/api/ledger'
import { describeRequestError } from '@/lib/api/request-errors'

export const ENTRIES_PAGE_SIZE = 20

interface Props {
  branchId: string
  from: string
  to: string
  renderTable: (entries: LedgerPayment[]) => ReactNode
}

/** NEW-423: the entries of a week or month, paged by the server (GET /ledger/entries). */
export function RangeEntries({ branchId, from, to, renderTable }: Props) {
  const [page, setPage] = useState(1)
  const { data, isLoading, error, refetch, isPlaceholderData } = useQuery({
    queryKey: ['ledger', 'entries', branchId, from, to, page],
    queryFn: () => ledgerApi.entries({ branchId, from, to, page, limit: ENTRIES_PAGE_SIZE }),
    placeholderData: keepPreviousData,
  })
  const entries = data?.data?.entries ?? []
  const pagination = data?.data?.pagination

  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">Entries</CardTitle></CardHeader>
      <CardContent className="p-0">
        {isLoading ? (
          <Skeleton className="m-4 h-24" />
        ) : error ? (
          <p className="p-4 text-sm text-destructive" role="alert">
            {describeRequestError(error, 'The entries did not load.')}{' '}
            <Button variant="link" size="sm" className="h-auto p-0" onClick={() => refetch()}>Try again</Button>
          </p>
        ) : entries.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">No collections in this period.</p>
        ) : (
          renderTable(entries)
        )}
        {pagination && pagination.totalPages > 1 && (
          <div className="flex items-center justify-between border-t p-3 text-sm">
            <span className="text-muted-foreground">Page {pagination.page} of {pagination.totalPages} · {pagination.total} entries</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1 || isPlaceholderData} onClick={() => setPage(page - 1)}>Previous</Button>
              <Button size="sm" variant="outline" disabled={page >= pagination.totalPages || isPlaceholderData} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
