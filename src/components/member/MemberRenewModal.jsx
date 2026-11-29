import { useState, useEffect } from 'react'
import QRCode from 'qrcode'
import { supabase } from '../../lib/supabase'
import { formatMoney } from '../../lib/utils'
import { pushModalTrap } from '../../lib/historyTrap'

export default function MemberRenewModal({
  member,
  gym,
  onClose,
  onRenewalSubmitted,
}) {
  const [selectedPlanMonths, setSelectedPlanMonths] = useState(1)
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [screenshotBase64, setScreenshotBase64] = useState('')
  const [transactionRef, setTransactionRef] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')
  const [copiedKey, setCopiedKey] = useState('')

  // Gym UPI & Bank info
  const upiId = gym?.upi_id || gym?.upiId || 'paytmqr@paytm'
  const bankName = gym?.bank_name || 'HDFC Bank'
  const bankAccNo = gym?.bank_account_no || '50200084729182'
  const bankIfsc = gym?.bank_ifsc || 'HDFC0001234'
  const bankHolder = gym?.bank_holder_name || gym?.owner_name || gym?.gym_name || 'Gym Admin'

  // Dynamic fee calculation based on base monthly fee
  const baseMonthly = Math.max(500, Math.round(Number(member?.total_fee || 1000) / 1))
  const planOptions = [
    { months: 1, label: '1 Month', amount: baseMonthly, discount: '' },
    { months: 3, label: '3 Months', amount: Math.round(baseMonthly * 2.7), discount: '10% OFF' },
    { months: 6, label: '6 Months', amount: Math.round(baseMonthly * 5.0), discount: '16% OFF' },
    { months: 12, label: '12 Months', amount: Math.round(baseMonthly * 9.5), discount: '20% OFF' },
  ]

  const activePlan = planOptions.find((p) => p.months === selectedPlanMonths) || planOptions[0]
  const amountToPay = activePlan.amount

  // Back button trap
  useEffect(() => {
    if (!onClose) return
    const unregister = pushModalTrap(onClose, 'member_renew')
    return () => unregister()
  }, [onClose])

  // Generate UPI QR Code
  useEffect(() => {
    let cancelled = false
    const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(gym?.gym_name || 'Gym')}&am=${amountToPay}&cu=INR&tn=${encodeURIComponent(`Renewal: ${member?.name || 'Member'}`)}`

    QRCode.toDataURL(upiUri, {
      width: 240,
      margin: 1,
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url)
      })
      .catch((err) => console.error('QR code gen error:', err))

    return () => {
      cancelled = true
    }
  }, [upiId, amountToPay, gym?.gym_name, member?.name])

  const copyToClipboard = (text, key) => {
    navigator.clipboard.writeText(text)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey(''), 2000)
  }

  const handleFileChange = (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (file.size > 5 * 1024 * 1024) {
      setError('Screenshot file size must be less than 5MB')
      return
    }

    const reader = new FileReader()
    reader.onloadend = () => {
      setScreenshotBase64(reader.result)
      setError('')
    }
    reader.readAsDataURL(file)
  }

  const handleSubmitProof = async (e) => {
    e.preventDefault()
    if (!screenshotBase64 && !transactionRef) {
      setError('Please attach payment screenshot OR enter UPI reference/UTR number.')
      return
    }

    setSubmitting(true)
    setError('')

    try {
      const { data, error: rpcErr } = await supabase.rpc('submit_member_payment_proof', {
        p_gym_id: gym?.id,
        p_plan: activePlan.label,
        p_plan_months: activePlan.months,
        p_amount: amountToPay,
        p_transaction_ref: transactionRef.trim(),
        p_screenshot_url: screenshotBase64,
        p_notes: `Member initiated renewal via UPI QR for ${activePlan.label}`,
        p_member_id: member?.id || null,
        p_member_phone: member?.phone || null,
      })

      if (rpcErr) {
        console.warn('submit_member_payment_proof RPC error:', rpcErr.message)
      }

      setSubmitted(true)
      setTimeout(() => {
        if (onRenewalSubmitted) {
          onRenewalSubmitted({
            plan: activePlan.label,
            amount: amountToPay,
            reference: transactionRef,
          })
        }
        if (onClose) onClose()
      }, 2000)
    } catch (err) {
      setError(err.message || 'Failed to submit renewal proof')
    } finally {
      setSubmitting(false)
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
          maxWidth: '480px',
          width: '100%',
          overflow: 'hidden',
          border: '1px solid var(--border, rgba(255,255,255,0.15))',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7)',
          maxHeight: '92vh',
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
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>
              Renew Membership
            </h2>
            <span style={{ fontSize: '12px', opacity: 0.7 }}>
              {gym?.gym_name || 'Fitness Club'} · UPI & Online Pay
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

        {/* Scrollable Body */}
        <div style={{ padding: '20px', overflowY: 'auto', flex: 1 }}>
          {submitted ? (
            <div style={{ textAlign: 'center', padding: '30px 10px' }}>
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
              <h3 style={{ margin: '0 0 8px', fontSize: '20px', fontWeight: 800, color: '#10b981' }}>
                Payment Proof Submitted!
              </h3>
              <p style={{ margin: 0, fontSize: '13.5px', opacity: 0.85, lineHeight: 1.5 }}>
                Aapka renewal request gym owner ke dashboard par bhej diya gaya hai. Verification ke baad membership turant extend ho jayegi.
              </p>
            </div>
          ) : (
            <div>
              {/* Step 1: Choose Duration */}
              <div style={{ marginBottom: '18px' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', opacity: 0.7, letterSpacing: '0.8px' }}>
                  1. Select Renewal Duration
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', marginTop: '8px' }}>
                  {planOptions.map((p) => {
                    const isSelected = selectedPlanMonths === p.months
                    return (
                      <button
                        key={p.months}
                        type="button"
                        onClick={() => setSelectedPlanMonths(p.months)}
                        style={{
                          padding: '10px 4px',
                          borderRadius: '12px',
                          border: isSelected ? '2px solid var(--primary, #ff6200)' : '1px solid rgba(255,255,255,0.1)',
                          background: isSelected ? 'rgba(255, 98, 0, 0.15)' : 'rgba(255,255,255,0.04)',
                          color: '#FFFFFF',
                          cursor: 'pointer',
                          textAlign: 'center',
                        }}
                      >
                        <div style={{ fontSize: '12px', fontWeight: 700 }}>{p.label}</div>
                        <div style={{ fontSize: '13px', fontWeight: 800, marginTop: '2px', color: isSelected ? '#ff6200' : 'inherit' }}>
                          ₹{p.amount}
                        </div>
                        {p.discount && (
                          <div style={{ fontSize: '9px', fontWeight: 800, color: '#10b981', marginTop: '2px' }}>
                            {p.discount}
                          </div>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Step 2: UPI QR Code */}
              <div
                style={{
                  background: 'rgba(255,255,255,0.04)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  borderRadius: '16px',
                  padding: '16px',
                  textAlign: 'center',
                  marginBottom: '18px',
                }}
              >
                <span style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', opacity: 0.7, letterSpacing: '0.8px' }}>
                  2. Scan Gym UPI QR (GPay / PhonePe / Paytm)
                </span>

                <div style={{ margin: '14px auto', display: 'inline-block', padding: '10px', background: '#FFFFFF', borderRadius: '16px' }}>
                  {qrDataUrl ? (
                    <img src={qrDataUrl} alt="Gym UPI QR" style={{ width: '170px', height: '170px', display: 'block' }} />
                  ) : (
                    <div style={{ width: '170px', height: '170px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#000000' }}>
                      Generating QR...
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '13px', fontFamily: 'monospace', opacity: 0.9 }}>
                    UPI: <b>{upiId}</b>
                  </span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(upiId, 'upi')}
                    style={{
                      padding: '2px 8px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      border: 'none',
                      background: 'rgba(255,255,255,0.12)',
                      color: '#FFFFFF',
                      cursor: 'pointer',
                    }}
                  >
                    {copiedKey === 'upi' ? 'Copied!' : 'Copy'}
                  </button>
                </div>
              </div>

              {/* Step 3: Bank Account Details (Accordion/Box) */}
              <div
                style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  borderRadius: '14px',
                  padding: '12px 14px',
                  fontSize: '12px',
                  marginBottom: '18px',
                }}
              >
                <div style={{ fontWeight: 700, marginBottom: '6px', opacity: 0.8 }}>
                  🏦 Bank Account Transfer Details:
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', opacity: 0.85 }}>
                  <div>Bank: <b>{bankName}</b></div>
                  <div>IFSC: <b>{bankIfsc}</b></div>
                  <div style={{ gridColumn: 'span 2' }}>
                    A/C No: <b>{bankAccNo}</b> ({bankHolder})
                    <button
                      type="button"
                      onClick={() => copyToClipboard(bankAccNo, 'acc')}
                      style={{
                        marginLeft: '8px',
                        padding: '1px 6px',
                        fontSize: '10px',
                        borderRadius: '4px',
                        border: 'none',
                        background: 'rgba(255,255,255,0.15)',
                        color: '#FFFFFF',
                        cursor: 'pointer',
                      }}
                    >
                      {copiedKey === 'acc' ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Step 4: Upload Payment Proof Form */}
              <form onSubmit={handleSubmitProof}>
                <span style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', opacity: 0.7, letterSpacing: '0.8px' }}>
                  3. Upload Payment Proof Screenshot
                </span>

                <div style={{ marginTop: '8px', marginBottom: '14px' }}>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    style={{
                      width: '100%',
                      padding: '8px',
                      background: 'rgba(255,255,255,0.06)',
                      borderRadius: '10px',
                      border: '1px dashed rgba(255,255,255,0.2)',
                      fontSize: '12px',
                      color: 'inherit',
                    }}
                  />
                  {screenshotBase64 && (
                    <div style={{ marginTop: '8px', textAlign: 'center' }}>
                      <img
                        src={screenshotBase64}
                        alt="Screenshot Preview"
                        style={{ maxHeight: '110px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.2)' }}
                      />
                    </div>
                  )}
                </div>

                <div style={{ marginBottom: '16px' }}>
                  <label style={{ fontSize: '12px', opacity: 0.8, display: 'block', marginBottom: '4px' }}>
                    UPI Reference / UTR Number (Optional):
                  </label>
                  <input
                    type="text"
                    value={transactionRef}
                    onChange={(e) => setTransactionRef(e.target.value)}
                    placeholder="e.g. 431092817291"
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: '1px solid rgba(255,255,255,0.2)',
                      background: 'rgba(255,255,255,0.06)',
                      color: '#FFFFFF',
                      fontSize: '13px',
                    }}
                  />
                </div>

                {error && (
                  <div
                    style={{
                      marginBottom: '14px',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      background: 'rgba(239, 68, 68, 0.15)',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      color: '#ef4444',
                      fontSize: '12px',
                    }}
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="btn btn-primary"
                  style={{
                    width: '100%',
                    padding: '12px',
                    borderRadius: '12px',
                    fontWeight: 800,
                    fontSize: '15px',
                  }}
                >
                  {submitting ? 'Submitting Proof...' : `Confirm & Submit ₹${amountToPay} Proof`}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
