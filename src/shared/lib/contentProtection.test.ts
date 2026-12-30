import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CONTENT_PROTECTED_CLASS,
  acquireContentProtection,
  isContentProtected,
  isEditableTarget,
  resetContentProtectionForTests,
  shouldBlockCopyShortcut,
} from './contentProtection.ts';

const shortcut = (
  overrides: Partial<Parameters<typeof shouldBlockCopyShortcut>[0]> = {}
) =>
  shouldBlockCopyShortcut({
    key: 'c',
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    isEditable: false,
    ...overrides,
  });

test('the lock is reference counted and released by its own token', () => {
  resetContentProtectionForTests();
  assert.equal(isContentProtected(), false);

  const first = acquireContentProtection();
  const second = acquireContentProtection();
  assert.equal(isContentProtected(), true);

  first();
  assert.equal(isContentProtected(), true, 'one owner is still holding it');

  second();
  assert.equal(isContentProtected(), false);
});

test('a release function is idempotent so a double unmount cannot unlock', () => {
  resetContentProtectionForTests();

  const release = acquireContentProtection();
  const other = acquireContentProtection();

  release();
  release();

  assert.equal(isContentProtected(), true);
  other();
  assert.equal(isContentProtected(), false);
});

test('the class is the one the stylesheet protects', () => {
  assert.equal(CONTENT_PROTECTED_CLASS, 'pk-content-protected');
});

test('form fields stay editable', () => {
  assert.equal(isEditableTarget({ tagName: 'input' }), true);
  assert.equal(isEditableTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isEditableTarget({ tagName: 'div', isContentEditable: true }), true);

  assert.equal(isEditableTarget({ tagName: 'div' }), false);
  assert.equal(isEditableTarget({ tagName: 'BUTTON' }), false);
  assert.equal(isEditableTarget(null), false);
  assert.equal(isEditableTarget(undefined), false);
});

test('copy, cut and select-all shortcuts are stopped outside form fields', () => {
  assert.equal(shortcut({ key: 'c' }), true);
  assert.equal(shortcut({ key: 'C' }), true);
  assert.equal(shortcut({ key: 'x' }), true);
  assert.equal(shortcut({ key: 'a' }), true);

  // Cmd on macOS/iOS.
  assert.equal(shortcut({ key: 'c', ctrlKey: false, metaKey: true }), true);
});

test('the shortcut guard never touches a form field or an unrelated key', () => {
  assert.equal(shortcut({ isEditable: true }), false);
  assert.equal(shortcut({ key: 'v' }), false);
  assert.equal(shortcut({ key: 'c', ctrlKey: false }), false);
  assert.equal(shortcut({ key: 'c', altKey: true }), false);
});
