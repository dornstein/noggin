// AUTO-SYNCED FROM engine/skills.mjs — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// Built-in noggin skills and 3-layer skill resolution
// (This noggin > All my noggins > Built-in).
//
// Pure data + helpers with no host or filesystem dependencies so the engine,
// MCP server, Copilot extension, CLI, and UI can all share one source of truth.

/** @typedef {'noggin' | 'item' | 'both'} SkillScope */
/** @typedef {'builtin' | 'user' | 'noggin'} SkillLayer */

/**
 * @typedef {object} NogginSkill
 * @property {string} name
 * @property {string} description
 * @property {SkillScope} scope
 * @property {SkillAppliesTo} [appliesTo]
 * @property {string} body
 */

/**
 * Which items a skill is offered on. A condition left out doesn't matter;
 * every condition given must match.
 * @typedef {object} SkillAppliesTo
 * @property {readonly ('draft' | 'pending' | 'in_progress' | 'done')[]} [status]
 * @property {boolean} [waiting]
 * @property {boolean} [paused]
 * @property {boolean} [archived]
 */

/**
 * @typedef {NogginSkill & { layer: SkillLayer }} ResolvedNogginSkill
 */

/** @type {readonly SkillScope[]} */
export const SKILL_SCOPES = Object.freeze(['noggin', 'item', 'both']);

/** Valid skill slug: lowercase alphanumeric runs separated by single hyphens. */
export const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Maximum allowed length of a skill name. */
export const MAX_SKILL_NAME_LENGTH = 64;

const SKILL_LINE_BREAK = /[\r\n]/;

const APPLIES_TO_STATUSES = Object.freeze(['draft', 'pending', 'in_progress', 'done']);
const APPLIES_TO_FLAGS = Object.freeze(['waiting', 'paused', 'archived']);

/**
 * Validate a skill's `appliesTo`. Returns undefined when it sets no
 * conditions. Throws when it's malformed or could never match an item.
 *
 * @param {unknown} raw
 * @returns {SkillAppliesTo | undefined}
 */
