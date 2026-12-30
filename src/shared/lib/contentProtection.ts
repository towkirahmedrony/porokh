/**
 * Content protection for screens whose text must not be copied
 * (an active exam, a question-bank reader).
 *
 * CSS (`user-select: none`) is the first line of defence, but it is not enough
 * on its own: a selection made before the lock is still in the clipboard range,
 * keyboard shortcuts still reach the clipboard, and the Android WebView still
 * raises its long-press menu for images and links. The DOM listeners here close
 * those gaps and are installed for exactly as long as the lock is held.
 *
 * Form fields are never affected: a student must be able to type, select and
 * paste inside an input or textarea while an exam is running.
 */

/** Class the CSS reads; toggled on `<html>` while a lock is held. */
export const CONTENT_PROTECTED_CLASS = 'pk-content-protected';

/**
 * Events that produce a selection, a clipboard write or the long-press menu on
 * desktop browsers, mobile browsers and the Android WebView.
 */
const BLOCKED_EVENTS = [
  'selectstart',
  'copy',
  'cut',
  'contextmenu',
  'dragstart',
] as const;

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** Keys whose Ctrl/Cmd shortcut copies, cuts or selects protected text. */
const COPY_KEYS = new Set(['c', 'x', 'a']);

export interface EditableTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
}

/**
 * True when the event happened inside something the user is allowed to edit,
 * so protection must stand aside (typing, selecting and pasting in a field).
 */
export const isEditableTarget = (target: unknown): boolean => {
  if (!target || typeof target !== 'object') return false;

  const element = target as EditableTargetLike;
  const tag = typeof element.tagName === 'string' ? element.tagName.toUpperCase() : '';
  if (EDITABLE_TAGS.has(tag)) return true;

  return element.isContentEditable === true;
};

export interface CopyShortcutInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isEditable: boolean;
}

/** Whether a keydown is a clipboard/select-all shortcut that must be stopped. */
export const shouldBlockCopyShortcut = (input: CopyShortcutInput): boolean => {
  if (input.isEditable) return false;
  if (input.altKey) return false;
  if (!input.ctrlKey && !input.metaKey) return false;

  return COPY_KEYS.has(input.key.toLowerCase());
};

const blockEvent = (event: Event): void => {
  if (isEditableTarget(event.target)) return;
  event.preventDefault();
};

const blockShortcut = (event: Event): void => {
  const keyboard = event as KeyboardEvent;
  if (
    shouldBlockCopyShortcut({
      key: keyboard.key ?? '',
      ctrlKey: keyboard.ctrlKey,
      metaKey: keyboard.metaKey,
      altKey: keyboard.altKey,
      isEditable: isEditableTarget(event.target),
    })
  ) {
    event.preventDefault();
  }
};

let lockCount = 0;

const install = (): void => {
  if (typeof document === 'undefined') return;

  document.documentElement.classList.add(CONTENT_PROTECTED_CLASS);

  for (const type of BLOCKED_EVENTS) {
    document.addEventListener(type, blockEvent, { capture: true, passive: false });
  }
  document.addEventListener('keydown', blockShortcut, {
    capture: true,
    passive: false,
  });
};

const uninstall = (): void => {
  if (typeof document === 'undefined') return;

  document.documentElement.classList.remove(CONTENT_PROTECTED_CLASS);

  for (const type of BLOCKED_EVENTS) {
    document.removeEventListener(type, blockEvent, true);
  }
  document.removeEventListener('keydown', blockShortcut, true);
};

/**
 * Take the lock. Reference counted so overlapping owners (an exam page and the
 * global exit guard, or two mounted exam surfaces) cannot release each other's
 * protection. Returns the idempotent release function.
 */
export const acquireContentProtection = (): (() => void) => {
  lockCount += 1;
  if (lockCount === 1) install();

  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) uninstall();
  };
};

export const isContentProtected = (): boolean => lockCount > 0;

/** Test-only reset: the listeners are only installed when a DOM exists. */
export const resetContentProtectionForTests = (): void => {
  if (lockCount > 0) uninstall();
  lockCount = 0;
};
