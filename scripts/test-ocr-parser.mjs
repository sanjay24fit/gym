import assert from 'node:assert'
import { parseNotebookText, parseAnyDate, extractPhone, normalizePlan } from '../src/lib/ocrParser.js'

console.log('--- RUNNING OCR PARSER TESTS ---')

// 1. Date parsing test
assert.strictEqual(parseAnyDate('01/10/2026'), '2026-10-01')
assert.strictEqual(parseAnyDate('15-11-2026'), '2026-11-15')
assert.strictEqual(parseAnyDate('2026-12-31'), '2026-12-31')
assert.strictEqual(parseAnyDate('14 Oct 2026'), '2026-10-14')
assert.strictEqual(parseAnyDate('invalid-date'), null)
console.log('✓ parseAnyDate tests passed')

// 2. Phone extraction test
assert.strictEqual(extractPhone('Rahul 9876543210 Gym'), '9876543210')
assert.strictEqual(extractPhone('+91 98765 43210'), '9876543210')
assert.strictEqual(extractPhone('No phone here'), '')
console.log('✓ extractPhone tests passed')

// 3. Plan normalization test
assert.strictEqual(normalizePlan('3 Months'), '3 Months')
assert.strictEqual(normalizePlan('1 Year'), '12 Months')
assert.strictEqual(normalizePlan('6 month package'), '6 Months')
assert.strictEqual(normalizePlan('Special VIP 2 Months'), 'Custom')
console.log('✓ normalizePlan tests passed')

// 4. Single clearly labeled member entry
const labeledText = `
Name: Rahul Sharma
Mobile: 9876543210
Plan: 3 Months
Fee: 3000
Paid: 2000
Joining Date: 01/10/2026
Expiry Date: 31/12/2026
`
const parsedSingle = parseNotebookText(labeledText)
assert.strictEqual(parsedSingle.length, 1)
assert.strictEqual(parsedSingle[0].name, 'Rahul Sharma')
assert.strictEqual(parsedSingle[0].phone, '9876543210')
assert.strictEqual(parsedSingle[0].plan, '3 Months')
assert.strictEqual(parsedSingle[0].total_fee, 3000)
assert.strictEqual(parsedSingle[0].paid_amount, 2000)
assert.strictEqual(parsedSingle[0].start_date, '2026-10-01')
assert.strictEqual(parsedSingle[0].end_date, '2026-12-31')
console.log('✓ Single labeled record test passed')

// 5. Multiple tabular rows per page
const tabularText = `
Sr | Name | Mobile | Plan | Fee | Paid
1. Amit Verma | 9811223344 | 1 Month | 1200 | 1200
2. Rohit Kumar | 9922334455 | 6 Months | 5000 | 3000
3. Priya Singh | 9733445566 | 3 Months | 3000 | 3000
`
const parsedTabular = parseNotebookText(tabularText)
assert.strictEqual(parsedTabular.length, 3)
assert.strictEqual(parsedTabular[0].name, 'Amit Verma')
assert.strictEqual(parsedTabular[0].phone, '9811223344')
assert.strictEqual(parsedTabular[0].plan, '1 Month')
assert.strictEqual(parsedTabular[1].name, 'Rohit Kumar')
assert.strictEqual(parsedTabular[1].phone, '9922334455')
assert.strictEqual(parsedTabular[1].plan, '6 Months')
assert.strictEqual(parsedTabular[2].name, 'Priya Singh')
assert.strictEqual(parsedTabular[2].phone, '9733445566')
console.log('✓ Multiple tabular records test passed')

// 6. Multiple block-style entries separated by numbers or names
const multiBlockText = `
1. Name: Karan Johar
Mobile: 9111222333
Fee: 2500
Paid: 2500

2. Name: Vikas Gupta
Mobile: 9444555666
Plan: 12 Months
Fee: 10000
Paid: 5000
`
const parsedMulti = parseNotebookText(multiBlockText)
assert.strictEqual(parsedMulti.length, 2)
assert.strictEqual(parsedMulti[0].name, 'Karan Johar')
assert.strictEqual(parsedMulti[0].phone, '9111222333')
assert.strictEqual(parsedMulti[1].name, 'Vikas Gupta')
assert.strictEqual(parsedMulti[1].phone, '9444555666')
assert.strictEqual(parsedMulti[1].plan, '12 Months')
console.log('✓ Multiple block-style records test passed')

