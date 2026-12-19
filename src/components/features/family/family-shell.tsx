'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { Header } from '@/components/layout/header'
import { PageHeader } from '@/components/features/page-header'
import { NoAccess } from '@/components/features/no-access'
import { Skeleton } from '@/components/ui/skeleton'
import { useFamilyAccess } from '@/hooks/use-family-access'
import { cn } from '@/lib/utils'

const TABS = [
  { href: '/gym/family', label: 'Families', exact: true },
  { href: '/gym/family/sell', label: 'New family' },
  { href: '/gym/family/plans', label: 'Plans' },
  { href: '/gym/family/report', label: 'Report' },
]

/** The frame of every family page: header, tabs and the permission gate (no `family.view`, no calls). */
export function FamilyShell({ title, description, action, tabs = true, allowSell = false, children }: {
  title: string
  description?: string
  action?: ReactNode
  tabs?: boolean
  /** The sale page opens for members.create too: the desk plan picker needs members.create or family.view. */
  allowSell?: boolean
  children: ReactNode
}) {
  const access = useFamilyAccess()
  const pathname = usePathname() ?? ''
  const open = access.view || (allowSell && access.createBranches.length > 0)
  return (
    <>
      <Header title="Family" description="Family memberships: one payer, one payment, one membership for each person." />
      <div className="p-6 animate-fade-in">
        {access.checking && !open ? (
          <Skeleton className="h-40 rounded-lg" />
        ) : !open ? (
          <NoAccess what="Family memberships" needs="View family memberships" />
        ) : (
          <>
            <PageHeader title={title} description={description} action={action} />
            {tabs && (
              <nav aria-label="Family" className="mb-6 flex gap-1 border-b">
                {TABS.map((t) => {
                  const active = t.exact ? pathname === t.href || /^\/gym\/family\/(?!sell|plans|report)[^/]+/.test(pathname) : pathname.startsWith(t.href)
                  return (
                    <Link key={t.href} href={t.href} aria-current={active ? 'page' : undefined}
                      className={cn('-mb-px border-b-2 px-4 py-2 text-sm font-medium', active ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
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
