import { useEffect } from 'react'
import { pushModalTrap } from '../lib/historyTrap'

export default function Modal({ title, onClose, children }) {
  // Mobile Android Hardware/Gesture Back Button Trap + Keyboard Escape
  useEffect(() => {
    if (!onClose) return
    const unregisterTrap = pushModalTrap(onClose, title || 'modal')

    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      unregisterTrap()
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose, title])

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">×</button>
        </div>
        {children}
      </div>
    </div>
  )
}
