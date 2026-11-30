import { PLANS, planEndDate, today, parseISO, toISO } from './utils.js'

// Convert Devanagari numerals to ASCII digits (0-9)
export function normalizeDevanagariDigits(text) {
  if (!text) return ''
  const devanagariMap = {
    '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
    '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
  }
  return text.replace(/[०-९]/g, (char) => devanagariMap[char] || char)
}

// Clean text line while preserving word boundaries
export function cleanLine(line) {
  if (!line) return ''
  return normalizeDevanagariDigits(line).replace(/\s+/g, ' ').trim()
}

// Month names dictionary covering English, abbreviations, and Hindi transliterations
export const MONTHS_MAP = {
  jan: 1, january: 1, janv: 1, जनवरी: 1, जन: 1,
  feb: 2, february: 2, febv: 2, फरवरी: 2, फ़रवरी: 2, फर: 2,
  mar: 3, march: 3, मार्च: 3, मार: 3,
  apr: 4, april: 4, अप्रैल: 4, अप्रै: 4,
  may: 5, मई: 5,
  jun: 6, june: 6, जून: 6,
  jul: 7, july: 7, जुलाई: 7, जुल: 7,
  aug: 8, august: 8, अगस्त: 8, अग: 8,
  sep: 9, sept: 9, september: 9, सितंबर: 9, सितम्बर: 9, सित: 9,
  oct: 10, october: 10, अक्टूबर: 10, अक्तूबर: 10, अक्टू: 10,
  nov: 11, november: 11, नवंबर: 11, नवम्बर: 11, नव: 11,
  dec: 12, december: 12, दिसंबर: 12, दिसम्बर: 12, दिस: 12,
}

// Detect header row keywords in English and Hindi
export function isHeaderRow(line) {
  if (!line) return false
  const lower = cleanLine(line).toLowerCase()

  // Conversational markers indicate free text or notes, never a table column header
  if (/\b(joined|rahega|hai|hoga|diya|de\s*diya|ko|ki|se)\b/i.test(lower)) {
    return false
  }

  // Any line containing amounts (3+ digits, like 500, 1000, 3000) or phone numbers is data, not header
  if (/\b\d{3,}\b/.test(lower)) {
    return false
  }

  const headerKeywords = [
    'name', 'naam', 'सदस्य', 'नाम', 'mobile', 'phone', 'contact', 'मोबाईल', 'फ़ोन',
    'fee', 'fees', 'paid', 'amount', 'रुपये', 'फीस', 'due', 'baaki', 'baki', 'बाकी',
    'plan', 'duration', 'period', 'doj', 'दिनांक',
    'expiry', 'expire', 'sr', 's.no', 'sr.no', 'क्रमांक'
  ]
  let count = 0
  for (const kw of headerKeywords) {
    if (new RegExp(`(?:^|\\b|[|,])${kw}(?:\\b|$|[|,])`, 'i').test(lower)) {
      count++
    }
  }
  return count >= 2
}

// Check for month ranges like "Nov-Dec-Jan" or "Nov to Jan" or "अक्टूबर-नवंबर-दिसंबर"
export function parseMonthRange(raw) {
  if (!raw) return null
  const cleaned = cleanLine(raw).toLowerCase()
  const parts = cleaned.split(/[\s\-–—/]+(?:to\s+)?/).map((p) => p.trim()).filter(Boolean)
  const matchedMonths = []

  for (const part of parts) {
    const key = part.slice(0, 3)
    if (MONTHS_MAP[part] || MONTHS_MAP[key]) {
      matchedMonths.push(MONTHS_MAP[part] || MONTHS_MAP[key])
    }
  }

  if (matchedMonths.length >= 2) {
    const startM = matchedMonths[0]
    const endM = matchedMonths[matchedMonths.length - 1]
    let span = endM >= startM ? (endM - startM + 1) : (12 - startM + 1 + endM)
    const count = Math.max(span, matchedMonths.length)
    return {
      startMonth: startM,
      endMonth: endM,
      countMonths: count,
    }
  }

  return null
}

// Infer plausible year relative to today (default: Indian context)
export function inferPlausibleYear(day, month, refIso = today()) {
  const refDate = parseISO(refIso)
  const currentYear = refDate.getFullYear()
  const currentMonth = refDate.getMonth() + 1

  if (month > currentMonth + 2) {
    return currentYear - 1
  }
  return currentYear
}

