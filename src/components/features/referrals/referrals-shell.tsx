'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { Header } from '@/components/layout/header'
import { PageHeader } from '@/components/features/page-header'
import { NoAccess } from '@/components/features/no-access'
import { Skeleton } from '@/components/ui/skeleton'
import { useReferralAccess } from '@/hooks/use-referral-access'
import { cn } from '@/lib/utils'

const TABS = [
  { href: '/gym/referrals', label: 'Partners' },
  { href: '/gym/referrals/programme', label: 'Programme' },
  { href: '/gym/referrals/report', label: 'Report' },
]

export const SELECT_CLASS = 'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

/**
 * NEW-435: the frame of every referral page: the header, the Partners / Programme / Report tabs and
 * the permission gate. Without `referrals.view` nothing inside is rendered, so no referral call is made.
 */
export function ReferralsShell({ title, description, action, tabs = true, children }: {
  title: string
  description?: string
  action?: ReactNode
  tabs?: boolean
  children: ReactNode
}) {
  const access = useReferralAccess()
  const pathname = usePathname()
  return (
    <>
      <Header title="Referrals" description="Partners who bring in new members." />
      <div className="p-6 animate-fade-in">
        {access.checking ? (
          <Skeleton className="h-40 rounded-lg" />
        ) : !access.view ? (
          <NoAccess what="Referrals" needs="View referrals" />
        ) : (
          <>
            <PageHeader title={title} description={description} action={action} />
            {tabs && (
              <nav aria-label="Referrals" className="mb-6 flex gap-1 border-b">
                {TABS.map((t) => {
                  const active = t.href === '/gym/referrals' ? pathname === t.href || pathname?.startsWith('/gym/referrals/partners') : pathname === t.href
                  return (
                    <Link
                      key={t.href}
                      href={t.href}
                      aria-current={active ? 'page' : undefined}
                      className={cn('-mb-px border-b-2 px-4 py-2 text-sm font-medium', active ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}
                    >
                      {t.label}
                    </Link>
                  )
                })}
              </nav>
            )}
            {children}
          </>
        )}
      </div>
    </>
  )
}
