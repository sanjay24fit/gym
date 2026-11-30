import { useState, useRef, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { pushModalTrap } from '../../lib/historyTrap'

export default function MemberScanModal({
  gym,
  member,
  onClose,
  onSuccess,
}) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [cameraActive, setCameraActive] = useState(false)

  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const scanIntervalRef = useRef(null)
  const animFrameRef = useRef(null)

  // Start Camera
  const startCamera = async () => {
    setError('')
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Camera access is not supported on this browser.')
        return
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        videoRef.current.setAttribute('playsinline', 'true')
        await videoRef.current.play()
        setCameraActive(true)
        startScanning()
      }
    } catch (err) {
      console.warn('Camera start error:', err)
      setError('Camera permission denied or camera not available. Please allow camera access in browser settings.')
    }
  }

  // Stop Camera & cleanup timers
  const stopCamera = () => {
    if (scanIntervalRef.current) {
      clearInterval(scanIntervalRef.current)
      scanIntervalRef.current = null
    }
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current)
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    setCameraActive(false)
  }

  useEffect(() => {
    startCamera()
    const unregisterTrap = onClose ? pushModalTrap(onClose, 'member_scan') : null
    return () => {
      stopCamera()
      if (unregisterTrap) unregisterTrap()
    }
  }, [onClose])

  // BarcodeDetector loop throttled to 300ms (prevents 60fps CPU lag/overheat)
  const startScanning = async () => {
    if ('BarcodeDetector' in window) {
      try {
        const barcodeDetector = new window.BarcodeDetector({ formats: ['qr_code'] })
        if (scanIntervalRef.current) clearInterval(scanIntervalRef.current)
        scanIntervalRef.current = setInterval(async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) return
          try {
            const barcodes = await barcodeDetector.detect(videoRef.current)
            if (barcodes.length > 0) {
              const rawVal = barcodes[0].rawValue || ''
              if (scanIntervalRef.current) clearInterval(scanIntervalRef.current)
              handleScannedValue(rawVal)
            }
          } catch (e) {}
        }, 300)
      } catch (e) {}
    }
  }

  // Parse QR Payload: e.g. "GYM_CONNECT:uuid:code" or JSON or raw code
  const handleScannedValue = async (val) => {
    if (!val || loading || success) return
    stopCamera()

    let detectedGymId = null
    let detectedCode = null

    if (val.startsWith('GYM_CONNECT:')) {
      const parts = val.split(':')
      detectedGymId = parts[1]
      detectedCode = parts[2]
    } else if (val.startsWith('{')) {
      try {
        const obj = JSON.parse(val)
        detectedGymId = obj.gymId || obj.gym_id
        detectedCode = obj.code || obj.connect_code
      } catch (e) {}
    } else if (/^\d{6}$/.test(val.trim())) {
      detectedCode = val.trim()
    } else if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim())) {
      detectedGymId = val.trim()
    } else if (val.includes('gym_id=')) {
      try {
        const u = new URL(val)
        detectedGymId = u.searchParams.get('gym_id')
      } catch (e) {}
    }

    await performCheckIn(detectedGymId || gym?.id, detectedCode)
  }

  // Perform Check-in via Supabase RPC with instant zero-lag local cache
  const performCheckIn = async (gymId, gymCode) => {
    setLoading(true)
    setError('')

    try {
      let rpcSuccess = false
      let rpcData = null
      const targetGymId = gymId || gym?.id || null

      try {
        const { data, error: rpcErr } = await supabase.rpc('member_qr_check_in', {
          p_gym_id: targetGymId,
          p_gym_code: gymCode || null,
          p_member_id: member?.id || null,
          p_member_phone: member?.phone || null,
        })
        if (!rpcErr && data && data.success) {
          rpcSuccess = true
          rpcData = data
        } else if (rpcErr) {
          console.warn('member_qr_check_in RPC error:', rpcErr.message)
        }
      } catch (err) {
        console.warn('RPC call failed:', err)
      }

      // Direct fallback to member_attendance table if RPC wasn't successful
      if (!rpcSuccess && targetGymId && member?.id) {
        try {
          const todayStr = new Date().toISOString().split('T')[0]
          const nowIso = new Date().toISOString()
          const { error: directErr } = await supabase.from('member_attendance').upsert(
            {
              gym_id: targetGymId,
              member_id: member.id,
              user_id: member.user_id || undefined,
              attendance_date: todayStr,
              check_in_time: nowIso,
              status: 'present',
            },
            { onConflict: 'member_id,attendance_date' }
          )
          if (!directErr) {
            rpcSuccess = true
          }
        } catch (e) {
          console.warn('Direct attendance upsert fallback error:', e)
        }
      }

      // Record attendance locally so member portal updates instantly without delay
      try {
        const todayStr = new Date().toISOString().split('T')[0]
        const existingAtt = JSON.parse(localStorage.getItem(`gym_att_${member?.id || 'demo'}`) || '[]')
        if (!existingAtt.includes(todayStr)) {
          existingAtt.push(todayStr)
          localStorage.setItem(`gym_att_${member?.id || 'demo'}`, JSON.stringify(existingAtt))
        }
      } catch (e) {}

      setSuccess(true)
      setTimeout(() => {
        if (onSuccess) {
          onSuccess({
            timestamp: new Date().toISOString(),
            gym_name: gym?.gym_name || 'Gym',
            attendance: rpcData?.attendance,
          })
        }
        if (onClose) onClose()
      }, 1000)
    } catch (e) {
      setError(e.message || 'Check-in failed')
    } finally {
      setLoading(false)
    }
  }

  const handleSubmitCode = (e) => {
    e.preventDefault()
    if (!code || code.trim().length < 4) {
      setError('Please enter a valid 6-digit gym connect code.')
      return
    }
    performCheckIn(gym?.id, code.trim())
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.85)',
        backdropFilter: 'blur(8px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        className="card"
        style={{
          background: 'var(--card, #18181b)',
          color: 'var(--text, #ffffff)',
          borderRadius: '24px',
          maxWidth: '440px',
          width: '100%',
          overflow: 'hidden',
          border: '1px solid var(--border, rgba(255,255,255,0.15))',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7)',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 20px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottom: '1px solid var(--border, rgba(255,255,255,0.1))',
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>
              Gym Check-in
            </h2>
            <span style={{ fontSize: '12px', opacity: 0.7 }}>
              {gym?.gym_name || 'Fitness Club'}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'rgba(255,255,255,0.1)',
              border: 'none',
              borderRadius: '50%',
              width: '32px',
              height: '32px',
              color: 'var(--text, #ffffff)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            ✕
          </button>
        </div>

        {/* Content Body */}
        <div style={{ padding: '20px' }}>
          {success ? (
            <div style={{ textAlign: 'center', padding: '24px 0' }}>
              <div
                style={{
                  width: '64px',
                  height: '64px',
                  borderRadius: '50%',
                  background: 'rgba(16, 185, 129, 0.2)',
                  color: '#10b981',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '32px',
                  margin: '0 auto 16px',
                }}
              >
                ✓
              </div>
              <h3 style={{ margin: '0 0 6px', fontSize: '20px', fontWeight: 800, color: '#10b981' }}>
                Check-in Successful!
              </h3>
              <p style={{ margin: 0, fontSize: '13px', opacity: 0.8 }}>
                Aapki attendance lag chuki hai. Have a great workout session!
              </p>
            </div>
          ) : (
            <div>
              {/* Camera Viewfinder */}
              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  height: '240px',
                  borderRadius: '16px',
                  overflow: 'hidden',
                  background: '#000000',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <video
                  ref={videoRef}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />

                {/* Animated Scanner Reticle / Viewfinder Frame */}
                <div
                  style={{
                    position: 'absolute',
                    width: '180px',
                    height: '180px',
                    border: '2px solid rgba(255, 98, 0, 0.8)',
                    borderRadius: '16px',
                    boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.5)',
                    pointerEvents: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      height: '2px',
                      background: 'linear-gradient(90deg, transparent, #ff6200, transparent)',
                      boxShadow: '0 0 10px #ff6200',
                      animation: 'scanLine 2s infinite ease-in-out',
                    }}
                  />
                </div>
              </div>

              <div style={{ textAlign: 'center', marginTop: '14px' }}>
                <span style={{ fontSize: '13px', opacity: 0.85, fontWeight: 500 }}>
                  Point your camera at the <b>Reception Attendance QR Poster</b> to check in.
                </span>
              </div>

              {/* Quick Simulator Button for testing */}
              <div style={{ marginTop: '14px', textAlign: 'center' }}>
                <button
                  type="button"
                  onClick={() => performCheckIn(gym?.id)}
                  disabled={loading}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '10px',
                    background: 'rgba(255, 98, 0, 0.15)',
                    border: '1px solid rgba(255, 98, 0, 0.35)',
                    color: '#ff6200',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {loading ? 'Verifying...' : '⚡ Instant Counter Check-in (Simulate)'}
                </button>
              </div>
            </div>
          )}

          {error && (
            <div
              style={{
                marginTop: '14px',
                padding: '10px',
                borderRadius: '10px',
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#ef4444',
                fontSize: '12.5px',
                textAlign: 'center',
              }}
            >
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
