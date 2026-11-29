import { useState, useEffect } from 'react'
import { formatMoney, dueAmount } from '../lib/utils'
import { supabase } from '../lib/supabase'
import { pushModalTrap } from '../lib/historyTrap'

export default function PendingPaymentsModal({
  members = [],
  gym,
  onClose,
  onMemberUpdated,
}) {
  const [search, setSearch] = useState('')
  const [settlingMember, setSettlingMember] = useState(null)
  const [settleAmount, setSettleAmount] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Hardware back button trap
  useEffect(() => {
    if (!onClose) return
    const unregister = pushModalTrap(onClose, 'pending_payments_modal')
    return () => unregister()
  }, [onClose])

  // Filter only members with due > 0
  const pendingMembers = members.filter((m) => dueAmount(m) > 0)

  const filteredMembers = pendingMembers.filter((m) => {
    const q = search.toLowerCase().trim()
    if (!q) return true
    return (
      (m.name || '').toLowerCase().includes(q) ||
      (m.phone || '').toLowerCase().includes(q)
    )
  })

  const totalPendingAmount = pendingMembers.reduce((sum, m) => sum + dueAmount(m), 0)

  const handleSendWhatsApp = (m) => {
    const due = dueAmount(m)
    const phone = (m.phone || '').replace(/\D/g, '')
    const cleanPhone = phone.startsWith('91') && phone.length === 12 ? phone : `91${phone.replace(/^0+/, '')}`
    const text = encodeURIComponent(
      `Hello ${m.name}, this is a gentle reminder from ${gym?.gym_name || 'Gym'}. Your remaining gym fee balance of ${formatMoney(due)} is pending. Kindly clear it at your earliest convenience. Thank you!`
    )
    window.open(`https://wa.me/${cleanPhone}?text=${text}`, '_blank')
  }

  const handleSettleSubmit = async (e) => {
    e.preventDefault()
    if (!settlingMember) return
    const amt = Number(settleAmount)
    if (isNaN(amt) || amt <= 0) {
      setError('Please enter a valid payment amount')
      return
    }

    setSaving(true)
    setError('')

    const newPaid = Number(settlingMember.paid_amount || 0) + amt
    try {
      const { error: updErr } = await supabase
        .from('members')
        .update({ paid_amount: newPaid })
        .eq('id', settlingMember.id)

      if (updErr) throw updErr

      if (onMemberUpdated) {
        onMemberUpdated({ ...settlingMember, paid_amount: newPaid })
      }
      setSettlingMember(null)
      setSettleAmount('')
    } catch (err) {
      setError(err.message || 'Failed to update payment')
    } finally {
      setSaving(false)
    }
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
        overflowY: 'auto',
      }}
    >
      <div
        className="card"
        style={{
          background: 'var(--card, #18181b)',
          color: 'var(--text, #ffffff)',
          borderRadius: '24px',
          maxWidth: '560px',
          width: '100%',
          overflow: 'hidden',
          border: '1px solid var(--border, rgba(255,255,255,0.15))',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 22px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottom: '1px solid var(--border, rgba(255,255,255,0.1))',
            flexShrink: 0,
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>
                💳 Pending Payments
              </h2>
              <span
                style={{
                  background: 'rgba(239, 68, 68, 0.2)',
                  color: '#ef4444',
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '999px',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                }}
              >
                {pendingMembers.length} Members
              </span>
            </div>
            <span style={{ fontSize: '12px', opacity: 0.7 }}>
              Total Overdue: <b style={{ color: '#ef4444' }}>{formatMoney(totalPendingAmount)}</b>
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

        {/* Search Bar */}
        <div style={{ padding: '12px 20px 0' }}>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search pending members by name or phone..."
            style={{
              width: '100%',
              padding: '10px 14px',
              borderRadius: '12px',
              border: '1px solid rgba(255,255,255,0.15)',
              background: 'rgba(255,255,255,0.06)',
              color: '#FFFFFF',
              fontSize: '13px',
            }}
          />
        </div>

        {/* Member List */}
        <div style={{ padding: '16px 20px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {filteredMembers.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '30px 10px', opacity: 0.7 }}>
              🎉 No pending payments found! All fees are up-to-date.
            </div>
          ) : (
            filteredMembers.map((m) => {
              const due = dueAmount(m)
              return (
                <div
                  key={m.id}
                  style={{
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: '14px',
                    padding: '12px 16px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <b style={{ fontSize: '14px', display: 'block' }}>{m.name}</b>
                    <div style={{ fontSize: '12px', opacity: 0.7, fontFamily: 'monospace' }}>
                      {m.phone || 'No phone'} · {m.plan || 'Standard'}
                    </div>
                    <div style={{ fontSize: '12.5px', marginTop: '4px' }}>
                      <span style={{ opacity: 0.75 }}>Total: {formatMoney(m.total_fee)} | Paid: {formatMoney(m.paid_amount)}</span>
                      <b style={{ color: '#ef4444', marginLeft: '6px' }}>Due: {formatMoney(due)}</b>
                    </div>
                  </div>

                  {/* Quick Action Buttons */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {m.phone && (
                      <a
                        href={`tel:${m.phone}`}
                        title="Call Member"
                        style={{
                          width: '34px',
                          height: '34px',
                          borderRadius: '8px',
                          background: 'rgba(255,255,255,0.08)',
                          color: '#FFFFFF',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          textDecoration: 'none',
                        }}
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
                      </a>
                    )}

                    {m.phone && (
                      <button
                        type="button"
                        onClick={() => handleSendWhatsApp(m)}
                        title="Send WhatsApp Reminder"
                        style={{
                          width: '34px',
                          height: '34px',
                          borderRadius: '8px',
                          background: '#25D366',
                          color: '#FFFFFF',
                          border: 'none',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.582 2.128 2.182-.573c.978.58 1.911.928 3.145.929 3.178 0 5.767-2.587 5.768-5.766.001-3.187-2.575-5.77-5.764-5.771zm3.392 8.244c-.144.405-.837.774-1.17.824-.299.045-.677.063-1.092-.069-.252-.08-.575-.187-.988-.365-1.739-.751-2.874-2.502-2.961-2.617-.087-.116-.708-.94-.708-1.793s.448-1.273.607-1.446c.159-.173.346-.217.462-.217l.332.006c.106.005.249-.04.39.298.144.347.491 1.2.534 1.287.043.087.072.188.014.304-.058.116-.087.188-.173.289l-.26.304c-.087.086-.177.18-.076.354.101.174.449.741.964 1.201.662.591 1.221.774 1.394.86s.274.072.376-.043c.101-.116.433-.506.549-.68.116-.173.231-.145.39-.087s1.011.477 1.184.564.289.13.332.202c.045.072.045.419-.099.824z"/></svg>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setSettlingMember(m)
                        setSettleAmount(String(due))
                      }}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '8px',
                        background: 'var(--primary, #ff6200)',
                        color: '#FFFFFF',
                        border: 'none',
                        fontWeight: 700,
                        fontSize: '12px',
                        cursor: 'pointer',
                      }}
                    >
                      Settle
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>

        {/* Settle Payment Sub-Modal */}
        {settlingMember && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0,0,0,0.8)',
              zIndex: 10000,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
            }}
          >
            <div
              style={{
                background: 'var(--card, #27272a)',
                color: '#FFFFFF',
                borderRadius: '18px',
                padding: '24px',
                maxWidth: '380px',
                width: '100%',
                border: '1px solid rgba(255,255,255,0.15)',
              }}
            >
              <h3 style={{ margin: '0 0 6px', fontSize: '18px', fontWeight: 800 }}>
                Settle Due Payment
              </h3>
              <p style={{ margin: '0 0 16px', fontSize: '13px', opacity: 0.8 }}>
                Record payment received from <b>{settlingMember.name}</b>
              </p>

              <form onSubmit={handleSettleSubmit}>
                <label style={{ fontSize: '12px', opacity: 0.8, display: 'block', marginBottom: '6px' }}>
                  Amount Received (₹):
                </label>
                <input
                  type="number"
                  value={settleAmount}
                  onChange={(e) => setSettleAmount(e.target.value)}
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid rgba(255,255,255,0.2)',
                    background: 'rgba(255,255,255,0.08)',
                    color: '#FFFFFF',
                    fontSize: '18px',
                    fontWeight: 700,
                    marginBottom: '16px',
                  }}
                />

                {error && (
                  <div style={{ marginBottom: '12px', color: '#ef4444', fontSize: '12px' }}>
                    {error}
                  </div>
                )}

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setSettlingMember(null)}
                    style={{
                      flex: 1,
                      padding: '10px',
                      borderRadius: '10px',
                      background: 'rgba(255,255,255,0.1)',
                      border: 'none',
                      color: '#FFFFFF',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="btn btn-primary"
                    style={{
                      flex: 1.5,
                      padding: '10px',
                      borderRadius: '10px',
                      fontWeight: 800,
                    }}
                  >
                    {saving ? 'Updating...' : 'Confirm Settle'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
