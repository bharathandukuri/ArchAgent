import * as React from "react"

import { fetchHealth } from "@/lib/api"
import type { HealthStatus } from "@/types/arch"

export function useHealth() {
  const [health, setHealth] = React.useState<HealthStatus | null>(null)

  const refresh = React.useCallback(async () => {
    try {
      const data = await fetchHealth()
      setHealth(data)
    } catch {
      // keep previous health or null
    }
  }, [])

  React.useEffect(() => {
    void refresh()
  }, [refresh])

  return { health, refresh }
}
