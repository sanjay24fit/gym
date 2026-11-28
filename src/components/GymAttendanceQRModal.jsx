import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import Modal from './Modal'

export default function GymAttendanceQRModal({ isOpen = true, onClose, gym }) {
  const [qrDataUrl, setQrDataUrl] = useState('')

  const gymName = gym?.gym_name || 'Fitness Club'
  const connectCode = gym?.connection_code || gym?.connect_code || '100000'
  const gymId = gym?.id || ''

  useEffect(() => {
    if (!isOpen) return
    let active = true

    const payload = JSON.stringify({
      type: 'gym_checkin',
      gym_id: gymId,
      gym_name: gymName,
      code: connectCode,
    })

    QRCode.toDataURL(payload, {
      width: 360,
      margin: 2,
      color: {
        dark: '#111827',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url)
      })
      .catch((err) => console.error('QR generation error:', err))

    return () => {
      active = false
    }
  }, [isOpen, gymId, gymName, connectCode])

  if (!isOpen) return null

  const handlePrint = () => {
    window.print()
  }

  const handleDownload = () => {
    if (!qrDataUrl) return
    const a = document.createElement('a')
    a.href = qrDataUrl
    a.download = `${gymName.replace(/\s+/g, '_')}_Attendance_QR.png`
    a.click()
  }

  return (
    <Modal title="Smart Attendance QR Poster" onClose={onClose} maxWidth="560px">
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
        {/* Printable Poster Card */}
        <div
          id="printable-attendance-poster"
          style={{
            width: '100%',
            maxWidth: '440px',
            background: 'linear-gradient(180deg, #18181F 0%, #111116 100%)',
            border: '2px solid rgba(255, 98, 0, 0.4)',
            borderRadius: '24px',
            padding: '28px 24px',
            color: '#FFFFFF',
            boxShadow: '0 20px 48px rgba(0, 0, 0, 0.6), 0 0 24px rgba(255, 98, 0, 0.2)',
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          {/* Top Brand Tag */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 14px',
              borderRadius: '999px',
              background: 'rgba(255, 98, 0, 0.15)',
              border: '1px solid rgba(255, 98, 0, 0.35)',
              color: '#FF7A00',
              fontSize: '11px',
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '1px',
              marginBottom: '14px',
            }}
          >
            <span>⚡ Smart Attendance QR</span>
          </div>

          <h2 style={{ fontSize: '24px', fontWeight: 900, margin: '0 0 6px', color: '#FFFFFF', letterSpacing: '-0.02em' }}>
            {gymName.toUpperCase()}
          </h2>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '0 0 20px' }}>
            Scan with your <b>Gym Member App</b> to check in automatically
          </p>

          {/* QR Container */}
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              padding: '16px',
              display: 'inline-block',
              boxShadow: '0 12px 32px rgba(0, 0, 0, 0.4)',
              border: '4px solid #FF7A00',
              marginBottom: '20px',
            }}
          >
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="Gym Attendance QR"
                style={{ width: '240px', height: '240px', display: 'block', borderRadius: '12px' }}
              />
            ) : (
              <div style={{ width: '240px', height: '240px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#666' }}>
                Generating QR…
              </div>
            )}
          </div>

          {/* Manual Backup Code Box */}
          <div
            style={{
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px dashed rgba(255, 255, 255, 0.2)',
              borderRadius: '14px',
              padding: '10px 16px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <span style={{ fontSize: '12px', color: '#9CA3AF' }}>Manual Check-in Code:</span>
            <b style={{ fontSize: '18px', letterSpacing: '3px', color: '#FF7A00' }}>{connectCode}</b>
          </div>

          <div style={{ marginTop: '20px', fontSize: '11px', color: '#6B7280' }}>
            Powered by <b>Gym Manager Platform</b> · Instant Member Check-in
          </div>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: '12px', marginTop: '22px', width: '100%', maxWidth: '440px' }}>
          <button
            type="button"
            className="btn sm"
            onClick={handleDownload}
            style={{ flex: 1, padding: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>Download QR</span>
          </button>

          <button
            type="button"
            className="btn primary sm"
            onClick={handlePrint}
            style={{ flex: 1, padding: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <polyline points="6 9 6 2 18 2 18 9" />
              <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
              <rect x="6" y="14" width="12" height="8" />
            </svg>
            <span>Print Counter Poster</span>
          </button>
        </div>
      </div>
    </Modal>
  )
}