// 7. Unreadable / empty text
const emptyResults = parseNotebookText('??? ### @@@')
assert.strictEqual(emptyResults.length, 0)
console.log('✓ Empty/unreadable text test passed')

// 8. Scenario: Free text in Hindi/Hinglish
const freeTextSample = `Vikram Singh, joined 30 Nov 2026, 3 mahine ki fees jama hai, Nov-Dec-Jan tak rahega, 3000 jama`
const parsedFreeText = parseNotebookText(freeTextSample, { todayIso: '2026-11-30' })
assert.strictEqual(parsedFreeText.length, 1)
assert.strictEqual(parsedFreeText[0].name, 'Vikram Singh')
assert.strictEqual(parsedFreeText[0].joiningDate, '2026-11-30')
assert.strictEqual(parsedFreeText[0].planDurationMonths, 3)
assert.strictEqual(parsedFreeText[0].totalFee, 3000)
assert.strictEqual(parsedFreeText[0].amountPaid, 3000)
console.log('✓ Free text Hinglish parsing test passed')

// 9. Scenario: Smart correction - 3-month plan with 2 months elapsed
// Joining date 2026-09-30, today 2026-11-30, expiry 2026-12-29
const smartCorrectionSample = `Rahul Verma | 9888877777 | 3 Months | 3000 | 3000 | 30/09/2026`
const parsedSmart = parseNotebookText(smartCorrectionSample, { todayIso: '2026-11-30' })
assert.strictEqual(parsedSmart.length, 1)
assert.strictEqual(parsedSmart[0].joiningDate, '2026-09-30')
assert.strictEqual(parsedSmart[0].planDurationMonths, 3)
assert.strictEqual(parsedSmart[0].status, 'active')
assert.strictEqual(parsedSmart[0].elapsedDays >= 60, true)
assert.strictEqual(parsedSmart[0].remainingDays >= 28 && parsedSmart[0].remainingDays <= 31, true)
assert.strictEqual(parsedSmart[0].remainingText.includes('~1 month'), true)
console.log('✓ Smart correction (3-month plan with 2 months elapsed -> ~1 month remaining) passed')

// 10. Scenario: Expired member with remaining days calculation
const expiredSample = `Old Member | 9777766666 | 1 Month | 1000 | 1000 | 01/05/2026`
const parsedExpired = parseNotebookText(expiredSample, { todayIso: '2026-11-30' })
assert.strictEqual(parsedExpired.length, 1)
assert.strictEqual(parsedExpired[0].status, 'expired')
assert.strictEqual(parsedExpired[0].daysSinceExpiry > 100, true)
console.log('✓ Expired member status calculation passed')

// 11. Scenario: Missing year inference and assumed flag
const missingYearSample = `Anil Kapoor, joined 30 Nov, 3 mahine, 3000 jama`
const parsedMissingYear = parseNotebookText(missingYearSample, { todayIso: '2026-11-30' })
assert.strictEqual(parsedMissingYear.length, 1)
assert.strictEqual(parsedMissingYear[0].joiningDate, '2026-11-30')
assert.strictEqual(parsedMissingYear[0].assumedFields.joiningYear, true)
assert.strictEqual(parsedMissingYear[0].flags.some((f) => f.type === 'ASSUMED_YEAR'), true)
console.log('✓ Missing year inference and assumed flag test passed')

// 12. Scenario: Expiry before joining conflict detection
const conflictSample = `Bad Dates | 01/12/2026 | 01/10/2026 | 2000`
const parsedConflict = parseNotebookText(conflictSample, { todayIso: '2026-11-30' })
assert.strictEqual(parsedConflict.length, 1)
assert.strictEqual(parsedConflict[0].flags.some((f) => f.type === 'EXPIRY_BEFORE_JOINING' && f.severity === 'error'), true)
console.log('✓ Expiry before joining conflict flag test passed')

