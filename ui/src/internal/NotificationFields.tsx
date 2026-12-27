// The questions in a notification, as a small form. Every question but a `text`
// one also takes the user's own words, and none has to be answered.

import { useId, type KeyboardEvent } from 'react';
import {
  MAX_NOTIFICATION_CHOICES,
  type NogginNotification,
  type NogginNotificationField,
  type NogginNotificationFieldOption,
  type NogginNotificationValue,
} from '@noggin/settings';
import { ComposerInput, type ComposerInputProps } from './ComposerInput';

/** What's filled in for one question. */
export interface FieldDraft {
  /** Values of the picked options. */
  readonly picked: readonly string[];
  /** The user's own words. */
  readonly own: string;
}

const YES_NO: readonly NogginNotificationFieldOption[] = [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }];

const optionsOf = (field: NogginNotificationField) => (field.type === 'boolean' ? YES_NO : field.options ?? []);
const isTyped = (field: NogginNotificationField) => field.type === 'text' || field.type === 'number';

/** The one question whose answers fit on buttons, if that's all the notification asks. */
export function buttonField({ fields = [] }: Pick<NogginNotification, 'fields'>): NogginNotificationField | undefined {
  const [field] = fields;
  if (fields.length !== 1 || !field || isTyped(field) || field.type === 'multiselect') return undefined;
  return optionsOf(field).length <= MAX_NOTIFICATION_CHOICES ? field : undefined;
}

/** The answers to a {@link buttonField} question, one per button. */
export function buttonsOf(field: NogginNotificationField) {
  return optionsOf(field).map((option) => ({
    option,
    value: valueOf(field, { picked: [option.value], own: '' })!,
    isDefault: String(field.default) === option.value,
  }));
}

export function defaultDraft(field: NogginNotificationField): FieldDraft {
  if (field.default === undefined) return { picked: [], own: '' };
  const values = (Array.isArray(field.default) ? field.default : [field.default]).map(String);
  if (isTyped(field)) return { picked: [], own: values.join(', ') };
  const known = new Set(optionsOf(field).map((o) => o.value));
  const picked = values.filter((v) => known.has(v));
  return {
    picked: field.type === 'multiselect' ? picked : picked.slice(0, 1),
    own: values.filter((v) => !known.has(v)).join(', '),
  };
}

/** The answer to one question, or undefined if it's been left unanswered. */
export function valueOf(field: NogginNotificationField, { picked, own }: FieldDraft): NogginNotificationValue | undefined {
  const typed = own.trim();
  if (field.type === 'multiselect') {
    const values = [...picked, ...(typed ? [typed] : [])];
    return values.length > 0 ? values : undefined;
  }
  const value = typed || picked[0];
  if (value === undefined) return undefined;
  if (field.type === 'boolean' && (value === 'true' || value === 'false')) return value === 'true';
  if (field.type === 'number' && Number.isFinite(Number(value))) return Number(value);
  return value;
}

export interface NotificationFieldsProps {
  fields: readonly NogginNotificationField[];
  draftOf: (field: NogginNotificationField) => FieldDraft;
  onChange: (field: NogginNotificationField, draft: FieldDraft) => void;
  onSend: () => void;
  submitOn: NonNullable<ComposerInputProps['submitOn']>;
  disabled: boolean;
}

export function NotificationFields({ fields, draftOf, onChange, onSend, submitOn, disabled }: NotificationFieldsProps) {
  // For the inputs that aren't composers, which handle this themselves.
  const sendOnEnter = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    if (submitOn === 'mod+enter' && !e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    onSend();
  };
  return (
    <div className="noggin-notif-fields" onKeyDown={sendOnEnter}>
      {fields.map((field) => (
        <Field key={field.name} field={field} draft={draftOf(field)} onChange={(draft) => onChange(field, draft)} onSend={onSend} submitOn={submitOn} disabled={disabled} />
      ))}
    </div>
  );
}

function Field({ field, draft, onChange, onSend, submitOn, disabled }: Pick<NotificationFieldsProps, 'onSend' | 'submitOn' | 'disabled'> & {
  field: NogginNotificationField;
  draft: FieldDraft;
  onChange: (draft: FieldDraft) => void;
}) {
  const id = useId();
  const label = field.label ?? field.name;
  const help = field.description && field.description !== label ? field.description : undefined;
  const helpId = help ? `${id}-help` : undefined;
  const helpEl = help && <div id={helpId} className="noggin-notif-field-help">{help}</div>;

  if (isTyped(field)) {
    const input = {
      id,
      className: 'noggin-notif-field-input',
      value: draft.own,
      disabled,
      'aria-describedby': helpId,
    };
    const type = (own: string) => onChange({ picked: [], own });
    return (
      <div className="noggin-notif-field">
        <label htmlFor={id} className="noggin-notif-field-label">{label}</label>
        {helpEl}
        {field.type === 'number'
          ? <input type="text" inputMode="decimal" {...input} onChange={(e) => type(e.target.value)} />
          : <ComposerInput {...input} onChange={type} onSubmit={onSend} submitOn={submitOn} />}
      </div>
    );
  }

  const isMany = field.type === 'multiselect';
  const pick = (value: string, isPicked: boolean) => {
    if (!isMany) onChange({ picked: [value], own: '' });
    else onChange({ ...draft, picked: optionsOf(field).map((o) => o.value).filter((v) => (v === value ? isPicked : draft.picked.includes(v))) });
  };
  return (
    <fieldset className="noggin-notif-field" disabled={disabled} aria-describedby={helpId}>
      <legend className="noggin-notif-field-label">{label}</legend>
      {helpEl}
      <div className="noggin-notif-field-options">
        {optionsOf(field).map((option) => (
          <label key={option.value} className="noggin-notif-field-option">
            <input
              type={isMany ? 'checkbox' : 'radio'}
              name={id}
              checked={draft.picked.includes(option.value)}
              onChange={(e) => pick(option.value, e.target.checked)}
            />
            <span>
              {option.label ?? option.value}
              {option.description && <span className="noggin-notif-field-help"> {option.description}</span>}
            </span>
          </label>
        ))}
      </div>
      <ComposerInput
        className="noggin-notif-field-input"
        aria-label={`Your own answer: ${label}`}
        placeholder={isMany ? 'Add your own…' : 'Or type your own…'}
        value={draft.own}
        onChange={(own) => onChange({ picked: isMany || !own ? draft.picked : [], own })}
        onSubmit={onSend}
        submitOn={submitOn}
      />
    </fieldset>
  );
}
