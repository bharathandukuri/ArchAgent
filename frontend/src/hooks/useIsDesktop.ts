import * as React from "react"

const DESKTOP_QUERY = "(min-width: 1024px)"

export function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = React.useState(() => {
    if (typeof window === "undefined") return true
    if (typeof window.matchMedia === "function" && window.innerWidth === 0) {
      return window.matchMedia(DESKTOP_QUERY).matches
    }
    return window.innerWidth >= 1024
  })

  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return
    const mq = window.matchMedia(DESKTOP_QUERY)
    const update = () => setIsDesktop(mq.matches || window.innerWidth >= 1024)
    update()
    mq.addEventListener("change", update)
    window.addEventListener("resize", update)
    return () => {
      mq.removeEventListener("change", update)
      window.removeEventListener("resize", update)
    }
  }, [])

  return isDesktop
}
