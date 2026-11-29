/**
 * Centralized Android Hardware/Gesture Back Button Trap for Single Page App
 * Prevents mobile browser/PWA from closing when user presses Back button.
 * Handles:
 *  1. Closing active modals & bottom sheets
 *  2. Navigating from secondary tabs back to Home / Dashboard
 *  3. Double-tap back to exit on Home tab
 */

const modalStack = []
let exitAllowedUntil = 0

/**
 * Registers an active modal with the back-button trap.
 * When the Android back button is tapped, closeFn is called instead of exiting.
 * Returns an unregister cleanup function.
 */
export function pushModalTrap(closeFn, id = 'modal') {
  if (typeof window === 'undefined') return () => {}

  const entry = { id, closeFn }
  modalStack.push(entry)

  try {
    window.history.pushState({ gymModal: id }, '')
  } catch {}

  return () => {
    const idx = modalStack.indexOf(entry)
    if (idx !== -1) {
      modalStack.splice(idx, 1)
    }
  }
}

/**
 * Initializes the global popstate trap on the main window.
 */
export function initBackTrap({ onNavigateHome, isAtHome, showExitToast }) {
  if (typeof window === 'undefined') return () => {}

  const handlePopState = () => {
    // 1. If any modal is active, close the topmost modal
    if (modalStack.length > 0) {
      const top = modalStack.pop()
      if (top && typeof top.closeFn === 'function') {
        top.closeFn()
      }
      return
    }

    // 2. If on a secondary tab or view, navigate back to Dashboard / Home
    if (typeof isAtHome === 'function' && !isAtHome()) {
      if (typeof onNavigateHome === 'function') {
        onNavigateHome()
      }
      try {
        window.history.pushState({ gymTab: 'dashboard' }, '')
      } catch {}
      return
    }

    // 3. Root Home screen: double-tap back to exit
    const now = Date.now()
    if (now < exitAllowedUntil) {
      // User tapped back again within 2 seconds: allow standard exit
      return
    }

    // First back tap on root screen: trap and show brief confirmation
    exitAllowedUntil = now + 2000
    if (typeof showExitToast === 'function') {
      showExitToast('Press back again to exit')
    }
    try {
      window.history.pushState({ gymHome: true }, '')
    } catch {}
  }

  try {
    window.history.replaceState({ gymHome: true }, '')
  } catch {}

  window.addEventListener('popstate', handlePopState)

  return () => {
    window.removeEventListener('popstate', handlePopState)
  }
}
