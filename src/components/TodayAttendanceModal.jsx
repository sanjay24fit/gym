import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { pushModalTrap } from '../lib/historyTrap'
import { supabase } from '../lib/supabase'

export default function TodayAttendanceModal({
  isOpen,
  onClose,
  gym,
  members = [],
  attendanceStats = {},
  onRefresh,
  onOpenQRPoster,
}) {
  const gymId = gym?.id || gym?.user_id
  const [selectedDate, setSelectedDate] = useState(() => new Date())
  const [activeTab, setActiveTab] = useState('present') // 'all' | 'present' | 'absent'
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [checkins, setCheckins] = useState([])
  const [markingId, setMarkingId] = useState(null)
  const [toastMsg, setToastMsg] = useState('')

  // Android hardware back button & escape key trap
  useEffect(() => {
    if (!onClose || !isOpen) return
    const unregister = pushModalTrap(onClose, 'today_attendance_modal')
    return () => unregister()
  }, [onClose, isOpen])

  // Selected date ISO string (YYYY-MM-DD)
  const selectedDateStr = useMemo(() => {
    const year = selectedDate.getFullYear()
    const month = String(selectedDate.getMonth() + 1).padStart(2, '0')
    const day = String(selectedDate.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }, [selectedDate])

  const isToday = useMemo(() => {
    const today = new Date()
    return (
      selectedDate.getFullYear() === today.getFullYear() &&
      selectedDate.getMonth() === today.getMonth() &&
      selectedDate.getDate() === today.getDate()
    )
  }, [selectedDate])

  // Date Navigation handlers
  const handlePrevDay = () => {
    setSelectedDate((prev) => {
      const next = new Date(prev)
      next.setDate(next.getDate() - 1)
      return next
    })
  }

  const handleNextDay = () => {
    if (isToday) return
    setSelectedDate((prev) => {
      const next = new Date(prev)
      next.setDate(next.getDate() + 1)
      return next
    })
  }

  // Display string for Date Navigator
  const dateDisplay = useMemo(() => {
    const today = new Date()
    const yesterday = new Date()
    yesterday.setDate(today.getDate() - 1)

    const isYest =
      selectedDate.getFullYear() === yesterday.getFullYear() &&
      selectedDate.getMonth() === yesterday.getMonth() &&
      selectedDate.getDate() === yesterday.getDate()

    const formatted = selectedDate.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })

    if (isToday) return `Today, ${formatted}`
    if (isYest) return `Yesterday, ${formatted}`
    return formatted
  }, [selectedDate, isToday])

  // Fetch live attendance data for the selected date
  const fetchAttendance = useCallback(async () => {
    if (!gymId) return
    setLoading(true)
    try {
      // 1. Fetch direct rows from member_attendance for this date
      const { data: rows, error: rowsErr } = await supabase
        .from('member_attendance')
        .select('*, members(id, name, phone, plan, email, facility)')
        .eq('gym_id', gymId)
        .eq('attendance_date', selectedDateStr)
        .order('check_in_time', { ascending: false })

      if (!rowsErr && Array.isArray(rows)) {
        // Map rows with members list fallback so details are always available
        const membersMap = new Map((members || []).map((m) => [m.id, m]))
        const mapped = rows.map((r) => {
          const fallbackMember = membersMap.get(r.member_id)
          const name = r.members?.name || fallbackMember?.name || 'Member'
          const phone = r.members?.phone || fallbackMember?.phone || ''
          const plan = r.members?.plan || fallbackMember?.plan || 'Member Plan'
          const facility = r.members?.facility || fallbackMember?.facility || 'Gym & Fitness'

          const checkInTime = r.check_in_time
          const isWorkingOut = Boolean(
            checkInTime &&
              new Date(checkInTime).getTime() >= Date.now() - 2 * 60 * 60 * 1000 &&
              isToday
          )

          return {
            id: r.id,
            member_id: r.member_id,
            member_name: name,
            member_phone: phone,
            plan,
            facility,
            check_in_time: checkInTime,
            status: r.status || 'present',
            is_working_out: isWorkingOut,
          }
        })

        setCheckins(mapped)
      } else {
        // 2. RPC fallback if direct query had permission restriction
        const { data: rpcData, error: rpcErr } = await supabase.rpc('get_today_gym_attendance', {
          p_gym_id: gymId,
        })
        if (!rpcErr && rpcData?.checkins && Array.isArray(rpcData.checkins)) {
          setCheckins(rpcData.checkins)
        }
      }
    } catch (err) {
      console.warn('Error fetching live attendance:', err)
    } finally {
      setLoading(false)
    }
  }, [gymId, selectedDateStr, members, isToday])

  useEffect(() => {
    if (isOpen) {
      fetchAttendance()
    }
  }, [isOpen, fetchAttendance])

  // Real-time live check-in listener
  useEffect(() => {
    if (!isOpen || !gymId) return

    const channel = supabase
      .channel(`realtime-attendance-${gymId}-${selectedDateStr}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'member_attendance',
          filter: `gym_id=eq.${gymId}`,
        },
        (payload) => {
          fetchAttendance()
          if (payload.eventType === 'INSERT' && payload.new) {
            const memberObj = (members || []).find((m) => m.id === payload.new.member_id)
            const mName = memberObj?.name || 'A member'
            setToastMsg(`⚡ ${mName} checked in just now!`)
            setTimeout(() => setToastMsg(''), 4000)
          }
          if (onRefresh) onRefresh()
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [isOpen, gymId, selectedDateStr, fetchAttendance, members, onRefresh])

  // Format timestamp (e.g. "03:45 PM")
  const formatTime = (ts) => {
    if (!ts) return '-'
    try {
      const d = new Date(ts)
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })
    } catch {
      return String(ts)
    }
  }

  // Format relative ago (e.g. "12m ago")
  const formatAgo = (ts) => {
    if (!ts) return ''
    try {
      const diffMs = Date.now() - new Date(ts).getTime()
      const diffMins = Math.floor(diffMs / (1000 * 60))
      if (diffMins < 1) return 'Just now'
      if (diffMins < 60) return `${diffMins}m ago`
      const diffHrs = Math.floor(diffMins / 60)
      return `${diffHrs}h ago`
    } catch {
      return ''
    }
  }

  // Manual Check-in for an absent member
  const handleMarkPresent = async (targetMember) => {
    if (!targetMember?.id || !gymId) return
    setMarkingId(targetMember.id)
    try {
      const nowIso = new Date().toISOString()
      const { error } = await supabase.from('member_attendance').upsert(
        {
          gym_id: gymId,
          member_id: targetMember.id,
          attendance_date: selectedDateStr,
          check_in_time: nowIso,
          status: 'present',
        },
        { onConflict: 'member_id,attendance_date' }
      )

      if (error) {
        // Fallback to RPC if direct table upsert fails
        await supabase.rpc('record_member_attendance', {
          p_member_id: targetMember.id,
          p_date: selectedDateStr,
          p_status: 'present',
        })
      }

      setToastMsg(`✓ Marked ${targetMember.name} as Present!`)
      setTimeout(() => setToastMsg(''), 3500)
      await fetchAttendance()
      if (onRefresh) onRefresh()
    } catch (err) {
      alert('Could not record attendance: ' + (err.message || 'Error'))
    } finally {
      setMarkingId(null)
    }
  }

  // Set of checked-in member IDs for the selected date
  const checkedInMemberIds = useMemo(() => {
    return new Set(checkins.map((c) => c.member_id))
  }, [checkins])

  // Counts
  const totalCount = members.length
  const presentCount = checkins.length
  const absentCount = Math.max(0, totalCount - presentCount)
  const attendancePct = totalCount > 0 ? Math.round((presentCount / totalCount) * 100) : 0

  // Checked-in / Present items map
  const checkinsByMemberId = useMemo(() => {
    const map = new Map()
    checkins.forEach((c) => map.set(c.member_id, c))
    return map
  }, [checkins])

  // Filtered members list based on Active Tab and Search
  const filteredList = useMemo(() => {
    const q = search.toLowerCase().trim()

    if (activeTab === 'present') {
      return checkins.filter((item) => {
        if (!q) return true
        return (
          (item.member_name || '').toLowerCase().includes(q) ||
          (item.member_phone || '').includes(q)
        )
      })
    }

    if (activeTab === 'absent') {
      return members
        .filter((m) => !checkedInMemberIds.has(m.id))
        .filter((m) => {
          if (!q) return true
          return (
            (m.name || '').toLowerCase().includes(q) ||
            (m.phone || '').includes(q)
          )
        })
        .map((m) => ({
          member_id: m.id,
          member_name: m.name,
          member_phone: m.phone,
          plan: m.plan,
          facility: m.facility,
          status: 'absent',
          is_working_out: false,
          check_in_time: null,
          rawMember: m,
        }))
    }

    // activeTab === 'all'
    return members
      .filter((m) => {
        if (!q) return true
        return (
          (m.name || '').toLowerCase().includes(q) ||
          (m.phone || '').includes(q)
        )
      })
      .map((m) => {
        const checkin = checkinsByMemberId.get(m.id)
        if (checkin) {
          return {
            ...checkin,
            rawMember: m,
          }
        }
        return {
          member_id: m.id,
          member_name: m.name,
          member_phone: m.phone,
          plan: m.plan,
          facility: m.facility,
          status: 'absent',
          is_working_out: false,
          check_in_time: null,
          rawMember: m,
        }
      })
  }, [activeTab, search, checkins, members, checkedInMemberIds, checkinsByMemberId])

  if (!isOpen) return null

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'rgba(0, 0, 0, 0.85)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '12px',
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Attendance Details"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '520px',
          maxHeight: '94vh',
          background: 'var(--card, #141416)',
          border: '1px solid rgba(255, 98, 0, 0.25)',
          borderRadius: '26px',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.7), 0 0 32px rgba(255, 98, 0, 0.12)',
          color: 'var(--text, #ffffff)',
        }}
      >
        {/* Top Header: < Attendance */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--border, rgba(255, 255, 255, 0.08))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid var(--border, rgba(255, 255, 255, 0.12))',
                borderRadius: '12px',
                width: '36px',
                height: '36px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text, #ffffff)',
                cursor: 'pointer',
                fontSize: '18px',
                fontWeight: 700,
              }}
              aria-label="Back"
            >
              ‹
            </button>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>Attendance</h3>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={fetchAttendance}
              title="Refresh Attendance"
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid var(--border, rgba(255, 255, 255, 0.12))',
                borderRadius: '12px',
                width: '36px',
                height: '36px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: 'var(--text, #ffffff)',
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }}
              >
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
              </svg>
            </button>

            {onOpenQRPoster && (
              <button
                type="button"
                onClick={onOpenQRPoster}
                title="Open Smart QR Poster"
                style={{
                  background: 'rgba(255, 98, 0, 0.15)',
                  border: '1px solid rgba(255, 98, 0, 0.35)',
                  color: '#ff7a00',
                  borderRadius: '12px',
                  height: '36px',
                  padding: '0 12px',
                  fontSize: '12px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <rect x="3" y="3" width="7" height="7" />
                  <rect x="14" y="3" width="7" height="7" />
                  <rect x="14" y="14" width="7" height="7" />
                  <rect x="3" y="14" width="7" height="7" />
                </svg>
                <span>QR Poster</span>
              </button>
            )}
          </div>
        </div>

        {/* Date Selector: < Today, 30 Nov 2026 > */}
        <div
          style={{
            padding: '10px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'rgba(255, 255, 255, 0.02)',
            borderBottom: '1px solid var(--border, rgba(255, 255, 255, 0.06))',
          }}
        >
          <button
            type="button"
            onClick={handlePrevDay}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text, #ffffff)',
              fontSize: '18px',
              cursor: 'pointer',
              padding: '4px 10px',
              opacity: 0.8,
            }}
          >
            ‹
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '14px' }}>
            <span>{dateDisplay}</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ opacity: 0.6 }}>
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
              <line x1="16" y1="2" x2="16" y2="6" />
              <line x1="8" y1="2" x2="8" y2="6" />
              <line x1="3" y1="10" x2="21" y2="10" />
            </svg>
          </div>

          <button
            type="button"
            onClick={handleNextDay}
            disabled={isToday}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text, #ffffff)',
              fontSize: '18px',
              cursor: isToday ? 'not-allowed' : 'pointer',
              padding: '4px 10px',
              opacity: isToday ? 0.3 : 0.8,
            }}
          >
            ›
          </button>
        </div>

        {/* Quick KPI Stats Cards: Present & Absent */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '12px',
            padding: '14px 20px',
            borderBottom: '1px solid var(--border, rgba(255, 255, 255, 0.06))',
          }}
        >
          {/* Present KPI Card */}
          <div
            onClick={() => setActiveTab('present')}
            style={{
              padding: '14px 16px',
              borderRadius: '16px',
              background: activeTab === 'present'
                ? 'linear-gradient(135deg, rgba(255, 98, 0, 0.15) 0%, rgba(234, 88, 12, 0.05) 100%)'
                : 'rgba(255, 255, 255, 0.03)',
              border: activeTab === 'present' ? '1.5px solid #ff6200' : '1px solid var(--border, rgba(255, 255, 255, 0.08))',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary, #9ca3af)', fontWeight: 600 }}>Present</span>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  color: '#10b981',
                  background: 'rgba(16, 185, 129, 0.15)',
                  padding: '2px 6px',
                  borderRadius: '999px',
                }}
              >
                +{attendancePct}%
              </span>
            </div>
            <b style={{ fontSize: '26px', fontWeight: 900, color: '#ffffff' }}>{presentCount}</b>
          </div>

          {/* Absent KPI Card */}
          <div
            onClick={() => setActiveTab('absent')}
            style={{
              padding: '14px 16px',
              borderRadius: '16px',
              background: activeTab === 'absent'
                ? 'linear-gradient(135deg, rgba(255, 98, 0, 0.15) 0%, rgba(234, 88, 12, 0.05) 100%)'
                : 'rgba(255, 255, 255, 0.03)',
              border: activeTab === 'absent' ? '1.5px solid #ff6200' : '1px solid var(--border, rgba(255, 255, 255, 0.08))',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
            }}
          >
            <span style={{ fontSize: '12px', color: 'var(--text-secondary, #9ca3af)', fontWeight: 600 }}>Absent</span>
            <b style={{ fontSize: '26px', fontWeight: 900, color: '#ffffff' }}>{absentCount}</b>
          </div>
        </div>

        {/* Live Notification Toast */}
        {toastMsg && (
          <div
            style={{
              margin: '10px 20px 0',
              padding: '8px 14px',
              borderRadius: '12px',
              background: 'rgba(16, 185, 129, 0.18)',
              color: '#34d399',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              fontSize: '12.5px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <span>{toastMsg}</span>
          </div>
        )}

        {/* Search Bar */}
        <div style={{ padding: '12px 20px 6px' }}>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <span style={{ position: 'absolute', left: '12px', color: '#9ca3af' }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
            </span>
            <input
              type="text"
              placeholder="Search member..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                width: '100%',
                paddingLeft: '36px',
                paddingRight: '12px',
                paddingTop: '10px',
                paddingBottom: '10px',
                borderRadius: '14px',
                fontSize: '13px',
                border: '1px solid var(--border, rgba(255, 255, 255, 0.1))',
                background: 'rgba(255, 255, 255, 0.04)',
                color: '#ffffff',
                outline: 'none',
              }}
            />
          </div>
        </div>

        {/* Filter Pills: All | Present (X) | Absent (Y) */}
        <div style={{ padding: '8px 20px 10px', display: 'flex', gap: '8px' }}>
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            style={{
              padding: '6px 14px',
              borderRadius: '999px',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              border: 'none',
              background: activeTab === 'all' ? '#ff6200' : 'rgba(255, 255, 255, 0.07)',
              color: activeTab === 'all' ? '#ffffff' : '#9ca3af',
              transition: 'all 0.15s ease',
            }}
          >
            All
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('present')}
            style={{
              padding: '6px 14px',
              borderRadius: '999px',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              border: 'none',
              background: activeTab === 'present' ? '#ff6200' : 'rgba(255, 255, 255, 0.07)',
              color: activeTab === 'present' ? '#ffffff' : '#9ca3af',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.15s ease',
            }}
          >
            <span>Present</span>
            <span
              style={{
                background: activeTab === 'present' ? 'rgba(0,0,0,0.25)' : 'rgba(255, 255, 255, 0.1)',
                padding: '1px 6px',
                borderRadius: '999px',
                fontSize: '11px',
              }}
            >
              {presentCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('absent')}
            style={{
              padding: '6px 14px',
              borderRadius: '999px',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              border: 'none',
              background: activeTab === 'absent' ? '#ff6200' : 'rgba(255, 255, 255, 0.07)',
              color: activeTab === 'absent' ? '#ffffff' : '#9ca3af',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.15s ease',
            }}
          >
            <span>Absent</span>
            <span
              style={{
                background: activeTab === 'absent' ? 'rgba(0,0,0,0.25)' : 'rgba(255, 255, 255, 0.1)',
                padding: '1px 6px',
                borderRadius: '999px',
                fontSize: '11px',
              }}
            >
              {absentCount}
            </span>
          </button>
        </div>

        {/* Section Label: MEMBERS (X) */}
        <div style={{ padding: '4px 20px 6px', fontSize: '11px', fontWeight: 800, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
          Members ({filteredList.length})
        </div>

        {/* Member Cards List */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '4px 20px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {filteredList.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '36px 16px',
                borderRadius: '16px',
                background: 'rgba(255, 255, 255, 0.02)',
                border: '1px dashed var(--border, rgba(255, 255, 255, 0.1))',
                color: 'var(--text-secondary, #9ca3af)',
              }}
            >
              <div style={{ fontSize: '30px', marginBottom: '8px' }}>📋</div>
              <h4 style={{ margin: '0 0 6px', fontSize: '14px', color: '#ffffff' }}>
                {search ? 'No matching members found.' : activeTab === 'present' ? 'No members checked in on this date.' : 'No absent members.'}
              </h4>
              <p style={{ margin: '0', fontSize: '12px' }}>
                {activeTab === 'present' && isToday ? 'Members can scan the Reception QR Poster to check in.' : ''}
              </p>
            </div>
          ) : (
            filteredList.map((item) => {
              const isPresent = item.status === 'present' || checkedInMemberIds.has(item.member_id)
              const phoneDigits = (item.member_phone || '').replace(/\D/g, '')
              const waPhone = phoneDigits.startsWith('91') && phoneDigits.length === 12 ? phoneDigits : `91${phoneDigits.replace(/^0+/, '')}`
              const isMarking = markingId === item.member_id

              return (
                <div
                  key={item.id || item.member_id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 14px',
                    borderRadius: '14px',
                    background: item.is_working_out
                      ? 'linear-gradient(135deg, rgba(16, 185, 129, 0.1) 0%, rgba(5, 150, 105, 0.03) 100%)'
                      : isPresent
                      ? 'rgba(255, 255, 255, 0.04)'
                      : 'rgba(255, 255, 255, 0.02)',
                    border: item.is_working_out
                      ? '1px solid rgba(16, 185, 129, 0.35)'
                      : isPresent
                      ? '1px solid rgba(255, 255, 255, 0.08)'
                      : '1px solid var(--border, rgba(255, 255, 255, 0.05))',
                    gap: '12px',
                  }}
                >
                  {/* Left: Avatar + Details */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                    <div
                      style={{
                        width: '40px',
                        height: '40px',
                        borderRadius: '12px',
                        background: isPresent ? (item.is_working_out ? '#10b981' : '#ff6200') : 'rgba(255, 255, 255, 0.1)',
                        color: '#ffffff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 800,
                        fontSize: '15px',
                        flexShrink: 0,
                      }}
                    >
                      {(item.member_name || 'M').charAt(0).toUpperCase()}
                    </div>

                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <b
                          style={{
                            fontSize: '13.5px',
                            color: '#ffffff',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {item.member_name}
                        </b>
                        {item.is_working_out && (
                          <span
                            style={{
                              fontSize: '9.5px',
                              fontWeight: 800,
                              background: '#10b981',
                              color: '#ffffff',
                              padding: '1px 6px',
                              borderRadius: '999px',
                            }}
                          >
                            ⚡ IN GYM
                          </span>
                        )}
                      </div>

                      {/* Subtitle: Check-in time & plan */}
                      <div style={{ fontSize: '11.5px', color: '#9ca3af', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                        {item.check_in_time ? (
                          <>
                            <span style={{ color: '#34d399', fontWeight: 600 }}>In: {formatTime(item.check_in_time)}</span>
                            {isToday && <span>({formatAgo(item.check_in_time)})</span>}
                            <span>·</span>
                          </>
                        ) : null}
                        <span>{item.plan || item.facility || 'Standard'}</span>
                        {item.member_phone && (
                          <>
                            <span>·</span>
                            <span style={{ fontFamily: 'monospace' }}>{item.member_phone}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Actions: Call, WhatsApp, Mark Present */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                    {/* Call Button */}
                    {item.member_phone && (
                      <a
                        href={`tel:${item.member_phone}`}
                        title="Call Member"
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '8px',
                          background: 'rgba(59, 130, 246, 0.12)',
                          color: '#60a5fa',
                          border: '1px solid rgba(59, 130, 246, 0.25)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          textDecoration: 'none',
                        }}
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                        </svg>
                      </a>
                    )}

                    {/* WhatsApp Button */}
                    {phoneDigits && (
                      <a
                        href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`Hello ${item.member_name || ''}, greeting from ${gym?.gym_name || 'Gym'}!`)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Chat on WhatsApp"
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '8px',
                          background: 'rgba(37, 211, 102, 0.12)',
                          color: '#25D366',
                          border: '1px solid rgba(37, 211, 102, 0.25)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          textDecoration: 'none',
                        }}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.582 2.128 2.182-.573c.978.58 1.911.928 3.145.929 3.178 0 5.767-2.587 5.768-5.766.001-3.187-2.575-5.77-5.764-5.771zm3.392 8.244c-.144.405-.837.774-1.17.824-.312.045-.63.078-1.782-.397-1.385-.572-2.28-1.977-2.35-2.07-.07-.093-.56-1.737-.56-2.357 0-.62.324-.925.44-.997.116-.072.253-.108.368-.108.116 0 .232 0 .332.006.107.005.25.04.38.35.133.318.45 1.101.49 1.18.04.08.067.174.013.28-.054.107-.08.174-.16.268-.08.093-.167.208-.239.28-.08.08-.163.167-.07.327.093.16.413.68.887 1.1.61.542 1.124.71 1.284.79.16.08.254.07.35-.04.097-.11.413-.48.523-.64.11-.16.22-.134.37-.08.15.054.957.452 1.12.534.164.08.274.12.314.188.04.07.04.4-.104.805z" />
                        </svg>
                      </a>
                    )}

                    {/* Status Badge or Mark Present */}
                    {isPresent ? (
                      <div
                        style={{
                          width: '28px',
                          height: '28px',
                          borderRadius: '50%',
                          background: 'rgba(16, 185, 129, 0.15)',
                          border: '1.5px solid #10b981',
                          color: '#10b981',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 900,
                          fontSize: '13px',
                        }}
                        title="Checked In"
                      >
                        ✓
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleMarkPresent(item.rawMember || item)}
                        disabled={isMarking}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '8px',
                          fontSize: '11px',
                          fontWeight: 700,
                          background: 'rgba(255, 98, 0, 0.15)',
                          border: '1px solid rgba(255, 98, 0, 0.35)',
                          color: '#ff7a00',
                          cursor: 'pointer',
                        }}
                      >
                        {isMarking ? '…' : '+ Present'}
                      </button>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 20px',
            background: 'rgba(0, 0, 0, 0.3)',
            borderTop: '1px solid var(--border, rgba(255, 255, 255, 0.08))',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span style={{ fontSize: '12px', color: '#9ca3af' }}>
            {presentCount} of {totalCount} members checked in
          </span>

          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '7px 20px',
              borderRadius: '10px',
              border: '1px solid var(--border, rgba(255, 255, 255, 0.12))',
              background: 'rgba(255, 255, 255, 0.08)',
              color: '#ffffff',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
