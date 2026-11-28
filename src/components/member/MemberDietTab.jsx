import { useState, useEffect } from 'react'

export default function MemberDietTab({
  member,
  gym,
  dietData = null,
  onBack = null,
}) {
  const todayDateStr = new Date().toISOString().split('T')[0]
  const waterStorageKey = `gym_water_${member?.id || 'demo'}_${todayDateStr}`

  // Water glasses drunk state
  const [glassesDrunk, setGlassesDrunk] = useState(() => {
    try {
      return Number(localStorage.getItem(waterStorageKey) || 0)
    } catch (e) {
      return 0
    }
  })

  // Load diet data or fallback defaults
  const [diet, setDiet] = useState(() => {
    if (dietData) return dietData
    try {
      const cached = localStorage.getItem(`gym_diet_${member?.id || 'template'}`)
      if (cached) return JSON.parse(cached)
    } catch (e) {}
    return {
      title: 'High Protein Fitness Diet',
      calories_target: 2100,
      protein_target_g: 120,
      water_target_l: 3.5,
      meals: {
        breakfast: '4 boiled eggs + 50g oatmeal with almonds and honey',
        mid_morning: '1 apple or bowl of seasonal fruits + green tea',
        lunch: '150g grilled paneer/chicken + 2 multigrain rotis + dal + salad',
        pre_workout: '1 banana + black coffee 30 mins before workout',
        post_workout: '1 scoop whey protein or 4 egg whites + 1 boiled potato',
        dinner: 'Soya chunks / paneer salad with bowl of warm vegetable soup',
      },
      trainer_notes: 'Drink plenty of water throughout the day. Rest 7-8 hours for optimal muscle recovery.',
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(waterStorageKey, String(glassesDrunk))
    } catch (e) {}
  }, [glassesDrunk, waterStorageKey])

  const targetGlasses = Math.round((diet.water_target_l || 3.5) * 4) // 250ml per glass
  const waterProgress = Math.min(100, Math.round((glassesDrunk / targetGlasses) * 100))

  const addGlass = () => setGlassesDrunk((prev) => Math.min(targetGlasses + 5, prev + 1))
  const removeGlass = () => setGlassesDrunk((prev) => Math.max(0, prev - 1))

  const mealSections = [
    { key: 'breakfast', label: 'Breakfast', icon: '🌅', time: '8:00 AM - 9:30 AM' },
    { key: 'mid_morning', label: 'Mid-Morning Snack', icon: '☀️', time: '11:00 AM - 11:30 AM' },
    { key: 'lunch', label: 'Lunch', icon: '🍲', time: '1:00 PM - 2:00 PM' },
    { key: 'pre_workout', label: 'Pre-Workout Fuel', icon: '⚡', time: '4:30 PM - 5:00 PM' },
    { key: 'post_workout', label: 'Post-Workout Recovery', icon: '💪', time: '6:30 PM - 7:00 PM' },
    { key: 'dinner', label: 'Dinner', icon: '🌙', time: '8:30 PM - 9:30 PM' },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          style={{
            alignSelf: 'flex-start',
            padding: '6px 14px',
            borderRadius: '10px',
            background: 'var(--card)',
            border: '1px solid var(--border)',
            color: 'var(--text)',
            cursor: 'pointer',
            fontSize: '12.5px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          ← Back to Home
        </button>
      )}

      {/* Header Banner */}
      <div
        className="card"
        style={{
          borderRadius: '20px',
          padding: '20px',
          background: 'linear-gradient(135deg, #13241b 0%, #0d1812 100%)',
          border: '1px solid rgba(16, 185, 129, 0.3)',
          color: '#FFFFFF',
        }}
      >
        <span style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '1px', opacity: 0.7, fontWeight: 700 }}>
          Assigned Nutrition Chart
        </span>
        <h1 style={{ margin: '4px 0 2px', fontSize: '22px', fontWeight: 800 }}>
          {diet.title || 'Personalized Diet Plan'}
        </h1>
        <span style={{ fontSize: '12px', opacity: 0.85 }}>
          Curated by <b>{gym?.gym_name || 'Fitness Club'}</b> certified fitness trainers
        </span>

        {/* 3 Macro Target Rings/Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', marginTop: '16px' }}>
          <div style={{ background: 'rgba(255,255,255,0.06)', borderRadius: '12px', padding: '12px 8px', textAlign: 'center' }}>
            <span style={{ fontSize: '10.5px', textTransform: 'uppercase', opacity: 0.7 }}>Calories</span>
            <div style={{ fontSize: '18px', fontWeight: 800, marginTop: '2px', color: '#f59e0b' }}>
              {diet.calories_target || 2000} <span style={{ fontSize: '11px', fontWeight: 500 }}>kcal</span>
            </div>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.06)', borderRadius: '12px', padding: '12px 8px', textAlign: 'center' }}>
            <span style={{ fontSize: '10.5px', textTransform: 'uppercase', opacity: 0.7 }}>Protein</span>
            <div style={{ fontSize: '18px', fontWeight: 800, marginTop: '2px', color: '#10b981' }}>
              {diet.protein_target_g || 100} <span style={{ fontSize: '11px', fontWeight: 500 }}>grams</span>
            </div>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.06)', borderRadius: '12px', padding: '12px 8px', textAlign: 'center' }}>
            <span style={{ fontSize: '10.5px', textTransform: 'uppercase', opacity: 0.7 }}>Hydration</span>
            <div style={{ fontSize: '18px', fontWeight: 800, marginTop: '2px', color: '#3b82f6' }}>
              {diet.water_target_l || 3.5} <span style={{ fontSize: '11px', fontWeight: 500 }}>Litres</span>
            </div>
          </div>
        </div>
      </div>

      {/* Daily Water Tracker Card */}
      <div
        className="card"
        style={{
          borderRadius: '16px',
          padding: '16px 20px',
          background: 'linear-gradient(135deg, rgba(59, 130, 246, 0.1) 0%, rgba(37, 99, 235, 0.04) 100%)',
          border: '1px solid rgba(59, 130, 246, 0.25)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              background: '#3b82f6',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '22px',
            }}
          >
            💧
          </div>
          <div>
            <b style={{ fontSize: '14px', display: 'block' }}>Daily Water Hydration Tracker</b>
            <span style={{ fontSize: '12px', opacity: 0.8 }}>
              {glassesDrunk} of {targetGlasses} glasses ({((glassesDrunk * 250) / 1000).toFixed(1)} L / {diet.water_target_l || 3.5} L)
            </span>
            {/* Progress line */}
            <div style={{ width: '150px', height: '4px', background: 'rgba(255,255,255,0.1)', borderRadius: '999px', marginTop: '6px', overflow: 'hidden' }}>
              <div style={{ width: `${waterProgress}%`, height: '100%', background: '#3b82f6', transition: 'width 0.3s ease' }} />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            onClick={removeGlass}
            disabled={glassesDrunk <= 0}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              border: 'none',
              background: 'rgba(255,255,255,0.1)',
              color: 'inherit',
              cursor: 'pointer',
              fontWeight: 800,
            }}
          >
            -
          </button>
          <button
            type="button"
            onClick={addGlass}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: 'none',
              background: '#3b82f6',
              color: '#FFFFFF',
              cursor: 'pointer',
              fontWeight: 700,
              fontSize: '12px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            + Glass
          </button>
        </div>
      </div>

      {/* Meals Timeline */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <h2 style={{ fontSize: '15px', fontWeight: 800, margin: '4px 0' }}>
          Meal Schedule & Foods
        </h2>

        {mealSections.map(({ key, label, icon, time }) => {
          const mealContent = diet.meals?.[key]
          if (!mealContent && mealContent !== '') return null

          return (
            <div
              key={key}
              className="card"
              style={{
                borderRadius: '14px',
                padding: '14px 16px',
                border: '1px solid var(--border)',
                background: 'var(--card)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '18px' }}>{icon}</span>
                  <b style={{ fontSize: '14px' }}>{label}</b>
                </div>
                <span style={{ fontSize: '11px', opacity: 0.65, fontFamily: 'monospace' }}>
                  {time}
                </span>
              </div>
              <div style={{ fontSize: '13px', lineHeight: 1.5, opacity: 0.9, paddingLeft: '26px' }}>
                {mealContent || 'Trainer has not specified details for this meal yet.'}
              </div>
            </div>
          )
        })}
      </div>

      {/* Coach Guidelines */}
      {diet.trainer_notes && (
        <div
          className="card"
          style={{
            borderRadius: '14px',
            padding: '14px 16px',
            background: 'rgba(255, 98, 0, 0.08)',
            border: '1px solid rgba(255, 98, 0, 0.25)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
            <span style={{ fontSize: '16px' }}>📋</span>
            <b style={{ fontSize: '13px', color: '#ff6200' }}>Trainer Guidelines:</b>
          </div>
          <div style={{ fontSize: '12.5px', lineHeight: 1.5, opacity: 0.9 }}>
            {diet.trainer_notes}
          </div>
        </div>
      )}
    </div>
  )
}
