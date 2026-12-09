import { useSyncExternalStore } from 'react'

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPromptEvent | null = null
let installed = false
let snapshot = { canInstall: false, installed: false }
const listeners = new Set<() => void>()

function notify() {
  listeners.forEach((listener) => listener())
}

function runningInstalled(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

export function captureInstallPrompt() {
  installed = runningInstalled()
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferred = event as InstallPromptEvent
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    installed = true
    notify()
  })
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot() {
  const canInstall = deferred !== null
  if (snapshot.canInstall !== canInstall || snapshot.installed !== installed) snapshot = { canInstall, installed }
  return snapshot
}

const appleMobile = /iphone|ipad|ipod/i.test(navigator.userAgent)
  || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

export function useInstallApp() {
  const state = useSyncExternalStore(subscribe, getSnapshot)
  const install = async (): Promise<boolean> => {
    const event = deferred
    if (!event) return false
    deferred = null
    notify()
    await event.prompt()
    return (await event.userChoice).outcome === 'accepted'
  }
  return { ...state, showAppleSteps: !state.installed && !state.canInstall && appleMobile, install }
}
