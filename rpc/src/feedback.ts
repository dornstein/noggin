// Where "Send feedback" goes: noggin's feedback form on GitHub, with the
// app details filled in. The form's file name and its `app` field come from
// .github/ISSUE_TEMPLATE/feedback.yml, so keep the two in step.

const FORM_URL = 'https://github.com/dornstein/noggin/issues/new?template=feedback.yml';

/**
 * @public
 * The address for sending feedback. `appDetails` is all that's filled in,
 * e.g. `['noggin 1.2.3', 'Desktop app', 'Windows']`.
 */
export function feedbackUrl(appDetails: readonly string[]): string {
  return `${FORM_URL}&${new URLSearchParams({ app: appDetails.join(', ') }).toString()}`;
}
