'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { Header } from '@/components/layout/header'
import { PageHeader } from '@/components/features/page-header'
import { NoAccess } from '@/components/features/no-access'
import { Skeleton } from '@/components/ui/skeleton'
import { useServiceAccess } from '@/hooks/use-service-access'
import { cn } from '@/lib/utils'

const TABS = [
  { href: '/gym/services', label: 'Catalog' },
  { href: '/gym/services/sell', label: 'Sell' },
  { href: '/gym/services/purchases', label: 'Purchases' },
  { href: '/gym/services/report', label: 'Report' },
]

/** The frame of every services page: header, tabs and the permission gate (no `services.view`, no calls). */
export function ServicesShell({ title, description, action, tabs = true, children }: {
  title: string
  description?: string
  action?: ReactNode
  tabs?: boolean
  children: ReactNode
}) {
  const access = useServiceAccess()
  const pathname = usePathname()
  return (
    <>
      <Header title="Services" description="Extra things members can buy: training, class packs, lockers." />
      <div className="p-6 animate-fade-in">
        {access.checking ? (
          <Skeleton className="h-40 rounded-lg" />
        ) : !access.view ? (
          <NoAccess what="Services" needs="View services" />
        ) : (
          <>
            <PageHeader title={title} description={description} action={action} />
            {tabs && (
              <nav aria-label="Services" className="mb-6 flex gap-1 border-b">
                {TABS.map((t) => {
                  const active = t.href === '/gym/services' ? pathname === t.href || /^\/gym\/services\/(?!sell|purchases|report)[^/]+/.test(pathname ?? '') : !!pathname?.startsWith(t.href)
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
