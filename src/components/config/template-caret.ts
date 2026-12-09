/**
 * The shared caret-insertion seam for template-identifier chips (#109, #215, #216).
 *
 * The Agent tab's system prompt and the Scoring tab's Assessment criteria both
 * need the same interaction: capture the field's last caret, insert the identifier
 * snippet there (or append when the field was never focused), then restore focus
 * and the caret after the snippet so repeated chip clicks advance. Keeping the
 * dance here means the two fields cannot drift about where an insertion lands.
 */

import { insertTemplateVariable } from "@/lib/conversation-template";

export interface CaretSelection {
  start: number;
  end: number;
}

/** The field's current selection, or null when it is not mounted. */
export function captureCaret(textarea: HTMLTextAreaElement | null): CaretSelection | null {
  if (!textarea) return null;
  return { start: textarea.selectionStart, end: textarea.selectionEnd };
}

/**
 * Inserts one identifier at the remembered caret, then moves focus and the caret
 * just past the inserted snippet.
 */
export function insertTemplateVariableIntoTextarea(args: {
  textarea: HTMLTextAreaElement | null;
  selection: CaretSelection | null;
  /** The field's current value. */
  value: string;
  name: string;
  onChange: (value: string) => void;
  /** Called with the post-insertion caret, for the caller's remembered selection. */
  onCaret?: (selection: CaretSelection) => void;
}): void {
  const inserted = insertTemplateVariable(args.value, args.name, args.selection);
  args.onChange(inserted.text);
  requestAnimationFrame(() => {
    const textarea = args.textarea;
    if (!textarea) return;
    textarea.focus();
    textarea.setSelectionRange(inserted.caret, inserted.caret);
    // Record the caret after focus and the range are set: focus() fires the
    // textarea's onFocus handler, which reads the stale selection and would
    // otherwise clobber the advancing caret on repeated chip clicks (#109).
    args.onCaret?.({ start: inserted.caret, end: inserted.caret });
  });
}
