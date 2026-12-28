// The text box used wherever the user writes something to add or send. It wraps,
// grows with its text up to a limit, and takes line breaks. Whatever goes around
// it (border, buttons) is up to its user.

import { forwardRef, useLayoutEffect, useState, type RefObject, type TextareaHTMLAttributes } from 'react';
import { cn } from '../cn';

export interface ComposerInputProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'onSubmit' | 'onKeyDown' | 'rows'> {
  value: string;
  onChange: (text: string) => void;
  /** `withModifier` is true for Ctrl/Cmd+Enter. */
  onSubmit: (withModifier: boolean) => void;
  /** Escape. Without it, Escape does nothing here. */
  onCancel?: () => void;
  /** Shift+Enter, for a box that doesn't take line breaks. */
  onLineBreak?: () => void;
  /** Backspace pressed with nothing left to delete. */
  onBackspaceEmpty?: () => void;
  /** `mod+enter` makes Enter alone a line break, for a box that's one of several to fill in. */
  submitOn?: 'enter' | 'mod+enter';
  /** From {@link useComposerMultiline}, when the layout around the box depends on it. */
  multiline?: boolean;
}

export const ComposerInput = forwardRef<HTMLTextAreaElement, ComposerInputProps>(function ComposerInput(
  { value, onChange, onSubmit, onCancel, onLineBreak, onBackspaceEmpty, submitOn = 'enter', multiline, className, ...rest },
  ref,
) {
  return (
    <textarea
      {...rest}
      ref={ref}
      rows={1}
      className={cn(
        'noggin-composer-input',
        multiline === false && 'is-one-line',
        multiline && 'is-multiline',
        className,
      )}
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        // Enter and Escape belong to the input method while it's composing a character.
        if (e.nativeEvent.isComposing) return;
        const withModifier = e.ctrlKey || e.metaKey;
        if (e.key === 'Enter' && !e.shiftKey && (withModifier || submitOn === 'enter')) {
          e.preventDefault();
          onSubmit(withModifier);
        } else if (e.key === 'Enter' && e.shiftKey && onLineBreak) {
          e.preventDefault();
          onLineBreak();
        } else if (e.key === 'Backspace' && !value && !e.repeat && onBackspaceEmpty) {
          e.preventDefault();
          onBackspaceEmpty();
        } else if (e.key === 'Escape' && onCancel) {
          e.preventDefault();
          onCancel();
        }
      }}
    />
  );
});

/**
 * Whether the text has passed one line, so the box can be given more room. It
 * then stays true until the box is empty: the text might fit on one line again
 * at the wider width, and would flip back and forth.
 *
 * `slidingRef` is an element whose width is animated as the box appears.
 * `layout` is anything else that changes how wide the box is.
 */
export function useComposerMultiline(
  inputRef: RefObject<HTMLTextAreaElement | null>,
  text: string,
  slidingRef?: RefObject<HTMLElement | null>,
  layout?: unknown,
): boolean {
  const [multiline, setMultiline] = useState(false);
  useLayoutEffect(() => {
    if (!text) {
      setMultiline(false);
      return;
    }
    if (multiline) return;
    if (text.includes('\n')) {
      setMultiline(true);
      return;
    }
    const measure = () => {
      const el = inputRef.current;
      if (el && el.scrollWidth > el.clientWidth) setMultiline(true);
    };
    // The box is too narrow to judge by until it has finished sliding open.
    const sliding = slidingRef?.current?.getAnimations?.()
      .find((a) => (a as CSSTransition).transitionProperty === 'width');
    if (!sliding) {
      measure();
      return;
    }
    let current = true;
    void sliding.finished.then(() => { if (current) measure(); }, () => {});
    return () => { current = false; };
  }, [text, multiline, inputRef, slidingRef, layout]);
  return multiline;
}
