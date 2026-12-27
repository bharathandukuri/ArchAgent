import * as React from "react"

export type ThemePreference = "system" | "light" | "dark"

const STORAGE_KEY = "archagent-theme"

function getSystemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
}

function readStoredPreference(): ThemePreference {
  try {
    const val = window.localStorage.getItem(STORAGE_KEY)
    if (val === "light" || val === "dark" || val === "system") {
      return val
    }
  } catch {
    // ignore storage failures
  }
  return "system"
}

export function useTheme() {
  const [preference, setPreferenceState] = React.useState<ThemePreference>(readStoredPreference)
  const [systemDark, setSystemDark] = React.useState<boolean>(getSystemPrefersDark)

  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)")
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener("change", onChange)
    return () => mq.removeEventListener("change", onChange)
  }, [])

  const isDark = preference === "system" ? systemDark : preference === "dark"

  React.useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark)
  }, [isDark])

  const setPreference = React.useCallback((next: ThemePreference) => {
    setPreferenceState(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // ignore storage failures
    }
  }, [])

  const toggleTheme = React.useCallback(() => {
    setPreference(isDark ? "light" : "dark")
  }, [isDark, setPreference])

  return { preference, isDark, setPreference, toggleTheme }
}
