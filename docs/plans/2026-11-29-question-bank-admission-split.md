# Question Bank / Admission separation

## Goal

Question Bank becomes the study surface (institution and subject browsing, view-only
questions). Admission becomes the exam surface (model tests only). Both keep reading
the same question source through `get_student_question_bank_v3` and
`get_question_bank_facets`; no new tables, no duplicated data.

## Changes

1. `QuestionBankHub` gets two tabs: প্রতিষ্ঠান (universities, boards, colleges) and
   বিষয় (subjects). The level switch (HSC / Admission) stays, and `?mode=admission`
   keeps working.
2. New `/question-bank/subjects` drill-down: subject → chapter → topic → list, built
   from the existing facet RPC so every count equals the list it opens.
3. `/question-bank/university/:id` keeps the unit → year → questions flow and gains an
   "all questions in this unit" row.
4. `QuestionCard` is rebuilt in the exam card style: number, meta chips, large option
   rows with ক/খ/গ/ঘ badges, reveal on tap or button, green/red answer states,
   explanation from the localized `{bn,en}` value, bookmark kept.
5. Question list header gains a "সব উত্তর দেখান" toggle; the floating button stays.
6. Admission unit page drops the বিগত প্রশ্ন and প্রশ্ন ব্যাংক tabs. It keeps the header,
   model tests, and a single link into the Question Bank for that unit. The header
   count now describes the model test list it sits above; the question count moved to
   the bank link, so count and list cannot disagree.
7. Admission university/unit card counts describe model tests instead of past papers.

## Constraints

No database changes. No new dependencies. Existing routes keep working; the question
bank drill-down gets deep-link back fallbacks.