// Detailed date parsing with metadata (assumedYear, etc.)
export function parseDateDetailed(raw, refIso = today()) {
  if (!raw) return null
  const cleaned = cleanLine(raw)
    .replace(/[.]/g, '-')
    .replace(/[/]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()

  // 1. Matches ISO YYYY-MM-DD
  const isoMatch = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (isoMatch) {
    const [, y, m, d] = isoMatch
    const mon = m.padStart(2, '0')
    const day = d.padStart(2, '0')
    return { iso: `${y}-${mon}-${day}`, assumedYear: false, assumed: false }
  }

  // 2. Matches Indian standard DD-MM-YYYY
  const dmyMatch = cleaned.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/)
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch
    const mon = m.padStart(2, '0')
    const day = d.padStart(2, '0')
    return { iso: `${y}-${mon}-${day}`, assumedYear: false, assumed: false }
  }

  // 3. Matches 2-digit year DD-MM-YY (e.g. "30-11-26")
  const dmy2Match = cleaned.match(/^(\d{1,2})-(\d{1,2})-(\d{2})$/)
  if (dmy2Match) {
    const [, d, m, yy] = dmy2Match
    const y = 2000 + Number(yy)
    const mon = m.padStart(2, '0')
    const day = d.padStart(2, '0')
    return { iso: `${y}-${mon}-${day}`, assumedYear: false, assumed: false }
  }

  // 4. Matches "30 Nov 2026", "14 October 2026", "30 नवम्बर 2026"
  const textDateWithYear = cleaned.match(/^(\d{1,2})\s+([A-Za-z\u0900-\u097F]+)\s+(\d{2,4})$/)
  if (textDateWithYear) {
    const [, d, monStr, yStr] = textDateWithYear
    const mNum = MONTHS_MAP[monStr.toLowerCase()] || MONTHS_MAP[monStr.slice(0, 3).toLowerCase()]
    if (mNum) {
      let y = Number(yStr)
      if (y < 100) y += 2000
      const mon = String(mNum).padStart(2, '0')
      const day = d.padStart(2, '0')
      return { iso: `${y}-${mon}-${day}`, assumedYear: false, assumed: false }
    }
  }

  // 5. Matches Date with missing year: "30 Nov", "30 November", "15-11", "30/11", "15 अक्टूबर"
  const textDateNoYear = cleaned.match(/^(\d{1,2})\s+([A-Za-z\u0900-\u097F]+)$/)
  if (textDateNoYear) {
    const [, d, monStr] = textDateNoYear
    const mNum = MONTHS_MAP[monStr.toLowerCase()] || MONTHS_MAP[monStr.slice(0, 3).toLowerCase()]
    if (mNum) {
      const dayNum = Number(d)
      const inferredYear = inferPlausibleYear(dayNum, mNum, refIso)
      const mon = String(mNum).padStart(2, '0')
      const day = d.padStart(2, '0')
      return { iso: `${inferredYear}-${mon}-${day}`, assumedYear: true, assumed: true }
    }
  }

  // Missing year numeric: "30-11" or "05-08" (Indian DD-MM default)
  const dmyNoYear = cleaned.match(/^(\d{1,2})-(\d{1,2})$/)
  if (dmyNoYear) {
    const [, d, m] = dmyNoYear
    const dayNum = Number(d)
    const mNum = Number(m)
    if (mNum >= 1 && mNum <= 12 && dayNum >= 1 && dayNum <= 31) {
      const inferredYear = inferPlausibleYear(dayNum, mNum, refIso)
      const mon = String(mNum).padStart(2, '0')
      const day = d.padStart(2, '0')
      return { iso: `${inferredYear}-${mon}-${day}`, assumedYear: true, assumed: true }
    }
  }

  return null
}

// Convert various date formats into YYYY-MM-DD ISO string
export function parseAnyDate(raw, refIso = today()) {
  const res = parseDateDetailed(raw, refIso)
  return res ? res.iso : null
}

// Map duration text or numbers into canonical PLANS
export function normalizePlan(planText) {
  if (!planText) return '1 Month'
  const lower = cleanLine(planText).toLowerCase()

  if (/12\s*(?:month|mahine|महीने)|1\s*(?:year|yr|साल)|annual/i.test(lower)) {
    return '12 Months'
  }
  if (/6\s*(?:month|mahine|महीने)|half\s*year|6m/i.test(lower)) {
    return '6 Months'
  }
  if (/3\s*(?:month|mahine|महीने)|quarter|3m/i.test(lower)) {
    return '3 Months'
  }
  if (/1\s*(?:month|mahine|महीना|mahina)|monthly|1m/i.test(lower)) {
    return '1 Month'
  }

  const match = PLANS.find((p) => p.label.toLowerCase() === lower)
  return match ? match.label : 'Custom'
}

// Convert plan label to month count
export function planToMonths(planLabel) {
  if (!planLabel) return 1
  if (planLabel === '12 Months') return 12
  if (planLabel === '6 Months') return 6
  if (planLabel === '3 Months') return 3
  if (planLabel === '1 Month') return 1
  const m = String(planLabel).match(/(\d+)\s*(?:month|m|mahine)/i)
  return m ? Number(m[1]) : 1
}

// Extract mobile number (standard 10-digit Indian mobile or with country code)
export function extractPhone(text) {
  if (!text) return ''
  const cleaned = cleanLine(text)
  const phoneMatch = cleaned.match(/(?:\+91[\s-]?)?(?:0)?([6-9]\d{4}[\s-]?\d{5})\b/)
  if (phoneMatch) {
    return phoneMatch[1].replace(/[\s-]/g, '')
  }
  const genericMatch = cleaned.match(/\b\d{10}\b/)
  return genericMatch ? genericMatch[0] : ''
}

