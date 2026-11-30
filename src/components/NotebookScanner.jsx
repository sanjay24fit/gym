import { useState, useRef, useEffect } from 'react'
import Modal from './Modal'
import { preprocessImage, cropImageRegion } from '../lib/imagePreprocessor'
import { parseNotebookText, computeSmartStatus, detectRecordConflicts, normalizePlan, planToMonths } from '../lib/ocrParser'
import { PLANS, planEndDate, today, formatMoney, formatDate, isSchemaDriftError, buildFallbackMemberValues } from '../lib/utils'
import { supabase } from '../lib/supabase'

export default function NotebookScanner({ existingMembers = [], onImportSuccess, onClose }) {
  // Steps: 'select' | 'preview' | 'ocr' | 'review' | 'imported'
  const [step, setStep] = useState('select')

  // Multi-page scans state
  const [pages, setPages] = useState([]) // Array of { id, rawSrc, adjustedSrc }
  const [currentPageIndex, setCurrentPageIndex] = useState(0)

  // Current Image source & adjustments
  const [rawImageSrc, setRawImageSrc] = useState(null)
  const [adjustedImageSrc, setAdjustedImageSrc] = useState(null)
  const [rotation, setRotation] = useState(0)
  const [grayscale, setGrayscale] = useState(true)
  const [contrast, setContrast] = useState(1.2)
  const [threshold, setThreshold] = useState(false)
  const [cropBox, setCropBox] = useState({ top: 0, bottom: 0, left: 0, right: 0 })

  // Live Camera state
  const [cameraActive, setCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const videoRef = useRef(null)
  const mediaStreamRef = useRef(null)

  // OCR state
  const [ocrStatus, setOcrStatus] = useState('')
  const [ocrProgress, setOcrProgress] = useState(0)
  const [rawOcrText, setRawOcrText] = useState('')
  const [ocrConfidence, setOcrConfidence] = useState(100)
  const [lowConfidenceWarning, setLowConfidenceWarning] = useState(false)
  const workerRef = useRef(null)

  // Records state
  const [records, setRecords] = useState([])
  const [importing, setImporting] = useState(false)
  const [importSummary, setImportSummary] = useState(null)
  const [generalError, setGeneralError] = useState('')

  const fileInputRef = useRef(null)
  const cameraInputRef = useRef(null)

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopCamera()
      if (workerRef.current) {
        workerRef.current.terminate().catch(() => {})
      }
      if (rawImageSrc && rawImageSrc.startsWith('blob:')) {
        URL.revokeObjectURL(rawImageSrc)
      }
      pages.forEach((p) => {
        if (p.rawSrc?.startsWith('blob:')) URL.revokeObjectURL(p.rawSrc)
      })
    }
  }, [rawImageSrc, pages])

  // Stop WebRTC live camera
  function stopCamera() {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop())
      mediaStreamRef.current = null
    }
    setCameraActive(false)
  }

  // Start live WebRTC camera
  async function startLiveCamera() {
    setCameraError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } },
        audio: false,
      })
      mediaStreamRef.current = stream
      setCameraActive(true)
      if (videoRef.current) {
        videoRef.current.srcObject = stream
      }
    } catch (err) {
      console.warn('Camera stream error:', err)
      setCameraError('Camera access was denied or is not supported. Please choose "Upload Register Photo".')
    }
  }

  // Capture snapshot from live camera
  function captureLivePhoto() {
    if (!videoRef.current) return
    const video = videoRef.current
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth || 1280
    canvas.height = video.videoHeight || 720
    const ctx = canvas.getContext('2d')
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92)
    stopCamera()
    loadSelectedImage(dataUrl)
  }

  // Load an image file from input
  function handleFileSelected(e) {
    const file = e.target.files && e.target.files[0]
    if (!file) return
    const url = URL.createObjectURL(file)
    loadSelectedImage(url)
  }

  function loadSelectedImage(src) {
    setRawImageSrc(src)
    setRotation(0)
    setCropBox({ top: 0, bottom: 0, left: 0, right: 0 })
    setGeneralError('')
    setStep('preview')
  }

  // Re-run image adjustments whenever rotation, grayscale, contrast or threshold changes
  useEffect(() => {
    if (!rawImageSrc || step !== 'preview') return

    let cancelled = false
    const cropPercent = {
      xPercent: cropBox.left,
      yPercent: cropBox.top,
      widthPercent: Math.max(10, 100 - cropBox.left - cropBox.right),
      heightPercent: Math.max(10, 100 - cropBox.top - cropBox.bottom),
    }

    preprocessImage(rawImageSrc, {
      rotation,
      grayscale,
      contrast,
      threshold,
      crop: cropPercent,
      maxDimension: 1920,
    })
      .then((processed) => {
        if (!cancelled) setAdjustedImageSrc(processed)
      })
      .catch((err) => {
        console.error('Preprocessing error:', err)
      })

    return () => {
      cancelled = true
    }
  }, [rawImageSrc, rotation, grayscale, contrast, threshold, cropBox, step])

  // Run On-Device Tesseract OCR (100% Local & Private in Browser Web Worker)
  async function runOCR() {
    setStep('ocr')
    setOcrProgress(0)
    setOcrStatus('Initializing local OCR engine…')
    setGeneralError('')
    setLowConfidenceWarning(false)

    const imageToScan = adjustedImageSrc || rawImageSrc

    try {
      const { createWorker } = await import('tesseract.js')
      // Initialize with English; if Hindi data is available it can be chained
      let worker
      try {
        worker = await createWorker('eng+hin', 1, {
          logger: (m) => {
            if (m.status === 'recognizing text') {
              setOcrStatus(`Recognizing text… (${Math.round((m.progress || 0) * 100)}%)`)
              setOcrProgress(Math.round((m.progress || 0) * 100))
            } else if (m.status) {
              setOcrStatus(`${m.status}…`)
            }
          },
        })
      } catch (_e) {
        // Fallback to English if combined languages fail offline
        worker = await createWorker('eng', 1, {
          logger: (m) => {
            if (m.status === 'recognizing text') {
              setOcrStatus(`Recognizing text… (${Math.round((m.progress || 0) * 100)}%)`)
              setOcrProgress(Math.round((m.progress || 0) * 100))
            } else if (m.status) {
              setOcrStatus(`${m.status}…`)
            }
          },
        })
      }

      workerRef.current = worker
      const { data } = await worker.recognize(imageToScan)
      const text = data?.text || ''
      const confidence = data?.confidence || 0
      setRawOcrText(text)
      setOcrConfidence(confidence)

      if (confidence > 0 && confidence < 52) {
        setLowConfidenceWarning(true)
      }

      await worker.terminate()
      workerRef.current = null

      if (!text.trim()) {
        setOcrStatus('No text recognized')
        setRecords([])
      } else {
        const parsed = parseNotebookText(text, { existingMembers, todayIso: today() })

        // Extract snippet crops for each record matching lines from Tesseract
        const linesData = data?.lines || []
        const recordsWithSnippets = await Promise.all(
          parsed.map(async (r, idx) => {
            // Find best matching line bounding box for visual crop
            let snippetDataUrl = null
            if (linesData.length > 0) {
              const matchedLine = linesData.find((l) => {
                if (!l.text) return false
                if (r.name && l.text.toLowerCase().includes(r.name.toLowerCase())) return true
                if (r.phone && l.text.includes(r.phone)) return true
                return false
              }) || linesData[Math.min(idx, linesData.length - 1)]

              if (matchedLine && matchedLine.bbox) {
                snippetDataUrl = await cropImageRegion(imageToScan, matchedLine.bbox, 14)
              }
            }

            return {
              ...r,
              tempId: `scanned_${Date.now()}_${idx}`,
              snippetDataUrl,
              selected: true,
            }
          })
        )

        // Store current page into multi-page history
        const newPage = {
          id: `page_${Date.now()}`,
          rawSrc: rawImageSrc,
          adjustedSrc: imageToScan,
        }
        setPages((prev) => [...prev, newPage])

        // Merge newly scanned records with any existing scanned records from previous pages
        setRecords((prev) => {
          const combined = [...prev, ...recordsWithSnippets]
          return combined
        })
      }
      setStep('review')
    } catch (err) {
      console.error('OCR Error:', err)
      setGeneralError('OCR processing encountered an issue: ' + (err.message || 'Unknown error'))
      setStep('preview')
    }
  }

  // Handle re-parsing if user edits raw OCR text
  function handleReparseRawText() {
    if (!rawOcrText.trim()) return
    const parsed = parseNotebookText(rawOcrText, { existingMembers, todayIso: today() })
    setRecords(
      parsed.map((r, idx) => ({
        ...r,
        tempId: `scanned_${Date.now()}_${idx}`,
        selected: true,
      }))
    )
  }

  // Record modification handlers with live recalculation
  function updateRecord(tempId, key, value) {
    setRecords((prev) =>
      prev.map((r) => {
        if (r.tempId !== tempId) return r
        const updated = { ...r, [key]: value }

        // Recalculate end_date if plan changes and start_date is set
        if (key === 'plan') {
          const months = planToMonths(value)
          updated.planDurationMonths = months
          if (updated.joiningDate) {
            updated.expiryDate = planEndDate(updated.joiningDate, months)
            updated.end_date = updated.expiryDate
          }
        }

        // Keep alias fields synchronized
        if (key === 'joiningDate') {
          updated.start_date = value
          if (updated.planDurationMonths && !r.detectedFields?.end_date) {
            updated.expiryDate = planEndDate(value, updated.planDurationMonths)
            updated.end_date = updated.expiryDate
          }
        }
        if (key === 'expiryDate') {
          updated.end_date = value
        }
        if (key === 'totalFee') {
          updated.total_fee = value
          const due = Math.max(0, (Number(value) || 0) - (Number(updated.amountPaid) || 0))
          updated.dueAmount = due
          updated.paymentStatus = due > 0 ? 'due' : 'paid'
        }
        if (key === 'amountPaid') {
          updated.paid_amount = value
          const due = Math.max(0, (Number(updated.totalFee) || 0) - (Number(value) || 0))
          updated.dueAmount = due
          updated.paymentStatus = due > 0 ? 'due' : 'paid'
        }

        // Recalculate smart status and remaining days
        if (updated.joiningDate && updated.expiryDate) {
          const smart = computeSmartStatus({
            joiningDate: updated.joiningDate,
            expiryDate: updated.expiryDate,
            todayIso: today(),
          })
          updated.status = smart.status
          updated.remainingDays = smart.remainingDays
          updated.elapsedDays = smart.elapsedDays
          updated.daysSinceExpiry = smart.daysSinceExpiry
          updated.remainingText = smart.remainingText
        }

        // Re-evaluate conflict flags
        updated.flags = detectRecordConflicts(updated, existingMembers)
        return updated
      })
    )
  }

  function toggleSelectRecord(tempId) {
    setRecords((prev) => prev.map((r) => (r.tempId === tempId ? { ...r, selected: !r.selected } : r)))
  }

  function removeRecord(tempId) {
    setRecords((prev) => prev.filter((r) => r.tempId !== tempId))
  }

  function addEmptyRecord() {
    const start = today()
    const exp = planEndDate(start, 1)
    const smart = computeSmartStatus({ joiningDate: start, expiryDate: exp, todayIso: start })
    setRecords((prev) => [
      ...prev,
      {
        tempId: `manual_${Date.now()}`,
        name: '',
        phone: '',
        plan: '1 Month',
        planDurationMonths: 1,
        joiningDate: start,
        expiryDate: exp,
        start_date: start,
        end_date: exp,
        totalFee: '',
        total_fee: '',
        amountPaid: '',
        paid_amount: '',
        dueAmount: 0,
        paymentStatus: 'paid',
        status: smart.status,
        remainingDays: smart.remainingDays,
        elapsedDays: smart.elapsedDays,
        remainingText: smart.remainingText,
        selected: true,
        flags: [],
        assumedFields: {},
      },
    ])
  }

  // Bulk confirm clean records (records without critical errors)
  function handleSelectAllClean() {
    setRecords((prev) =>
      prev.map((r) => {
        const hasCriticalError = r.flags.some((f) => f.severity === 'error') || !r.name.trim()
        return { ...r, selected: !hasCriticalError }
      })
    )
  }

  // Record validation before database insert
  function validateRecordForSave(r) {
    const errors = []
    if (!r.name || !r.name.trim()) {
      errors.push('Name is required')
    }
    if (r.phone && !/^\d{10}$/.test(r.phone.replace(/[\s-]/g, ''))) {
      errors.push('Mobile must be 10 digits')
    }
    const jDate = r.joiningDate || r.start_date
    const eDate = r.expiryDate || r.end_date
    if (jDate && eDate && eDate < jDate) {
      errors.push('Expiry date cannot be earlier than joining date')
    }
    if ((Number(r.amountPaid) || 0) > (Number(r.totalFee) || 0) && Number(r.totalFee) > 0) {
      errors.push('Paid amount cannot exceed total fee')
    }
    return errors
  }

  // Save confirmed records to Supabase
  async function handleImportConfirmed() {
    const selectedRecords = records.filter((r) => r.selected)
    if (selectedRecords.length === 0) {
      setGeneralError('Please select at least one record to import.')
      return
    }

    // Check validation on selected rows
    for (const r of selectedRecords) {
      const errs = validateRecordForSave(r)
      if (errs.length > 0) {
        setGeneralError(`Please resolve errors for ${r.name || 'unnamed record'}: ${errs.join(', ')}`)
        return
      }
    }

    setImporting(true)
    setGeneralError('')

    let successCount = 0
    const failedRecords = []

    for (const r of selectedRecords) {
      const payload = {
        name: r.name.trim(),
        phone: r.phone ? r.phone.replace(/[\s-]/g, '') : '',
        plan: r.plan || '1 Month',
        facility: r.facility || 'Gym & Fitness',
        personal_trainer: Boolean(r.personal_trainer),
        trainer_name: r.trainer_name || '',
        start_date: r.joiningDate || r.start_date || today(),
        end_date: r.expiryDate || r.end_date || planEndDate(today(), 1),
        total_fee: Number(r.totalFee !== undefined && r.totalFee !== '' ? r.totalFee : r.total_fee) || 0,
        paid_amount: Number(r.amountPaid !== undefined && r.amountPaid !== '' ? r.amountPaid : r.paid_amount) || 0,
        notes: r.notes ? r.notes.trim() : 'Scanned from notebook register',
      }

      let { error } = await supabase.from('members').insert(payload)
      if (error && isSchemaDriftError(error)) {
        const fallbackRes = await supabase.from('members').insert(buildFallbackMemberValues(payload))
        error = fallbackRes.error
      }

      if (error) {
        failedRecords.push({ ...r, error: error.message })
      } else {
        successCount++
      }
    }

    setImporting(false)
    const skippedCount = records.length - selectedRecords.length
    setImportSummary({
      successCount,
      skippedCount,
      failedCount: failedRecords.length,
      failedRecords,
    })

    if (failedRecords.length === 0) {
      setStep('imported')
    } else {
      setRecords(failedRecords)
      setStep('review')
      setGeneralError(`${successCount} member(s) imported. ${failedRecords.length} record(s) failed. Please check errors below.`)
    }
  }

  return (
    <Modal title="Scan Notebook Register" onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {generalError && <div className="alert error">{generalError}</div>}

        {/* STEP 1: SELECT IMAGE / CAMERA */}
        {step === 'select' && (
          <div>
            <p className="muted" style={{ marginTop: 0 }}>
              Scan an existing paper diary or notebook register to import members directly onto your gym dashboard with auto-corrected remaining time.
            </p>

            {/* Hidden file inputs */}
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              style={{ display: 'none' }}
              onChange={handleFileSelected}
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleFileSelected}
            />

            {/* Live Camera Viewfinder if active */}
            {cameraActive ? (
              <div style={{ textAlign: 'center', marginBottom: '16px' }}>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  style={{ width: '100%', maxHeight: '360px', borderRadius: '10px', background: '#000', objectFit: 'cover' }}
                />
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '12px' }}>
                  <button className="btn primary" onClick={captureLivePhoto}>
                    Take Snapshot
                  </button>
                  <button className="btn" onClick={stopCamera}>
                    Cancel Camera
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', margin: '20px 0' }}>
                <button
                  type="button"
                  className="btn primary"
                  style={{ padding: '24px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}
                  onClick={() => {
                    if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
                      cameraInputRef.current?.click()
                    } else {
                      startLiveCamera()
                    }
                  }}
                >
                  <b>Take Photo with Camera</b>
                  <span className="small muted" style={{ color: '#e0e7ff' }}>Open mobile camera</span>
                </button>

                <button
                  type="button"
                  className="btn"
                  style={{ padding: '24px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <b>Upload Register Photo</b>
                  <span className="small muted">From gallery or files</span>
                </button>
              </div>
            )}

            {cameraError && (
              <div className="alert error" style={{ marginBottom: '12px' }}>
                {cameraError}
              </div>
            )}

            <div className="alert info small" style={{ lineHeight: 1.5, display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: '2px' }}>
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <span><b>100% Local & Private:</b> OCR runs entirely on your device browser (Tesseract Web Worker). No photos or member details are ever sent to any third-party AI or external servers.</span>
            </div>

            <div className="modal-actions" style={{ marginTop: '16px' }}>
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: PREVIEW & ADJUST IMAGE */}
        {step === 'preview' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span className="small muted">Prepare photo for best handwriting clarity</span>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  className="btn sm"
                  title="Rotate Left"
                  onClick={() => setRotation((r) => (r - 90 + 360) % 360)}
                >
                  ↺ Rotate
                </button>
                <button
                  type="button"
                  className="btn sm"
                  title="Rotate Right"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                >
                  ↻ Rotate
                </button>
              </div>
            </div>

            {/* Image Preview Box */}
            <div
              style={{
                position: 'relative',
                background: '#111827',
                borderRadius: '8px',
                overflow: 'hidden',
                textAlign: 'center',
                minHeight: '260px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <img
                src={adjustedImageSrc || rawImageSrc}
                alt="Notebook Preview"
                style={{
                  maxWidth: '100%',
                  maxHeight: '340px',
                  objectFit: 'contain',
                  display: 'block',
                  margin: '0 auto',
                }}
              />
            </div>

            {/* Adjustments: Grayscale, Contrast & Thresholding */}
            <div style={{ display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap', marginTop: '12px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', margin: 0 }}>
                <input
                  type="checkbox"
                  checked={grayscale}
                  onChange={(e) => setGrayscale(e.target.checked)}
                  style={{ width: 'auto', margin: 0 }}
                />
                <span>Grayscale (Enhance text)</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', margin: 0 }}>
                <input
                  type="checkbox"
                  checked={contrast > 1.0}
                  onChange={(e) => setContrast(e.target.checked ? 1.3 : 1.0)}
                  style={{ width: 'auto', margin: 0 }}
                />
                <span>Boost Contrast (Sharpen ink)</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', margin: 0 }}>
                <input
                  type="checkbox"
                  checked={threshold}
                  onChange={(e) => setThreshold(e.target.checked)}
                  style={{ width: 'auto', margin: 0 }}
                />
                <span>Binarize / Ink Threshold</span>
              </label>
            </div>

            {/* Crop adjustment sliders */}
            <details style={{ marginTop: '10px' }}>
              <summary className="link" style={{ fontSize: '13px', cursor: 'pointer' }}>
                Trim / Crop borders (optional)
              </summary>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '8px' }}>
                <label className="small">
                  Crop Top: {cropBox.top}%
                  <input
                    type="range"
                    min="0"
                    max="40"
                    value={cropBox.top}
                    onChange={(e) => setCropBox((c) => ({ ...c, top: Number(e.target.value) }))}
                  />
                </label>
                <label className="small">
                  Crop Bottom: {cropBox.bottom}%
                  <input
                    type="range"
                    min="0"
                    max="40"
                    value={cropBox.bottom}
                    onChange={(e) => setCropBox((c) => ({ ...c, bottom: Number(e.target.value) }))}
                  />
                </label>
              </div>
            </details>

            <div className="modal-actions" style={{ marginTop: '16px' }}>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setRawImageSrc(null)
                  setAdjustedImageSrc(null)
                  setStep('select')
                }}
              >
                Retake Photo
              </button>
              <button type="button" className="btn primary" onClick={runOCR}>
                Extract Members
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: OCR RUNNING */}
        {step === 'ocr' && (
          <div style={{ textAlign: 'center', padding: '32px 16px' }}>
            <h3 style={{ marginBottom: '8px' }}>Scanning Notebook Register…</h3>
            <p className="muted small" style={{ marginBottom: '16px' }}>{ocrStatus}</p>

            <div style={{ background: 'var(--card-subtle)', border: '1px solid var(--border)', height: '10px', borderRadius: 'var(--radius-full)', overflow: 'hidden', maxWidth: '320px', margin: '0 auto 20px' }}>
              <div
                style={{
                  background: 'var(--primary)',
                  height: '100%',
                  width: `${ocrProgress}%`,
                  transition: 'width 0.2s ease',
                }}
              />
            </div>

            <button
              type="button"
              className="btn sm"
              onClick={() => {
                if (workerRef.current) {
                  workerRef.current.terminate().catch(() => {})
                  workerRef.current = null
                }
                setStep('preview')
              }}
            >
              Cancel OCR
            </button>
          </div>
        )}

        {/* STEP 4: REVIEW DETECTED RECORDS */}
        {step === 'review' && (
          <div>
            {lowConfidenceWarning && (
              <div className="alert warning small" style={{ marginBottom: '12px', display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: '2px' }}>
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
                <span>
                  <b>Blurry / Tilted Photo:</b> Low overall OCR recognition confidence ({Math.round(ocrConfidence)}%). Please verify fields against handwriting snippets below or adjust contrast.
                </span>
              </div>
            )}

            {records.length === 0 ? (
              <div className="card empty" style={{ margin: '12px 0' }}>
                <p><b>No members detected in this image.</b></p>
                <p className="small muted">
                  Try taking a clearer, well-lit photo of your diary register or enter member details manually.
                </p>
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '14px' }}>
                  <button className="btn" onClick={() => setStep('preview')}>
                    Retake / Adjust Photo
                  </button>
                  <button className="btn primary" onClick={addEmptyRecord}>
                    + Add Member Record Manually
                  </button>
                </div>
              </div>
            ) : (
              <div>
                {/* Review Header Toolbar */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <span className="small">
                      Detected <b>{records.length}</b> candidate record(s)
                      {pages.length > 1 && ` across ${pages.length} page(s)`}
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <button type="button" className="btn sm" onClick={handleSelectAllClean} title="Select all records without errors">
                      Select Clean Rows
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => {
                        setRawImageSrc(null)
                        setAdjustedImageSrc(null)
                        setStep('select')
                      }}
                    >
                      + Add Another Page
                    </button>
                    <button type="button" className="btn sm primary" onClick={addEmptyRecord}>
                      + Add Row
                    </button>
                  </div>
                </div>

                {/* Collapsible raw OCR text for manual inspection / edits */}
                <details style={{ marginBottom: '14px' }}>
                  <summary className="link" style={{ fontSize: '13px', cursor: 'pointer' }}>
                    View / Edit Raw OCR Text
                  </summary>
                  <div style={{ marginTop: '8px' }}>
                    <textarea
                      rows={4}
                      value={rawOcrText}
                      onChange={(e) => setRawOcrText(e.target.value)}
                      placeholder="Recognized OCR raw text…"
                      style={{ fontSize: '12px', fontFamily: 'monospace' }}
                    />
                    <button
                      type="button"
                      className="btn sm"
                      style={{ marginTop: '6px' }}
                      onClick={handleReparseRawText}
                    >
                      Re-parse Text
                    </button>
                  </div>
                </details>

                {/* Records Review List */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', maxHeight: '55vh', overflowY: 'auto', paddingRight: '4px' }}>
                  {records.map((r, index) => {
                    const validationErrors = validateRecordForSave(r)
                    const hasErrors = r.flags.some((f) => f.severity === 'error') || validationErrors.length > 0
                    const hasWarnings = r.flags.some((f) => f.severity === 'warning')
                    const due = r.dueAmount !== undefined ? r.dueAmount : Math.max(0, (Number(r.totalFee) || 0) - (Number(r.amountPaid) || 0))

                    return (
                      <div
                        key={r.tempId}
                        className="card"
                        style={{
                          border: hasErrors ? '1px solid #ef4444' : hasWarnings ? '1px solid #f59e0b' : '1px solid var(--border)',
                          background: r.selected ? 'var(--card)' : 'var(--card-subtle)',
                          opacity: r.selected ? 1 : 0.65,
                          padding: '14px',
                        }}
                      >
                        {/* Header: Checkbox + Row label + Status badge + Remove */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0, fontWeight: 600, cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={r.selected}
                              onChange={() => toggleSelectRecord(r.tempId)}
                              style={{ width: 'auto', margin: 0 }}
                            />
                            <span>Member #{index + 1} {r.name ? `– ${r.name}` : '(Unnamed)'}</span>
                          </label>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {/* Smart Status Badge */}
                            {r.status === 'expired' && (
                              <span className="badge red">Expired ({r.daysSinceExpiry}d ago)</span>
                            )}
                            {r.status === 'upcoming' && (
                              <span className="badge blue">Upcoming</span>
                            )}
                            {r.status === 'expiring' && (
                              <span className="badge amber">Expiring Soon ({r.remainingDays}d)</span>
                            )}
                            {r.status === 'active' && (
                              <span className="badge green">Active ({r.remainingDays}d left)</span>
                            )}

                            <button
                              type="button"
                              className="link"
                              style={{ color: 'var(--danger)', fontSize: '12px' }}
                              onClick={() => removeRecord(r.tempId)}
                            >
                              Remove
                            </button>
                          </div>
                        </div>

                        {/* Handwriting Snippet Preview */}
                        {r.snippetDataUrl && (
                          <div style={{ marginBottom: '10px', background: 'rgba(0,0,0,0.25)', padding: '4px 8px', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span className="small muted" style={{ fontSize: '11px', whiteSpace: 'nowrap' }}>Snippet:</span>
                            <img
                              src={r.snippetDataUrl}
                              alt="Register Handwriting snippet"
                              style={{ maxHeight: '36px', maxWidth: '100%', objectFit: 'contain', borderRadius: '4px' }}
                            />
                          </div>
                        )}

                        {/* Flags and Conflict Highlights */}
                        {r.flags.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '10px' }}>
                            {r.flags.map((f, fIdx) => (
                              <div
                                key={fIdx}
                                className={`alert ${f.severity === 'error' ? 'error' : f.severity === 'warning' ? 'warning' : 'info'} small`}
                                style={{ padding: '6px 10px', margin: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                              >
                                <span><b>{f.severity.toUpperCase()}:</b> {f.message}</span>
                                {f.suggestedFix && <span className="small muted" style={{ fontStyle: 'italic' }}>({f.suggestedFix})</span>}
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Row 1: Name and Mobile */}
                        <div className="row">
                          <label>
                            Name *
                            <input
                              required
                              value={r.name}
                              placeholder="e.g. Rahul Sharma"
                              onChange={(e) => updateRecord(r.tempId, 'name', e.target.value)}
                            />
                          </label>

                          <label>
                            Mobile number
                            <input
                              type="tel"
                              value={r.phone}
                              placeholder="10-digit mobile"
                              onChange={(e) => updateRecord(r.tempId, 'phone', e.target.value)}
                            />
                          </label>
                        </div>

                        {/* Row 2: Plan and Joining Date */}
                        <div className="row" style={{ marginTop: '8px' }}>
                          <label>
                            Plan Duration
                            <select
                              value={r.plan}
                              onChange={(e) => updateRecord(r.tempId, 'plan', e.target.value)}
                            >
                              {PLANS.map((p) => (
                                <option key={p.label} value={p.label}>
                                  {p.label}
                                </option>
                              ))}
                              <option value="Custom">Custom</option>
                            </select>
                          </label>

                          <label>
                            <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span>Joining date</span>
                              {r.assumedFields?.joiningYear && (
                                <span className="badge blue" style={{ fontSize: '10px', padding: '1px 5px' }}>Assumed Year</span>
                              )}
                            </span>
                            <input
                              type="date"
                              required
                              value={r.joiningDate || r.start_date}
                              onChange={(e) => updateRecord(r.tempId, 'joiningDate', e.target.value)}
                            />
                          </label>
                        </div>

                        {/* Row 3: Expiry Date and Total Fee */}
                        <div className="row" style={{ marginTop: '8px' }}>
                          <label>
                            <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span>Expiry date</span>
                              {r.assumedFields?.expiryYear && (
                                <span className="badge blue" style={{ fontSize: '10px', padding: '1px 5px' }}>Assumed Year</span>
                              )}
                            </span>
                            <input
                              type="date"
                              required
                              value={r.expiryDate || r.end_date}
                              onChange={(e) => updateRecord(r.tempId, 'expiryDate', e.target.value)}
                            />
                          </label>

                          <label>
                            Total Fee (₹)
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={r.totalFee !== undefined ? r.totalFee : r.total_fee}
                              placeholder="0"
                              onChange={(e) => updateRecord(r.tempId, 'totalFee', e.target.value)}
                            />
                          </label>
                        </div>

                        {/* Row 4: Paid Amount and Due Status */}
                        <div className="row" style={{ marginTop: '8px' }}>
                          <label>
                            Paid Amount (₹)
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={r.amountPaid !== undefined ? r.amountPaid : r.paid_amount}
                              placeholder="0"
                              onChange={(e) => updateRecord(r.tempId, 'amountPaid', e.target.value)}
                            />
                          </label>

                          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                            <span className="small muted">Payment status:</span>
                            <div style={{ marginTop: '4px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                              {due > 0 ? (
                                <span className="badge red">{formatMoney(due)} due</span>
                              ) : (
                                <span className="badge green">Paid in full</span>
                              )}
                              <span className="small muted" style={{ fontSize: '11px' }}>
                                {r.remainingText}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Validation errors for this record */}
                        {validationErrors.length > 0 && r.selected && (
                          <div className="alert error small" style={{ marginTop: '8px' }}>
                            {validationErrors.join(' · ')}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>

                {/* Review Modal Actions */}
                <div className="modal-actions" style={{ marginTop: '16px' }}>
                  <button type="button" className="btn" onClick={() => setStep('preview')} disabled={importing}>
                    Back to Photo
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={importing || records.filter((r) => r.selected).length === 0}
                    onClick={handleImportConfirmed}
                  >
                    {importing
                      ? 'Importing…'
                      : `Confirm & Import (${records.filter((r) => r.selected).length})`}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 5: IMPORTED SUMMARY */}
        {step === 'imported' && importSummary && (
          <div style={{ textAlign: 'center', padding: '24px 16px' }}>
            <h3>Register Import Complete!</h3>
            <div style={{ margin: '16px auto', maxWidth: '360px', textAlign: 'left', background: 'var(--card-subtle)', padding: '14px', borderRadius: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span>Imported successfully:</span>
                <b><span className="badge green">{importSummary.successCount} member(s)</span></b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span>Skipped / Unselected:</span>
                <b><span className="badge">{importSummary.skippedCount}</span></b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Failed / Errors:</span>
                <b><span className="badge">{importSummary.failedCount}</span></b>
              </div>
            </div>

            <p className="small muted" style={{ marginBottom: '20px' }}>
              Member records have been saved with true start dates and corrected remaining days. Dashboard counters and renewal reminders are immediately updated.
            </p>

            <button
              type="button"
              className="btn primary"
              onClick={async () => {
                if (onImportSuccess) await onImportSuccess()
                onClose()
              }}
            >
              Done & View Members
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
