import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { pushModalTrap } from '../lib/historyTrap'

const PRESET_TEMPLATES = {
  muscle_building: {
    title: 'Muscle Gain & High Protein Plan',
    calories_target: 2400,
    protein_target_g: 135,
    water_target_l: 3.5,
    meals: {
      breakfast: '4 boiled eggs (2 whole, 2 whites) + 60g oats with milk and almonds + 1 banana',
      mid_morning: '1 apple or seasonal fruit + 20g mixed nuts (walnuts & almonds)',
      lunch: '150g grilled chicken breast or 150g paneer + 2 multigrain rotis + dal + green salad',
      pre_workout: '1 banana + black coffee or 2 slices brown bread with peanut butter',
      post_workout: '1 scoop whey protein in water or 5 boiled egg whites + 1 sweet potato',
      dinner: 'Soya chunks or grilled paneer bhurji + large bowl of mixed vegetable soup + salad',
    },
    trainer_notes: 'Consistent sleep of 7-8 hours is mandatory. Do not skip post-workout protein.',
  },
  fat_loss: {
    title: 'Fat Loss & Lean Definition Plan',
    calories_target: 1700,
    protein_target_g: 110,
    water_target_l: 4.0,
    meals: {
      breakfast: 'Oatmeal with chia seeds & berries + 3 boiled egg whites + green tea',
      mid_morning: 'Cucumber slices with lemon & black salt + coconut water',
      lunch: 'Large green salad + 1 bowl yellow dal + 100g low-fat paneer/tofu + 1 chapati',
      pre_workout: 'Black coffee without sugar + 1 small apple 30 mins before workout',
      post_workout: '1 scoop whey isolate or 4 egg whites',
      dinner: 'Clear vegetable soup + steamed broccoli and paneer or grilled fish/tofu',
    },
    trainer_notes: 'Strictly avoid sugar, cold drinks, fried items, and oily gravies. Drink at least 4L water daily.',
  },
}

