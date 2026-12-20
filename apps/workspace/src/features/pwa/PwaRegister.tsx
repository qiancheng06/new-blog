"use client"

import { useEffect } from "react"
import { isTauriDesktop } from "@/features/workspace/desktopWindowControls"
import { isDesktopBundle } from "@/shared/desktop/desktopBridge"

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

    if (isDesktopBundle() || isTauriDesktop() || process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) {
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
