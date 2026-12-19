'use client'

import { ServicesShell } from '@/components/features/services/services-shell'
import { SellServicePanel } from '@/components/features/services/sell-service-panel'
import { Card, CardContent } from '@/components/ui/card'
import { useServiceAccess } from '@/hooks/use-service-access'

function SellBody() {
  const access = useServiceAccess()
  if (!access.anySell) return <p className="text-sm text-muted-foreground" data-testid="no-sell">You do not have permission to sell services. Ask the owner for the Sell services permission.</p>
  return (
    <Card className="max-w-2xl"><CardContent className="p-5"><SellServicePanel branches={access.sellBranches} /></CardContent></Card>
  )
}

export default function SellServicePage() {
  return <ServicesShell title="Sell a service" description="Record a service sold at the desk. The server works out the price."><SellBody /></ServicesShell>
}