export function normalizeSkillAppliesTo(raw) {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('skill appliesTo must be an object');
  }
  for (const key of Object.keys(raw)) {
    if (key !== 'status' && !APPLIES_TO_FLAGS.includes(key)) {
      throw new Error(`skill appliesTo has unknown condition '${key}'; use status, ${APPLIES_TO_FLAGS.join(', ')}`);
    }
  }
  const out = {};
  if (raw.status !== undefined) {
    if (!Array.isArray(raw.status) || raw.status.length === 0 || !raw.status.every((s) => APPLIES_TO_STATUSES.includes(s))) {
      throw new Error(`skill appliesTo.status must list one or more of: ${APPLIES_TO_STATUSES.join(', ')}`);
    }
    const status = APPLIES_TO_STATUSES.filter((s) => raw.status.includes(s));
    if (status.length < APPLIES_TO_STATUSES.length) out.status = status;
  }
  for (const flag of APPLIES_TO_FLAGS) {
    if (raw[flag] === undefined) continue;
    if (typeof raw[flag] !== 'boolean') throw new Error(`skill appliesTo.${flag} must be true or false`);
    out[flag] = raw[flag];
  }
  if (out.status?.length === 1 && out.status[0] === 'done') {
    const never = out.waiting ? 'waiting' : out.paused ? 'paused' : null;
    if (never) throw new Error(`skill appliesTo can never match: a done item is never ${never}`);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * True when `skill` should be offered on `item`. This decides where a skill
 * shows, not whether it may run.
 *
 * @param {{ appliesTo?: SkillAppliesTo }} skill
 * @param {{ status: string, waiting?: boolean, paused?: boolean, archived?: boolean }} item
 * @returns {boolean}
 */
export function skillAppliesTo(skill, item) {
  const rule = skill.appliesTo;
  if (!rule) return true;
  if (rule.status && !rule.status.includes(item.status)) return false;
  return APPLIES_TO_FLAGS.every((flag) => rule[flag] === undefined || rule[flag] === (item[flag] === true));
}

/**
 * One-line form of `appliesTo` (e.g. `pending or in_progress, not waiting`),
 * or '' when the skill applies to every item. Equal rules give equal text.
 * @param {SkillAppliesTo | undefined} appliesTo
 * @returns {string}
 */
export function formatSkillAppliesTo(appliesTo) {
  if (!appliesTo) return '';
  return [
    ...(appliesTo.status ? [APPLIES_TO_STATUSES.filter((s) => appliesTo.status.includes(s)).join(' or ')] : []),
    ...APPLIES_TO_FLAGS.filter((f) => appliesTo[f] !== undefined).map((f) => (appliesTo[f] ? f : `not ${f}`)),
  ].join(', ');
}

function cloneAppliesTo(appliesTo) {
  return { ...appliesTo, ...(appliesTo.status ? { status: [...appliesTo.status] } : {}) };
}

/**
 * True when `name` is a valid lowercase kebab-case skill slug (1–64 chars).
 * @param {unknown} name
 * @returns {boolean}
 */
export function isValidSkillName(name) {
  return typeof name === 'string'
    && name.length >= 1
    && name.length <= MAX_SKILL_NAME_LENGTH
    && SKILL_NAME_PATTERN.test(name);
}

/**
 * True when `name` matches one of the shipped built-in skills (case-insensitive).
 * @param {unknown} name
 * @returns {boolean}
 */
export function isBuiltinSkillName(name) {
  const needle = normalizeLookupName(name);
  return Boolean(needle) && BUILTIN_SKILLS.some((s) => s.name.toLowerCase() === needle);
}

/**
 * Validate and normalize a raw skill record. Throws a descriptive `Error`
 * when invalid (callers in the engine wrap this in `NogginError`).
 *
 * @param {unknown} raw
 * @param {{ defaultScope?: SkillScope }} [opts]
 * @returns {NogginSkill}
 */
export function normalizeSkill(raw, { defaultScope } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('skill must be an object');
  }
  if (typeof raw.name !== 'string') {
    throw new Error('skill name must be a string');
  }
  const name = raw.name.trim();
  if (!isValidSkillName(name)) {
    throw new Error(`skill name '${name}' must be lowercase kebab-case (a-z, 0-9, hyphens; 1-${MAX_SKILL_NAME_LENGTH} chars)`);
  }
  const rawDesc = raw.description === undefined ? '' : raw.description;
  if (typeof rawDesc !== 'string') {
    throw new Error('skill description must be a string');
  }
  const description = rawDesc.trim();
  if (SKILL_LINE_BREAK.test(description)) {
    throw new Error('skill description must be one line');
  }
  const scope = raw.scope === undefined && defaultScope !== undefined ? defaultScope : raw.scope;
  if (!SKILL_SCOPES.includes(scope)) {
    throw new Error(`skill scope must be one of: ${SKILL_SCOPES.join(', ')}`);
  }
  if (typeof raw.body !== 'string' || !raw.body.trim()) {
    throw new Error('skill body must be a non-empty string');
  }
  const body = raw.body.trim();
  const appliesTo = normalizeSkillAppliesTo(raw.appliesTo);
  if (appliesTo && scope === 'noggin') {
    throw new Error('skill appliesTo needs scope item or both; a noggin skill has no item to match');
  }
  return { name, description, scope, ...(appliesTo ? { appliesTo } : {}), body };
}

/**
 * Deep structural equality between two skill arrays.
 * @param {readonly NogginSkill[] | undefined} a
 * @param {readonly NogginSkill[] | undefined} b
 * @returns {boolean}
 */
export function skillsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    if (
      al[i].name !== bl[i].name
      || al[i].description !== bl[i].description
      || al[i].scope !== bl[i].scope
      || formatSkillAppliesTo(al[i].appliesTo) !== formatSkillAppliesTo(bl[i].appliesTo)
      || al[i].body !== bl[i].body
    ) return false;
  }
  return true;
}

/**
 * Clone an array of skill records.
 * @param {readonly NogginSkill[] | undefined} list
 * @returns {NogginSkill[]}
 */
export function cloneSkills(list) {
  return (list || []).map((s) => ({
    name: s.name,
    description: s.description,
    scope: s.scope,
    ...(s.appliesTo ? { appliesTo: cloneAppliesTo(s.appliesTo) } : {}),
    body: s.body,
  }));
}

