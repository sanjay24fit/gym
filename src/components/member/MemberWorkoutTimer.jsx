import { useState, useEffect, useRef } from 'react'

// Simple Web Audio API beep for rest timer completion without external asset dependencies
function playTimerBeep() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext
    if (!AudioContext) return
    const ctx = new AudioContext()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(880, ctx.currentTime) // A5 note
    gain.gain.setValueAtTime(0.2, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.5)
  } catch (e) {
    // Ignore audio autoplay restrictions
  }
}

export default function MemberWorkoutTimer({
  memberId,
  gymId,
  onFinishWorkout,
  initialStartedAt = null,
}) {
  const storageKey = `gym_workout_timer_${memberId || 'active'}`

  // State initialization from localStorage
  const [timerState, setTimerState] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      if (saved) {
        const parsed = JSON.parse(saved)
        return {
          startedAt: parsed.startedAt || Date.now(),
          elapsedSeconds: parsed.elapsedSeconds || 0,
          isRunning: parsed.isRunning !== false,
          activeMode: parsed.activeMode || 'workout', // 'workout' | 'rest'
          restPreset: parsed.restPreset || 60,
          restRemaining: parsed.restRemaining || 60,
        }
      }
    } catch (e) {
      // fallback
    }
    return {
      startedAt: initialStartedAt ? new Date(initialStartedAt).getTime() : Date.now(),
      elapsedSeconds: 0,
      isRunning: true,
      activeMode: 'workout',
      restPreset: 60,
      restRemaining: 60,
    }
  })

  const [showSummaryModal, setShowSummaryModal] = useState(null)
  const lastTickRef = useRef(Date.now())

  // Save to localStorage on change
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(timerState))
    } catch (e) {}
  }, [timerState, storageKey])

  // Timer Tick Interval
  useEffect(() => {
    if (!timerState.isRunning) return

    const interval = setInterval(() => {
      setTimerState((prev) => {
        if (!prev.isRunning) return prev

        const nextElapsed = prev.elapsedSeconds + 1

        if (prev.activeMode === 'rest') {
          const nextRest = prev.restRemaining - 1
          if (nextRest <= 0) {
            playTimerBeep()
            return {
              ...prev,
              elapsedSeconds: nextElapsed,
              activeMode: 'workout',
              restRemaining: prev.restPreset,
            }
          }
          return {
            ...prev,
            elapsedSeconds: nextElapsed,
            restRemaining: nextRest,
          }
        }

        return {
          ...prev,
          elapsedSeconds: nextElapsed,
        }
      })
    }, 1000)

    return () => clearInterval(interval)
  }, [timerState.isRunning])

  // Formatting helpers
  const formatTime = (secs) => {
    const h = Math.floor(secs / 3600)
    const m = Math.floor((secs % 3600) / 60)
    const s = secs % 60
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }

  const togglePause = () => {
    setTimerState((prev) => ({ ...prev, isRunning: !prev.isRunning }))
  }

  const switchMode = (mode) => {
    setTimerState((prev) => ({
      ...prev,
      activeMode: mode,
      restRemaining: mode === 'rest' ? prev.restPreset : prev.restRemaining,
    }))
  }

  const setRestDuration = (seconds) => {
    setTimerState((prev) => ({
      ...prev,
      restPreset: seconds,
      restRemaining: seconds,
      activeMode: 'rest',
    }))
  }

  const handleEndWorkout = () => {
    const totalSecs = timerState.elapsedSeconds
    const totalMins = Math.max(1, Math.round(totalSecs / 60))
    const caloriesBurned = Math.round(totalSecs * 0.12) // ~7.2 kcal/min

    setShowSummaryModal({
      durationSecs: totalSecs,
      durationMins: totalMins,
      calories: caloriesBurned,
    })

    try {
      localStorage.removeItem(storageKey)
    } catch (e) {}

    if (onFinishWorkout) {
      onFinishWorkout({
        durationSeconds: totalSecs,
        durationMinutes: totalMins,
        calories: caloriesBurned,
      })
    }
  }

  const estimatedCalories = Math.round(timerState.elapsedSeconds * 0.12)
  const restProgressPercent = timerState.activeMode === 'rest'
    ? Math.max(0, Math.min(100, ((timerState.restPreset - timerState.restRemaining) / timerState.restPreset) * 100))
    : 0

  return (
    <>
      <div
        className="workout-timer-card"
        style={{
          borderRadius: '20px',
          padding: '20px',
          background: 'linear-gradient(135deg, #0e1e17 0%, #08120d 100%)',
          border: '1.5px solid rgba(16, 185, 129, 0.35)',
          boxShadow: '0 12px 30px rgba(0, 0, 0, 0.45)',
          color: '#FFFFFF',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {/* Pulsing workout beacon */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span
              style={{
                display: 'inline-block',
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                background: timerState.isRunning ? '#10b981' : '#f59e0b',
                boxShadow: timerState.isRunning ? '0 0 10px #10b981' : '0 0 10px #f59e0b',
                animation: timerState.isRunning ? 'pulse 2s infinite' : 'none',
              }}
            />
            <span style={{ fontSize: '12px', fontWeight: 800, letterSpacing: '1px', textTransform: 'uppercase', color: timerState.isRunning ? '#34d399' : '#fbbf24' }}>
              {timerState.isRunning ? (timerState.activeMode === 'rest' ? 'Rest Interval Active' : 'Live Workout in Progress') : 'Workout Paused'}
            </span>
          </div>

          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              onClick={() => switchMode('workout')}
              style={{
                padding: '4px 10px',
                borderRadius: '8px',
                fontSize: '11px',
                fontWeight: 700,
                border: 'none',
                cursor: 'pointer',
                background: timerState.activeMode === 'workout' ? '#10b981' : 'rgba(255,255,255,0.08)',
                color: '#FFFFFF',
              }}
            >
              🏋️ Workout
            </button>
            <button
              type="button"
              onClick={() => switchMode('rest')}
              style={{
                padding: '4px 10px',
                borderRadius: '8px',
                fontSize: '11px',
                fontWeight: 700,
                border: 'none',
                cursor: 'pointer',
                background: timerState.activeMode === 'rest' ? '#3b82f6' : 'rgba(255,255,255,0.08)',
                color: '#FFFFFF',
              }}
            >
              ⏱️ Rest
            </button>
          </div>
        </div>

        {/* Big Animated Circular Dial */}
        <div style={{ textAlign: 'center', padding: '10px 0 16px' }}>
          {timerState.activeMode === 'rest' ? (
            <div>
              <span style={{ fontSize: '12px', opacity: 0.7, textTransform: 'uppercase', letterSpacing: '1px' }}>
                Rest Remaining
              </span>
              <div
                style={{
                  fontSize: '48px',
                  fontWeight: 900,
                  fontFamily: 'system-ui, -apple-system, monospace',
                  letterSpacing: '2px',
                  color: '#60a5fa',
                  textShadow: '0 0 20px rgba(96, 165, 250, 0.5)',
                  margin: '4px 0',
                }}
              >
                {timerState.restRemaining}s
              </div>
              {/* Progress bar */}
              <div style={{ width: '180px', height: '6px', background: 'rgba(255,255,255,0.1)', borderRadius: '999px', margin: '8px auto', overflow: 'hidden' }}>
                <div style={{ width: `${restProgressPercent}%`, height: '100%', background: '#3b82f6', transition: 'width 0.3s ease' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: '6px', marginTop: '10px' }}>
                {[30, 60, 90, 120].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setRestDuration(sec)}
                    style={{
                      padding: '3px 8px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      background: timerState.restPreset === sec ? 'rgba(59, 130, 246, 0.4)' : 'rgba(255,255,255,0.06)',
                      border: '1px solid rgba(255,255,255,0.1)',
                      color: '#FFFFFF',
                      cursor: 'pointer',
                    }}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div>
              <span style={{ fontSize: '12px', opacity: 0.7, textTransform: 'uppercase', letterSpacing: '1px' }}>
                Session Elapsed Time
              </span>
              <div
                style={{
                  fontSize: '52px',
                  fontWeight: 900,
                  fontFamily: 'system-ui, -apple-system, monospace',
                  letterSpacing: '2px',
                  color: '#10b981',
                  textShadow: '0 0 24px rgba(16, 185, 129, 0.6)',
                  margin: '4px 0',
                }}
              >
                {formatTime(timerState.elapsedSeconds)}
              </div>
              <span style={{ fontSize: '13px', opacity: 0.85 }}>
                Estimated Burn: <b style={{ color: '#f59e0b' }}>🔥 {estimatedCalories} kcal</b>
              </span>
            </div>
          )}
        </div>

        {/* Action Buttons: Pause/Resume + Finish */}
        <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
          <button
            type="button"
            onClick={togglePause}
            style={{
              flex: 1,
              padding: '12px',
              borderRadius: '12px',
              background: timerState.isRunning ? 'rgba(255, 255, 255, 0.1)' : '#10b981',
              color: '#FFFFFF',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              fontWeight: 700,
              fontSize: '14px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            {timerState.isRunning ? (
              <>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
                <span>Pause</span>
              </>
            ) : (
              <>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                <span>Resume</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleEndWorkout}
            style={{
              flex: 1.2,
              padding: '12px',
              borderRadius: '12px',
              background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
              color: '#FFFFFF',
              border: 'none',
              fontWeight: 700,
              fontSize: '14px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              boxShadow: '0 4px 14px rgba(239, 68, 68, 0.4)',
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
            <span>Finish Workout</span>
          </button>
        </div>
      </div>

      {/* Celebratory Completion Modal */}
      {showSummaryModal && (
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
            padding: '20px',
          }}
        >
          <div
            style={{
              background: 'var(--card, #18181b)',
              color: 'var(--text, #ffffff)',
              borderRadius: '24px',
              padding: '28px',
              maxWidth: '380px',
              width: '100%',
              textAlign: 'center',
              border: '1px solid var(--border, rgba(255,255,255,0.15))',
              boxShadow: '0 20px 40px rgba(0,0,0,0.6)',
              animation: 'scaleUp 0.25s ease-out',
            }}
          >
            <div style={{ fontSize: '48px', marginBottom: '10px' }}>🏆</div>
            <h2 style={{ margin: '0 0 6px', fontSize: '22px', fontWeight: 800 }}>
              Great Workout Session!
            </h2>
            <p style={{ margin: '0 0 20px', fontSize: '13px', opacity: 0.8 }}>
              Aapka workout attendance record update ho gaya hai.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '24px' }}>
              <div style={{ background: 'rgba(255,255,255,0.06)', borderRadius: '14px', padding: '14px' }}>
                <span style={{ fontSize: '11px', textTransform: 'uppercase', opacity: 0.7 }}>Duration</span>
                <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '2px', color: '#10b981' }}>
                  {showSummaryModal.durationMins} mins
                </div>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.06)', borderRadius: '14px', padding: '14px' }}>
                <span style={{ fontSize: '11px', textTransform: 'uppercase', opacity: 0.7 }}>Calories</span>
                <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '2px', color: '#f59e0b' }}>
                  {showSummaryModal.calories} kcal
                </div>
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowSummaryModal(null)}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: '12px',
                fontWeight: 800,
                fontSize: '15px',
              }}
            >
              Done & Return Home
            </button>
          </div>
        </div>
      )}
    </>
  )
}
