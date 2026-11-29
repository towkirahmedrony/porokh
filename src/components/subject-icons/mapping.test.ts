import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AccountingIcon,
  BanglaGrammarIcon,
  BanglaLiteratureIcon,
  BiologyIcon,
  EnglishIcon,
  FinanceIcon,
  GeneralKnowledgeIcon,
  GenericBookIcon,
  IctIcon,
  ManagementIcon,
  MarketingIcon,
  PhysicsIcon,
  subjectIconFor,
} from './index';

/** The subjects the bank holds today, mapped to the icon each must show. */
const ACTIVE_SUBJECTS: Array<[string, unknown]> = [
  ['সাধারণ জ্ঞান', GeneralKnowledgeIcon],
  ['ইংরেজি', EnglishIcon],
  ['বাংলা প্রথম পত্র', BanglaLiteratureIcon],
  ['বাংলা দ্বিতীয় পত্র', BanglaGrammarIcon],
  ['হিসাববিজ্ঞান', AccountingIcon],
  ['ব্যবস্থাপনা', ManagementIcon],
  ['ফিন্যান্স, ব্যাংকিং ও বীমা', FinanceIcon],
  ['আইসিটি', IctIcon],
  ['উৎপাদন ব্যবস্থাপনা ও বিপণন', MarketingIcon],
  ['জীববিজ্ঞান ১ম পত্র', BiologyIcon],
  ['পদার্থবিজ্ঞান ১ম ও ২য় পত্র', PhysicsIcon],
];

test('every active subject reaches its own icon', () => {
  for (const [nameBn, expected] of ACTIVE_SUBJECTS) {
    assert.equal(
      subjectIconFor({ name_bn: nameBn }),
      expected,
      `${nameBn} should map to its own icon`
    );
  }
});

test('the two Bangla papers are told apart by their name', () => {
  assert.notEqual(
    subjectIconFor({ name_bn: 'বাংলা প্রথম পত্র' }),
    subjectIconFor({ name_bn: 'বাংলা দ্বিতীয় পত্র' })
  );
});

test('a subject with no rule falls back to the generic book', () => {
  assert.equal(
    subjectIconFor({ name_bn: 'ভূগোল', name_en: 'Geography' }),
    GenericBookIcon
  );
});
