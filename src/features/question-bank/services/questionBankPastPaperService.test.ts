import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapPastPaperCatalog, paperCountOf, questionCountOf } from './questionBankPastPaperService';

/**
 * `get_past_paper_catalog` returns one row per published admission paper, already
 * joined and counted. The mapper must rebuild the same institution → unit →
 * paper tree, with the same ordering and the same counts, that the four-read
 * path built before it.
 */

const row = (overrides: Record<string, unknown> = {}) => ({
  institution_id: 'i1',
  institution_name_bn: 'ঢাকা বিশ্ববিদ্যালয়',
  institution_name_en: 'University of Dhaka',
  institution_short_name: 'DU',
  institution_logo_url: '/logos/du.png',
  institution_type: 'university',
  unit_id: 'u1',
  unit_name_bn: 'ক ইউনিট',
  unit_name_en: 'Unit A',
  unit_code: 'A',
  unit_display_order: 1,
  paper_id: 'p1',
  paper_title: 'ঢাকা বিশ্ববিদ্যালয় ২০২৫',
  paper_title_en: 'DU 2025',
  paper_exam_year_label: '2025-26',
  paper_exam_session: null,
  paper_shift: null,
  paper_paper_set: null,
  paper_duration_min: 60,
  paper_total_marks: 100,
  paper_default_negative_marks: 0.25,
  paper_is_premium: false,
  paper_created_at: '2026-01-01T00:00:00.000Z',
  question_count: 40,
  ...overrides,
});

test('rows are grouped into institution, unit and paper with their counts', () => {
  const catalog = mapPastPaperCatalog([
    row(),
    row({ paper_id: 'p2', paper_exam_year_label: '2024-25', question_count: 0 }),
  ]);

  assert.equal(catalog.length, 1);
  assert.equal(catalog[0].nameBn, 'ঢাকা বিশ্ববিদ্যালয়');
  assert.equal(catalog[0].shortName, 'DU');
  assert.equal(catalog[0].logoUrl, '/logos/du.png');
  assert.equal(catalog[0].units.length, 1);

  const unit = catalog[0].units[0];
  assert.equal(unit.code, 'A');
  assert.equal(unit.displayOrder, 1);
  assert.equal(unit.papers.length, 2);
  // Newest paper first, and a paper with no served question keeps its zero.
  assert.deepEqual(unit.papers.map((paper) => paper.id), ['p1', 'p2']);
  assert.deepEqual(unit.papers.map((paper) => paper.questionCount), [40, 0]);

  assert.equal(paperCountOf(catalog[0]), 2);
  assert.equal(questionCountOf(catalog[0]), 40);
});

test('units sort by display order then code, papers by year, institutions by paper count', () => {
  const catalog = mapPastPaperCatalog([
    row({ institution_id: 'i2', institution_name_bn: 'রাজশাহী বিশ্ববিদ্যালয়', unit_id: 'u2', unit_code: 'B', unit_display_order: 2, paper_id: 'p3' }),
    row({ institution_id: 'i1', unit_id: 'u3', unit_code: 'C', unit_display_order: 1, paper_id: 'p4' }),
    row({ institution_id: 'i1', unit_id: 'u1', unit_code: 'A', unit_display_order: 1, paper_id: 'p5' }),
  ]);

  const [first, second] = catalog;
  assert.equal(first.id, 'i1');
  assert.deepEqual(first.units.map((unit) => unit.code), ['A', 'C']);
  assert.equal(second.id, 'i2');
});

test('a paper without a year label falls back to the session and then the title', () => {
  const [institution] = mapPastPaperCatalog([
    row({ paper_id: 'p1', paper_exam_year_label: null, paper_exam_session: '23-24' }),
    row({ paper_id: 'p2', paper_exam_year_label: null, paper_exam_session: null, paper_title: 'জবি 2019' }),
  ]);

  const byId = new Map(institution.units[0].papers.map((paper) => [paper.id, paper]));
  assert.equal(byId.get('p1')?.yearLabel, '23-24');
  assert.equal(byId.get('p2')?.yearLabel, '2019');
});

test('rows missing an id or a title are skipped, and no rows give an empty catalog', () => {
  const catalog = mapPastPaperCatalog([
    row({ paper_id: null }),
    row({ paper_id: 'p9', paper_title: '   ' }),
    row({ unit_id: null }),
    row({ institution_id: null }),
  ]);

  assert.deepEqual(catalog, []);
  assert.deepEqual(mapPastPaperCatalog(null), []);
  assert.deepEqual(mapPastPaperCatalog([]), []);
});