const STATUS_BODY = `Produce a clear, scannable Markdown status report from the target noggin (or the specified item/branch).

## Steps

1. **Read the tree with history.** Call \`noggin_show\` with \`withHistory: true\` (plus \`key\` and \`withDescendants: true\` when scoped to a specific item or branch). Omit \`archived\` items (\`excludeStates: ["archived"]\`) unless the user explicitly asks to include archived work. Keep \`done\` items visible so recent completions are captured.
2. **Apply any user filters.** Honor any window, focus area, audience, or output path the user mentioned (for example "last 24h", "this week", "exec summary", or a file path). If no time window is specified, highlight activity from the last 7 days (or the most recent wave of activity if the noggin is quieter).
3. **Synthesize — don't dump raw logs.** Structure the report cleanly:
   - **Headline**: 1–2 sentences summarizing what moved forward, what is actively in flight, and the biggest blocker or risk.
   - **Completed**: items finished in the window, with a short outcome from their notes when helpful.
   - **In progress**: active (\`◑\`) items and where each stands based on its latest notes.
   - **Waiting / blocked / paused**: waiting (\`⊖\`) items with what they depend on; include paused (\`⦷\`) items only when relevant to the scope.
   - **Up next**: the highest-priority ready (\`○\`) items.
4. **Formatting rules.**
   - Reference items by outline path and title (e.g., \`33.2 Increment 1: Built-in skills live in chat\`), not raw internal keys unless the user asks for keys.
   - Omit empty sections rather than printing "None" placeholders everywhere.
   - If the user supplied an output file path, write the Markdown document there; otherwise present it directly in chat.
5. **Notify in the noggin.** Call \`noggin_notify\` with the 1-line headline in \`summary\` and the Markdown report in \`body\` (anchored to \`itemKey\` when branch-scoped, or omitted for the whole noggin).`;

const PLAN_BODY = `Review any partial plan and surrounding context for a target noggin item, resolve gaps with the user, and build out the plan directly in the noggin.

## Steps

1. **Identify and inspect the target item.**
   - If the user gave an item key, call \`noggin_show\` with \`key\`, \`withDescendants: true\`, and \`withNotes: true\`.
   - If the user gave an outline path or title (or omitted the target), call \`noggin_show\` (excluding \`done\` and \`archived\`) to locate the item, then inspect it with \`withDescendants: true\` and \`withNotes: true\`. If the target is ambiguous, ask which item they want planned before mutating the noggin.
2. **Ground the plan in real context.**
   - Review existing child items, prerequisites, notes, and attachments on the target item and its surrounding branch.
   - Read attached files/URLs and directly relevant workspace files (code, docs, specs, or existing plans) so the plan reflects actual architecture, constraints, and prior decisions rather than generic boilerplate.
3. **Assess what is already planned vs. what is missing.**
   - Identify what is already covered and where gaps, ambiguities, risks, or open design decisions remain (unclear goals or scope boundaries, missing prerequisites, oversized/vague tasks, or missing verification/validation expectations).
   - If consequential product, scope, or design decisions need human input before locking in a plan, ask concise, specific questions (with concrete recommended defaults) — and post them via \`noggin_notify\` with concrete \`reply\` choices rather than guessing silently. When enough context already exists to form a solid plan, go ahead and build it out in the noggin while calling out assumptions and open decisions explicitly.
4. **Build out or refine the plan in the noggin.**
   - Follow noggin's item bar: each child item should outlive a single turn, represent a real increment, design area, investigation, decision, dependency, or substantive validation step. Keep tiny mechanical steps ("run tests", "fix import") out of the noggin.
   - Build on existing children rather than duplicating them; never delete items that have notes or children without asking the user first.
   - Give each item a specific, outcome-oriented title. Record non-obvious scope boundaries, approach decisions, or acceptance/validation criteria in concise \`notes\`, attach relevant files/docs with \`attachments\`, and wire real ordering constraints with \`%ref\` handles and \`prerequisites\` (leaving independent tasks unblocked).
   - Use \`draft\` status for speculative items or items awaiting a decision when appropriate, and prefer one atomic \`noggin_add\` call (\`into: <targetKey>\`, \`items: [...]\`) when adding multiple siblings or a subtree.
5. **Report back and notify.** Summarize the resulting plan briefly, highlight open questions, assumptions, or items awaiting human input, and post a \`noggin_notify\` card on the target item with the summary and clear next-step choices (for example \`Start build\` as a \`reply\` choice or wrap-up actions).`;

