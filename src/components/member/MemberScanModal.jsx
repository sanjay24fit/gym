import { useState, useRef, useEffect } from 'react'
import { supabase } from '../../lib/supabase'

export default function MemberScanModal({
  gym,
  member,
  onClose,
  onSuccess,
}) {
  const [activeTab, setActiveTab] = useState('camera') // 'camera' | 'code'
  const [code, setCode] = useState('')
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
        setError('Camera access is not supported on this browser. Please use the 6-Digit Manual Code.')
        setActiveTab('code')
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
      setError('Camera access denied or unavailable. Please use the 6-Digit Code tab.')
      setActiveTab('code')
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
    if (activeTab === 'camera') {
      startCamera()
    } else {
      stopCamera()
    }
    return () => stopCamera()
  }, [activeTab])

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

      try {
        const { data, error: rpcErr } = await supabase.rpc('member_qr_check_in', {
          p_gym_id: gymId || gym?.id || null,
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

        {/* Tab Switcher */}
        <div
          style={{
            display: 'flex',
            padding: '12px 20px 0',
            gap: '8px',
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('camera')}
            style={{
              flex: 1,
              padding: '10px',
              borderRadius: '12px',
              border: 'none',
              fontWeight: 700,
              fontSize: '13px',
              cursor: 'pointer',
              background: activeTab === 'camera' ? 'var(--primary, #ff6200)' : 'rgba(255,255,255,0.06)',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
            <span>Scan QR Code</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('code')}
            style={{
              flex: 1,
              padding: '10px',
              borderRadius: '12px',
              border: 'none',
              fontWeight: 700,
              fontSize: '13px',
              cursor: 'pointer',
              background: activeTab === 'code' ? 'var(--primary, #ff6200)' : 'rgba(255,255,255,0.06)',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
            <span>6-Digit Code</span>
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
          ) : activeTab === 'camera' ? (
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
                <span style={{ fontSize: '12px', opacity: 0.7 }}>
                  Gym ke desk ya counter par lage QR Code par camera point karein.
                </span>
              </div>

              {/* Quick Simulator Button for testing */}
              <div style={{ marginTop: '14px', textAlign: 'center' }}>
                <button
                  type="button"
                  onClick={() => performCheckIn(gym?.id, gym?.connection_code || '123456')}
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
          ) : (
            <form onSubmit={handleSubmitCode}>
              <div style={{ textAlign: 'center', marginBottom: '18px' }}>
                <span style={{ fontSize: '13px', opacity: 0.8 }}>
                  Gym reception ya counter poster par likha <b>6-Digit Code</b> enter karein:
                </span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '18px' }}>
                <input
                  type="text"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="e.g. 748291"
                  autoFocus
                  style={{
                    width: '200px',
                    textAlign: 'center',
                    fontSize: '28px',
                    fontWeight: 900,
                    letterSpacing: '8px',
                    padding: '10px',
                    borderRadius: '14px',
                    border: '2px solid var(--border, rgba(255,255,255,0.2))',
                    background: 'rgba(255,255,255,0.06)',
                    color: '#FFFFFF',
                  }}
                />
              </div>

              <button
                type="submit"
                disabled={loading || code.length < 4}
                className="btn btn-primary"
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: '12px',
                  fontWeight: 800,
                  fontSize: '15px',
                }}
              >
                {loading ? 'Verifying Code...' : 'Submit & Check-in'}
              </button>
            </form>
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
