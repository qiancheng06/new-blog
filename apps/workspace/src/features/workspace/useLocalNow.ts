"use client"

import { useEffect, useRef, useState } from "react"
import { msUntilNextLocalMidnight, toLocalDateKey } from "./dateUtils"

/**
 * Tracks the current local Date and automatically refreshes across local midnight (00:00)
 * as well as when the page regains visibility or window focus (e.g. waking from sleep).
 */
export function useLocalNow(onDateRollover?: (nextDateKey: string) => void): Date | null {
  const [now, setNow] = useState<Date | null>(null)
  const lastDateKeyRef = useRef<string>("")
  const onRolloverRef = useRef(onDateRollover)
  onRolloverRef.current = onDateRollover

  useEffect(() => {
    let timerId: number | null = null

    const syncNow = (notifyOnChange: boolean) => {
      const current = new Date()
      const currentKey = toLocalDateKey(current)
      const previousKey = lastDateKeyRef.current
      lastDateKeyRef.current = currentKey
      setNow(current)
      if (notifyOnChange && previousKey && previousKey !== currentKey) {
        onRolloverRef.current?.(currentKey)
      }
      return current
    }

    const scheduleNextMidnight = (base: Date) => {
      if (timerId !== null) window.clearTimeout(timerId)
      const delay = msUntilNextLocalMidnight(base)
      timerId = window.setTimeout(() => {
        const next = syncNow(true)
        scheduleNextMidnight(next)
      }, delay)
    }

    const initial = syncNow(false)
    scheduleNextMidnight(initial)

    const handleResume = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return
      const current = new Date()
      const currentKey = toLocalDateKey(current)
      if (currentKey !== lastDateKeyRef.current) {
        const next = syncNow(true)
        scheduleNextMidnight(next)
      }
    }

    window.addEventListener("focus", handleResume)
    document.addEventListener("visibilitychange", handleResume)

    return () => {
      if (timerId !== null) window.clearTimeout(timerId)
      window.removeEventListener("focus", handleResume)
      document.removeEventListener("visibilitychange", handleResume)
    }
  }, [])

  return now
}