const BUILD_BODY = `Implement a target noggin item (and its subtree), verifying plan readiness first and keeping the noggin up to date as you build.

## Steps

1. **Identify and inspect the target item.**
   - If the user gave an item key, call \`noggin_show\` with \`key\`, \`withDescendants: true\`, and \`withNotes: true\`.
   - If the user gave an outline path or title (or omitted the target), call \`noggin_show\` (excluding \`done\` and \`archived\`) to locate the item, then inspect it with \`withDescendants: true\` and \`withNotes: true\`. If the target is ambiguous, ask which item they want built before starting.
   - Read attached files/URLs and inspect the relevant workspace code so you understand the current state on disk.
2. **Assess plan readiness before editing code.**
   Evaluate whether the item and its subtree are clear and unblocked enough to implement safely:
   - **Ready**: the goal, scope, and approach are clear from the item, subtree, notes, attachments, and codebase, with no blocking open prerequisites or unresolved high-impact decisions. Proceed to step 3.
   - **Partially ready**: part of the slice is clear and unblocked, while other subtasks are \`draft\`, \`waiting\`, or still fuzzy. Briefly explain what is ready vs. open. If there is a clean, self-contained unblocked increment, either confirm with the user or implement only the unambiguous part — never guess silently through consequential design choices.
   - **Incomplete or blocked**: the item is still a vague stub or \`draft\` without clear intent/acceptance criteria, is \`paused\`, or has blocking open prerequisites or unresolved decisions. **Stop before editing code**, summarize concisely what is missing or blocking, and call \`noggin_notify\` on the item with concrete \`reply\` choices (e.g., clarify the open questions, run \`plan\` first, or proceed under stated assumptions) so the user can unblock it cleanly.
3. **Build iteratively and keep the noggin current.**
   - Mark the target item (and the specific child item you are actively building) \`in_progress\` via \`noggin_edit\`.
   - Work through ready child items in prerequisite order (or implement the leaf item directly). Keep fine-grained execution steps in your own todo list rather than cluttering the noggin.
   - Run targeted verification (tests, typecheck, or build covering your changes) as you implement each increment.
   - As you progress, mark finished child items \`done\` (\`noggin_done\`), record non-obvious decisions, caveats, or verification results in concise notes (\`noggin_note\`), and capture newly discovered bugs, follow-ups, or blockers as child items (wiring prerequisites if they block current work).
   - If you hit an unexpected blocker or design decision mid-build, add a prerequisite item for it, leave a brief handoff note on the blocked item, and post a \`noggin_notify\` question with concrete \`reply\` choices rather than working around it silently.
4. **Wrap up and notify.**
   - Mark the target item \`done\` once it and its required children are complete and verified; if manual verification or follow-up items remain, leave the parent open and state clearly what is left.
   - Summarize what was built, what was verified, and any remaining items, and post a \`noggin_notify\` wrap-up card on the target item (offering a primary \`close_and_archive\` / \`close_item\` button if left open for user verification, or \`archive_session\` when nested and already closed).`;