// Extract payment amounts (total fee, paid, due) with Hindi/English keywords
export function extractAmounts(text) {
  const cleaned = cleanLine(text)
  let totalFee = ''
  let paidAmount = ''
  let dueAmount = ''

  // 1. Paid / Jama: "3000 jama", "paid 3000", "fees jama 2000", "जमा 3000"
  const paidMatch = cleaned.match(/(?:paid|jama|जमा|received|advance)\s*(?:amount|fees?|₹|rs\.?)?\s*[:=-]?\s*(?:₹|rs\.?)?\s*(\d+(?:\.\d+)?)/i)
    || cleaned.match(/(\d+(?:\.\d+)?)\s*(?:₹|rs\.?)?\s*(?:jama|paid|जमा)/i)
  if (paidMatch) {
    paidAmount = Number(paidMatch[1])
  }

  // 2. Due / Baki: "500 baki", "due 500", "baaki 500", "बाकी 500"
  const dueMatch = cleaned.match(/(?:due|baki|baaki|बाकी|pending|bal|balance)\s*(?:amount|₹|rs\.?)?\s*[:=-]?\s*(?:₹|rs\.?)?\s*(\d+(?:\.\d+)?)/i)
    || cleaned.match(/(\d+(?:\.\d+)?)\s*(?:₹|rs\.?)?\s*(?:baki|baaki|due|बाकी)/i)
  if (dueMatch) {
    dueAmount = Number(dueMatch[1])
  }

  // 3. Total Fee: "fees 3000", "total fee 3000", "total 3000"
  const totalMatch = cleaned.match(/(?:total\s*fee|total\s*amount|fees?|charges?|रुपये|फीस)\s*[:=-]?\s*(?:₹|rs\.?)?\s*(\d+(?:\.\d+)?)/i)
  if (totalMatch) {
    totalFee = Number(totalMatch[1])
  }

  // Reconcile amounts if partial
  if (totalFee === '' && paidAmount !== '' && dueAmount !== '') {
    totalFee = paidAmount + dueAmount
  } else if (totalFee !== '' && paidAmount === '' && dueAmount !== '') {
    paidAmount = Math.max(0, totalFee - dueAmount)
  } else if (totalFee !== '' && paidAmount !== '' && dueAmount === '') {
    dueAmount = Math.max(0, totalFee - paidAmount)
  } else if (totalFee === '' && paidAmount !== '' && dueAmount === '') {
    totalFee = paidAmount
    dueAmount = 0
  }

  return { totalFee, paidAmount, dueAmount }
}

// Smart status & remaining/elapsed calculation relative to TODAY
export function computeSmartStatus({ joiningDate, expiryDate, todayIso = today() }) {
  if (!expiryDate || !joiningDate) {
    return {
      status: 'active',
      remainingDays: 0,
      elapsedDays: 0,
      daysSinceExpiry: 0,
      remainingText: 'Unknown',
    }
  }

  const joinD = parseISO(joiningDate)
  const expD = parseISO(expiryDate)
  const currD = parseISO(todayIso)

  const msPerDay = 86400000
  const elapsedDays = Math.round((currD - joinD) / msPerDay)
  const remainingDays = Math.round((expD - currD) / msPerDay)

  let status = 'active'
  let daysSinceExpiry = 0

  if (joinD > currD) {
    status = 'upcoming'
  } else if (remainingDays < 0) {
    status = 'expired'
    daysSinceExpiry = -remainingDays
  } else if (remainingDays <= 2) {
    status = 'expiring'
  } else {
    status = 'active'
  }

  let remainingText = ''
  if (status === 'upcoming') {
    remainingText = `Starts in ${Math.abs(elapsedDays)} day${Math.abs(elapsedDays) === 1 ? '' : 's'}`
  } else if (status === 'expired') {
    remainingText = `Expired ${daysSinceExpiry} day${daysSinceExpiry === 1 ? '' : 's'} ago`
  } else if (remainingDays === 0) {
    remainingText = 'Expires today'
  } else {
    const approxMonths = Math.round(remainingDays / 30.44)
    if (approxMonths >= 1) {
      remainingText = `~${approxMonths} month${approxMonths > 1 ? 's' : ''} (${remainingDays} days) remaining`
    } else {
      remainingText = `${remainingDays} day${remainingDays === 1 ? '' : 's'} remaining`
    }
  }

  return {
    status,
    remainingDays,
    elapsedDays,
    daysSinceExpiry,
    remainingText,
  }
}

// Generate Conflict Detection Flags for owner review
export function detectRecordConflicts(record, existingMembers = []) {
  const flags = []

  // 1. Expiry before joining
  if (record.joiningDate && record.expiryDate && record.expiryDate < record.joiningDate) {
    flags.push({
      type: 'EXPIRY_BEFORE_JOINING',
      severity: 'error',
      field: 'expiryDate',
      message: `Expiry date (${record.expiryDate}) cannot be before joining date (${record.joiningDate}).`,
      suggestedFix: 'Swap the joining and expiry dates or adjust the expiry date.',
    })
  }

  // 2. Missing or assumed year
  if (record.assumedFields?.joiningYear || record.assumedFields?.expiryYear) {
    flags.push({
      type: 'ASSUMED_YEAR',
      severity: 'info',
      field: record.assumedFields.joiningYear ? 'joiningDate' : 'expiryDate',
      message: 'Year was not explicitly written in register; inferred relative to today.',
      suggestedFix: 'Verify the year in the date field.',
    })
  }

  // 3. Duration mismatch: written duration vs calculated (expiry - joining)
  if (record.joiningDate && record.expiryDate && record.planDurationMonths) {
    const jDate = parseISO(record.joiningDate)
    const eDate = parseISO(record.expiryDate)
    if (eDate >= jDate) {
      const diffMonths = Math.round((eDate - jDate) / (30.44 * 86400000))
      if (Math.abs(diffMonths - record.planDurationMonths) >= 1) {
        flags.push({
          type: 'DURATION_MISMATCH',
          severity: 'warning',
          field: 'plan',
          message: `Written plan is ${record.planDurationMonths} Month(s), but dates indicate ~${diffMonths} Month(s).`,
          suggestedFix: 'Verify whether the plan duration or expiry date is correct.',
        })
      }
    }
  }

  // 4. Missing name or low OCR confidence
  if (!record.name || record.name.trim().length < 2) {
    flags.push({
      type: 'NAME_MISSING',
      severity: 'error',
      field: 'name',
      message: 'Member name could not be reliably recognized.',
      suggestedFix: 'Type the member name manually.',
    })
  } else if (record.ocrConfidence !== undefined && record.ocrConfidence < 60) {
    flags.push({
      type: 'LOW_CONFIDENCE',
      severity: 'warning',
      field: 'name',
      message: `Low OCR confidence (${Math.round(record.ocrConfidence)}%). Check spelling.`,
      suggestedFix: 'Check against handwriting snippet.',
    })
  }

  // 5. Amount missing or unclear
  if (record.totalFee === '' && record.amountPaid === '') {
    flags.push({
      type: 'AMOUNT_UNCLEAR',
      severity: 'warning',
      field: 'totalFee',
      message: 'Fee amount was missing or unclear in register.',
      suggestedFix: 'Enter total fee or paid amount if known.',
    })
  }

  // 6. Check existing member duplicate
  if (record.phone) {
    const cleanPhone = record.phone.replace(/[\s-]/g, '')
    const match = existingMembers.find((m) => m.phone && m.phone.replace(/[\s-]/g, '') === cleanPhone)
    if (match) {
      flags.push({
        type: 'EXISTING_DUPLICATE',
        severity: 'warning',
        field: 'phone',
        message: `Mobile matches existing member "${match.name}".`,
        suggestedFix: 'Confirm if this is a renewal or duplicate entry.',
      })
    }
  }

  return flags
}