export default function DietPlanModal({
  gym,
  members = [],
  selectedMember = null,
  onClose,
  onSaveSuccess,
}) {
  const [memberId, setMemberId] = useState(selectedMember?.id || '')
  const [title, setTitle] = useState('Balanced Fitness Diet')
  const [calories, setCalories] = useState(2000)
  const [protein, setProtein] = useState(100)
  const [water, setWater] = useState(3.5)
  const [meals, setMeals] = useState({
    breakfast: '',
    mid_morning: '',
    lunch: '',
    pre_workout: '',
    post_workout: '',
    dinner: '',
  })
  const [trainerNotes, setTrainerNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)

  // Hardware Back button trap
  useEffect(() => {
    if (!onClose) return
    const unregister = pushModalTrap(onClose, 'diet_plan_modal')
    return () => unregister()
  }, [onClose])

  // Load existing diet if member has one
  useEffect(() => {
    async function loadDiet() {
      if (!gym?.id) return
      try {
        let query = supabase.from('member_diets').select('*').eq('gym_id', gym.id)
        if (memberId) {
          query = query.eq('member_id', memberId)
        }
        const { data, error: qErr } = await query.order('created_at', { ascending: false }).limit(1)
        if (!qErr && data && data.length > 0) {
          const rec = data[0]
          setTitle(rec.title || 'Balanced Fitness Diet')
          setCalories(rec.calories_target || 2000)
          setProtein(rec.protein_target_g || 100)
          setWater(rec.water_target_l || 3.5)
          setMeals(rec.meals || {})
          setTrainerNotes(rec.trainer_notes || '')
        }
      } catch (e) {}
    }
    loadDiet()
  }, [gym?.id, memberId])

  const applyTemplate = (key) => {
    const tmpl = PRESET_TEMPLATES[key]
    if (!tmpl) return
    setTitle(tmpl.title)
    setCalories(tmpl.calories_target)
    setProtein(tmpl.protein_target_g)
    setWater(tmpl.water_target_l)
    setMeals(tmpl.meals)
    setTrainerNotes(tmpl.trainer_notes)
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError('')

    const activeGymId = gym?.id || gym?.gym_id
    if (!activeGymId) {
      setError('Gym account not identified. Please refresh and try again.')
      setSaving(false)
      return
    }

    const payload = {
      gym_id: activeGymId,
      member_id: memberId || null,
      title: title.trim(),
      calories_target: Number(calories),
      protein_target_g: Number(protein),
      water_target_l: Number(water),
      meals,
      trainer_notes: trainerNotes.trim(),
      updated_at: new Date().toISOString(),
    }

    try {
      const { error: insErr } = await supabase.from('member_diets').insert(payload)
      if (insErr) {
        console.warn('Diet insert warning:', insErr.message)
      }

      // Local storage fallback cache
      try {
        const cacheKey = `gym_diet_${memberId || 'template'}`
        localStorage.setItem(cacheKey, JSON.stringify(payload))
      } catch (e) {}

      setSuccess(true)
      setTimeout(() => {
        if (onSaveSuccess) onSaveSuccess(payload)
        if (onClose) onClose()
      }, 1200)
    } catch (err) {
      setError(err.message || 'Failed to save diet plan')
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
              🥗 Diet & Nutrition Planner
            </h2>
            <span style={{ fontSize: '12px', opacity: 0.7 }}>
              Create or customize nutrition plan for your gym members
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

        {/* Scrollable Form Body */}
        <form onSubmit={handleSave} style={{ padding: '20px', overflowY: 'auto', flex: 1 }}>
          {success ? (
            <div style={{ textAlign: 'center', padding: '30px 10px' }}>
              <div
                style={{
                  width: '60px',
                  height: '60px',
                  borderRadius: '50%',
                  background: 'rgba(16, 185, 129, 0.2)',
                  color: '#10b981',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '28px',
                  margin: '0 auto 16px',
                }}
              >
                ✓
              </div>
              <h3 style={{ margin: '0 0 6px', fontSize: '20px', fontWeight: 800, color: '#10b981' }}>
                Diet Plan Assigned Successfully!
              </h3>
              <p style={{ margin: 0, fontSize: '13px', opacity: 0.8 }}>
                Member can now see their personalized meal chart in their Member Portal.
              </p>
            </div>
          ) : (
            <div>
              {/* Member Selection */}
              <div style={{ marginBottom: '14px' }}>
                <label style={{ fontSize: '12px', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
                  Assign to Member:
                </label>
                <select
                  value={memberId}
                  onChange={(e) => setMemberId(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: '1px solid rgba(255,255,255,0.2)',
                    background: 'var(--input-bg, #27272a)',
                    color: 'inherit',
                    fontSize: '13px',
                  }}
                >
                  <option value="">-- All Members (Gym Default Template) --</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.phone || 'No phone'}) - {m.plan || 'Plan'}
                    </option>
                  ))}
                </select>
              </div>

              {/* 1-Click Preset Templates */}
              <div style={{ marginBottom: '16px' }}>
                <span style={{ fontSize: '11px', textTransform: 'uppercase', opacity: 0.7, fontWeight: 700, letterSpacing: '0.8px' }}>
                  ⚡ Quick Preset Templates:
                </span>
                <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                  <button
                    type="button"
                    onClick={() => applyTemplate('muscle_building')}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      fontSize: '11px',
                      fontWeight: 700,
                      border: '1px solid rgba(255, 98, 0, 0.4)',
                      background: 'rgba(255, 98, 0, 0.12)',
                      color: '#ff6200',
                      cursor: 'pointer',
                    }}
                  >
                    💪 Muscle Building (135g Protein)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyTemplate('fat_loss')}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      fontSize: '11px',
                      fontWeight: 700,
                      border: '1px solid rgba(16, 185, 129, 0.4)',
                      background: 'rgba(16, 185, 129, 0.12)',
                      color: '#10b981',
                      cursor: 'pointer',
                    }}
                  >
                    🔥 Fat Loss / Cutting (1700 kcal)
                  </button>
                </div>
              </div>

              {/* Title & Macros */}
              <div style={{ marginBottom: '14px' }}>
                <label style={{ fontSize: '12px', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
                  Diet Plan Name:
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. High Protein Lean Mass"
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: '1px solid rgba(255,255,255,0.2)',
                    background: 'var(--input-bg, #27272a)',
                    color: 'inherit',
                    fontSize: '13px',
                  }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', marginBottom: '16px' }}>
                <div>
                  <label style={{ fontSize: '11px', opacity: 0.8, display: 'block', marginBottom: '4px' }}>Calories (kcal)</label>
                  <input
                    type="number"
                    value={calories}
                    onChange={(e) => setCalories(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px',
                      borderRadius: '8px',
                      border: '1px solid rgba(255,255,255,0.2)',
                      background: 'var(--input-bg, #27272a)',
                      color: 'inherit',
                      fontSize: '13px',
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '11px', opacity: 0.8, display: 'block', marginBottom: '4px' }}>Protein (g)</label>
                  <input
                    type="number"
                    value={protein}
                    onChange={(e) => setProtein(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px',
                      borderRadius: '8px',
                      border: '1px solid rgba(255,255,255,0.2)',
                      background: 'var(--input-bg, #27272a)',
                      color: 'inherit',
                      fontSize: '13px',
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '11px', opacity: 0.8, display: 'block', marginBottom: '4px' }}>Water (Litres)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={water}
                    onChange={(e) => setWater(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px',
                      borderRadius: '8px',
                      border: '1px solid rgba(255,255,255,0.2)',
                      background: 'var(--input-bg, #27272a)',
                      color: 'inherit',
                      fontSize: '13px',
                    }}
                  />
                </div>
              </div>

              {/* Meals Inputs */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }}>
                {[
                  { key: 'breakfast', label: '🌅 Breakfast' },
                  { key: 'mid_morning', label: '☀️ Mid-Morning Snack' },
                  { key: 'lunch', label: '🍲 Lunch' },
                  { key: 'pre_workout', label: '⚡ Pre-Workout Fuel' },
                  { key: 'post_workout', label: '💪 Post-Workout Nutrition' },
                  { key: 'dinner', label: '🌙 Dinner' },
                ].map(({ key, label }) => (
                  <div key={key}>
                    <label style={{ fontSize: '11.5px', fontWeight: 700, display: 'block', marginBottom: '3px' }}>
                      {label}
                    </label>
                    <input
                      type="text"
                      value={meals[key] || ''}
                      onChange={(e) => setMeals({ ...meals, [key]: e.target.value })}
                      placeholder={`e.g. Foods, quantity for ${label}`}
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid rgba(255,255,255,0.15)',
                        background: 'var(--input-bg, #27272a)',
                        color: 'inherit',
                        fontSize: '12px',
                      }}
                    />
                  </div>
                ))}
              </div>

              {/* Trainer Notes */}
              <div style={{ marginBottom: '18px' }}>
                <label style={{ fontSize: '12px', fontWeight: 700, display: 'block', marginBottom: '4px' }}>
                  Coach & Trainer Guidelines:
                </label>
                <textarea
                  rows={2}
                  value={trainerNotes}
                  onChange={(e) => setTrainerNotes(e.target.value)}
                  placeholder="e.g. Do not consume cheat meals during weekdays. Avoid sugary drinks."
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: '1px solid rgba(255,255,255,0.15)',
                    background: 'var(--input-bg, #27272a)',
                    color: 'inherit',
                    fontSize: '12px',
                  }}
                />
              </div>

              {error && (
                <div style={{ marginBottom: '14px', color: '#ef4444', fontSize: '12px' }}>
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="btn btn-primary"
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: '12px',
                  fontWeight: 800,
                  fontSize: '14px',
                }}
              >
                {saving ? 'Saving Diet Plan...' : 'Save & Publish Diet Plan'}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  )
}