const VALIDATE_BODY = `Validate a target noggin item and its subtree against existing validation criteria or derived checks, and record concrete outcomes in the noggin.

## Steps

1. **Identify and inspect the target item and full subtree.**
   - If the user gave an item key, call \`noggin_show\` with \`key\`, \`withDescendants: true\`, and \`withNotes: true\`.
   - If the user gave an outline path or title (or omitted the target), call \`noggin_show\` (excluding \`archived\`) to locate the item, then inspect it with \`withDescendants: true\` and \`withNotes: true\`. Keep \`done\` children visible so completed work is validated too. If the target is ambiguous, ask which item they want validated.
   - Read attached files/URLs and inspect the actual workspace artifacts or changes backing the slice (e.g., source files, tests, docs, \`git status\` / \`git diff\`).
2. **Collect existing validation steps — or derive a validation plan.**
   - **Use what's already in the slice first:** look for explicit validation or testing child items, acceptance criteria in notes, attached specs, or linked test checklists.
   - **Fill in missing coverage:** when no validation steps exist (or existing ones leave obvious gaps), derive a focused, risk-based checklist from what the item and subtree claim to deliver — covering functional requirements, edge cases, regressions, automated checks (tests, typecheck, build, lint), and any manual/interactive checks that require a human or live environment.
   - If acceptance criteria are too ambiguous to judge pass/fail meaningfully, briefly ask the user to confirm what matters most before running heavy checks.
3. **Execute every check you can verify directly.**
   - Run relevant automated tests, builds, typechecks, linters, smoke checks, and direct code/artifact reviews against each criterion.
   - Verify actual behavior and concrete evidence rather than trusting item statuses alone. Clearly mark anything you could not run or observe directly (e.g., manual UX checks, external systems, skipped suites) as **Not verified** instead of passing.
4. **Record outcomes in the noggin.**
   - Mark explicit validation child items \`done\` only when they pass (adding a short note with what was run and observed when useful).
   - For failures, regressions, or missing requirements: add clear, reproducible notes on the affected item(s), or add concrete child items under the target (and wire them as prerequisites if they block completion). If a \`done\` item fails validation, reopen it or flag the discrepancy explicitly.
   - **Do not silently rewrite code to fix failures** unless the user asked you to validate and fix; report the findings and ask whether they want you to fix them (or hand off to \`build\`).
5. **Report and notify the validation verdict.**
   - Lead with an overall verdict: **Passed**, **Passed with caveats** (e.g., manual checks remaining), or **Failed**.
   - List each validation check with its status and evidence (command/output or artifact checked), any manual checks needed from the user, and any follow-up items recorded in the noggin.
   - Post a \`noggin_notify\` card on the target item with the verdict in \`summary\` and check results in \`body\` — offering wrap-up (\`close_and_archive\` / \`close_item\` if still open) when passed, or \`Fix failures\` (\`reply\`) vs. \`Keep open\` when failed.`;

const EXPLAIN_BODY = `Provide a brief, scannable explanation (10–40 lines) of a target noggin item and its subtree.

## Steps

1. **Identify and inspect the target item and its subtree.**
   - If the user gave an item key, call \`noggin_show\` with \`key\`, \`withDescendants: true\`, and \`withNotes: true\`.
   - If the user gave an outline path or title (or omitted the target), call \`noggin_show\` (excluding \`archived\`) to locate the item, then inspect it with \`withDescendants: true\` and \`withNotes: true\`. If the target is ambiguous, ask which item they want explained.
2. **Pull only the extra context needed.**
   - Use the item's parent context, prerequisites, notes, and attachments to understand why it exists and how it fits in.
   - Glance at attached or directly referenced workspace files only when needed to clarify what the item is about — avoid an exhaustive codebase dive.
3. **Write a concise explanation (10–40 lines).**
   - Aim for **10–40 lines** total (shorter for a simple leaf item, closer to 40 lines for a rich subtree). Synthesize rather than dumping the raw tree or note log:
     - **What & why**: 1–3 sentences on the goal and how it fits into its parent branch.
     - **Where it stands**: current state, what is done vs. in flight, and any open prerequisites, blockers, or pauses.
     - **Key parts & decisions**: a few short bullets covering major child areas and important decisions or constraints from notes/attachments (omit if there are none).
     - **Next up**: 1–3 concrete next steps or open questions.
   - Reference items by outline path and title rather than raw internal keys unless asked.
   - **Read-only**: do not modify the noggin or edit workspace files.
4. **Notify in the noggin.** Call \`noggin_notify\` on the target item with the 1-line takeaway in \`summary\` and the explanation in \`body\`.`;