// 13. Scenario: Duration mismatch conflict detection
const mismatchSample = `Mismatch Member | 01/09/2026 | 01/12/2026 | 1 Month | 3000`
const parsedMismatch = parseNotebookText(mismatchSample, { todayIso: '2026-11-30' })
assert.strictEqual(parsedMismatch.length, 1)
assert.strictEqual(parsedMismatch[0].flags.some((f) => f.type === 'DURATION_MISMATCH' && f.severity === 'warning'), true)
console.log('✓ Duration mismatch conflict flag test passed')

// 14. Scenario: Deduplication across table and free-text
const multiFormatText = `
Name | Mobile | Plan | Fee | Paid
Kavita Roy | 9876501234 | 1 Month | 1500 | 1500

Kavita Roy, joined 01-11-2026, 1 mahine, 1500 jama
`
const parsedDedup = parseNotebookText(multiFormatText, { todayIso: '2026-11-30' })
assert.strictEqual(parsedDedup.length, 1)
assert.strictEqual(parsedDedup[0].name, 'Kavita Roy')
assert.strictEqual(parsedDedup[0].phone, '9876501234')
assert.strictEqual(parsedDedup[0].totalFee, 1500)
console.log('✓ Deduplication across multiple formats passed')

// 15. Scenario: Page mixing free text and both table formats
const mixedPageText = `
Vikram Singh, joined 30 Nov 2026, 3 mahine ki fees jama hai, Nov-Dec-Jan tak rahega, 3000 jama

Name | Joining Date | Expiry Date | Amount
Aakash Gupta | 01/10/2026 | 31/12/2026 | 4500

Name | Join Date | Expiry Date | Amount | Pay/Due
Pooja Sharma | 15/11/2026 | 14/02/2027 | 3500 | 500
`
const parsedMixed = parseNotebookText(mixedPageText, { todayIso: '2026-11-30' })
assert.strictEqual(parsedMixed.length, 3)
assert.strictEqual(parsedMixed[0].name, 'Vikram Singh')
assert.strictEqual(parsedMixed[1].name, 'Aakash Gupta')
assert.strictEqual(parsedMixed[2].name, 'Pooja Sharma')
assert.strictEqual(parsedMixed[2].dueAmount, 500)
assert.strictEqual(parsedMixed[2].paymentStatus, 'due')
console.log('✓ Page mixing free text and both table formats passed')

// 16. Scenario: Devanagari numerals and Hindi text
const devanagariSample = `सुनील वर्मा, ३ महीने, ४५०० जमा`
const parsedDevanagari = parseNotebookText(devanagariSample, { todayIso: '2026-11-30' })
assert.strictEqual(parsedDevanagari.length, 1)
assert.strictEqual(parsedDevanagari[0].name, 'सुनील वर्मा')
assert.strictEqual(parsedDevanagari[0].planDurationMonths, 3)
assert.strictEqual(parsedDevanagari[0].totalFee, 4500)
assert.strictEqual(parsedDevanagari[0].amountPaid, 4500)
console.log('✓ Devanagari numerals and Hindi keywords passed')

// 17. Scenario: Confirm local execution (no network imports or cloud calls in parser/preprocessor)
import fs from 'node:fs'
const parserSource = fs.readFileSync(new URL('../src/lib/ocrParser.js', import.meta.url), 'utf8')
const preprocessorSource = fs.readFileSync(new URL('../src/lib/imagePreprocessor.js', import.meta.url), 'utf8')
assert.strictEqual(/fetch\(|axios|openai|gemini|anthropic|http:|https:/i.test(parserSource), false)
assert.strictEqual(/fetch\(|axios|openai|gemini|anthropic/i.test(preprocessorSource), false)
console.log('✓ Verified 100% local operation: Zero network/cloud calls in OCR pipeline')

console.log('ALL 17 OCR PARSER TESTS PASSED SUCCESSFULLY! 🎉')