// Build standard record object with smart correction and flags
export function buildNormalizedRecord(rawRecord, options = {}) {
  const { todayIso = today(), existingMembers = [] } = options

  const name = cleanLine(rawRecord.name || '').replace(/^[#\d.)\-–\s]+/, '').trim()
  const phone = extractPhone(rawRecord.phone || rawRecord.mobile || '')
  let joiningDate = rawRecord.joiningDate || rawRecord.start_date || todayIso
  let expiryDate = rawRecord.expiryDate || rawRecord.end_date || ''
  let planDurationMonths = rawRecord.planDurationMonths || (rawRecord.plan ? planToMonths(rawRecord.plan) : 1)
  let plan = rawRecord.plan ? normalizePlan(rawRecord.plan) : `${planDurationMonths} Month${planDurationMonths > 1 ? 's' : ''}`

  const assumedFields = { ...rawRecord.assumedFields }

  // Derive dates if one is missing
  if (joiningDate && !expiryDate) {
    expiryDate = planEndDate(joiningDate, planDurationMonths)
  } else if (!joiningDate && expiryDate) {
    const expD = parseISO(expiryDate)
    expD.setMonth(expD.getMonth() - planDurationMonths)
    joiningDate = toISO(expD)
    assumedFields.joiningDate = true
  } else if (joiningDate && expiryDate && !rawRecord.planDurationMonths && !rawRecord.plan) {
    const jDate = parseISO(joiningDate)
    const eDate = parseISO(expiryDate)
    if (eDate >= jDate) {
      const calcMonths = Math.max(1, Math.round((eDate - jDate) / (30.44 * 86400000)))
      planDurationMonths = calcMonths
      plan = `${planDurationMonths} Month${planDurationMonths > 1 ? 's' : ''}`
    }
  }

  const totalFee = rawRecord.totalFee !== undefined && rawRecord.totalFee !== '' ? Number(rawRecord.totalFee) : (rawRecord.total_fee !== undefined && rawRecord.total_fee !== '' ? Number(rawRecord.total_fee) : '')
  const amountPaid = rawRecord.amountPaid !== undefined && rawRecord.amountPaid !== '' ? Number(rawRecord.amountPaid) : (rawRecord.paid_amount !== undefined && rawRecord.paid_amount !== '' ? Number(rawRecord.paid_amount) : '')
  let dueAmount = rawRecord.dueAmount !== undefined ? Number(rawRecord.dueAmount) : 0
  if (totalFee !== '' && amountPaid !== '') {
    dueAmount = Math.max(0, totalFee - amountPaid)
  }

  const paymentStatus = dueAmount > 0 ? 'due' : 'paid'
  const smart = computeSmartStatus({ joiningDate, expiryDate, todayIso })

  const record = {
    tempId: rawRecord.tempId || `scanned_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    phone,
    // Provide both naming conventions for full compatibility
    joiningDate,
    expiryDate,
    start_date: joiningDate,
    end_date: expiryDate,
    planDurationMonths,
    plan,
    totalFee,
    total_fee: totalFee,
    amountPaid,
    paid_amount: amountPaid,
    dueAmount,
    paymentStatus,
    status: smart.status,
    remainingDays: smart.remainingDays,
    elapsedDays: smart.elapsedDays,
    daysSinceExpiry: smart.daysSinceExpiry,
    remainingText: smart.remainingText,
    sourceBlock: rawRecord.sourceBlock || '',
    ocrConfidence: rawRecord.ocrConfidence !== undefined ? rawRecord.ocrConfidence : 90,
    bbox: rawRecord.bbox || null,
    snippetDataUrl: rawRecord.snippetDataUrl || null,
    assumedFields,
    detectedFields: rawRecord.detectedFields || {},
    selected: true,
    flags: [],
  }

  record.flags = detectRecordConflicts(record, existingMembers)
  return record
}

// Deterministically parse a single block of labeled text representing a member
export function parseSingleRecordBlock(textBlock, options = {}) {
  const { todayIso = today() } = options
  const lines = textBlock
    .split('\n')
    .map(cleanLine)
    .filter(Boolean)

  let name = ''
  let phone = ''
  let plan = '1 Month'
  let planDurationMonths = 1
  let joiningDate = todayIso
  let expiryDate = ''
  let totalFee = ''
  let amountPaid = ''
  let detectedFields = {}
  let assumedFields = {}

  let explicitEndDate = null

  for (let rawLine of lines) {
    const line = rawLine.replace(/^\s*(?:#|\d+[).]\s*)/, '').trim()

    // Name label
    const nameMatch = line.match(/^(?:member(?:\s*name)?|name|client|student|naam|सदस्य|नाम)\s*[:=-]\s*(.+)$/i)
    if (nameMatch && !name) {
      name = nameMatch[1].replace(/[^a-zA-Z\u0900-\u097F\s.]/g, '').trim()
      detectedFields.name = true
      continue
    }

    // Phone label
    const phoneLabelMatch = line.match(/^(?:mobile|phone|contact|mob|ph|cell|मोबाईल|फ़ोन)\s*(?:no|number)?\s*[:=-]\s*(.+)$/i)
    if (phoneLabelMatch && !phone) {
      const ph = extractPhone(phoneLabelMatch[1])
      if (ph) {
        phone = ph
        detectedFields.phone = true
        continue
      }
    }

    // Plan label
    const planMatch = line.match(/^(?:plan|package|duration|period|mahine|महीने)\s*[:=-]\s*(.+)$/i)
    if (planMatch && !detectedFields.plan) {
      plan = normalizePlan(planMatch[1])
      planDurationMonths = planToMonths(plan)
      detectedFields.plan = true
      continue
    }

    // Start / Joining date label
    const startMatch = line.match(/^(?:joining(?:\s*date)?|join(?:\s*date)?|start(?:\s*date)?|doj|reg(?:\s*date)?|admission|शुरू|दिनांक)\s*[:=-]\s*(.+)$/i)
    if (startMatch) {
      const dRes = parseDateDetailed(startMatch[1], todayIso)
      if (dRes) {
        joiningDate = dRes.iso
        if (dRes.assumedYear) assumedFields.joiningYear = true
        detectedFields.start_date = true
        continue
      }
    }

    // Expiry / End date label
    const endMatch = line.match(/^(?:expiry(?:\s*date)?|end(?:\s*date)?|valid(?:\s*till)?|exp(?:\s*date)?|tak|तक)\s*[:=-]\s*(.+)$/i)
    if (endMatch) {
      const dRes = parseDateDetailed(endMatch[1], todayIso)
      if (dRes) {
        explicitEndDate = dRes.iso
        expiryDate = dRes.iso
        if (dRes.assumedYear) assumedFields.expiryYear = true
        detectedFields.end_date = true
        continue
      }
    }

    // Total Fee label
    const feeMatch = line.match(/^(?:total\s*fee|fee|fees|total\s*amount|charge|फीस|रुपये)\s*[:=-]\s*(?:₹|rs\.?)?\s*(\d+(?:\.\d+)?)/i)
    if (feeMatch && totalFee === '') {
      totalFee = Number(feeMatch[1])
      detectedFields.total_fee = true
      continue
    }

    // Paid amount label
    const paidMatch = line.match(/^(?:paid(?:\s*amount)?|received|advance|advance\s*paid|jama|जमा)\s*[:=-]\s*(?:₹|rs\.?)?\s*(\d+(?:\.\d+)?)/i)
    if (paidMatch && amountPaid === '') {
      amountPaid = Number(paidMatch[1])
      detectedFields.paid_amount = true
      continue
    }

    // Standalone mobile fallback
    if (!phone) {
      const ph = extractPhone(line)
      if (ph) {
        phone = ph
        detectedFields.phone = true
      }
    }
  }

  // If name is still missing, try heuristic on first non-numeric line without colon
  if (!name && lines.length > 0) {
    for (const line of lines) {
      if (!line.includes(':') && !/\d{4,}/.test(line)) {
        const cleanName = line.replace(/[^a-zA-Z\u0900-\u097F\s.]/g, '').trim()
        if (cleanName.length >= 2 && cleanName.length <= 40 && !/^(all|active|expired|fee|paid|plan|date|naam|name)$/i.test(cleanName)) {
          name = cleanName
          detectedFields.name = true
          break
        }
      }
    }
  }

  if (!explicitEndDate && joiningDate) {
    expiryDate = planEndDate(joiningDate, planDurationMonths)
  }

  return buildNormalizedRecord({
    name,
    phone,
    joiningDate,
    expiryDate,
    planDurationMonths,
    plan,
    totalFee,
    amountPaid,
    assumedFields,
    detectedFields,
    sourceBlock: textBlock,
  }, options)
}

// Parse free-text entry, e.g.:
// "Vikram Singh, joined 30 Nov, 3 mahine ki fees jama hai, Nov-Dec-Jan tak rahega, 3000 jama"
export function parseFreeTextLine(line, options = {}) {
  const { todayIso = today() } = options
  const cleaned = cleanLine(line)
  if (!cleaned || isHeaderRow(cleaned)) return null

  // If line is just a single key-value label (part of a multi-line block), don't parse as standalone free text
  if (/^(?:joining(?:\s*date)?|expiry(?:\s*date)?|mobile|phone|fee|fees|paid|amount|plan|duration|package)\s*[:=-]/i.test(cleaned)) {
    return null
  }

  const hasFreeTextSignals = /joined|join|admission|mahine|mahina|महीने|महीना|fees?|jama|जमा|tak|तक|baki|बाकी|valid/i.test(cleaned)
  if (!hasFreeTextSignals) return null

  let name = ''
  let phone = extractPhone(cleaned)
  let joiningDate = ''
  let expiryDate = ''
  let planDurationMonths = null
  let assumedFields = {}

  // 1. Duration extraction
  const durationMatch = cleaned.match(/(\d+)\s*(?:mahine|mahina|महीने|महीना|months?|m\b)/i)
  if (durationMatch) {
    planDurationMonths = Number(durationMatch[1])
  }

  // Month range extraction: "Nov-Dec-Jan tak" -> 3 months
  const monthRange = parseMonthRange(cleaned)
  if (monthRange) {
    if (!planDurationMonths) {
      planDurationMonths = monthRange.countMonths
    }
  }

  // 2. Joining date extraction
  const joinMatch = cleaned.match(/(?:joined|join|admission|doj|start|shuru|शुरू)\s*(?:on|date|दिनांक)?\s*[:=-]?\s*(\d{1,2}(?:st|nd|rd|th)?[\s\-/]+[A-Za-z\u0900-\u097F0-9\-/]+)/i)
  if (joinMatch) {
    const rawD = joinMatch[1].replace(/(?:st|nd|rd|th)/i, '').trim()
    const dRes = parseDateDetailed(rawD, todayIso)
    if (dRes) {
      joiningDate = dRes.iso
      if (dRes.assumedYear) assumedFields.joiningYear = true
    }
  }

  // 3. Expiry date extraction
  const expMatch = cleaned.match(/(?:valid\s*till|valid\s*upto|expire|exp|khatam|end)\s*[:=-]?\s*(\d{1,2}(?:st|nd|rd|th)?[\s\-/]+[A-Za-z\u0900-\u097F0-9\-/]+)/i)
    || cleaned.match(/(\d{1,2}(?:st|nd|rd|th)?[\s\-/]+[A-Za-z\u0900-\u097F0-9\-/]+)\s*(?:tak|तक)/i)
  if (expMatch) {
    const rawExp = expMatch[1].replace(/(?:st|nd|rd|th)/i, '').trim()
    const dRes = parseDateDetailed(rawExp, todayIso)
    if (dRes) {
      expiryDate = dRes.iso
      if (dRes.assumedYear) assumedFields.expiryYear = true
    }
  }

  // Fallback: Check for standalone date
  if (!joiningDate) {
    const tokens = cleaned.split(/[,|;]/)
    for (const t of tokens) {
      const dRes = parseDateDetailed(t.trim(), todayIso)
      if (dRes) {
        joiningDate = dRes.iso
        if (dRes.assumedYear) assumedFields.joiningYear = true
        break
      }
    }
  }

  // 4. Amounts extraction
  const { totalFee, paidAmount, dueAmount } = extractAmounts(cleaned)

  // 5. Name extraction
  const prefixMatch = cleaned.match(/^([^,:-]+?)(?:,|(?:joined|join|admission|\bne\b|–|-|:))/i)
  if (prefixMatch) {
    const candidateName = prefixMatch[1].replace(/^[#\d.)\s]+/, '').replace(/[^a-zA-Z\u0900-\u097F\s.]/g, '').trim()
    if (candidateName.length >= 2 && !/^(member|name|client|all|active|naam)$/i.test(candidateName)) {
      name = candidateName
    }
  }

  if (!name && cleaned.length > 2) {
    const words = cleaned.split(' ')
    if (words.length > 0 && /^[a-zA-Z\u0900-\u097F]+$/.test(words[0])) {
      name = words.slice(0, 2).join(' ')
    }
  }

  if (!name && !phone && !joiningDate) return null

  return buildNormalizedRecord({
    name,
    phone,
    joiningDate,
    expiryDate,
    planDurationMonths: planDurationMonths || 1,
    totalFee,
    amountPaid: paidAmount,
    dueAmount,
    assumedFields,
    sourceBlock: cleaned,
  }, options)
}

// Map a table header row to column types
export function detectTableColumns(headerLine) {
  if (!headerLine) return null
  const cleaned = cleanLine(headerLine)
  const headers = cleaned.split(/\s*\|\s*|\t+|\s*;\s*/).map((h) => h.trim().toLowerCase()).filter(Boolean)
  if (headers.length < 2) return null

  const columnMap = headers.map((h) => {
    if (/\b(name|naam|सदस्य|नाम|client|student)\b/i.test(h)) return 'name'
    if (/\b(join|joining|start|doj|admission|दिनांक|शुरू)\b/i.test(h)) return 'joiningDate'
    if (/\b(exp|expiry|expire|end|valid|till|khatam|तक)\b/i.test(h)) return 'expiryDate'
    if (/\b(plan|duration|period|mahine|महीने|months)\b/i.test(h)) return 'plan'
    if (/\b(phone|mobile|contact|mob|मोबाईल|फ़ोन)\b/i.test(h)) return 'phone'
    if (/\b(due|baki|baaki|बाकी|balance|bal|pay\/due)\b/i.test(h)) return 'dueAmount'
    if (/\b(paid|jama|advance|received|जमा)\b/i.test(h)) return 'amountPaid'
    if (/\b(amount|fee|fees|total|charge|charges|रुपये|फीस)\b/i.test(h)) return 'totalFee'
    return 'unknown'
  })

  return columnMap
}

// Parse tabular line using an active column map from the table header
export function parseTabularLineWithHeader(line, columnMap, options = {}) {
  const { todayIso = today() } = options
  if (!columnMap || columnMap.length < 2) return null

  const cleaned = cleanLine(line).replace(/^\s*(?:#|\d+[).]\s*)/, '').trim()
  if (!cleaned) return null

  const parts = cleaned.split(/\s*\|\s*|\t+|\s*;\s*/).map((p) => p.trim()).filter(Boolean)
  if (parts.length < 2) return null

  const rawRec = {
    name: '',
    phone: '',
    joiningDate: '',
    expiryDate: '',
    planDurationMonths: null,
    totalFee: '',
    amountPaid: '',
    dueAmount: '',
    assumedFields: {},
    sourceBlock: cleaned,
  }

  for (let i = 0; i < parts.length && i < columnMap.length; i++) {
    const colType = columnMap[i]
    const val = parts[i]

    if (colType === 'name' && !rawRec.name) {
      rawRec.name = val.replace(/^[#\d.)\s]+/, '').replace(/[^a-zA-Z\u0900-\u097F\s.]/g, '').trim()
    } else if (colType === 'phone' && !rawRec.phone) {
      rawRec.phone = extractPhone(val)
    } else if (colType === 'joiningDate') {
      const dRes = parseDateDetailed(val, todayIso)
      if (dRes) {
        rawRec.joiningDate = dRes.iso
        if (dRes.assumedYear) rawRec.assumedFields.joiningYear = true
      }
    } else if (colType === 'expiryDate') {
      const dRes = parseDateDetailed(val, todayIso)
      if (dRes) {
        rawRec.expiryDate = dRes.iso
        if (dRes.assumedYear) rawRec.assumedFields.expiryYear = true
      }
    } else if (colType === 'plan') {
      const p = normalizePlan(val)
      rawRec.planDurationMonths = planToMonths(p)
      rawRec.plan = p
    } else if (colType === 'totalFee') {
      const m = val.match(/(\d+(?:\.\d+)?)/)
      if (m) rawRec.totalFee = Number(m[1])
    } else if (colType === 'amountPaid') {
      const m = val.match(/(\d+(?:\.\d+)?)/)
      if (m) rawRec.amountPaid = Number(m[1])
    } else if (colType === 'dueAmount') {
      const m = val.match(/(\d+(?:\.\d+)?)/)
      if (m) rawRec.dueAmount = Number(m[1])
    }
  }

  // Reconcile amounts if totalFee and dueAmount were mapped
  if (rawRec.totalFee !== '' && rawRec.dueAmount !== '' && rawRec.amountPaid === '') {
    rawRec.amountPaid = Math.max(0, rawRec.totalFee - rawRec.dueAmount)
  }

  if (!rawRec.name && !rawRec.phone) return null
  return buildNormalizedRecord(rawRec, options)
}

// Parse tabular line into standardized record
export function parseTabularLine(line, options = {}) {
  const { todayIso = today() } = options
  if (isHeaderRow(line)) return null

  const cleaned = cleanLine(line).replace(/^\s*(?:#|\d+[).]\s*)/, '').trim()
  if (!cleaned) return null

  const parts = cleaned.split(/\s*\|\s*|\t+|\s*;\s*|\s{2,}/).map((p) => p.trim()).filter(Boolean)
  if (parts.length < 2) return null

  let name = ''
  let phone = ''
  let joiningDate = ''
  let expiryDate = ''
  let planDurationMonths = null
  let totalFee = ''
  let amountPaid = ''
  let dueAmount = 0
  let assumedFields = {}

  for (const part of parts) {
    // 1. Phone
    const ph = extractPhone(part)
    if (ph && !phone) {
      phone = ph
      continue
    }

    // 2. Date
    const dRes = parseDateDetailed(part, todayIso)
    if (dRes) {
      if (!joiningDate) {
        joiningDate = dRes.iso
        if (dRes.assumedYear) assumedFields.joiningYear = true
      } else if (!expiryDate) {
        expiryDate = dRes.iso
        if (dRes.assumedYear) assumedFields.expiryYear = true
      }
      continue
    }

    // 3. Plan / Duration
    if (/month|mahine|महीने|year|साल|quarter/i.test(part) && !planDurationMonths) {
      const p = normalizePlan(part)
      planDurationMonths = planToMonths(p)
      continue
    }

    // 4. Money / Amount
    const moneyMatch = part.match(/^(?:₹|rs\.?)?\s*(\d+(?:\.\d+)?)$/i)
    if (moneyMatch) {
      const val = Number(moneyMatch[1])
      if (totalFee === '') {
        totalFee = val
      } else if (amountPaid === '') {
        amountPaid = val
      } else if (dueAmount === 0) {
        dueAmount = val
      }
      continue
    }

    // 5. Name candidate
    if (!name && /^[a-zA-Z\u0900-\u097F\s.]{2,40}$/.test(part) && !/^(paid|due|baki|jama|yes|no)$/i.test(part)) {
      name = part.trim()
    }
  }

  if (!name && !phone) return null

  return buildNormalizedRecord({
    name,
    phone,
    joiningDate,
    expiryDate,
    planDurationMonths: planDurationMonths || 1,
    totalFee,
    amountPaid,
    dueAmount,
    assumedFields,
    sourceBlock: cleaned,
  }, options)
}

// Fuzzy matching between two names
export function isFuzzyNameMatch(name1, name2) {
  if (!name1 || !name2) return false
  const n1 = cleanLine(name1).toLowerCase().replace(/[^a-z0-9\u0900-\u097F]/g, '')
  const n2 = cleanLine(name2).toLowerCase().replace(/[^a-z0-9\u0900-\u097F]/g, '')
  if (n1 === n2) return true
  if (n1.length > 3 && n2.length > 3 && (n1.includes(n2) || n2.includes(n1))) return true

  const lenDiff = Math.abs(n1.length - n2.length)
  if (lenDiff > 2) return false

  let diffs = 0
  for (let i = 0, j = 0; i < n1.length && j < n2.length; i++, j++) {
    if (n1[i] !== n2[j]) {
      diffs++
      if (diffs > 2) return false
    }
  }
  return diffs <= 2
}

// Deduplicate and merge records across formats and multiple pages
export function deduplicateRecords(records, existingMembers = []) {
  if (!Array.isArray(records) || records.length === 0) return []

  const merged = []

  for (const rec of records) {
    const existingIdx = merged.findIndex((m) => {
      if (rec.phone && m.phone && rec.phone === m.phone) return true
      if (rec.name && m.name && isFuzzyNameMatch(rec.name, m.name)) return true
      return false
    })

    if (existingIdx >= 0) {
      const target = merged[existingIdx]
      const combined = {
        ...target,
        name: target.name || rec.name,
        phone: target.phone || rec.phone,
        joiningDate: target.joiningDate || rec.joiningDate,
        expiryDate: target.expiryDate || rec.expiryDate,
        planDurationMonths: target.planDurationMonths || rec.planDurationMonths,
        plan: target.plan || rec.plan,
        totalFee: target.totalFee !== '' ? target.totalFee : rec.totalFee,
        amountPaid: target.amountPaid !== '' ? target.amountPaid : rec.amountPaid,
        dueAmount: target.dueAmount || rec.dueAmount,
        sourceBlock: `${target.sourceBlock} | ${rec.sourceBlock}`,
        flags: [...target.flags, ...rec.flags],
        assumedFields: { ...target.assumedFields, ...rec.assumedFields },
      }
      merged[existingIdx] = buildNormalizedRecord(combined, { existingMembers })
    } else {
      merged.push(rec)
    }
  }

  return merged
}

// Main parser that processes any raw OCR text (mixing free text, tables, and blocks)
export function parseNotebookText(rawText, options = {}) {
  if (!rawText || !rawText.trim()) return []

  const { existingMembers = [], todayIso = today() } = options
  const lines = rawText.split('\n').map(cleanLine).filter(Boolean)
  if (lines.length === 0) return []

  // Check if text represents a single labeled block (e.g., Name:, Mobile:, Fee:, etc.)
  const labelLineCount = lines.filter((l) =>
    /^(?:name|member|mobile|phone|plan|fee|fees|paid|joining|expiry|start|end)\s*[:=-]/i.test(l)
  ).length
  if (labelLineCount >= 2 && lines.length <= 8 && !lines.some((l) => /^\s*\d+[).]\s+/i.test(l))) {
    const single = parseSingleRecordBlock(rawText, { todayIso, existingMembers })
    if (single.name || single.phone) {
      return [single]
    }
  }

  // Strategy 1: Check line-by-line (tabular rows and single-line free text)
  const detectedLineRecords = []
  let activeTableColumns = null

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    if (isHeaderRow(line)) {
      activeTableColumns = detectTableColumns(line)
      continue
    }

    // If an active table column map exists, try parsing with column map
    if (activeTableColumns && (line.includes('|') || line.includes('\t'))) {
      const mappedRow = parseTabularLineWithHeader(line, activeTableColumns, { todayIso, existingMembers })
      if (mappedRow) {
        detectedLineRecords.push(mappedRow)
        continue
      }
    }

    const tabular = parseTabularLine(line, { todayIso, existingMembers })
    if (tabular) {
      detectedLineRecords.push(tabular)
      continue
    }

    const freeText = parseFreeTextLine(line, { todayIso, existingMembers })
    if (freeText) {
      detectedLineRecords.push(freeText)
      continue
    }
  }

  if (detectedLineRecords.length >= 1) {
    return deduplicateRecords(detectedLineRecords, existingMembers)
  }

  // Strategy 2: Check for numbered / labeled multi-line blocks (e.g. 1. Name: ...\nMobile: ...\n\n2. Name: ...)
  const blocks = []
  let currentBlock = []
  for (const line of lines) {
    const isNewNumberedEntry = /^\s*(?:\d+[).]\s+|#\d+\s+)/.test(line)
    const isNewNameLabel = /^(?:member(?:\s*name)?|name|client|naam|सदस्य|नाम)\s*[:=-]/i.test(line)

    if ((isNewNumberedEntry || isNewNameLabel) && currentBlock.length > 0) {
      blocks.push(currentBlock.join('\n'))
      currentBlock = [line]
    } else {
      currentBlock.push(line)
    }
  }
  if (currentBlock.length > 0) {
    blocks.push(currentBlock.join('\n'))
  }

  if (blocks.length > 1) {
    const blockRecords = blocks
      .map((b) => parseSingleRecordBlock(b, { todayIso, existingMembers }))
      .filter((r) => r.name || r.phone)
    if (blockRecords.length > 0) {
      return deduplicateRecords(blockRecords, existingMembers)
    }
  }

  // Fallback: Try single block
  const single = parseSingleRecordBlock(rawText, { todayIso, existingMembers })
  if (single.name || single.phone) {
    return [single]
  }

  return []
}