const CLOSE_BODY = `Review a target noggin item and its subtree to help close it out cleanly — checking for forgotten work, confirming what happened matches what was described, and applying the appropriate status changes.

## Steps

1. **Identify and inspect the target item and full subtree.**
   - If the user gave an item key, call \`noggin_show\` with \`key\`, \`withDescendants: true\`, and \`withHistory: true\`.
   - If the user gave an outline path or title (or omitted the target), call \`noggin_show\` (excluding \`archived\`) to locate the item, then inspect it with \`withDescendants: true\` and \`withHistory: true\`. Keep \`done\` children visible so completed work is reviewed too. If the target is ambiguous, ask which item they want closed out.
   - Review every child, prerequisite, note, and attachment in the slice.
2. **Check for forgotten or pending work.**
   - Inspect all still-open children (\`draft\`, \`ready\`, \`in_progress\`, \`waiting\`, \`paused\`), open prerequisites, deferred follow-ups or open questions mentioned in notes, and any loose ends in the workspace (e.g., uncommitted changes, TODOs, missing docs/tests, or referenced artifacts).
   - Distinguish **blocking gaps** (core parts of the item that were missed or left unfinished) from **separable follow-ups** (nice-to-haves or distinct future tasks that can be split out or deferred so this item can close).
3. **Confirm what was described is what actually happened.**
   - Spot-check the actual workspace artifacts, code, docs, tests, or linked outputs referenced by the item and its notes to confirm the delivered result matches the title, intent, and recorded decisions rather than relying on status labels alone.
   - Note any scope changes, partial completions, or child items that were superseded or dropped rather than completed.
4. **Apply appropriate status changes.**
   - **Nominal closeout**: when the item and its children are verified complete with no open judgment calls, mark completed children and the target item \`done\` via \`noggin_done\`, adding a concise closing note only when the outcome, evidence, or scope shift isn't obvious from the title.
   - **Gaps or judgment calls**: when work appears unfinished, superseded, or ambiguous (e.g., whether to finish a leftover child, split out a follow-up item, pause/archive a dropped item, or close with caveats), do not force-close incomplete or ambiguous items — present your findings and recommended status changes and post a \`noggin_notify\` card on the target item with concrete \`reply\` choices so the user can confirm.
   - Never delete items with notes or children without asking the user first; prefer \`done\` (with a clarifying note), \`paused\`, or \`archived\` when appropriate.
5. **Report and notify the closeout summary.**
   - Summarize what was confirmed (with concrete evidence), which items were marked \`done\` or updated, and any remaining open, deferred, or split-out items, and post a \`noggin_notify\` card on the target item with the closeout outcome.`;

/** @type {readonly ResolvedNogginSkill[]} */
export const BUILTIN_SKILLS = Object.freeze([
  Object.freeze({
    name: 'status',
    description: 'Summarize recent completions, active work, blockers, and next steps from the noggin (or a branch) as a Markdown status report.',
    scope: 'both',
    layer: 'builtin',
    body: STATUS_BODY,
  }),
  Object.freeze({
    name: 'plan',
    description: 'Review existing context and partial plans for a noggin item, fill in gaps with the user, and build out the plan in the noggin.',
    scope: 'item',
    appliesTo: { status: ['draft', 'pending', 'in_progress'], archived: false },
    layer: 'builtin',
    body: PLAN_BODY,
  }),
  Object.freeze({
    name: 'build',
    description: 'Implement a noggin item (and its subtree), verifying plan readiness first and keeping noggin status and notes current as you build.',
    scope: 'item',
    appliesTo: { status: ['pending', 'in_progress'], waiting: false, paused: false, archived: false },
    layer: 'builtin',
    body: BUILD_BODY,
  }),
  Object.freeze({
    name: 'validate',
    description: 'Validate a noggin item and its subtree against existing validation steps or derived checks, and record concrete outcomes in the noggin.',
    scope: 'item',
    appliesTo: { status: ['in_progress', 'done'], archived: false },
    layer: 'builtin',
    body: VALIDATE_BODY,
  }),
  Object.freeze({
    name: 'close',
    description: 'Review an item and its subtree for closeout — checking for forgotten work, confirming outcomes match what was described, and applying the right status updates.',
    scope: 'item',
    appliesTo: { status: ['pending', 'in_progress'], archived: false },
    layer: 'builtin',
    body: CLOSE_BODY,
  }),
  Object.freeze({
    name: 'explain',
    description: 'Explain a noggin item and its subtree concisely (10–40 lines), summarizing intent, current state, key details, and next steps.',
    scope: 'item',
    layer: 'builtin',
    body: EXPLAIN_BODY,
  }),
]);

function normalizeLookupName(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^\/+/, '').replace(/^noggin:/i, '').toLowerCase();
}

function toResolved(raw, layer) {
  if (!raw || typeof raw !== 'object') return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const description = typeof raw.description === 'string' ? raw.description.trim() : '';
  const body = typeof raw.body === 'string' ? raw.body.trim() : '';
  const scope = SKILL_SCOPES.includes(raw.scope) ? raw.scope : 'noggin';
  if (!name || !body) return null;
  let appliesTo;
  if (scope !== 'noggin') {
    try { appliesTo = normalizeSkillAppliesTo(raw.appliesTo); } catch { /* malformed: offer it everywhere */ }
  }
  return Object.freeze({ name, description, scope, ...(appliesTo ? { appliesTo } : {}), body, layer });
}

