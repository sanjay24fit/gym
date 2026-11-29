import { useEffect } from 'react'
import { pushModalTrap, performAppExit } from '../lib/historyTrap'

/**
 * Native PhonePe / Google Pay style Exit Confirmation Dialog
 * Triggered on Android Back Button press when on root home screen.
 * Prevents accidental application closing.
 */
export default function ExitConfirmModal({ isOpen, onClose, onConfirmExit }) {
  // Trap back button for this modal itself: pressing Back cancels the exit!
  useEffect(() => {
    if (!isOpen) return
    const unregister = pushModalTrap(onClose, 'exit_confirm_dialog')
    return () => unregister()
  }, [isOpen, onClose])

  if (!isOpen) return null

  const handleExit = () => {
    if (typeof onConfirmExit === 'function') {
      onConfirmExit()
    } else {
      performAppExit()
    }
  }

  return (
    <div
      className="exit-modal-backdrop"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 999999,
        background: 'rgba(0, 0, 0, 0.72)',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        padding: '0',
        animation: 'fadeIn 0.2s ease-out',
      }}
    >
      <div
        className="exit-modal-sheet"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '440px',
          background: 'linear-gradient(180deg, #1C1C24 0%, #121217 100%)',
          borderTop: '2px solid rgba(255, 98, 0, 0.4)',
          borderLeft: '1px solid rgba(255, 255, 255, 0.1)',
          borderRight: '1px solid rgba(255, 255, 255, 0.1)',
          borderBottom: 'none',
          borderRadius: '24px 24px 0 0',
          padding: '22px 20px calc(24px + env(safe-area-inset-bottom, 0px))',
          boxShadow: '0 -10px 40px rgba(0, 0, 0, 0.8), 0 0 30px rgba(255, 98, 0, 0.15)',
          color: '#FFFFFF',
        }}
      >
        {/* Top Drag Indicator Pill */}
        <div
          style={{
            width: '38px',
            height: '4px',
            borderRadius: '2px',
            background: 'rgba(255, 255, 255, 0.25)',
            margin: '0 auto 16px',
          }}
        />

        {/* Icon & Title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '12px' }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '16px',
              background: 'rgba(255, 98, 0, 0.15)',
              border: '1px solid rgba(255, 98, 0, 0.4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#FF6200',
              flexShrink: 0,
            }}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
          </div>
          <div>
            <h3 style={{ fontSize: '18px', fontWeight: 800, margin: '0 0 3px', color: '#FFFFFF' }}>
              Exit Gym Manager?
            </h3>
            <span style={{ fontSize: '13px', color: '#9CA3AF', lineHeight: 1.3, display: 'block' }}>
              क्या आप ऐप से बाहर निकलना चाहते हैं?
            </span>
          </div>
        </div>

        <p style={{ fontSize: '13.5px', color: '#D1D5DB', margin: '0 0 22px', lineHeight: 1.5 }}>
          Your gym management and member data are securely saved. Do you really want to close the app?
        </p>

        {/* Action Buttons: PhonePe / GPay Style */}
        <div style={{ display: 'flex', gap: '12px' }}>
          {/* Primary Action: Stay in App */}
          <button
            type="button"
            onClick={onClose}
            style={{
              flex: 1.25,
              padding: '13px 16px',
              borderRadius: '14px',
              border: 'none',
              background: 'linear-gradient(135deg, #FF6200 0%, #FF8533 100%)',
              color: '#FFFFFF',
              fontSize: '14.5px',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              boxShadow: '0 4px 14px rgba(255, 98, 0, 0.35)',
            }}
          >
            <span>✓ Stay in App (रुकें)</span>
          </button>

          {/* Secondary Action: Exit */}
          <button
            type="button"
            onClick={handleExit}
            style={{
              flex: 0.95,
              padding: '13px 16px',
              borderRadius: '14px',
              border: '1px solid rgba(255, 255, 255, 0.18)',
              background: 'rgba(255, 255, 255, 0.06)',
              color: '#EF4444',
              fontSize: '14px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <span>Exit (बाहर निकलें)</span>
          </button>
        </div>
      </div>
    </div>
  )
}
