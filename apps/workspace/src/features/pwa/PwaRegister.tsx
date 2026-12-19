"use client"

import { useEffect } from "react"
import { isTauriDesktop } from "@/features/workspace/desktopWindowControls"

export function PwaRegister() {
  useEffect(() => {
    const syncThemeColor = () => {
      const background = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim()
      if (!background) return
      document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
        meta.content = background
      })
    }

    syncThemeColor()
    const themeObserver = new MutationObserver(syncThemeColor)
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })

    const skipForDesktop = process.env.NEXT_PUBLIC_DESKTOP_BUNDLE === "1" || isTauriDesktop()
    if (skipForDesktop || process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) {
      return () => themeObserver.disconnect()
    }

    const register = () => {
      void navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((registration) => registration.update())
        .catch(() => undefined)
    }

    if (document.readyState === "complete") register()
    else window.addEventListener("load", register, { once: true })

    return () => {
      themeObserver.disconnect()
      window.removeEventListener("load", register)
    }
  }, [])

  return null
}