/**
 * Resolve skills across all three layers with precedence:
 *   This noggin (`noggin`) > All my noggins (`user`) > Built-in (`builtin`).
 *
 * Order is deterministic: noggin skills first, then user skills, then built-ins
 * (each keeping its own declaration order).
 *
 * @param {{ nogginSkills?: readonly NogginSkill[], userSkills?: readonly NogginSkill[] }} [sources]
 * @returns {ResolvedNogginSkill[]}
 */
export function resolveSkills({ nogginSkills = [], userSkills = [] } = {}) {
  const seen = new Set();
  const out = [];
  const layers = [
    ['noggin', nogginSkills],
    ['user', userSkills],
    ['builtin', BUILTIN_SKILLS],
  ];
  for (const [layer, list] of layers) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const resolved = layer === 'builtin' ? entry : toResolved(entry, layer);
      if (!resolved) continue;
      const key = resolved.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(resolved);
    }
  }
  return out;
}

/**
 * Find one skill by name (case-insensitive; strips leading `/` or `noggin:`).
 * Accepts either a pre-resolved skills array or a `{ nogginSkills, userSkills }` source map.
 *
 * @param {string} name
 * @param {readonly ResolvedNogginSkill[] | { nogginSkills?: readonly NogginSkill[], userSkills?: readonly NogginSkill[] }} [skillsOrSources]
 * @returns {ResolvedNogginSkill | undefined}
 */
export function findSkill(name, skillsOrSources) {
  const needle = normalizeLookupName(name);
  if (!needle) return undefined;
  const skills = Array.isArray(skillsOrSources)
    ? skillsOrSources
    : resolveSkills(skillsOrSources);
  return skills.find((s) => s.name.toLowerCase() === needle);
}

/**
 * Human-readable scope label.
 * @param {SkillScope} scope
 * @returns {string}
 */
export function formatSkillScope(scope) {
  if (scope === 'both') return 'noggin & item';
  if (scope === 'item') return 'item';
  return 'noggin';
}

/**
 * Scope plus any item conditions, e.g. `item; applies to: pending, not waiting`.
 * @param {Pick<NogginSkill, 'scope' | 'appliesTo'>} skill
 * @returns {string}
 */
export function formatSkillReach(skill) {
  const appliesTo = formatSkillAppliesTo(skill.appliesTo);
  return `${formatSkillScope(skill.scope)}${appliesTo ? `; applies to: ${appliesTo}` : ''}`;
}

/**
 * Compact catalog markdown injected into agent context by hooks.
 * @param {readonly ResolvedNogginSkill[]} skills
 * @returns {string}
 */
export function formatSkillCatalog(skills) {
  if (!Array.isArray(skills) || skills.length === 0) return '';
  const rows = skills.map((s) => {
    const desc = s.description ? ` — ${s.description}` : '';
    return `- \`${s.name}\` (${s.layer}, scope: ${formatSkillReach(s)})${desc}`;
  });
  return [
    '## Noggin skills',
    'On-demand skills available for this noggin. When the user asks for one of these workflows (or invokes `/noggin-skill`), call `noggin_skill` with `name` to load its full instructions before executing.',
    ...(skills.some((s) => s.appliesTo)
      ? ['"Applies to" says which items a skill is meant for. Don\'t suggest it on other items, but run it if the user asks for it by name.']
      : []),
    rows.join('\n'),
  ].join('\n\n');
}

/**
 * Full skill markdown returned by `noggin_skill` when loading a specific skill.
 * @param {ResolvedNogginSkill} skill
 * @returns {string}
 */
export function formatSkillMarkdown(skill) {
  const meta = [
    `# Noggin skill: ${skill.name}`,
    `Layer: ${skill.layer} | Scope: ${formatSkillReach(skill)}`,
  ];
  if (skill.description) meta.push(skill.description);
  return `${meta.join('\n')}\n\n${skill.body}`;
}

/**
 * Stable signature for detecting changes to the skill catalog (used by hooks
 * to re-inject context when skills are added, edited, or removed).
 * @param {readonly ResolvedNogginSkill[]} skills
 * @returns {string}
 */
export function skillCatalogSignature(skills) {
  if (!Array.isArray(skills) || skills.length === 0) return '';
  return skills.map((s) => `${s.layer}:${s.name}:${formatSkillReach(s)}:${s.description}`).join('\n');
}
