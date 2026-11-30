import React, { useState, useEffect, useMemo } from 'react'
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
  const [activeTab, setActiveTab] = useState('checkins') // 'checkins' | 'working_out' | 'all_members'
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [localCheckins, setLocalCheckins] = useState(attendanceStats?.checkins || [])
  const [stats, setStats] = useState(attendanceStats)
  const [markingId, setMarkingId] = useState(null)
  const [toastMsg, setToastMsg] = useState('')

  // Android hardware back button & escape key trap
  useEffect(() => {
    if (!onClose || !isOpen) return
    const unregister = pushModalTrap(onClose, 'today_attendance_modal')
    return () => unregister()
  }, [onClose, isOpen])

  // Fetch live attendance data from Supabase
  const fetchLiveAttendance = async () => {
    if (!gym?.id) return
    setLoading(true)
    try {
      const todayStr = new Date().toISOString().split('T')[0]
      const { data, error } = await supabase.rpc('get_today_gym_attendance', { p_gym_id: gym.id })

      if (!error && data && data.success) {
        setStats({
          attendance_pct: Number(data.attendance_pct ?? data.attendance_rate ?? 0),
          present_count: Number(data.present_today ?? data.present_count ?? 0),
          working_out_count: Number(data.working_out ?? data.working_out_count ?? 0),
          absent_count: Number(data.absent_today ?? data.absent_count ?? 0),
          total_members: Number(data.total_members ?? members.length),
          checkins: Array.isArray(data.checkins) ? data.checkins : [],
        })
        setLocalCheckins(Array.isArray(data.checkins) ? data.checkins : [])
      } else {
        // Fallback: direct query on public.member_attendance
        const { data: directData, error: directErr } = await supabase
          .from('member_attendance')
          .select('*, members(id, name, phone, plan, email)')
          .eq('gym_id', gym.id)
          .eq('attendance_date', todayStr)
          .order('check_in_time', { ascending: false })

        if (!directErr && directData) {
          const mapped = directData.map((row) => ({
            id: row.id,
            member_id: row.member_id,
            member_name: row.members?.name || 'Member',
            member_phone: row.members?.phone || '',
            plan: row.members?.plan || 'Member Plan',
            check_in_time: row.check_in_time,
            status: row.status,
            is_working_out: Boolean(
              new Date(row.check_in_time).getTime() >= Date.now() - 2 * 60 * 60 * 1000
            ),
          }))
          setLocalCheckins(mapped)
          setStats((prev) => ({
            ...prev,
            present_count: mapped.length,
            working_out_count: mapped.filter((x) => x.is_working_out).length,
            absent_count: Math.max(0, members.length - mapped.length),
            checkins: mapped,
          }))
        }
      }
    } catch (err) {
      console.warn('Error fetching live attendance:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (isOpen) {
      fetchLiveAttendance()
    }
  }, [isOpen, gym?.id])

  // Format timestamp nicely (e.g., "03:15 PM")
  const formatTime = (ts) => {
    if (!ts) return '-'
    try {
      const d = new Date(ts)
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })
    } catch {
      return String(ts)
    }
  }

  // Calculate relative time (e.g. "12m ago")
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

  // Manual Check-in for member
  const handleMarkPresent = async (targetMember) => {
    if (!targetMember?.id || !gym?.id) return
    setMarkingId(targetMember.id)
    try {
      const todayStr = new Date().toISOString().split('T')[0]
      const nowIso = new Date().toISOString()

      const { data, error } = await supabase
        .from('member_attendance')
        .upsert(
          {
            gym_id: gym.id,
            member_id: targetMember.id,
            attendance_date: todayStr,
            check_in_time: nowIso,
            status: 'present',
          },
          { onConflict: 'member_id,attendance_date' }
        )

      if (error) {
        // Fallback to RPC if direct table upsert fails
        await supabase.rpc('record_member_attendance', {
          p_member_id: targetMember.id,
          p_status: 'present',
        })
      }

      setToastMsg(`✓ Marked ${targetMember.name} as Present!`)
      setTimeout(() => setToastMsg(''), 3000)
      await fetchLiveAttendance()
      if (onRefresh) onRefresh()
    } catch (err) {
      alert('Could not mark attendance: ' + (err.message || 'Error'))
    } finally {
      setMarkingId(null)
    }
  }

  // Set of checked-in member IDs today
  const checkedInMemberIds = useMemo(() => {
    return new Set(localCheckins.map((c) => c.member_id))
  }, [localCheckins])

  // Filtered checkins
  const filteredCheckins = useMemo(() => {
    const q = search.toLowerCase().trim()
    return localCheckins.filter((c) => {
      const matchesSearch =
        !q ||
        (c.member_name || '').toLowerCase().includes(q) ||
        (c.member_phone || '').includes(q)

      if (activeTab === 'working_out') {
        return matchesSearch && c.is_working_out
      }
      return matchesSearch
    })
  }, [localCheckins, search, activeTab])

  // Filtered full member list (for All Members tab)
  const filteredAllMembers = useMemo(() => {
    const q = search.toLowerCase().trim()
    return members.filter((m) => {
      return (
        !q ||
        (m.name || '').toLowerCase().includes(q) ||
        (m.phone || '').includes(q)
      )
    })
  }, [members, search])

  if (!isOpen) return null

  const todayDisplay = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Today's Live Attendance"
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          maxWidth: '600px',
          width: '100%',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          padding: 0,
          borderRadius: '24px',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 20px',
            background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.15) 0%, rgba(5, 150, 105, 0.05) 100%)',
            borderBottom: '1px solid rgba(16, 185, 129, 0.2)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span
                style={{
                  width: '10px',
                  height: '10px',
                  borderRadius: '50%',
                  background: '#10b981',
                  boxShadow: '0 0 10px #10b981',
                }}
              />
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: 'var(--text)' }}>
                Today's Live Attendance
              </h3>
            </div>
            <span style={{ fontSize: '12px', opacity: 0.75, marginTop: '2px', display: 'block' }}>
              {todayDisplay} · Live Member QR Check-Ins
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              className="icon-btn"
              onClick={fetchLiveAttendance}
              title="Refresh Attendance"
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.15)',
                borderRadius: '10px',
                width: '34px',
                height: '34px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                style={{
                  animation: loading ? 'spin 1s linear infinite' : 'none',
                }}
              >
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
              </svg>
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              aria-label="Close"
              style={{
                fontSize: '22px',
                lineHeight: 1,
                cursor: 'pointer',
                borderRadius: '10px',
                width: '34px',
                height: '34px',
              }}
            >
              ×
            </button>
          </div>
        </div>

        {/* Quick KPI Banner */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: '8px',
            padding: '14px 20px',
            background: 'var(--bg-subtle, rgba(255, 255, 255, 0.03))',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '12px',
              background: 'rgba(16, 185, 129, 0.1)',
              border: '1px solid rgba(16, 185, 129, 0.25)',
              textAlign: 'center',
            }}
          >
            <span style={{ fontSize: '10.5px', textTransform: 'uppercase', opacity: 0.7, fontWeight: 700, display: 'block' }}>
              Present Today
            </span>
            <b style={{ fontSize: '20px', color: '#10b981', fontWeight: 900 }}>
              {localCheckins.length}
            </b>
          </div>

          <div
            style={{
              padding: '10px 12px',
              borderRadius: '12px',
              background: 'rgba(52, 211, 153, 0.1)',
              border: '1px solid rgba(52, 211, 153, 0.25)',
              textAlign: 'center',
            }}
          >
            <span style={{ fontSize: '10.5px', textTransform: 'uppercase', opacity: 0.7, fontWeight: 700, display: 'block' }}>
              Working Out
            </span>
            <b style={{ fontSize: '20px', color: '#34d399', fontWeight: 900 }}>
              {localCheckins.filter((x) => x.is_working_out).length}
            </b>
          </div>

          <div
            style={{
              padding: '10px 12px',
              borderRadius: '12px',
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              textAlign: 'center',
            }}
          >
            <span style={{ fontSize: '10.5px', textTransform: 'uppercase', opacity: 0.7, fontWeight: 700, display: 'block' }}>
              Not Checked-In
            </span>
            <b style={{ fontSize: '20px', opacity: 0.85, fontWeight: 900 }}>
              {Math.max(0, members.length - localCheckins.length)}
            </b>
          </div>
        </div>

        {/* Toast Alert */}
        {toastMsg && (
          <div
            style={{
              margin: '10px 20px 0',
              padding: '8px 14px',
              borderRadius: '10px',
              background: 'rgba(16, 185, 129, 0.18)',
              color: '#10b981',
              border: '1px solid rgba(16, 185, 129, 0.3)',
              fontSize: '12.5px',
              fontWeight: 700,
            }}
          >
            {toastMsg}
          </div>
        )}

        {/* Search & Tabs Controls */}
        <div style={{ padding: '12px 20px 8px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {/* Search bar */}
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <span style={{ position: 'absolute', left: '12px', color: 'var(--text-secondary)' }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
            </span>
            <input
              type="text"
              placeholder="Search member by name or mobile number…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                width: '100%',
                paddingLeft: '36px',
                paddingRight: '12px',
                paddingTop: '9px',
                paddingBottom: '9px',
                borderRadius: '12px',
                fontSize: '13px',
                border: '1px solid var(--border)',
                background: 'var(--card-subtle, rgba(255, 255, 255, 0.04))',
              }}
            />
          </div>

          {/* Filter Sub-Tabs */}
          <div className="tabs" style={{ margin: 0, display: 'grid', gridTemplateColumns: '1.2fr 1.2fr 1fr' }}>
            <button
              type="button"
              className={activeTab === 'checkins' ? 'active' : ''}
              onClick={() => setActiveTab('checkins')}
              style={{ fontSize: '12px', padding: '7px 4px', fontWeight: 700 }}
            >
              Checked In ({localCheckins.length})
            </button>
            <button
              type="button"
              className={activeTab === 'working_out' ? 'active' : ''}
              onClick={() => setActiveTab('working_out')}
              style={{ fontSize: '12px', padding: '7px 4px', fontWeight: 700 }}
            >
              ⚡ In Gym ({localCheckins.filter((x) => x.is_working_out).length})
            </button>
            <button
              type="button"
              className={activeTab === 'all_members' ? 'active' : ''}
              onClick={() => setActiveTab('all_members')}
              style={{ fontSize: '12px', padding: '7px 4px', fontWeight: 700 }}
            >
              All ({members.length})
            </button>
          </div>
        </div>

        {/* Content Body: Member List */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '8px 20px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {activeTab !== 'all_members' ? (
            /* TAB: Checked-In Members / Working Out Members */
            filteredCheckins.length === 0 ? (
              <div
                style={{
                  textAlign: 'center',
                  padding: '36px 16px',
                  borderRadius: '16px',
                  background: 'var(--card-subtle, rgba(255, 255, 255, 0.02))',
                  border: '1px dashed var(--border)',
                  color: 'var(--text-secondary)',
                }}
              >
                <div style={{ fontSize: '32px', marginBottom: '8px' }}>📷</div>
                <h4 style={{ margin: '0 0 6px', fontSize: '14.5px', color: 'var(--text)' }}>
                  {search
                    ? 'No matching check-ins found.'
                    : activeTab === 'working_out'
                    ? 'No members currently working out.'
                    : 'No QR check-ins recorded yet today.'}
                </h4>
                <p style={{ margin: '0 0 16px', fontSize: '12.5px', lineHeight: 1.4, maxWidth: '320px', marginLeft: 'auto', marginRight: 'auto' }}>
                  Members scan your gym's Smart QR Poster from their member portal to check in automatically.
                </p>
                {onOpenQRPoster && (
                  <button
                    type="button"
                    className="btn primary sm"
                    onClick={onOpenQRPoster}
                    style={{ fontWeight: 700, borderRadius: '999px', padding: '8px 18px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
                    <span>Open Smart QR Poster</span>
                  </button>
                )}
              </div>
            ) : (
              filteredCheckins.map((item, idx) => {
                const phoneDigits = (item.member_phone || '').replace(/\D/g, '')
                const waPhone = phoneDigits.startsWith('91') && phoneDigits.length === 12 ? phoneDigits : `91${phoneDigits.replace(/^0+/, '')}`

                return (
                  <div
                    key={item.id || item.member_id || idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '12px 14px',
                      borderRadius: '14px',
                      background: item.is_working_out
                        ? 'linear-gradient(135deg, rgba(16, 185, 129, 0.08) 0%, rgba(5, 150, 105, 0.02) 100%)'
                        : 'var(--card-subtle, rgba(255, 255, 255, 0.03))',
                      border: item.is_working_out
                        ? '1px solid rgba(16, 185, 129, 0.35)'
                        : '1px solid var(--border)',
                      gap: '12px',
                    }}
                  >
                    {/* Left: Avatar + Details */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                      <div
                        style={{
                          width: '42px',
                          height: '42px',
                          borderRadius: '12px',
                          background: item.is_working_out ? '#10b981' : 'var(--border)',
                          color: item.is_working_out ? '#FFFFFF' : 'var(--text)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 800,
                          fontSize: '16px',
                          flexShrink: 0,
                        }}
                      >
                        {(item.member_name || 'M').charAt(0).toUpperCase()}
                      </div>

                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <b style={{ fontSize: '14px', color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {item.member_name || 'Member'}
                          </b>
                          {item.is_working_out ? (
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 800,
                                background: '#10b981',
                                color: '#FFFFFF',
                                padding: '2px 7px',
                                borderRadius: '999px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}
                            >
                              ⚡ In Gym
                            </span>
                          ) : (
                            <span
                              style={{
                                fontSize: '10px',
                                opacity: 0.7,
                                background: 'rgba(255, 255, 255, 0.08)',
                                padding: '2px 7px',
                                borderRadius: '999px',
                              }}
                            >
                              ✓ Present
                            </span>
                          )}
                        </div>

                        {/* Phone + Plan */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                          <span style={{ fontFamily: 'monospace' }}>
                            {item.member_phone ? `+91 ${item.member_phone}` : 'No phone'}
                          </span>
                          {item.plan && (
                            <>
                              <span>·</span>
                              <span>{item.plan}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Time + Contact Actions */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                      <div style={{ textAlign: 'right', marginRight: '4px' }}>
                        <b style={{ fontSize: '12.5px', color: item.is_working_out ? '#10b981' : 'var(--text)', display: 'block' }}>
                          {formatTime(item.check_in_time)}
                        </b>
                        <span style={{ fontSize: '10px', opacity: 0.65 }}>
                          {formatAgo(item.check_in_time)}
                        </span>
                      </div>

                      {/* Phone Call Button */}
                      {item.member_phone && (
                        <a
                          href={`tel:${item.member_phone}`}
                          title="Call Member"
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '8px',
                            background: 'rgba(59, 130, 246, 0.12)',
                            color: '#3b82f6',
                            border: '1px solid rgba(59, 130, 246, 0.25)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            textDecoration: 'none',
                          }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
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
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.582 2.128 2.182-.573c.978.58 1.911.928 3.145.929 3.178 0 5.767-2.587 5.768-5.766.001-3.187-2.575-5.77-5.764-5.771zm3.392 8.244c-.144.405-.837.774-1.17.824-.312.045-.63.078-1.782-.397-1.385-.572-2.28-1.977-2.35-2.07-.07-.093-.56-1.737-.56-2.357 0-.62.324-.925.44-.997.116-.072.253-.108.368-.108.116 0 .232 0 .332.006.107.005.25.04.38.35.133.318.45 1.101.49 1.18.04.08.067.174.013.28-.054.107-.08.174-.16.268-.08.093-.167.208-.239.28-.08.08-.163.167-.07.327.093.16.413.68.887 1.1.61.542 1.124.71 1.284.79.16.08.254.07.35-.04.097-.11.413-.48.523-.64.11-.16.22-.134.37-.08.15.054.957.452 1.12.534.164.08.274.12.314.188.04.07.04.4-.104.805z" />
                          </svg>
                        </a>
                      )}
                    </div>
                  </div>
                )
              })
            )
          ) : (
            /* TAB: All Gym Members with Mark Present option */
            filteredAllMembers.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '32px', color: 'var(--text-secondary)' }}>
                No members found matching "{search}".
              </div>
            ) : (
              filteredAllMembers.map((m) => {
                const isCheckedIn = checkedInMemberIds.has(m.id)
                const checkinInfo = localCheckins.find((c) => c.member_id === m.id)
                const isMarking = markingId === m.id

                return (
                  <div
                    key={m.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '11px 14px',
                      borderRadius: '12px',
                      background: isCheckedIn
                        ? 'rgba(16, 185, 129, 0.05)'
                        : 'var(--card-subtle, rgba(255, 255, 255, 0.03))',
                      border: isCheckedIn
                        ? '1px solid rgba(16, 185, 129, 0.25)'
                        : '1px solid var(--border)',
                      gap: '12px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      <div
                        style={{
                          width: '36px',
                          height: '36px',
                          borderRadius: '10px',
                          background: isCheckedIn ? '#10b981' : 'var(--border)',
                          color: isCheckedIn ? '#FFFFFF' : 'var(--text)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 700,
                          fontSize: '14px',
                          flexShrink: 0,
                        }}
                      >
                        {(m.name || 'M').charAt(0).toUpperCase()}
                      </div>

                      <div style={{ minWidth: 0 }}>
                        <b style={{ fontSize: '13.5px', color: 'var(--text)', display: 'block' }}>
                          {m.name}
                        </b>
                        <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
                          {m.phone ? `+91 ${m.phone}` : 'No mobile'} · {m.plan}
                        </span>
                      </div>
                    </div>

                    <div>
                      {isCheckedIn ? (
                        <div style={{ textAlign: 'right' }}>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              color: '#10b981',
                              background: 'rgba(16, 185, 129, 0.15)',
                              padding: '3px 8px',
                              borderRadius: '999px',
                              display: 'inline-block',
                            }}
                          >
                            ✓ Checked In
                          </span>
                          {checkinInfo?.check_in_time && (
                            <span style={{ fontSize: '10px', opacity: 0.6, display: 'block', marginTop: '2px' }}>
                              {formatTime(checkinInfo.check_in_time)}
                            </span>
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => handleMarkPresent(m)}
                          disabled={isMarking}
                          style={{
                            fontSize: '11.5px',
                            fontWeight: 700,
                            padding: '5px 12px',
                            borderRadius: '8px',
                            background: 'rgba(255, 255, 255, 0.08)',
                            border: '1px solid var(--border)',
                            cursor: 'pointer',
                          }}
                        >
                          {isMarking ? 'Marking…' : '+ Mark Present'}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })
            )
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 20px',
            background: 'var(--card)',
            borderTop: '1px solid var(--border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span style={{ fontSize: '12px', opacity: 0.7 }}>
            {localCheckins.length} of {members.length} members checked in today
          </span>

          <button
            type="button"
            className="btn sm secondary"
            onClick={onClose}
            style={{ fontWeight: 700, padding: '7px 18px', borderRadius: '10px' }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
