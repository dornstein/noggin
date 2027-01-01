#!/usr/bin/env node
// AUTO-GENERATED BUNDLE — DO NOT EDIT.
// Source: cli/noggin.mjs (+ inlined deps).
// Rebuild: node scripts/sync-skill.mjs

var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// engine/skills.mjs
function normalizeSkillAppliesTo(raw) {
  if (raw === void 0) return void 0;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("skill appliesTo must be an object");
  }
  for (const key of Object.keys(raw)) {
    if (key !== "status" && !APPLIES_TO_FLAGS.includes(key)) {
      throw new Error(`skill appliesTo has unknown condition '${key}'; use status, ${APPLIES_TO_FLAGS.join(", ")}`);
    }
  }
  const out = {};
  if (raw.status !== void 0) {
    if (!Array.isArray(raw.status) || raw.status.length === 0 || !raw.status.every((s) => APPLIES_TO_STATUSES.includes(s))) {
      throw new Error(`skill appliesTo.status must list one or more of: ${APPLIES_TO_STATUSES.join(", ")}`);
    }
    const status = APPLIES_TO_STATUSES.filter((s) => raw.status.includes(s));
    if (status.length < APPLIES_TO_STATUSES.length) out.status = status;
  }
  for (const flag of APPLIES_TO_FLAGS) {
    if (raw[flag] === void 0) continue;
    if (typeof raw[flag] !== "boolean") throw new Error(`skill appliesTo.${flag} must be true or false`);
    out[flag] = raw[flag];
  }
  if (out.status?.length === 1 && out.status[0] === "done") {
    const never = out.waiting ? "waiting" : out.paused ? "paused" : null;
    if (never) throw new Error(`skill appliesTo can never match: a done item is never ${never}`);
  }
  return Object.keys(out).length > 0 ? out : void 0;
}
function formatSkillAppliesTo(appliesTo) {
  if (!appliesTo) return "";
  return [
    ...appliesTo.status ? [APPLIES_TO_STATUSES.filter((s) => appliesTo.status.includes(s)).join(" or ")] : [],
    ...APPLIES_TO_FLAGS.filter((f) => appliesTo[f] !== void 0).map((f) => appliesTo[f] ? f : `not ${f}`)
  ].join(", ");
}
function cloneAppliesTo(appliesTo) {
  return { ...appliesTo, ...appliesTo.status ? { status: [...appliesTo.status] } : {} };
}
function isValidSkillName(name) {
  return typeof name === "string" && name.length >= 1 && name.length <= MAX_SKILL_NAME_LENGTH && SKILL_NAME_PATTERN.test(name);
}
function isBuiltinSkillName(name) {
  const needle = normalizeLookupName(name);
  return Boolean(needle) && BUILTIN_SKILLS.some((s) => s.name.toLowerCase() === needle);
}
function normalizeSkill(raw, { defaultScope } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("skill must be an object");
  }
  if (typeof raw.name !== "string") {
    throw new Error("skill name must be a string");
  }
  const name = raw.name.trim();
  if (!isValidSkillName(name)) {
    throw new Error(`skill name '${name}' must be lowercase kebab-case (a-z, 0-9, hyphens; 1-${MAX_SKILL_NAME_LENGTH} chars)`);
  }
  const rawDesc = raw.description === void 0 ? "" : raw.description;
  if (typeof rawDesc !== "string") {
    throw new Error("skill description must be a string");
  }
  const description = rawDesc.trim();
  if (SKILL_LINE_BREAK.test(description)) {
    throw new Error("skill description must be one line");
  }
  const scope = raw.scope === void 0 && defaultScope !== void 0 ? defaultScope : raw.scope;
  if (!SKILL_SCOPES.includes(scope)) {
    throw new Error(`skill scope must be one of: ${SKILL_SCOPES.join(", ")}`);
  }
  if (typeof raw.body !== "string" || !raw.body.trim()) {
    throw new Error("skill body must be a non-empty string");
  }
  const body = raw.body.trim();
  const appliesTo = normalizeSkillAppliesTo(raw.appliesTo);
  if (appliesTo && scope === "noggin") {
    throw new Error("skill appliesTo needs scope item or both; a noggin skill has no item to match");
  }
  return { name, description, scope, ...appliesTo ? { appliesTo } : {}, body };
}
function skillsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    if (al[i].name !== bl[i].name || al[i].description !== bl[i].description || al[i].scope !== bl[i].scope || formatSkillAppliesTo(al[i].appliesTo) !== formatSkillAppliesTo(bl[i].appliesTo) || al[i].body !== bl[i].body) return false;
  }
  return true;
}
function cloneSkills(list) {
  return (list || []).map((s) => ({
    name: s.name,
    description: s.description,
    scope: s.scope,
    ...s.appliesTo ? { appliesTo: cloneAppliesTo(s.appliesTo) } : {},
    body: s.body
  }));
}
function normalizeLookupName(raw) {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/^\/+/, "").replace(/^noggin:/i, "").toLowerCase();
}
function toResolved(raw, layer) {
  if (!raw || typeof raw !== "object") return null;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  const body = typeof raw.body === "string" ? raw.body.trim() : "";
  const scope = SKILL_SCOPES.includes(raw.scope) ? raw.scope : "noggin";
  if (!name || !body) return null;
  let appliesTo;
  if (scope !== "noggin") {
    try {
      appliesTo = normalizeSkillAppliesTo(raw.appliesTo);
    } catch {
    }
  }
  return Object.freeze({ name, description, scope, ...appliesTo ? { appliesTo } : {}, body, layer });
}
function resolveSkills({ nogginSkills = [], userSkills = [] } = {}) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  const layers = [
    ["noggin", nogginSkills],
    ["user", userSkills],
    ["builtin", BUILTIN_SKILLS]
  ];
  for (const [layer, list] of layers) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const resolved = layer === "builtin" ? entry : toResolved(entry, layer);
      if (!resolved) continue;
      const key = resolved.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(resolved);
    }
  }
  return out;
}
function findSkill(name, skillsOrSources) {
  const needle = normalizeLookupName(name);
  if (!needle) return void 0;
  const skills = Array.isArray(skillsOrSources) ? skillsOrSources : resolveSkills(skillsOrSources);
  return skills.find((s) => s.name.toLowerCase() === needle);
}
function formatSkillScope(scope) {
  if (scope === "both") return "noggin & item";
  if (scope === "item") return "item";
  return "noggin";
}
function formatSkillReach(skill) {
  const appliesTo = formatSkillAppliesTo(skill.appliesTo);
  return `${formatSkillScope(skill.scope)}${appliesTo ? `; applies to: ${appliesTo}` : ""}`;
}
function formatSkillMarkdown(skill) {
  const meta = [
    `# Noggin skill: ${skill.name}`,
    `Layer: ${skill.layer} | Scope: ${formatSkillReach(skill)}`
  ];
  if (skill.description) meta.push(skill.description);
  return `${meta.join("\n")}

${skill.body}`;
}
var SKILL_SCOPES, SKILL_NAME_PATTERN, MAX_SKILL_NAME_LENGTH, SKILL_LINE_BREAK, APPLIES_TO_STATUSES, APPLIES_TO_FLAGS, STATUS_BODY, PLAN_BODY, BUILD_BODY, VALIDATE_BODY, EXPLAIN_BODY, CLOSE_BODY, BUILTIN_SKILLS;
var init_skills = __esm({
  "engine/skills.mjs"() {
    SKILL_SCOPES = Object.freeze(["noggin", "item", "both"]);
    SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
    MAX_SKILL_NAME_LENGTH = 64;
    SKILL_LINE_BREAK = /[\r\n]/;
    APPLIES_TO_STATUSES = Object.freeze(["draft", "pending", "in_progress", "done"]);
    APPLIES_TO_FLAGS = Object.freeze(["waiting", "paused", "archived"]);
    STATUS_BODY = `Produce a clear, scannable Markdown status report from the target noggin (or the specified item/branch).

## Steps

1. **Read the tree with history.** Call \`noggin_show\` with \`withHistory: true\` (plus \`key\` and \`withDescendants: true\` when scoped to a specific item or branch). Omit \`archived\` items (\`excludeStates: ["archived"]\`) unless the user explicitly asks to include archived work. Keep \`done\` items visible so recent completions are captured.
2. **Apply any user filters.** Honor any window, focus area, audience, or output path the user mentioned (for example "last 24h", "this week", "exec summary", or a file path). If no time window is specified, highlight activity from the last 7 days (or the most recent wave of activity if the noggin is quieter).
3. **Synthesize \u2014 don't dump raw logs.** Structure the report cleanly:
   - **Headline**: 1\u20132 sentences summarizing what moved forward, what is actively in flight, and the biggest blocker or risk.
   - **Completed**: items finished in the window, with a short outcome from their notes when helpful.
   - **In progress**: active (\`\u25D1\`) items and where each stands based on its latest notes.
   - **Waiting / blocked / paused**: waiting (\`\u2296\`) items with what they depend on; include paused (\`\u29B7\`) items only when relevant to the scope.
   - **Up next**: the highest-priority ready (\`\u25CB\`) items.
4. **Formatting rules.**
   - Reference items by outline path and title (e.g., \`33.2 Increment 1: Built-in skills live in chat\`), not raw internal keys unless the user asks for keys.
   - Omit empty sections rather than printing "None" placeholders everywhere.
   - If the user supplied an output file path, write the Markdown document there; otherwise present it directly in chat.
5. **Notify in the noggin.** Call \`noggin_notify\` with the 1-line headline in \`summary\` and the Markdown report in \`body\` (anchored to \`itemKey\` when branch-scoped, or omitted for the whole noggin).`;
    PLAN_BODY = `Review any partial plan and surrounding context for a target noggin item, resolve gaps with the user, and build out the plan directly in the noggin.

## Steps

1. **Identify and inspect the target item.**
   - If the user gave an item key, call \`noggin_show\` with \`key\`, \`withDescendants: true\`, and \`withNotes: true\`.
   - If the user gave an outline path or title (or omitted the target), call \`noggin_show\` (excluding \`done\` and \`archived\`) to locate the item, then inspect it with \`withDescendants: true\` and \`withNotes: true\`. If the target is ambiguous, ask which item they want planned before mutating the noggin.
2. **Ground the plan in real context.**
   - Review existing child items, prerequisites, notes, and attachments on the target item and its surrounding branch.
   - Read attached files/URLs and directly relevant workspace files (code, docs, specs, or existing plans) so the plan reflects actual architecture, constraints, and prior decisions rather than generic boilerplate.
3. **Assess what is already planned vs. what is missing.**
   - Identify what is already covered and where gaps, ambiguities, risks, or open design decisions remain (unclear goals or scope boundaries, missing prerequisites, oversized/vague tasks, or missing verification/validation expectations).
   - If consequential product, scope, or design decisions need human input before locking in a plan, ask concise, specific questions (with concrete recommended defaults) \u2014 and post them via \`noggin_notify\` with concrete \`reply\` choices rather than guessing silently. When enough context already exists to form a solid plan, go ahead and build it out in the noggin while calling out assumptions and open decisions explicitly.
4. **Build out or refine the plan in the noggin.**
   - Follow noggin's item bar: each child item should outlive a single turn, represent a real increment, design area, investigation, decision, dependency, or substantive validation step. Keep tiny mechanical steps ("run tests", "fix import") out of the noggin.
   - Build on existing children rather than duplicating them; never delete items that have notes or children without asking the user first.
   - Give each item a specific, outcome-oriented title. Record non-obvious scope boundaries, approach decisions, or acceptance/validation criteria in concise \`notes\`, attach relevant files/docs with \`attachments\`, and wire real ordering constraints with \`%ref\` handles and \`prerequisites\` (leaving independent tasks unblocked).
   - Use \`draft\` status for speculative items or items awaiting a decision when appropriate, and prefer one atomic \`noggin_add\` call (\`into: <targetKey>\`, \`items: [...]\`) when adding multiple siblings or a subtree.
5. **Report back and notify.** Summarize the resulting plan briefly, highlight open questions, assumptions, or items awaiting human input, and post a \`noggin_notify\` card on the target item with the summary and clear next-step choices (for example \`Start build\` as a \`reply\` choice or wrap-up actions).`;
    BUILD_BODY = `Implement a target noggin item (and its subtree), verifying plan readiness first and keeping the noggin up to date as you build.

## Steps

1. **Identify and inspect the target item.**
   - If the user gave an item key, call \`noggin_show\` with \`key\`, \`withDescendants: true\`, and \`withNotes: true\`.
   - If the user gave an outline path or title (or omitted the target), call \`noggin_show\` (excluding \`done\` and \`archived\`) to locate the item, then inspect it with \`withDescendants: true\` and \`withNotes: true\`. If the target is ambiguous, ask which item they want built before starting.
   - Read attached files/URLs and inspect the relevant workspace code so you understand the current state on disk.
2. **Assess plan readiness before editing code.**
   Evaluate whether the item and its subtree are clear and unblocked enough to implement safely:
   - **Ready**: the goal, scope, and approach are clear from the item, subtree, notes, attachments, and codebase, with no blocking open prerequisites or unresolved high-impact decisions. Proceed to step 3.
   - **Partially ready**: part of the slice is clear and unblocked, while other subtasks are \`draft\`, \`waiting\`, or still fuzzy. Briefly explain what is ready vs. open. If there is a clean, self-contained unblocked increment, either confirm with the user or implement only the unambiguous part \u2014 never guess silently through consequential design choices.
   - **Incomplete or blocked**: the item is still a vague stub or \`draft\` without clear intent/acceptance criteria, is \`paused\`, or has blocking open prerequisites or unresolved decisions. **Stop before editing code**, summarize concisely what is missing or blocking, and call \`noggin_notify\` on the item with concrete \`reply\` choices (e.g., clarify the open questions, run \`plan\` first, or proceed under stated assumptions) so the user can unblock it cleanly.
3. **Build iteratively and keep the noggin current.**
   - Mark the target item (and the specific child item you are actively building) \`in_progress\` via \`noggin_edit\`.
   - Work through ready child items in prerequisite order (or implement the leaf item directly). Keep fine-grained execution steps in your own todo list rather than cluttering the noggin.
   - Run targeted verification (tests, typecheck, or build covering your changes) as you implement each increment.
   - As you progress, mark finished child items \`done\` (\`noggin_done\`), record non-obvious decisions, caveats, or verification results in concise notes (\`noggin_note\`), and capture newly discovered bugs, follow-ups, or blockers as child items (wiring prerequisites if they block current work).
   - If you hit an unexpected blocker or design decision mid-build, add a prerequisite item for it, leave a brief handoff note on the blocked item, and post a \`noggin_notify\` question with concrete \`reply\` choices rather than working around it silently.
4. **Wrap up and notify.**
   - Mark the target item \`done\` once it and its required children are complete and verified; if manual verification or follow-up items remain, leave the parent open and state clearly what is left.
   - Summarize what was built, what was verified, and any remaining items, and post a \`noggin_notify\` wrap-up card on the target item (offering a primary wrap-up button if left open for user verification).`;
    VALIDATE_BODY = `Validate a target noggin item and its subtree against existing validation criteria or derived checks, and record concrete outcomes in the noggin.

## Steps

1. **Identify and inspect the target item and full subtree.**
   - If the user gave an item key, call \`noggin_show\` with \`key\`, \`withDescendants: true\`, and \`withNotes: true\`.
   - If the user gave an outline path or title (or omitted the target), call \`noggin_show\` (excluding \`archived\`) to locate the item, then inspect it with \`withDescendants: true\` and \`withNotes: true\`. Keep \`done\` children visible so completed work is validated too. If the target is ambiguous, ask which item they want validated.
   - Read attached files/URLs and inspect the actual workspace artifacts or changes backing the slice (e.g., source files, tests, docs, \`git status\` / \`git diff\`).
2. **Collect existing validation steps \u2014 or derive a validation plan.**
   - **Use what's already in the slice first:** look for explicit validation or testing child items, acceptance criteria in notes, attached specs, or linked test checklists.
   - **Fill in missing coverage:** when no validation steps exist (or existing ones leave obvious gaps), derive a focused, risk-based checklist from what the item and subtree claim to deliver \u2014 covering functional requirements, edge cases, regressions, automated checks (tests, typecheck, build, lint), and any manual/interactive checks that require a human or live environment.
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
   - Post a \`noggin_notify\` card on the target item with the verdict in \`summary\` and check results in \`body\` \u2014 offering wrap-up if still open when passed, or \`Fix failures\` (\`reply\`) vs. \`Keep open\` when failed.`;
    EXPLAIN_BODY = `Provide a brief, scannable explanation (10\u201340 lines) of a target noggin item and its subtree.

## Steps

1. **Identify and inspect the target item and its subtree.**
   - If the user gave an item key, call \`noggin_show\` with \`key\`, \`withDescendants: true\`, and \`withNotes: true\`.
   - If the user gave an outline path or title (or omitted the target), call \`noggin_show\` (excluding \`archived\`) to locate the item, then inspect it with \`withDescendants: true\` and \`withNotes: true\`. If the target is ambiguous, ask which item they want explained.
2. **Pull only the extra context needed.**
   - Use the item's parent context, prerequisites, notes, and attachments to understand why it exists and how it fits in.
   - Glance at attached or directly referenced workspace files only when needed to clarify what the item is about \u2014 avoid an exhaustive codebase dive.
3. **Write a concise explanation (10\u201340 lines).**
   - Aim for **10\u201340 lines** total (shorter for a simple leaf item, closer to 40 lines for a rich subtree). Synthesize rather than dumping the raw tree or note log:
     - **What & why**: 1\u20133 sentences on the goal and how it fits into its parent branch.
     - **Where it stands**: current state, what is done vs. in flight, and any open prerequisites, blockers, or pauses.
     - **Key parts & decisions**: a few short bullets covering major child areas and important decisions or constraints from notes/attachments (omit if there are none).
     - **Next up**: 1\u20133 concrete next steps or open questions.
   - Reference items by outline path and title rather than raw internal keys unless asked.
   - **Read-only**: do not modify the noggin or edit workspace files.
4. **Notify in the noggin.** Call \`noggin_notify\` on the target item with the 1-line takeaway in \`summary\` and the explanation in \`body\`.`;
    CLOSE_BODY = `Review a target noggin item and its subtree to help close it out cleanly \u2014 checking for forgotten work, confirming what happened matches what was described, and applying the appropriate status changes.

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
   - **Gaps or judgment calls**: when work appears unfinished, superseded, or ambiguous (e.g., whether to finish a leftover child, split out a follow-up item, pause/archive a dropped item, or close with caveats), do not force-close incomplete or ambiguous items \u2014 present your findings and recommended status changes and post a \`noggin_notify\` card on the target item with concrete \`reply\` choices so the user can confirm.
   - Never delete items with notes or children without asking the user first; prefer \`done\` (with a clarifying note), \`paused\`, or \`archived\` when appropriate.
5. **Report and notify the closeout summary.**
   - Summarize what was confirmed (with concrete evidence), which items were marked \`done\` or updated, and any remaining open, deferred, or split-out items, and post a \`noggin_notify\` card on the target item with the closeout outcome.`;
    BUILTIN_SKILLS = Object.freeze([
      Object.freeze({
        name: "status",
        description: "Summarize recent completions, active work, blockers, and next steps from the noggin (or a branch) as a Markdown status report.",
        scope: "both",
        layer: "builtin",
        body: STATUS_BODY
      }),
      Object.freeze({
        name: "plan",
        description: "Review existing context and partial plans for a noggin item, fill in gaps with the user, and build out the plan in the noggin.",
        scope: "item",
        appliesTo: { status: ["draft", "pending", "in_progress"], archived: false },
        layer: "builtin",
        body: PLAN_BODY
      }),
      Object.freeze({
        name: "build",
        description: "Implement a noggin item (and its subtree), verifying plan readiness first and keeping noggin status and notes current as you build.",
        scope: "item",
        appliesTo: { status: ["pending", "in_progress"], waiting: false, paused: false, archived: false },
        layer: "builtin",
        body: BUILD_BODY
      }),
      Object.freeze({
        name: "validate",
        description: "Validate a noggin item and its subtree against existing validation steps or derived checks, and record concrete outcomes in the noggin.",
        scope: "item",
        appliesTo: { status: ["in_progress", "done"], archived: false },
        layer: "builtin",
        body: VALIDATE_BODY
      }),
      Object.freeze({
        name: "close",
        description: "Review an item and its subtree for closeout \u2014 checking for forgotten work, confirming outcomes match what was described, and applying the right status updates.",
        scope: "item",
        appliesTo: { status: ["pending", "in_progress"], archived: false },
        layer: "builtin",
        body: CLOSE_BODY
      }),
      Object.freeze({
        name: "explain",
        description: "Explain a noggin item and its subtree concisely (10\u201340 lines), summarizing intent, current state, key details, and next steps.",
        scope: "item",
        layer: "builtin",
        body: EXPLAIN_BODY
      })
    ]);
  }
});

// engine/noggin-api.mjs
var noggin_api_exports = {};
__export(noggin_api_exports, {
  COLLABORATOR_ICONS: () => COLLABORATOR_ICONS,
  JSON_SCHEMA_VERSION: () => JSON_SCHEMA_VERSION,
  LEGACY_PERSON_ID: () => LEGACY_PERSON_ID,
  NogginError: () => NogginError,
  RESPONSE_ENVELOPE_VERSION: () => RESPONSE_ENVELOPE_VERSION,
  SCHEMA_VERSION: () => SCHEMA_VERSION,
  STATE_MARKS: () => STATE_MARKS,
  applyOps: () => applyOps,
  bindNogginVerbs: () => bindNogginVerbs,
  buildView: () => buildView,
  childrenOf: () => childrenOf,
  countChangesBy: () => countChangesBy,
  createQueue: () => createQueue,
  diffDocuments: () => diffDocuments,
  documentsEqual: () => documentsEqual,
  emailPersonId: () => emailPersonId,
  formatAddResult: () => formatAddResult,
  formatDeleteResult: () => formatDeleteResult,
  formatError: () => formatError,
  formatErrorText: () => formatErrorText,
  formatSuccess: () => formatSuccess,
  formatTarget: () => formatTarget,
  formatTree: () => formatTree,
  freezeDocument: () => freezeDocument,
  isAssociatedWith: () => isAssociatedWith,
  isLink: () => isLink,
  isPersonId: () => isPersonId,
  newKey: () => newKey,
  normalizeDocument: () => normalizeDocument,
  normalizeHistoryEntry: () => normalizeHistoryEntry,
  normalizeItemHistory: () => normalizeItemHistory,
  openNoggin: () => openNoggin,
  parsePersonId: () => parsePersonId,
  pathOf: () => pathOf,
  providers: () => providers,
  resolvePath: () => resolvePath,
  runTransactionPlan: () => runTransactionPlan,
  tryResolvePath: () => tryResolvePath,
  validateDocument: () => validateDocument,
  verbs: () => verbs
});
function randomBytesHex(n) {
  const gc = globalThis.crypto;
  if (gc && typeof gc.getRandomValues === "function") {
    const buf = new Uint8Array(n);
    gc.getRandomValues(buf);
    let s = "";
    for (let i = 0; i < n; i++) s += buf[i].toString(16).padStart(2, "0");
    return s;
  }
  throw new Error("randomBytesHex: globalThis.crypto.getRandomValues is unavailable. Node 20+ or a modern browser is required.");
}
function isDone(item) {
  return !!item && item.status === "done";
}
function isArchived(item) {
  return !!item && item.archived === true;
}
function usage(code, message, data) {
  throw new NogginError(message, { code, exitCode: 2, data });
}
function runtime(code, message, data) {
  throw new NogginError(message, { code, exitCode: 1, data });
}
function nowIso(ctx) {
  const n = ctx && ctx.now;
  const d = typeof n === "function" ? n() : n || /* @__PURE__ */ new Date();
  return d.toISOString();
}
function newKey(ctx) {
  if (ctx && typeof ctx.newKey === "function") return ctx.newKey();
  const d = /* @__PURE__ */ new Date();
  const pad = (n, w = 2) => String(n).padStart(w, "0");
  const slug = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
  const hex = randomBytesHex(3);
  return `i-${slug}-${hex}`;
}
function nextCollaboratorColor(collaborators) {
  const active = collaborators.filter((c) => !c.archived && c.color !== null);
  const used = new Set(active.map((c) => c.color));
  for (let i = 0; i < COLLABORATOR_COLOR_COUNT; i++) {
    if (!used.has(i)) return i;
  }
  return active.length % COLLABORATOR_COLOR_COUNT;
}
function defaultCollaboratorColor(id, others) {
  return id === LEGACY_PERSON_ID ? null : nextCollaboratorColor(others);
}
function cleanCollaboratorName(value) {
  if (typeof value !== "string") return void 0;
  const cleaned = value.replace(/[\r\n]+/g, " ").trim();
  return cleaned || void 0;
}
function normalizeCollaborator(entry) {
  if (!entry || typeof entry !== "object") usage("invalid-document", "collaborator entry must be an object");
  if (typeof entry.id !== "string" || !entry.id.trim()) usage("invalid-document", "collaborator id must be a non-empty string");
  if (entry.color !== null && (!Number.isInteger(entry.color) || entry.color < 0)) {
    usage("invalid-document", "collaborator color must be a non-negative integer or null", { id: entry.id });
  }
  if (entry.icon !== void 0 && typeof entry.icon !== "string") {
    usage("invalid-document", "collaborator icon must be a string when present", { id: entry.id });
  }
  if (entry.name !== void 0 && typeof entry.name !== "string") {
    usage("invalid-document", "collaborator name must be a string when present", { id: entry.id });
  }
  if (entry.archived !== void 0 && typeof entry.archived !== "boolean") {
    usage("invalid-document", "collaborator archived must be a boolean when present", { id: entry.id });
  }
  const name = cleanCollaboratorName(entry.name);
  const icon = typeof entry.icon === "string" && COLLABORATOR_ICON_SET.has(entry.icon) ? entry.icon : void 0;
  return {
    id: entry.id,
    ...name ? { name } : {},
    color: entry.color,
    ...icon ? { icon } : {},
    ...entry.archived === true ? { archived: true } : {}
  };
}
function normalizeTimestamp(raw, code, label) {
  const timestamp = raw instanceof Date ? raw.toISOString() : raw;
  if (typeof timestamp !== "string" || !RFC3339_DATE_TIME.test(timestamp)) {
    usage(code, `${label} timestamp must be an RFC 3339 date-time`, { timestamp: timestamp == null ? null : String(timestamp) });
  }
  return timestamp;
}
function normalizeKeyList(raw, field) {
  if (raw === void 0) return void 0;
  if (!Array.isArray(raw) || !raw.every((k) => typeof k === "string" && k)) {
    usage("invalid-history", `history ${field} must be a list of item keys`);
  }
  return raw.length > 0 ? [...raw] : void 0;
}
function normalizeParentKey(raw, field) {
  if (raw === null || raw === void 0) return null;
  if (typeof raw !== "string" || !raw) {
    usage("invalid-history", `history ${field} must be an item key or null`);
  }
  return raw;
}
function normalizePosition(raw, field) {
  if (raw === void 0) return void 0;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1) {
    usage("invalid-history", `history ${field} must be a positive integer`);
  }
  return raw;
}
function normalizeHistoryEntry(entry) {
  if (!entry || typeof entry !== "object") usage("invalid-history", "invalid history entry");
  const timestamp = normalizeTimestamp(entry.timestamp, "invalid-history", "history entry");
  const kind = entry.kind;
  if (typeof kind !== "string" || !HISTORY_KINDS.has(kind)) {
    usage("invalid-history", `unknown history kind: ${String(kind)}`, { kind: kind == null ? null : String(kind) });
  }
  const by = typeof entry.by === "string" && entry.by.trim() ? entry.by.trim() : void 0;
  const base = { timestamp, ...by ? { by } : {}, kind };
  switch (kind) {
    case "created":
    case "description":
    case "deleted":
    case "restored":
      return base;
    case "note":
      if (entry.text === void 0) usage("invalid-history", "note history entry requires text");
      return { ...base, text: String(entry.text) };
    case "status": {
      if (!STATUSES.includes(entry.to)) usage("invalid-history", "status history entry requires valid `to` status");
      if (entry.from !== void 0 && !STATUSES.includes(entry.from)) {
        usage("invalid-history", "status history entry has invalid `from` status");
      }
      return { ...base, ...entry.from !== void 0 ? { from: entry.from } : {}, to: entry.to };
    }
    case "paused":
      if (typeof entry.paused !== "boolean") usage("invalid-history", "paused history entry requires boolean `paused`");
      return { ...base, paused: entry.paused };
    case "archived":
      if (typeof entry.archived !== "boolean") usage("invalid-history", "archived history entry requires boolean `archived`");
      return { ...base, archived: entry.archived };
    case "renamed":
      if (typeof entry.from !== "string" || typeof entry.to !== "string") {
        usage("invalid-history", "renamed history entry requires string `from` and `to`");
      }
      return { ...base, from: entry.from, to: entry.to };
    case "moved": {
      const fromParentKey = normalizeParentKey(entry.fromParentKey, "fromParentKey");
      const toParentKey = normalizeParentKey(entry.toParentKey, "toParentKey");
      const fromPosition = normalizePosition(entry.fromPosition, "fromPosition");
      const toPosition = normalizePosition(entry.toPosition, "toPosition");
      return {
        ...base,
        fromParentKey,
        toParentKey,
        ...fromPosition !== void 0 ? { fromPosition } : {},
        ...toPosition !== void 0 ? { toPosition } : {}
      };
    }
    case "prerequisites": {
      const added = normalizeKeyList(entry.added, "added");
      const removed = normalizeKeyList(entry.removed, "removed");
      return {
        ...base,
        ...added ? { added } : {},
        ...removed ? { removed } : {}
      };
    }
    case "attachments": {
      const added = normalizeKeyList(entry.added, "added");
      const removed = normalizeKeyList(entry.removed, "removed");
      return {
        ...base,
        ...added ? { added } : {},
        ...removed ? { removed } : {}
      };
    }
    case "linked":
    case "unlinked":
      return { ...base, parentKey: normalizeParentKey(entry.parentKey, "parentKey") };
    default:
      usage("invalid-history", `unknown history kind: ${String(kind)}`);
  }
}
function liftLegacyNote(note) {
  if (!note || typeof note !== "object" || note.text === void 0) {
    usage("invalid-history", "invalid legacy note object");
  }
  const timestamp = normalizeTimestamp(note.timestamp, "invalid-history", "legacy note");
  const text = String(note.text);
  switch (text.trim().toLowerCase()) {
    case "closed":
      return { timestamp, kind: "status", to: "done" };
    case "started":
      return { timestamp, kind: "status", to: "in_progress" };
    case "not started":
      return { timestamp, kind: "status", to: "pending" };
    case "reopened":
      return { timestamp, kind: "status", from: "done", to: "pending" };
    case "paused":
      return { timestamp, kind: "paused", paused: true };
    case "resumed":
      return { timestamp, kind: "paused", paused: false };
    case "restored":
      return { timestamp, kind: "restored" };
    default:
      return { timestamp, kind: "note", text };
  }
}
function normalizeItemHistory(item, fail2 = (msg, data) => usage("invalid-document", msg, data)) {
  if (Array.isArray(item.history)) {
    item.history = item.history.map(normalizeHistoryEntry);
    if ("notes" in item) delete item.notes;
    return item.history;
  }
  if (Array.isArray(item.notes)) {
    item.history = item.notes.map(liftLegacyNote);
    delete item.notes;
    return item.history;
  }
  fail2("item history must be an array", { key: item?.key });
}
function normalizeAttachment(raw, code, data) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    usage(code, "attachment must be an object with a target", data);
  }
  if (typeof raw.target !== "string") {
    usage(code, "attachment target must be a non-empty string", data);
  }
  const target = raw.target.trim();
  if (!target || LINE_BREAK.test(target)) {
    usage(code, "attachment target must be a non-empty single-line string", data);
  }
  let label;
  if (raw.label !== void 0) {
    if (typeof raw.label !== "string") {
      usage(code, "attachment label must be a string when present", data);
    }
    const trimmed = raw.label.trim();
    if (LINE_BREAK.test(trimmed)) {
      usage(code, "attachment label must be one line", data);
    }
    if (trimmed) label = trimmed;
  }
  return label !== void 0 ? { target, label } : { target };
}
function normalizeDescription(raw, code = "invalid-document", data = {}) {
  if (raw === void 0 || raw === null) return void 0;
  if (typeof raw !== "string") usage(code, "item description must be a string", data);
  const cleaned = raw.replace(/\r\n?/g, "\n").trim();
  return cleaned || void 0;
}
function normalizeAttachmentsList(raw, key) {
  if (!Array.isArray(raw)) {
    usage("invalid-document", "item attachments must be an array", { key });
  }
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const entry of raw) {
    const normalized = normalizeAttachment(entry, "invalid-document", { key });
    if (seen.has(normalized.target)) {
      usage("invalid-document", "duplicate attachment target", { key, target: normalized.target });
    }
    seen.add(normalized.target);
    out.push(normalized);
  }
  return out;
}
function attachmentsOf(item) {
  return item && !isLinkEntry(item) && Array.isArray(item.attachments) ? item.attachments : [];
}
function cloneAttachments(list) {
  return (list || []).map((a) => a.label !== void 0 ? { target: a.target, label: a.label } : { target: a.target });
}
function attachmentsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    if (al[i].target !== bl[i].target) return false;
    if ((al[i].label ?? void 0) !== (bl[i].label ?? void 0)) return false;
  }
  return true;
}
function normalizeSkillEntry(raw, code, data, opts) {
  try {
    return normalizeSkill(raw, opts);
  } catch (err) {
    usage(code, err instanceof Error ? err.message : String(err), data);
  }
}
function normalizeSkillsList(raw) {
  if (!Array.isArray(raw)) {
    usage("invalid-document", "document skills must be an array");
  }
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const entry of raw) {
    const normalized = normalizeSkillEntry(entry, "invalid-document");
    const key = normalized.name.toLowerCase();
    if (seen.has(key)) {
      usage("invalid-document", "duplicate skill name", { name: normalized.name });
    }
    seen.add(key);
    out.push(normalized);
  }
  return out;
}
function normalizeDocument(doc) {
  doc.schemaVersion = SCHEMA_VERSION;
  if ("active" in doc) delete doc.active;
  if (doc.title !== void 0) {
    if (typeof doc.title !== "string") usage("invalid-document", "document title must be a string");
    const trimmed = doc.title.trim();
    if (!trimmed) delete doc.title;
    else {
      if (LINE_BREAK.test(trimmed)) usage("invalid-document", "document title must be one line");
      doc.title = trimmed;
    }
  }
  if (doc.instructions !== void 0) {
    if (typeof doc.instructions !== "string") usage("invalid-document", "document instructions must be a string");
    if (!doc.instructions) delete doc.instructions;
  }
  if (doc.skills !== void 0) {
    const normalized = normalizeSkillsList(doc.skills);
    if (normalized.length === 0) delete doc.skills;
    else doc.skills = normalized;
  }
  if (doc.collaborators !== void 0) {
    if (!Array.isArray(doc.collaborators)) usage("invalid-document", "document collaborators must be an array");
    if (doc.collaborators.length === 0) delete doc.collaborators;
    else doc.collaborators = doc.collaborators.map(normalizeCollaborator);
  }
  if (doc.deleted !== void 0) {
    if (!Array.isArray(doc.deleted)) usage("invalid-document", "document deleted must be an array");
    if (doc.deleted.length === 0) delete doc.deleted;
    else {
      for (const f of doc.deleted) {
        if (!f || typeof f !== "object" || isLinkEntry(f)) {
          usage("invalid-document", "deleted entries must be items", { key: f?.key });
        }
        normalizeItemHistory(f);
        if (f.paused === false) delete f.paused;
        if (f.archived === false) delete f.archived;
        if (f.after !== void 0) {
          if (!Array.isArray(f.after) || !f.after.every((k) => typeof k === "string" && k)) {
            usage("invalid-document", "item after must be a list of item keys", { key: f.key });
          }
          if (f.after.length === 0) delete f.after;
        }
        if (f.attachments !== void 0) {
          const normalized = normalizeAttachmentsList(f.attachments, f.key);
          if (normalized.length === 0) delete f.attachments;
          else f.attachments = normalized;
        }
        if (f.description !== void 0) {
          const normalized = normalizeDescription(f.description, "invalid-document", { key: f.key });
          if (normalized === void 0) delete f.description;
          else f.description = normalized;
        }
      }
    }
  }
  for (const f of doc.items) {
    if (isLinkEntry(f)) {
      assertLinkShape(f, (message, data) => usage("invalid-document", message, data));
      continue;
    }
    normalizeItemHistory(f);
    if ("done" in f) {
      if (f.status === void 0) f.status = f.done === true ? "done" : "pending";
      delete f.done;
    }
    if (f.paused === false) delete f.paused;
    if (f.archived === false) delete f.archived;
    if (f.after !== void 0) {
      if (!Array.isArray(f.after) || !f.after.every((k) => typeof k === "string" && k)) {
        usage("invalid-document", "item after must be a list of item keys", { key: f.key });
      }
      if (f.after.length === 0) delete f.after;
    }
    if (f.attachments !== void 0) {
      const normalized = normalizeAttachmentsList(f.attachments, f.key);
      if (normalized.length === 0) delete f.attachments;
      else f.attachments = normalized;
    }
    if (f.description !== void 0) {
      const normalized = normalizeDescription(f.description, "invalid-document", { key: f.key });
      if (normalized === void 0) delete f.description;
      else f.description = normalized;
    }
    if ("closedAt" in f) delete f.closedAt;
    if ("pushedAt" in f) delete f.pushedAt;
  }
  return doc;
}
function assertLinkShape(entry, fail2) {
  if (!entry.linkTo) fail2("link entry missing linkTo", { key: entry.key });
  for (const field of ["title", "description", "status", "paused", "archived", "history", "notes", "after", "attachments", "createdBy", "lastChangedBy", "lastChangedAt"]) {
    if (field in entry) fail2(`link entries carry no ${field}`, { key: entry.key });
  }
}
function validateDocument(doc) {
  if (!doc || !Array.isArray(doc.items)) {
    usage("invalid-document", "document items must be an array");
  }
  if (doc.title !== void 0) {
    if (typeof doc.title !== "string") usage("invalid-document", "document title must be a string");
    if (LINE_BREAK.test(doc.title)) usage("invalid-document", "document title must be one line");
  }
  if (doc.instructions !== void 0 && typeof doc.instructions !== "string") {
    usage("invalid-document", "document instructions must be a string");
  }
  if (doc.skills !== void 0) {
    normalizeSkillsList(doc.skills);
  }
  if (doc.collaborators !== void 0) {
    if (!Array.isArray(doc.collaborators)) {
      usage("invalid-document", "document collaborators must be an array");
    }
    const seenIds = /* @__PURE__ */ new Set();
    for (const c of doc.collaborators) {
      const normalized = normalizeCollaborator(c);
      if (seenIds.has(normalized.id)) {
        usage("invalid-document", "duplicate collaborator id", { id: normalized.id });
      }
      seenIds.add(normalized.id);
    }
  }
  const byKey = /* @__PURE__ */ new Map();
  for (const f of doc.items) {
    if (!f.key) usage("invalid-document", "item missing key");
    if (!KEY_PATTERN.test(f.key)) usage("invalid-document", "item key must start with a lowercase letter and use lowercase kebab-case", { key: f.key });
    if (byKey.has(f.key)) usage("invalid-document", "duplicate item key", { key: f.key });
    byKey.set(f.key, f);
  }
  const keys = byKey;
  if (doc.deleted !== void 0) {
    if (!Array.isArray(doc.deleted)) {
      usage("invalid-document", "document deleted must be an array");
    }
    const deletedKeys = /* @__PURE__ */ new Set();
    for (const f of doc.deleted) {
      if (!f || typeof f !== "object" || isLinkEntry(f)) {
        usage("invalid-document", "deleted entries must be items", { key: f?.key });
      }
      if (!f.key) usage("invalid-document", "deleted item missing key");
      if (!KEY_PATTERN.test(f.key)) usage("invalid-document", "item key must start with a lowercase letter and use lowercase kebab-case", { key: f.key });
      if (deletedKeys.has(f.key) || byKey.has(f.key)) {
        usage("invalid-document", "duplicate item key", { key: f.key });
      }
      deletedKeys.add(f.key);
    }
  }
  for (const f of doc.items) {
    if (f.parentKey != null && !keys.has(f.parentKey)) {
      usage("invalid-document", `item references unknown parent`, { key: f.key, parentKey: f.parentKey });
    }
    if (f.parentKey != null && isLinkEntry(byKey.get(f.parentKey))) {
      usage("invalid-document", "entries cannot be placed under a link", { key: f.key, parentKey: f.parentKey });
    }
    if (isLinkEntry(f)) {
      const target = byKey.get(f.linkTo);
      if (!target) usage("invalid-document", "link references unknown item", { key: f.key });
      if (isLinkEntry(target)) usage("invalid-document", "link must point at an item, not another link", { key: f.key });
      continue;
    }
    if (typeof f.title === "string" && LINE_BREAK.test(f.title)) {
      usage("invalid-document", "item title must be one line", { key: f.key });
    }
    if (!STATUSES.includes(f.status)) {
      usage("invalid-document", "item status must be draft, pending, in_progress, or done", { key: f.key });
    }
    if (f.paused !== void 0 && f.paused !== true) {
      usage("invalid-document", "item paused must be true when present", { key: f.key });
    }
    if (f.archived !== void 0 && f.archived !== true) {
      usage("invalid-document", "item archived must be true when present", { key: f.key });
    }
    for (const field of ["lastChangedBy", "lastChangedAt"]) {
      if (f[field] !== void 0 && (typeof f[field] !== "string" || !f[field])) {
        usage("invalid-document", `item ${field} must be a non-empty string when present`, { key: f.key });
      }
    }
    if (f.after !== void 0) {
      if (!Array.isArray(f.after)) usage("invalid-document", "item after must be a list of item keys", { key: f.key });
      const seen = /* @__PURE__ */ new Set();
      for (const k of f.after) {
        const pre = byKey.get(k);
        if (!pre) usage("invalid-document", "prerequisite references unknown item", { key: f.key, prerequisite: k });
        if (isLinkEntry(pre)) usage("invalid-document", "prerequisite must be an item, not a link", { key: f.key, prerequisite: k });
        if (k === f.key) usage("invalid-document", "item cannot be its own prerequisite", { key: f.key });
        if (seen.has(k)) usage("invalid-document", "duplicate prerequisite", { key: f.key, prerequisite: k });
        seen.add(k);
      }
    }
    if (f.attachments !== void 0) {
      normalizeAttachmentsList(f.attachments, f.key);
    }
    if (f.description !== void 0) {
      if (typeof f.description !== "string" || !f.description.trim()) {
        usage("invalid-document", "item description must be a non-empty string when present", { key: f.key });
      }
    }
  }
  const limit = doc.items.length + 1;
  for (const f of doc.items) {
    let n = f;
    let steps = 0;
    while (n.parentKey != null) {
      if (++steps > limit) {
        usage("invalid-document", `parent chain cycle`, { key: f.key });
      }
      n = doc.items.find((x) => x.key === n.parentKey);
      if (!n) break;
    }
  }
  const linkLoop = findLinkLoop(doc.items);
  if (linkLoop) {
    usage("invalid-document", "link puts an item inside itself", { key: linkLoop.key });
  }
  const prerequisiteLoop = findPrerequisiteLoop(doc.items);
  if (prerequisiteLoop) {
    usage("invalid-document", "item waits on itself through its prerequisites", { key: prerequisiteLoop });
  }
}
function isLinkEntry(entry) {
  return !!entry && typeof entry.linkTo === "string";
}
function isLink(entry) {
  return isLinkEntry(entry);
}
function isAssociatedWith(item, collaboratorId) {
  return item.createdBy === collaboratorId || item.history.some((entry) => entry.by === collaboratorId && (entry.kind === "created" || entry.kind === "note" || entry.kind === "status" && (entry.to === "in_progress" || entry.to === "done")));
}
function countChangesBy(noggin, collaboratorId) {
  let count = 0;
  for (const item of [...noggin.items, ...noggin.deleted ?? []]) {
    for (const entry of item.history ?? []) if (entry.by === collaboratorId) count += 1;
  }
  return count;
}
function parsePersonId(id) {
  const match = typeof id === "string" ? PERSON_ID.exec(id) : null;
  return match ? { kind: match[1], value: match[2] } : null;
}
function isPersonId(id) {
  return id === LEGACY_PERSON_ID || parsePersonId(id) !== null;
}
function emailPersonId(email) {
  const address = typeof email === "string" ? email.trim().toLowerCase() : "";
  return /^[^\s@]+@[^\s@]+$/.test(address) ? `person:email/${address}` : null;
}
function itemOf(items, entry) {
  return isLinkEntry(entry) ? findByKey(items, entry.linkTo) : entry;
}
function findLinkLoop(items, firstKey) {
  const kidsOf = /* @__PURE__ */ new Map();
  for (const f of items) {
    const parentKey = f.parentKey ?? null;
    if (!kidsOf.has(parentKey)) kidsOf.set(parentKey, []);
    kidsOf.get(parentKey).push(f);
  }
  const shownInside = (startKey, goalKey) => {
    const seen = /* @__PURE__ */ new Set();
    const stack = [startKey];
    while (stack.length) {
      const key = stack.pop();
      if (key === goalKey) return true;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const kid of kidsOf.get(key) ?? []) stack.push(isLinkEntry(kid) ? kid.linkTo : kid.key);
    }
    return false;
  };
  const links = items.filter((f) => isLinkEntry(f) && f.parentKey != null);
  if (firstKey) links.sort((a, b) => Number(b.key === firstKey) - Number(a.key === firstKey));
  return links.find((l) => shownInside(l.linkTo, l.parentKey)) ?? null;
}
function findByKey(items, key) {
  if (!key) return null;
  return items.find((f) => f.key === key) || null;
}
function afterKeysOf(item) {
  return item && !isLinkEntry(item) && Array.isArray(item.after) ? item.after : [];
}
function findPrerequisiteLoop(items) {
  const afterOf = /* @__PURE__ */ new Map();
  for (const f of items) {
    const after = afterKeysOf(f);
    if (after.length) afterOf.set(f.key, after);
  }
  const state = /* @__PURE__ */ new Map();
  for (const start of afterOf.keys()) {
    if (state.has(start)) continue;
    state.set(start, 1);
    const stack = [{ key: start, next: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1];
      const k = (afterOf.get(top.key) ?? [])[top.next++];
      if (k === void 0) {
        state.set(top.key, 2);
        stack.pop();
        continue;
      }
      if (state.get(k) === 1) return k;
      if (!state.has(k)) {
        state.set(k, 1);
        stack.push({ key: k, next: 0 });
      }
    }
  }
  return null;
}
function waitsOn(items, fromKey, goalKey) {
  const seen = /* @__PURE__ */ new Set();
  const stack = [...afterKeysOf(findByKey(items, fromKey))];
  while (stack.length) {
    const k = stack.pop();
    if (k === goalKey) return true;
    if (seen.has(k)) continue;
    seen.add(k);
    stack.push(...afterKeysOf(findByKey(items, k)));
  }
  return false;
}
function prerequisitesOf(items, item) {
  return afterKeysOf(item).map((k) => findByKey(items, k)).filter(Boolean);
}
function isWaiting(items, item) {
  return !!item && !isDone(item) && prerequisitesOf(items, item).some((p) => !isDone(p));
}
function _childrenOf(items, parentKey) {
  return items.filter((f) => f.parentKey === parentKey);
}
function positionOf(items, item) {
  if (!item) return null;
  const siblings = _childrenOf(items, item.parentKey);
  const index = siblings.findIndex((s) => s.key === item.key);
  return index >= 0 ? index + 1 : null;
}
function _pathOf(items, item) {
  if (!item) return null;
  const parts = [];
  let f = item;
  while (f) {
    const position = positionOf(items, f);
    if (!position) return null;
    parts.unshift(String(position));
    f = f.parentKey ? findByKey(items, f.parentKey) : null;
  }
  return parts.join(".");
}
function ancestorsOf(items, item) {
  const chain = [];
  let f = item;
  while (f && f.parentKey) {
    const p = findByKey(items, f.parentKey);
    if (!p) break;
    chain.unshift(p);
    f = p;
  }
  return chain;
}
function walkPath(items, segPath, originalForError) {
  const segments = segPath.split(".");
  let current = null;
  for (const seg of segments) {
    const position = Number(seg);
    if (position < 1) {
      return { ok: false, error: `path '${originalForError}': segment '${seg}' is not a 1-based position` };
    }
    const parentKey = current ? itemOf(items, current).key : null;
    const match = _childrenOf(items, parentKey)[position - 1];
    if (!match) {
      const where = current ? `under '${_pathOf(items, current)}'` : "at the top level";
      return { ok: false, error: `path not found: ${originalForError} (no position ${position} ${where})` };
    }
    current = match;
  }
  return { ok: true, item: current };
}
function tryResolveDetailed(store, p) {
  if (typeof p !== "string") {
    return { ok: false, error: `path must be a string (got ${p === null ? "null" : typeof p})` };
  }
  const s = p.trim();
  if (!s) return { ok: false, error: "path: empty path" };
  if (OUTLINE_PATH.test(s)) {
    return walkPath(store.items, s.endsWith(".") ? s.slice(0, -1) : s, s);
  }
  if (/^[\d./+-]+$/.test(s)) {
    return { ok: false, error: `path '${s}' is not valid: paths are outline numbers like 1.2` };
  }
  const item = findByKey(store.items, s);
  if (!item) return { ok: false, error: `no item with key '${s}'` };
  return { ok: true, item };
}
function resolvePath(store, p) {
  const r = tryResolveDetailed(store, p);
  if (r.ok) return r.item;
  runtime("path-not-found", r.error, { path: String(p), detail: r.error });
}
function tryResolvePath(store, p) {
  const r = tryResolveDetailed(store, p);
  return r.ok ? r.item : null;
}
function pathOf(store, item) {
  return _pathOf(store.items, item);
}
function childrenOf(store, parentKey) {
  return _childrenOf(store.items, parentKey || null);
}
function isDescendant(items, candidate, root) {
  if (!candidate || !root) return false;
  let node = candidate;
  while (node && node.parentKey) {
    if (node.parentKey === root.key) return true;
    node = findByKey(items, node.parentKey);
  }
  return false;
}
function countOpenDescendants(items, root) {
  let n = 0;
  const stack = _childrenOf(items, root.key);
  while (stack.length) {
    const f = stack.pop();
    const target = itemOf(items, f);
    if (!isDone(target) && !isArchived(target)) n++;
    for (const c of _childrenOf(items, f.key)) stack.push(c);
  }
  return n;
}
function collectDescendants(items, root) {
  const out = [];
  const stack = [..._childrenOf(items, root.key)];
  while (stack.length) {
    const f = stack.pop();
    out.push(f);
    for (const c of _childrenOf(items, f.key)) stack.push(c);
  }
  return out;
}
function toPublicItem(items, f) {
  if (isLinkEntry(f)) {
    const target = findByKey(items, f.linkTo);
    return {
      key: f.key,
      parentKey: f.parentKey || null,
      path: _pathOf(items, f),
      position: positionOf(items, f),
      linkTo: f.linkTo,
      linkPath: _pathOf(items, target),
      title: target ? target.title : "",
      status: target ? target.status : "pending",
      ...target && target.paused ? { paused: true } : {},
      ...target && target.archived ? { archived: true } : {},
      waiting: isWaiting(items, target),
      createdAt: f.createdAt
    };
  }
  const after = afterKeysOf(f);
  const attachments = attachmentsOf(f);
  return {
    key: f.key,
    parentKey: f.parentKey || null,
    path: _pathOf(items, f),
    position: positionOf(items, f),
    title: f.title,
    ...typeof f.description === "string" && f.description ? { description: f.description } : {},
    status: f.status,
    ...f.paused ? { paused: true } : {},
    ...f.archived ? { archived: true } : {},
    waiting: isWaiting(items, f),
    ...createdOf(f),
    ...stampOf(f),
    history: Array.isArray(f.history) ? f.history.map(normalizeHistoryEntry) : [],
    ...after.length ? { after: [...after] } : {},
    ...attachments.length ? { attachments: cloneAttachments(attachments) } : {},
    prerequisites: prerequisitesOf(items, f).map((p) => ({
      key: p.key,
      path: _pathOf(items, p),
      title: p.title,
      status: p.status,
      ...p.paused ? { paused: true } : {},
      ...p.archived ? { archived: true } : {},
      waiting: isWaiting(items, p)
    }))
  };
}
function buildView(store, target, opts = {}) {
  if (!target) return null;
  const includeChildren = opts.includeChildren !== false;
  const withSiblings = opts.withSiblings === true;
  const withDescendants = opts.withDescendants === true;
  const lineage = [...ancestorsOf(store.items, target), target];
  const leaf = (item) => toPublicItem(store.items, item);
  function expanded(item) {
    if (isLinkEntry(item)) return leaf(item);
    return {
      ...toPublicItem(store.items, item),
      children: _childrenOf(store.items, item.key).map(expanded)
    };
  }
  let targetNode;
  if (!includeChildren || isLinkEntry(target)) {
    targetNode = leaf(target);
  } else if (withDescendants) {
    targetNode = expanded(target);
  } else {
    targetNode = {
      ...toPublicItem(store.items, target),
      children: _childrenOf(store.items, target.key).map(leaf)
    };
  }
  let level = _childrenOf(store.items, target.parentKey || null).map(
    (it) => it.key === target.key ? targetNode : leaf(it)
  );
  for (let i = lineage.length - 2; i >= 0; i--) {
    const ancestor = lineage[i];
    const isTargetParent = i === lineage.length - 2;
    let ancestorChildren;
    if (isTargetParent || !withSiblings) {
      ancestorChildren = level;
    } else {
      const nextSpineKey = level[0].key;
      ancestorChildren = _childrenOf(store.items, ancestor.key).map(
        (it) => it.key === nextSpineKey ? level[0] : leaf(it)
      );
    }
    level = [{
      ...toPublicItem(store.items, ancestor),
      children: ancestorChildren
    }];
  }
  return {
    targetKey: target.key,
    items: level
  };
}
function buildTreeView(store) {
  const expanded = (item) => isLinkEntry(item) ? toPublicItem(store.items, item) : { ...toPublicItem(store.items, item), children: _childrenOf(store.items, item.key).map(expanded) };
  return {
    targetKey: null,
    items: _childrenOf(store.items, null).map(expanded)
  };
}
function itemStateOf(node) {
  if (node.archived) return "archived";
  if (node.status === "done") return "done";
  if (node.paused) return "paused";
  if (node.status === "in_progress") return "in_progress";
  if (node.status === "draft") return "draft";
  return node.waiting ? "waiting" : "ready";
}
function stateMarkOf(node) {
  return STATE_MARKS[itemStateOf(node)];
}
function textRow(node, depth) {
  const path7 = node.path ? `${node.path} ` : "";
  const key = node.linkTo ? `${node.key} \u2192 ${node.linkTo}` : node.key;
  return `${"  ".repeat(depth)}- ${path7}${stateMarkOf(node)} ${node.title ?? ""} [${key}]
`;
}
function formatHistoryHeader(entry) {
  const actor = entry.by ? ` (${entry.by})` : "";
  switch (entry.kind) {
    case "created":
      return `${entry.timestamp}${actor} created`;
    case "note":
      return `${entry.timestamp}${actor} note`;
    case "status":
      return `${entry.timestamp}${actor} status: ${entry.from ? `${entry.from} \u2192 ` : ""}${entry.to}`;
    case "paused":
      return `${entry.timestamp}${actor} ${entry.paused ? "paused" : "resumed"}`;
    case "archived":
      return `${entry.timestamp}${actor} ${entry.archived ? "archived" : "unarchived"}`;
    case "renamed":
      return `${entry.timestamp}${actor} renamed: ${JSON.stringify(entry.from)} \u2192 ${JSON.stringify(entry.to)}`;
    case "moved": {
      const from = `${entry.fromParentKey ?? "root"}${entry.fromPosition !== void 0 ? `#${entry.fromPosition}` : ""}`;
      const to = `${entry.toParentKey ?? "root"}${entry.toPosition !== void 0 ? `#${entry.toPosition}` : ""}`;
      return `${entry.timestamp}${actor} moved: ${from} \u2192 ${to}`;
    }
    case "prerequisites": {
      const parts = [];
      if (entry.added?.length) parts.push(`+${entry.added.join(",")}`);
      if (entry.removed?.length) parts.push(`-${entry.removed.join(",")}`);
      return `${entry.timestamp}${actor} prerequisites${parts.length ? `: ${parts.join(" ")}` : ""}`;
    }
    case "attachments": {
      const parts = [];
      if (entry.added?.length) parts.push(`+${entry.added.join(", ")}`);
      if (entry.removed?.length) parts.push(`-${entry.removed.join(", ")}`);
      return `${entry.timestamp}${actor} attachments${parts.length ? `: ${parts.join(" ")}` : ""}`;
    }
    case "linked":
      return `${entry.timestamp}${actor} linked: ${entry.parentKey ?? "root"}`;
    case "unlinked":
      return `${entry.timestamp}${actor} unlinked: ${entry.parentKey ?? "root"}`;
    case "description":
      return `${entry.timestamp}${actor} description`;
    case "deleted":
      return `${entry.timestamp}${actor} deleted`;
    case "restored":
      return `${entry.timestamp}${actor} restored`;
    default:
      return `${entry.timestamp}${actor} ${entry.kind}`;
  }
}
function appendIndentedBody(text, linePad, out) {
  const cleaned = String(text ?? "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (cleaned === "") return;
  for (const line of cleaned.split("\n")) out.push(line === "" ? "\n" : `${linePad}${line}
`);
}
function textItem(node, depth, detailMode, showDescriptions, out) {
  out.push(textRow(node, depth));
  const pad = "  ".repeat(depth + 1);
  if (showDescriptions && typeof node.description === "string" && node.description.trim()) {
    out.push(`${pad}- description:
`);
    appendIndentedBody(node.description, "  ".repeat(depth + 2), out);
  }
  const prerequisites = Array.isArray(node.prerequisites) ? node.prerequisites : [];
  if (prerequisites.length > 0) {
    out.push(`${pad}- prerequisites:
`);
    for (const p of prerequisites) out.push(textRow(p, depth + 2));
  }
  const attachments = Array.isArray(node.attachments) ? node.attachments : [];
  if (attachments.length > 0) {
    const attPad = "  ".repeat(depth + 2);
    out.push(`${pad}- attachments:
`);
    for (const a of attachments) {
      const rendered = a.label ? `[${a.label}](${a.target})` : a.target;
      out.push(`${attPad}- ${rendered}
`);
    }
  }
  if (!detailMode) return;
  const history = Array.isArray(node.history) ? node.history : [];
  const entryPad = "  ".repeat(depth + 2);
  const linePad = "  ".repeat(depth + 3);
  if (detailMode === "history") {
    if (history.length > 0) {
      out.push(`${pad}- history:
`);
      for (const entry of history) {
        out.push(`${entryPad}- ${formatHistoryHeader(entry)}
`);
        if (entry.kind === "note") appendIndentedBody(entry.text, linePad, out);
      }
    }
    return;
  }
  const notes = history.filter((e) => e.kind === "note");
  if (notes.length > 0) {
    out.push(`${pad}- notes:
`);
    for (const note of notes) {
      out.push(`${entryPad}- ${note.timestamp}${note.by ? ` (${note.by})` : ""}
`);
      appendIndentedBody(note.text, linePad, out);
    }
  }
}
function formatTree(view, opts = {}) {
  const entries = Array.isArray(view) ? view : view?.items ?? [];
  const targetKey = Array.isArray(view) ? null : view?.targetKey ?? null;
  const mode = opts.history === true ? "history" : opts.notes === true ? "notes" : null;
  const showDescriptions = opts.descriptions === true || mode !== null;
  const anyDetail = mode !== null || showDescriptions;
  const out = [];
  const walk = (node, depth, on) => {
    const active = on || anyDetail && node.key === targetKey;
    textItem(node, depth, active ? mode : null, active && showDescriptions, out);
    if (Array.isArray(node.children)) for (const child of node.children) walk(child, depth + 1, active);
  };
  for (const entry of entries) walk(entry, 0, anyDetail && targetKey === null);
  return out.join("");
}
function findViewNode(nodes, key) {
  for (const node of nodes ?? []) {
    if (node.key === key) return node;
    const found = findViewNode(node.children, key);
    if (found) return found;
  }
  return null;
}
function buildAddView(store, rootKeys) {
  const firstRoot = findByKey(store.items, rootKeys[0]);
  if (!firstRoot) return null;
  const rootSet = new Set(rootKeys);
  const lineage = [...ancestorsOf(store.items, firstRoot), firstRoot];
  const leaf = (item) => toPublicItem(store.items, item);
  function expanded(item) {
    if (isLinkEntry(item)) return leaf(item);
    return {
      ...toPublicItem(store.items, item),
      children: _childrenOf(store.items, item.key).map(expanded)
    };
  }
  let level = _childrenOf(store.items, firstRoot.parentKey || null).map(
    (it) => rootSet.has(it.key) ? expanded(it) : leaf(it)
  );
  for (let i = lineage.length - 2; i >= 0; i--) {
    const ancestor = lineage[i];
    level = [{
      ...toPublicItem(store.items, ancestor),
      children: level
    }];
  }
  return {
    targetKey: firstRoot.key,
    items: level
  };
}
function formatTarget(view, opts = {}) {
  const node = view?.targetKey ? findViewNode(view.items, view.targetKey) : null;
  if (!node) return "";
  const mode = opts.history === true ? "history" : opts.notes === true ? "notes" : null;
  const showDescriptions = opts.descriptions === true || mode !== null;
  const out = [];
  textItem(node, 0, mode, showDescriptions, out);
  return out.join("");
}
function formatAddResult(result, opts = {}) {
  if (!result) return "";
  if (!Array.isArray(result.addedKeys) || result.addedKeys.length === 0) {
    return formatTarget(result, opts);
  }
  const addedSet = new Set(result.addedKeys);
  const roots = [];
  const collect = (nodes) => {
    for (const node of nodes ?? []) {
      if (addedSet.has(node.key)) {
        roots.push(node);
        continue;
      }
      if (Array.isArray(node.children)) collect(node.children);
    }
  };
  collect(result.items);
  return roots.length > 0 ? formatTree(roots, opts) : formatTarget(result, opts);
}
function formatDeleteResult(result) {
  const { deleted, descendantCount = 0 } = result ?? {};
  const where = deleted?.path ?? deleted?.key;
  const title = JSON.stringify(deleted?.title ?? "");
  if (deleted?.linkTo) return `Deleted the link at ${where} to ${title}.`;
  const tail = descendantCount > 0 ? ` and its ${descendantCount} descendant${descendantCount === 1 ? "" : "s"}` : "";
  return `Deleted ${where} ${title}${tail}.`;
}
function formatErrorText(error) {
  const code = error?.code ?? "noggin-error";
  const message = error?.message ?? String(error ?? "unknown error");
  const fields = Object.entries(error?.data ?? {}).filter(([name, value]) => name !== "verb" && value !== void 0).map(([name, value]) => `${name}=${JSON.stringify(value)}`);
  return `Error (${code}): ${message}${fields.length ? `; ${fields.join(", ")}` : ""}`;
}
function pruneDefaults(value) {
  if (Array.isArray(value)) return value.map(pruneDefaults);
  if (value === null || typeof value !== "object") return value;
  const out = {};
  for (const [key, raw] of Object.entries(value)) {
    const predicate = PRUNABLE_DEFAULTS[key];
    if (predicate && predicate(raw)) continue;
    out[key] = key === "appliesTo" ? raw : pruneDefaults(raw);
  }
  return out;
}
function formatSuccess({ verb, data } = {}) {
  return {
    status: "ok",
    envelopeVersion: RESPONSE_ENVELOPE_VERSION,
    verb: verb || null,
    data: data === void 0 ? null : pruneDefaults(data)
  };
}
function formatError({ verb, error } = {}) {
  const isNoggin = error instanceof NogginError;
  const message = error instanceof Error ? error.message : String(error ?? "unknown error");
  const code = isNoggin ? error.code : "noggin-error";
  const exitCode = isNoggin ? error.exitCode : 1;
  const data = isNoggin ? error.data : void 0;
  return {
    status: "error",
    envelopeVersion: RESPONSE_ENVELOPE_VERSION,
    verb: verb || null,
    error: { code, message, exitCode, ...data && Object.keys(data).length > 0 ? { data } : {} }
  };
}
function requireBy(opts, verb) {
  const by = typeof opts.by === "string" ? opts.by.trim() : "";
  if (!by) usage("by-required", "by required: who is making the change", { verb });
  return by;
}
function withStamps(ops, by, at) {
  const keys = [...new Set(ops.map((op) => op.key))];
  return [...ops, ...keys.map((key) => ({ type: "set", key, patch: { lastChangedBy: by, lastChangedAt: at } }))];
}
function resolveKey(store, key, verb) {
  if (typeof key !== "string") {
    usage("invalid-key", `key must be a string (got ${key === null ? "null" : typeof key})`, { ...verb ? { verb } : {} });
  }
  const k = key.trim();
  if (!k) usage("key-required", "key required", { ...verb ? { verb } : {} });
  if (OUTLINE_PATH.test(k)) {
    usage("invalid-key", `expected an item key, got outline path '${k}'`, { ...verb ? { verb } : {}, key: k, path: k });
  }
  const item = findByKey(store.items, k);
  if (!item) runtime("item-not-found", `no item with key '${k}'`, { ...verb ? { verb } : {}, key: k });
  return item;
}
function resolvePlacement(snapshot, placement, commandName) {
  if (!placement) return null;
  const { kind, anchor } = placement;
  if (!kind || anchor === void 0 || anchor === null || anchor === "") {
    usage("placement-missing", "placement requires both kind and anchor", { verb: commandName });
  }
  if (kind !== "before" && kind !== "after" && kind !== "into") {
    usage("placement-invalid", "unknown placement kind", { verb: commandName, kind });
  }
  const anchorItem = resolveKey(snapshot, anchor, commandName);
  return { kind, anchor: anchorItem };
}
function placementToTarget(snapshot, placement) {
  const { kind, anchor } = placement;
  if (kind === "into") {
    return { parentKey: itemOf(snapshot.items, anchor).key, position: "end" };
  }
  const siblings = _childrenOf(snapshot.items, anchor.parentKey ?? null);
  const idx = siblings.findIndex((s) => s.key === anchor.key);
  return {
    parentKey: anchor.parentKey ?? null,
    position: kind === "before" ? idx : idx + 1
  };
}
function nogginSnapshot(noggin) {
  return { items: noggin.items };
}
function applyOps(doc, ops) {
  if (!Array.isArray(ops)) usage("invalid-op", "ops must be an array");
  for (const op of ops) applyOp(doc, op);
  validateDocument(doc);
  return doc;
}
function recordCollaboratorOp(by, opts) {
  const name = cleanCollaboratorName(opts?.byName);
  return { type: "recordCollaborator", id: by, ...name ? { name } : {} };
}
function applyOp(doc, op) {
  if (!op || typeof op !== "object") usage("invalid-op", "op must be an object");
  switch (op.type) {
    case "add":
      return opAdd(doc, op);
    case "remove":
      return opRemove(doc, op);
    case "set":
      return opSet(doc, op);
    case "history":
      return opHistory(doc, op);
    case "move":
      return opMove(doc, op);
    case "setTitle":
      return opSetTitle(doc, op);
    case "setInstructions":
      return opSetInstructions(doc, op);
    case "setSkill":
      return opSetSkill(doc, op);
    case "deleteSkill":
      return opDeleteSkill(doc, op);
    case "recordCollaborator":
      return opRecordCollaborator(doc, op);
    case "archiveCollaborator":
      return opArchiveCollaborator(doc, op);
    case "setCollaboratorAppearance":
      return opSetCollaboratorAppearance(doc, op);
    case "replaceCollaborator":
      return opReplaceCollaborator(doc, op);
    case "recordDeleted":
      return opRecordDeleted(doc, op);
    case "removeDeleted":
      return opRemoveDeleted(doc, op);
    default:
      usage("invalid-op", "unknown op type", { opType: op && op.type });
  }
}
function opRecordDeleted(doc, op) {
  if (!Array.isArray(op.items)) usage("invalid-op", "recordDeleted op requires items array");
  if (op.items.length === 0) return;
  if (!Array.isArray(doc.deleted)) doc.deleted = [];
  const incomingKeys = new Set(op.items.map((it) => it.key));
  doc.deleted = doc.deleted.filter((it) => !incomingKeys.has(it.key));
  for (const raw of op.items) {
    doc.deleted.push({
      key: raw.key,
      parentKey: raw.parentKey ?? null,
      title: raw.title,
      ...typeof raw.description === "string" && raw.description.trim() ? { description: normalizeDescription(raw.description, "invalid-op", { key: raw.key }) } : {},
      status: raw.status ?? "pending",
      ...raw.paused ? { paused: true } : {},
      ...raw.archived ? { archived: true } : {},
      ...createdOf(raw),
      ...stampOf(raw),
      history: Array.isArray(raw.history) ? raw.history.map(normalizeHistoryEntry) : [],
      ...Array.isArray(raw.after) && raw.after.length ? { after: [...raw.after] } : {},
      ...Array.isArray(raw.attachments) && raw.attachments.length ? { attachments: cloneAttachments(raw.attachments) } : {}
    });
  }
}
function opRemoveDeleted(doc, op) {
  if (!Array.isArray(op.keys)) usage("invalid-op", "removeDeleted op requires keys array");
  if (!Array.isArray(doc.deleted)) return;
  const removeSet = new Set(op.keys);
  doc.deleted = doc.deleted.filter((it) => !removeSet.has(it.key));
  if (doc.deleted.length === 0) delete doc.deleted;
}
function opSetTitle(doc, op) {
  if (typeof op.title !== "string") usage("invalid-op", "setTitle op requires title");
  const trimmed = op.title.trim();
  if (LINE_BREAK.test(trimmed)) usage("invalid-title", "title must be one line", { verb: "setTitle" });
  if (trimmed) doc.title = trimmed;
  else delete doc.title;
}
function opSetInstructions(doc, op) {
  if (typeof op.text !== "string") usage("invalid-op", "setInstructions op requires text");
  if (op.text) doc.instructions = op.text;
  else delete doc.instructions;
}
function opSetSkill(doc, op) {
  const skill = normalizeSkillEntry(op.skill, "invalid-skill", { verb: "setSkill" });
  const renameFrom = op.renameFrom !== void 0 ? String(op.renameFrom).trim() : "";
  if (!Array.isArray(doc.skills)) doc.skills = [];
  const nextKey = skill.name.toLowerCase();
  if (renameFrom) {
    const fromKey = renameFrom.toLowerCase();
    const fromIdx = doc.skills.findIndex((s) => s.name.toLowerCase() === fromKey);
    if (fromIdx === -1) {
      runtime("skill-not-found", `no skill named '${renameFrom}'`, { verb: "setSkill", name: renameFrom });
    }
    const collisionIdx = doc.skills.findIndex((s, i) => i !== fromIdx && s.name.toLowerCase() === nextKey);
    if (collisionIdx !== -1) {
      usage("duplicate-skill", `skill '${skill.name}' already exists`, { verb: "setSkill", name: skill.name });
    }
    doc.skills[fromIdx] = skill;
    return;
  }
  const existingIdx = doc.skills.findIndex((s) => s.name.toLowerCase() === nextKey);
  if (existingIdx !== -1) doc.skills[existingIdx] = skill;
  else doc.skills.push(skill);
}
function opDeleteSkill(doc, op) {
  const name = typeof op.name === "string" ? op.name.trim() : "";
  if (!name) usage("invalid-op", "deleteSkill op requires name");
  const needle = name.toLowerCase();
  const list = Array.isArray(doc.skills) ? doc.skills : [];
  const idx = list.findIndex((s) => s.name.toLowerCase() === needle);
  if (idx === -1) {
    runtime("skill-not-found", `no skill named '${name}'`, { verb: "deleteSkill", name });
  }
  doc.skills.splice(idx, 1);
  if (doc.skills.length === 0) delete doc.skills;
}
function opRecordCollaborator(doc, op) {
  const id = typeof op.id === "string" ? op.id.trim() : "";
  if (!id) usage("invalid-op", "recordCollaborator op requires id");
  const name = cleanCollaboratorName(op.name);
  if (!Array.isArray(doc.collaborators)) doc.collaborators = [];
  const existing = doc.collaborators.find((c) => c.id === id);
  if (existing) {
    if (name) existing.name = name;
    if (existing.archived) delete existing.archived;
    return;
  }
  doc.collaborators.push({
    id,
    ...name ? { name } : {},
    color: defaultCollaboratorColor(id, doc.collaborators)
  });
}
function opReplaceCollaborator(doc, op) {
  const from = typeof op.from === "string" ? op.from.trim() : "";
  const to = typeof op.to === "string" ? op.to.trim() : "";
  if (!from || !to || from === to) usage("invalid-op", "replaceCollaborator op requires two different ids");
  const swap = (record, field) => {
    if (record[field] === from) record[field] = to;
  };
  for (const item of [...doc.items, ...doc.deleted ?? []]) {
    swap(item, "createdBy");
    swap(item, "lastChangedBy");
    for (const entry of item.history ?? []) swap(entry, "by");
  }
  if (!Array.isArray(doc.collaborators)) doc.collaborators = [];
  const name = cleanCollaboratorName(op.name);
  const replaced = doc.collaborators.find((c) => c.id === from);
  const existing = doc.collaborators.find((c) => c.id === to);
  if (existing) {
    if (name) existing.name = name;
    if (replaced) doc.collaborators.splice(doc.collaborators.indexOf(replaced), 1);
  } else if (replaced) {
    replaced.id = to;
    if (name) replaced.name = name;
    replaced.color ??= defaultCollaboratorColor(to, doc.collaborators);
  } else {
    opRecordCollaborator(doc, { id: to, name });
  }
}
function opArchiveCollaborator(doc, op) {
  const id = typeof op.id === "string" ? op.id.trim() : "";
  if (!id) usage("invalid-op", "archiveCollaborator op requires id");
  if (typeof op.archived !== "boolean") usage("invalid-op", "archiveCollaborator op requires boolean archived");
  if (!Array.isArray(doc.collaborators)) return;
  const existing = doc.collaborators.find((c) => c.id === id);
  if (!existing) return;
  if (op.archived) existing.archived = true;
  else delete existing.archived;
}
function opSetCollaboratorAppearance(doc, op) {
  const id = typeof op.id === "string" ? op.id.trim() : "";
  if (!id) usage("invalid-op", "setCollaboratorAppearance op requires id");
  if (op.color !== void 0 && op.color !== null && (!Number.isInteger(op.color) || op.color < 0)) {
    usage("invalid-op", "setCollaboratorAppearance op color must be a non-negative integer or null");
  }
  if (op.icon !== void 0 && op.icon !== null && (typeof op.icon !== "string" || !COLLABORATOR_ICON_SET.has(op.icon))) {
    usage("invalid-op", "setCollaboratorAppearance op icon must be a valid collaborator icon or null");
  }
  if (!Array.isArray(doc.collaborators)) return;
  const existing = doc.collaborators.find((c) => c.id === id);
  if (!existing) return;
  if (op.color !== void 0) existing.color = op.color;
  if (op.icon !== void 0) {
    if (op.icon === null) delete existing.icon;
    else existing.icon = op.icon;
  }
}
function insertAtPosition(items, item, parentKey, position) {
  const pkey = parentKey ?? null;
  if (position === "end") {
    items.push(item);
    return;
  }
  if (typeof position !== "number" || position < 0) {
    usage("invalid-op", "invalid position", { position });
  }
  const siblings = items.filter((i) => (i.parentKey ?? null) === pkey);
  if (position >= siblings.length) {
    if (siblings.length === 0) {
      items.push(item);
      return;
    }
    const last = siblings[siblings.length - 1];
    items.splice(items.indexOf(last) + 1, 0, item);
    return;
  }
  const before = siblings[position];
  items.splice(items.indexOf(before), 0, item);
}
function opAdd(doc, op) {
  if (!op.item || !op.item.key) usage("invalid-op", "add op requires item with key");
  if (doc.items.some((i) => i.key === op.item.key)) {
    usage("invalid-op", "add op references existing key", { key: op.item.key });
  }
  let parentKey = op.parentKey ?? null;
  let position = op.position;
  if (op.placement) {
    const { kind, anchor } = op.placement;
    if (kind !== "before" && kind !== "after" && kind !== "into") {
      usage("placement-invalid", "unknown placement kind", { kind });
    }
    const anchorEntry = findByKey(doc.items, anchor);
    if (!anchorEntry) {
      runtime("item-not-found", `no item with key '${anchor}'`, { key: anchor });
    }
    ({ parentKey, position } = placementToTarget(doc, { kind, anchor: anchorEntry }));
  }
  const item = isLinkEntry(op.item) ? {
    key: op.item.key,
    parentKey,
    linkTo: op.item.linkTo,
    createdAt: op.item.createdAt
  } : {
    key: op.item.key,
    parentKey,
    title: op.item.title,
    ...op.item.description !== void 0 && normalizeDescription(op.item.description, "invalid-op", { key: op.item.key }) !== void 0 ? { description: normalizeDescription(op.item.description, "invalid-op", { key: op.item.key }) } : {},
    status: op.item.status ?? "pending",
    ...op.item.paused ? { paused: true } : {},
    ...op.item.archived ? { archived: true } : {},
    ...createdOf(op.item),
    ...stampOf(op.item),
    history: Array.isArray(op.item.history) ? op.item.history.map(normalizeHistoryEntry) : [],
    ...Array.isArray(op.item.after) && op.item.after.length ? { after: [...op.item.after] } : {},
    ...Array.isArray(op.item.attachments) && op.item.attachments.length ? { attachments: normalizeAttachmentsList(op.item.attachments, op.item.key) } : {}
  };
  insertAtPosition(doc.items, item, parentKey, position);
}
function opRemove(doc, op) {
  if (!Array.isArray(op.keys)) usage("invalid-op", "remove op requires keys array");
  const removeSet = new Set(op.keys);
  doc.items = doc.items.filter((i) => !removeSet.has(i.key));
}
function opSet(doc, op) {
  if (!op.key) usage("invalid-op", "set op requires key");
  const item = doc.items.find((i) => i.key === op.key);
  if (!item) usage("invalid-op", "set op references unknown key", { key: op.key });
  if (isLinkEntry(item)) usage("invalid-op", "set op cannot target a link", { key: op.key });
  if (!op.patch || typeof op.patch !== "object") usage("invalid-op", "set op requires patch object");
  if (op.patch.title !== void 0) item.title = op.patch.title;
  if (op.patch.description !== void 0) {
    if (op.patch.description !== null && typeof op.patch.description !== "string") {
      usage("invalid-op", "set op description must be a string or null", { key: op.key });
    }
    const cleaned = normalizeDescription(op.patch.description, "invalid-op", { key: op.key });
    if (cleaned !== void 0) item.description = cleaned;
    else delete item.description;
  }
  if (op.patch.status !== void 0) {
    if (!STATUSES.includes(op.patch.status)) usage("invalid-op", "set op status must be draft, pending, in_progress, or done", { key: op.key });
    item.status = op.patch.status;
  }
  if (op.patch.paused !== void 0) {
    if (op.patch.paused) item.paused = true;
    else delete item.paused;
  }
  if (op.patch.archived !== void 0) {
    if (op.patch.archived) item.archived = true;
    else delete item.archived;
  }
  if (op.patch.after !== void 0) {
    if (!Array.isArray(op.patch.after)) usage("invalid-op", "set op after must be a list of keys", { key: op.key });
    if (op.patch.after.length) item.after = [...op.patch.after];
    else delete item.after;
  }
  if (op.patch.attachments !== void 0) {
    if (!Array.isArray(op.patch.attachments)) usage("invalid-op", "set op attachments must be a list", { key: op.key });
    if (op.patch.attachments.length) item.attachments = normalizeAttachmentsList(op.patch.attachments, op.key);
    else delete item.attachments;
  }
  if (op.patch.lastChangedBy !== void 0) item.lastChangedBy = op.patch.lastChangedBy;
  if (op.patch.lastChangedAt !== void 0) item.lastChangedAt = op.patch.lastChangedAt;
}
function createdOf(item) {
  return {
    ...item.createdAt !== void 0 ? { createdAt: item.createdAt } : {},
    ...item.createdBy !== void 0 ? { createdBy: item.createdBy } : {}
  };
}
function stampOf(item) {
  return {
    ...item.lastChangedBy !== void 0 ? { lastChangedBy: item.lastChangedBy } : {},
    ...item.lastChangedAt !== void 0 ? { lastChangedAt: item.lastChangedAt } : {}
  };
}
function opHistory(doc, op) {
  if (!op.key) usage("invalid-op", "history op requires key");
  const item = doc.items.find((i) => i.key === op.key);
  if (!item) usage("invalid-op", "history op references unknown key", { key: op.key });
  if (isLinkEntry(item)) usage("invalid-op", "history op cannot target a link", { key: op.key });
  if (!op.entry || typeof op.entry !== "object") usage("invalid-op", "history op requires entry");
  if (!Array.isArray(item.history)) item.history = [];
  item.history.push(normalizeHistoryEntry(op.entry));
}
function opMove(doc, op) {
  if (!op.key) usage("invalid-op", "move op requires key");
  const item = doc.items.find((i) => i.key === op.key);
  if (!item) {
    if (op.placement) runtime("item-not-found", `no item with key '${op.key}'`, { key: op.key });
    usage("invalid-op", "move op references unknown key", { key: op.key });
  }
  if (op.placement) {
    const { kind, anchor: anchorKey } = op.placement;
    if (kind !== "before" && kind !== "after" && kind !== "into") {
      usage("placement-invalid", "unknown placement kind", { verb: "move", kind });
    }
    const anchorEntry = findByKey(doc.items, anchorKey);
    if (!anchorEntry) {
      runtime("item-not-found", `no item with key '${anchorKey}'`, { verb: "move", key: anchorKey });
    }
    if (kind === "into") {
      const anchor = itemOf(doc.items, anchorEntry);
      if (item.key === anchor.key) {
        runtime("cycle", "cannot move item into itself", { verb: "move", path: _pathOf(doc.items, item), title: item.title, placementKind: kind });
      }
      if (isDescendant(doc.items, anchor, item)) {
        runtime("cycle", "cannot move item into its own subtree", { verb: "move", path: _pathOf(doc.items, item), title: item.title, placementKind: kind });
      }
      const idx3 = doc.items.indexOf(item);
      doc.items.splice(idx3, 1);
      item.parentKey = anchor.key;
      insertAtPosition(doc.items, item, anchor.key, "end");
      return;
    }
    if (anchorEntry.key === item.key) return;
    if (isDescendant(doc.items, anchorEntry, item)) {
      runtime("cycle", "cannot move item next to its own descendant", { verb: "move", path: _pathOf(doc.items, item), title: item.title, placementKind: kind });
    }
    const idx2 = doc.items.indexOf(item);
    doc.items.splice(idx2, 1);
    const parentKey = anchorEntry.parentKey ?? null;
    item.parentKey = parentKey;
    const siblings = _childrenOf(doc.items, parentKey);
    const anchorIdx = siblings.findIndex((s) => s.key === anchorEntry.key);
    const position = kind === "before" ? anchorIdx : anchorIdx + 1;
    insertAtPosition(doc.items, item, parentKey, position);
    return;
  }
  const idx = doc.items.indexOf(item);
  doc.items.splice(idx, 1);
  item.parentKey = op.parentKey ?? null;
  insertAtPosition(doc.items, item, op.parentKey, op.position);
}
function projectOps(noggin, ops) {
  const doc = { schemaVersion: SCHEMA_VERSION, items: noggin.items.map(cloneEntry) };
  for (const op of ops) applyOp(doc, op);
  return doc;
}
function cloneHistoryEntry(entry) {
  if (entry.kind === "prerequisites" || entry.kind === "attachments") {
    return {
      ...entry,
      ...entry.added ? { added: [...entry.added] } : {},
      ...entry.removed ? { removed: [...entry.removed] } : {}
    };
  }
  return { ...entry };
}
function cloneEntry(i) {
  if (isLinkEntry(i)) {
    return { key: i.key, parentKey: i.parentKey ?? null, linkTo: i.linkTo, createdAt: i.createdAt };
  }
  return {
    key: i.key,
    parentKey: i.parentKey ?? null,
    title: i.title,
    ...typeof i.description === "string" && i.description ? { description: i.description } : {},
    status: i.status,
    ...i.paused ? { paused: true } : {},
    ...i.archived ? { archived: true } : {},
    ...createdOf(i),
    ...stampOf(i),
    history: (i.history || []).map(cloneHistoryEntry),
    ...Array.isArray(i.after) && i.after.length ? { after: [...i.after] } : {},
    ...Array.isArray(i.attachments) && i.attachments.length ? { attachments: cloneAttachments(i.attachments) } : {}
  };
}
function runTransactionPlan(before, plan) {
  const planned = plan(before);
  refusePromise(planned, "plan");
  const ops = planned && Array.isArray(planned.ops) ? planned.ops : null;
  if (!ops) throw new NogginError("transact plan must return { ops }", { code: "invalid-op", exitCode: 2 });
  let after = before;
  if (ops.length > 0) {
    const working = applyOps(structuredClone(before), ops);
    if (!documentsEqual(before, working)) after = freezeDocument(working);
  }
  const value = typeof planned.result === "function" ? planned.result(after) : void 0;
  refusePromise(value, "plan's result");
  return { value, before, after, changes: diffDocuments(before, after) };
}
function refusePromise(value, what) {
  if (typeof value?.then !== "function") return;
  Promise.resolve(value).catch(() => {
  });
  throw new NogginError(`a transact ${what} can't be a promise`, { code: "invalid-op", exitCode: 2 });
}
function createQueue() {
  let last = Promise.resolve();
  return {
    run(task, signal) {
      const before = last;
      const result = (async () => {
        await unlessAborted(before, signal);
        return task();
      })();
      last = before.then(() => result).then(() => {
      }, () => {
      });
      return result;
    },
    idle: () => last
  };
}
function unlessAborted(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const stop2 = () => reject(signal.reason);
    signal.addEventListener("abort", stop2);
    if (signal.aborted) stop2();
    promise.then(() => {
      signal.removeEventListener("abort", stop2);
      resolve();
    });
  });
}
function bindNogginVerbs(noggin) {
  for (const verb of Object.keys(verbs)) {
    if (verb === "copy") continue;
    noggin[verb] = (opts, { signal } = {}) => verbs[verb](noggin, opts, signal ? { ...noggin._verbCtx, signal } : noggin._verbCtx);
  }
  return noggin;
}
async function runTransaction(noggin, ctx, plan) {
  const tx = await noggin.transact(plan, { signal: ctx?.signal });
  if (ctx && typeof ctx.onTransaction === "function") {
    try {
      ctx.onTransaction(tx);
    } catch {
    }
  }
  return tx.value;
}
function requiredTarget(doc, opts, verb) {
  if (opts.key === void 0 || opts.key === null || opts.key === "") {
    usage("key-required", "key required", { verb });
  }
  return resolveKey(doc, opts.key, verb);
}
function requireOneLineTitle(title, verb) {
  if (LINE_BREAK.test(title)) usage("invalid-title", "title must be one line", { verb });
}
function dedupeAddedAttachments(parsed) {
  const out = [];
  for (const incoming of parsed) {
    const idx = out.findIndex((a) => a.target === incoming.target);
    const entry = incoming.label !== void 0 ? { target: incoming.target, label: incoming.label } : { target: incoming.target };
    if (idx === -1) out.push(entry);
    else if (incoming.hasLabel) out[idx] = entry;
  }
  return out;
}
function normalizeAddNode(raw, { allowUndefinedTitle, seenRefs }) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    usage("option-misused", "each item in add must be an object", { verb: "add", option: "items" });
  }
  if (raw.title === void 0) {
    if (!allowUndefinedTitle) usage("title-required", "title required", { verb: "add" });
  } else if (typeof raw.title !== "string") {
    usage("option-misused", "title must be a string", { verb: "add", option: "title" });
  }
  const title = raw.title === void 0 ? "" : raw.title;
  requireOneLineTitle(title, "add");
  const description = raw.description !== void 0 ? normalizeDescription(raw.description, "option-misused", { verb: "add", option: "description" }) : void 0;
  let ref;
  if (raw.ref !== void 0) {
    if (typeof raw.ref !== "string" || !BATCH_REF_PATTERN.test(raw.ref)) {
      usage("option-misused", "ref must start with '%' followed by letters, digits, '-' or '_'", { verb: "add", option: "ref" });
    }
    if (seenRefs.has(raw.ref)) {
      usage("option-misused", `duplicate ref '${raw.ref}' in add batch`, { verb: "add", option: "ref" });
    }
    seenRefs.add(raw.ref);
    ref = raw.ref;
  }
  const status = raw.status ?? "pending";
  if (!STATUSES.includes(status)) {
    usage("option-misused", "status must be draft, pending, in_progress, or done", { verb: "add", option: "status" });
  }
  let paused = false;
  if (raw.paused !== void 0) {
    if (typeof raw.paused !== "boolean") {
      usage("option-misused", "paused must be a boolean", { verb: "add", option: "paused" });
    }
    if (raw.paused && status === "done") {
      usage("option-misused", "a done item cannot be paused", { verb: "add", option: "paused" });
    }
    paused = raw.paused;
  }
  const notes = [];
  if (raw.notes !== void 0) {
    if (!Array.isArray(raw.notes) || !raw.notes.every((t) => typeof t === "string")) {
      usage("option-misused", "notes must be a list of strings", { verb: "add", option: "notes" });
    }
    for (const text of raw.notes) {
      if (!text.trim()) usage("text-required", "note text required", { verb: "add" });
      notes.push(text);
    }
  }
  const attachments = raw.attachments !== void 0 ? dedupeAddedAttachments(addAttachmentsOption(raw.attachments, "add", "attachments")) : [];
  const prerequisites = [];
  if (raw.prerequisites !== void 0) {
    if (!Array.isArray(raw.prerequisites) || !raw.prerequisites.every((k) => typeof k === "string" && k)) {
      usage("option-misused", "prerequisites must be a list of keys or %refs", { verb: "add", option: "prerequisites" });
    }
    for (const k of raw.prerequisites) {
      if (k.startsWith("%") && !BATCH_REF_PATTERN.test(k)) {
        usage("option-misused", "batch ref must start with '%' followed by letters, digits, '-' or '_'", { verb: "add", option: "prerequisites" });
      }
      prerequisites.push(k);
    }
  }
  let children = [];
  if (raw.children !== void 0) {
    if (!Array.isArray(raw.children)) {
      usage("option-misused", "children must be an array of items", { verb: "add", option: "children" });
    }
    children = raw.children.map((c) => normalizeAddNode(c, { allowUndefinedTitle: false, seenRefs }));
  }
  return { title, description, ref, status, paused, notes, attachments, prerequisites, children };
}
function countOpenSpecDescendants(spec) {
  let count = 0;
  for (const child of spec.children) {
    if (child.status !== "done") count++;
    count += countOpenSpecDescendants(child);
  }
  return count;
}
async function verbAdd(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "add");
  const seenRefs = /* @__PURE__ */ new Set();
  let rootSpecs;
  if (opts.items !== void 0) {
    for (const field of ADD_ITEM_FIELDS) {
      if (opts[field] !== void 0) {
        usage("option-misused", "items cannot be combined with top-level item fields", { verb: "add", option: "items" });
      }
    }
    if (!Array.isArray(opts.items) || opts.items.length === 0) {
      usage("option-misused", "items must be a non-empty array of items", { verb: "add", option: "items" });
    }
    rootSpecs = opts.items.map((item) => normalizeAddNode(item, { allowUndefinedTitle: false, seenRefs }));
  } else {
    rootSpecs = [normalizeAddNode({
      title: opts.title,
      description: opts.description,
      ref: opts.ref,
      status: opts.status,
      paused: opts.paused,
      notes: opts.notes,
      attachments: opts.attachments,
      prerequisites: opts.prerequisites,
      children: opts.children
    }, { allowUndefinedTitle: true, seenRefs })];
  }
  return runTransaction(noggin, ctx, (doc) => {
    const placement = resolvePlacement(doc, opts.placement, "add");
    const rootParentKey = placement ? placementToTarget(doc, placement).parentKey : null;
    const at = nowIso(ctx);
    const entries = [];
    const rootEntries = [];
    const addedKeys = [];
    const refToKey = /* @__PURE__ */ new Map();
    const refs = {};
    const allocate = (spec, parentKey, isRoot, rootIndex) => {
      const key = newKey(ctx);
      addedKeys.push(key);
      if (spec.ref) {
        refToKey.set(spec.ref, key);
        refs[spec.ref] = key;
      }
      const entry = { spec, key, parentKey, isRoot, rootIndex, after: [] };
      entries.push(entry);
      if (isRoot) rootEntries.push(entry);
      for (const child of spec.children) allocate(child, key, false, -1);
    };
    rootSpecs.forEach((spec, idx) => allocate(spec, rootParentKey, true, idx));
    for (const entry of entries) {
      const seen = /* @__PURE__ */ new Set();
      for (const rawPre of entry.spec.prerequisites) {
        let preKey;
        if (rawPre.startsWith("%")) {
          preKey = refToKey.get(rawPre);
          if (!preKey) {
            runtime("item-not-found", `no item with ref '${rawPre}' in add batch`, { verb: "add", key: rawPre });
          }
        } else {
          preKey = resolveItemKey(doc, rawPre, "add").key;
        }
        if (preKey === entry.key) {
          runtime("cycle", "prerequisites cannot form a loop", {
            verb: "add",
            title: entry.spec.title,
            prerequisite: true,
            prerequisiteTitle: entry.spec.title
          });
        }
        if (!seen.has(preKey)) {
          seen.add(preKey);
          entry.after.push(preKey);
        }
      }
    }
    const afterMap = /* @__PURE__ */ new Map();
    const metaByKey = /* @__PURE__ */ new Map();
    for (const it of doc.items) {
      if (!isLinkEntry(it)) {
        afterMap.set(it.key, afterKeysOf(it));
        metaByKey.set(it.key, { key: it.key, title: it.title, status: it.status, existing: it });
      }
    }
    for (const entry of entries) {
      afterMap.set(entry.key, entry.after);
      metaByKey.set(entry.key, { key: entry.key, title: entry.spec.title, status: entry.spec.status, existing: null });
    }
    const reaches = (startKey, targetKey) => {
      const visited = /* @__PURE__ */ new Set();
      const stack = [...afterMap.get(startKey) ?? []];
      while (stack.length > 0) {
        const k = stack.pop();
        if (k === targetKey) return true;
        if (visited.has(k)) continue;
        visited.add(k);
        const next = afterMap.get(k);
        if (next) for (const n of next) stack.push(n);
      }
      return false;
    };
    for (const entry of entries) {
      for (const preKey of entry.after) {
        if (reaches(preKey, entry.key)) {
          runtime("cycle", "prerequisites cannot form a loop", {
            verb: "add",
            title: entry.spec.title,
            prerequisite: true,
            prerequisiteTitle: metaByKey.get(preKey)?.title
          });
        }
      }
    }
    for (const entry of entries) {
      if (entry.spec.status !== "done") continue;
      const openDesc = countOpenSpecDescendants(entry.spec);
      if (openDesc > 0) {
        runtime("open-descendants", "item has open descendants", {
          verb: "add",
          title: entry.spec.title,
          openCount: openDesc
        });
      }
      const openPres = entry.after.map((k) => metaByKey.get(k)).filter((p) => p && p.status !== "done");
      if (openPres.length > 0) {
        runtime("open-prerequisites", "item has open prerequisites", {
          verb: "add",
          title: entry.spec.title,
          openCount: openPres.length,
          prerequisites: openPres.map((p) => ({
            key: p.key,
            path: p.existing ? _pathOf(doc.items, p.existing) : null,
            title: p.title
          }))
        });
      }
    }
    const ops = [];
    for (const entry of entries) {
      const { spec } = entry;
      const history = [{ timestamp: at, by, kind: "created" }];
      if (spec.status === "in_progress" || spec.status === "done") {
        history.push({ timestamp: at, by, kind: "status", to: spec.status });
      }
      if (spec.paused) {
        history.push({ timestamp: at, by, kind: "paused", paused: true });
      }
      for (const text of spec.notes) {
        history.push({ timestamp: at, by, kind: "note", text });
      }
      const item = {
        key: entry.key,
        parentKey: entry.parentKey,
        title: spec.title,
        ...spec.description !== void 0 ? { description: spec.description } : {},
        status: spec.status,
        ...spec.paused ? { paused: true } : {},
        createdAt: at,
        createdBy: by,
        lastChangedBy: by,
        lastChangedAt: at,
        history,
        ...entry.after.length ? { after: entry.after } : {},
        ...spec.attachments.length ? { attachments: spec.attachments } : {}
      };
      if (entry.isRoot) {
        if (entry.rootIndex === 0) {
          ops.push(placement ? { type: "add", item, placement: { kind: placement.kind, anchor: placement.anchor.key } } : { type: "add", item, parentKey: null, position: "end" });
        } else {
          ops.push({ type: "add", item, placement: { kind: "after", anchor: rootEntries[entry.rootIndex - 1].key } });
        }
      } else {
        ops.push({ type: "add", item, parentKey: entry.parentKey, position: "end" });
      }
    }
    ops.push(recordCollaboratorOp(by, opts));
    const hasRefs = refToKey.size > 0;
    const rootKeys = rootEntries.map((r) => r.key);
    return {
      ops,
      result: (after) => ({
        ...buildAddView(after, rootKeys),
        addedKeys,
        ...hasRefs ? { refs } : {}
      })
    };
  });
}
async function verbMove(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "move");
  if (!opts.placement) usage("placement-missing", "move requires a placement", { verb: "move" });
  return runTransaction(noggin, ctx, (doc) => {
    const target = requiredTarget(doc, opts, "move");
    const placement = resolvePlacement(doc, opts.placement, "move");
    const { kind } = placement;
    const ops = [{ type: "move", key: target.key, placement: { kind, anchor: placement.anchor.key } }];
    const projected = projectOps(doc, ops).items;
    assertNoLinkLoop(projected, "move");
    const fromParent = target.parentKey ?? null;
    const fromIndex = _childrenOf(doc.items, fromParent).findIndex((s) => s.key === target.key);
    const movedEntry = findByKey(projected, target.key);
    const toParent = movedEntry ? movedEntry.parentKey ?? null : fromParent;
    const toIndex = _childrenOf(projected, toParent).findIndex((s) => s.key === target.key);
    const moved = toParent !== fromParent || toIndex !== fromIndex;
    const at = nowIso(ctx);
    const moveOps = moved && !isLinkEntry(target) ? withStamps([
      ...ops,
      {
        type: "history",
        key: target.key,
        entry: {
          timestamp: at,
          by,
          kind: "moved",
          fromParentKey: fromParent,
          toParentKey: toParent,
          fromPosition: fromIndex + 1,
          toPosition: toIndex + 1
        }
      }
    ], by, at) : ops;
    return {
      ops: [...moveOps, recordCollaboratorOp(by, opts)],
      result: (after) => buildView(after, findByKey(after.items, target.key), {})
    };
  });
}
function resolveItemKey(doc, key, verb) {
  return itemOf(doc.items, resolveKey(doc, key, verb));
}
function prerequisiteKeysOption(value, name) {
  if (value === void 0) return [];
  if (!Array.isArray(value) || !value.every((k) => typeof k === "string" && k)) {
    usage("option-misused", `${name} must be a list of keys`, { verb: "edit", option: name });
  }
  return value;
}
async function verbDone(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "done");
  return runTransaction(noggin, ctx, (doc) => {
    const target = itemOf(doc.items, requiredTarget(doc, opts, "done"));
    const at = nowIso(ctx);
    return {
      ops: [
        ...withStamps(buildCloseOps(doc, target, opts, "done", at, by), by, at),
        recordCollaboratorOp(by, opts)
      ],
      result: (after) => buildView(after, findByKey(after.items, target.key), {})
    };
  });
}
function addAttachmentsOption(value, verb = "edit", option = "addAttachments") {
  if (value === void 0) return [];
  if (!Array.isArray(value)) {
    usage("option-misused", `${option} must be a list of targets or attachments`, { verb, option });
  }
  return value.map((entry) => {
    if (typeof entry === "string") {
      const normalized2 = normalizeAttachment({ target: entry }, "option-misused", { verb, option });
      return { ...normalized2, hasLabel: false };
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      usage("option-misused", `${option} entries must be strings or { target, label? } objects`, { verb, option });
    }
    const normalized = normalizeAttachment(entry, "option-misused", { verb, option });
    return { ...normalized, hasLabel: Object.prototype.hasOwnProperty.call(entry, "label") && entry.label !== void 0 };
  });
}
function removeAttachmentsOption(value) {
  if (value === void 0) return [];
  if (!Array.isArray(value) || !value.every((t) => typeof t === "string" && t.trim() !== "")) {
    usage("option-misused", "removeAttachments must be a list of non-empty target strings", { verb: "edit", option: "removeAttachments" });
  }
  return value.map((t) => t.trim());
}
async function verbEdit(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "edit");
  const hasStatus = opts.status !== void 0;
  if (hasStatus && !STATUSES.includes(opts.status)) {
    usage("option-misused", "status must be draft, pending, in_progress, or done", { verb: "edit", option: "status" });
  }
  const hasPaused = typeof opts.paused === "boolean";
  const hasArchived = typeof opts.archived === "boolean";
  const rawTitle = opts.title;
  const hasTitle = typeof rawTitle === "string" && rawTitle.trim() !== "";
  if (hasTitle) requireOneLineTitle(rawTitle.trim(), "edit");
  const hasDescription = opts.description !== void 0;
  const nextDescription = hasDescription ? normalizeDescription(opts.description, "option-misused", { verb: "edit", option: "description" }) : void 0;
  const addKeys = prerequisiteKeysOption(opts.addPrerequisites, "addPrerequisites");
  const removeKeysOpt = prerequisiteKeysOption(opts.removePrerequisites, "removePrerequisites");
  const hasPrerequisites = addKeys.length > 0 || removeKeysOpt.length > 0;
  const addAttsOpt = addAttachmentsOption(opts.addAttachments);
  const removeAttsOpt = removeAttachmentsOption(opts.removeAttachments);
  const hasAttachments = addAttsOpt.length > 0 || removeAttsOpt.length > 0;
  if (!hasStatus && !hasPaused && !hasArchived && !hasTitle && !hasDescription && !hasPrerequisites && !hasAttachments) {
    usage("nothing-to-edit", "edit requires at least one of status, paused, archived, title, description, prerequisites, attachments", { verb: "edit" });
  }
  const closing = opts.status === "done";
  const archiving = opts.archived === true;
  if (!closing && !archiving && opts.force === true) {
    usage("option-misused", "force option only applies when closing or archiving an item", { verb: "edit" });
  }
  if (!closing && opts.closeAll === true) {
    usage("option-misused", "close-all option only applies when closing an item", { verb: "edit" });
  }
  if (!hasArchived && opts.subtree === true) {
    usage("option-misused", "subtree option only applies when archiving or unarchiving an item", { verb: "edit" });
  }
  if (closing && opts.paused === true) {
    usage("option-misused", "a done item cannot be paused", { verb: "edit", option: "paused" });
  }
  return runTransaction(noggin, ctx, (doc) => {
    const target = itemOf(doc.items, requiredTarget(doc, opts, "edit"));
    const ops = [];
    const at = nowIso(ctx);
    const pushHistory = (entry) => ops.push({ type: "history", key: target.key, entry: { timestamp: at, by, ...entry } });
    let afterKeys = afterKeysOf(target);
    if (hasPrerequisites) {
      const removeKeys = new Set(removeKeysOpt.map((k) => resolveItemKey(doc, k, "edit").key));
      const next = afterKeys.filter((k) => !removeKeys.has(k));
      for (const k of addKeys) {
        const pre = resolveItemKey(doc, k, "edit");
        if (pre.key === target.key || waitsOn(doc.items, pre.key, target.key)) {
          runtime("cycle", "prerequisites cannot form a loop", {
            verb: "edit",
            path: _pathOf(doc.items, target),
            title: target.title,
            prerequisite: true,
            prerequisitePath: _pathOf(doc.items, pre),
            prerequisiteTitle: pre.title
          });
        }
        if (!next.includes(pre.key)) next.push(pre.key);
      }
      if (next.length !== afterKeys.length || next.some((k, i) => k !== afterKeys[i])) {
        const prevSet = new Set(afterKeys);
        const nextSet = new Set(next);
        const added = next.filter((k) => !prevSet.has(k));
        const removed = afterKeys.filter((k) => !nextSet.has(k));
        ops.push({ type: "set", key: target.key, patch: { after: next } });
        pushHistory({
          kind: "prerequisites",
          ...added.length ? { added } : {},
          ...removed.length ? { removed } : {}
        });
      }
      afterKeys = next;
    }
    if (hasAttachments) {
      const prev = attachmentsOf(target);
      const removeSet = new Set(removeAttsOpt);
      const next = cloneAttachments(prev).filter((a) => !removeSet.has(a.target));
      for (const incoming of addAttsOpt) {
        const idx = next.findIndex((a) => a.target === incoming.target);
        if (idx === -1) {
          next.push(incoming.label !== void 0 ? { target: incoming.target, label: incoming.label } : { target: incoming.target });
        } else if (incoming.hasLabel) {
          next[idx] = incoming.label !== void 0 ? { target: incoming.target, label: incoming.label } : { target: incoming.target };
        }
      }
      if (!attachmentsEqual(prev, next)) {
        const prevTargets = new Set(prev.map((a) => a.target));
        const nextTargets = new Set(next.map((a) => a.target));
        const added = next.filter((a) => !prevTargets.has(a.target)).map((a) => a.target);
        const removed = prev.filter((a) => !nextTargets.has(a.target)).map((a) => a.target);
        ops.push({ type: "set", key: target.key, patch: { attachments: next } });
        pushHistory({
          kind: "attachments",
          ...added.length ? { added } : {},
          ...removed.length ? { removed } : {}
        });
      }
    }
    if (closing) {
      ops.push(...buildCloseOps(doc, target, opts, "edit", at, by, afterKeys));
    } else if (hasStatus && opts.status !== target.status) {
      ops.push({ type: "set", key: target.key, patch: { status: opts.status } });
      pushHistory({ kind: "status", from: target.status, to: opts.status });
    }
    if (hasPaused && !closing) {
      if (opts.paused && !target.paused) {
        if (!hasStatus && isDone(target)) {
          usage("option-misused", "a done item cannot be paused", { verb: "edit", option: "paused", path: _pathOf(doc.items, target), title: target.title });
        }
        ops.push({ type: "set", key: target.key, patch: { paused: true } });
        pushHistory({ kind: "paused", paused: true });
      } else if (!opts.paused && target.paused) {
        ops.push({ type: "set", key: target.key, patch: { paused: false } });
        pushHistory({ kind: "paused", paused: false });
      }
    }
    if (hasArchived) {
      if (opts.archived) {
        const unarchived = collectDescendants(doc.items, target).filter((d) => !isLinkEntry(d) && !isArchived(d));
        if (unarchived.length > 0 && opts.subtree !== true && opts.force !== true) {
          runtime("unarchived-descendants", "item has unarchived descendants", {
            verb: "edit",
            path: _pathOf(doc.items, target),
            title: target.title,
            unarchivedCount: unarchived.length
          });
        }
        if (opts.subtree === true) {
          for (const d of unarchived) {
            ops.push({ type: "set", key: d.key, patch: { archived: true } });
            ops.push({ type: "history", key: d.key, entry: { timestamp: at, by, kind: "archived", archived: true } });
          }
        }
        if (!target.archived) {
          ops.push({ type: "set", key: target.key, patch: { archived: true } });
          pushHistory({ kind: "archived", archived: true });
        }
      } else {
        if (opts.subtree === true) {
          const archivedKids = collectDescendants(doc.items, target).filter((d) => !isLinkEntry(d) && isArchived(d));
          for (const d of archivedKids) {
            ops.push({ type: "set", key: d.key, patch: { archived: false } });
            ops.push({ type: "history", key: d.key, entry: { timestamp: at, by, kind: "archived", archived: false } });
          }
        }
        if (target.archived) {
          ops.push({ type: "set", key: target.key, patch: { archived: false } });
          pushHistory({ kind: "archived", archived: false });
        }
      }
    }
    if (hasTitle) {
      const next = rawTitle.toString().trim();
      if (target.title !== next) {
        ops.push({ type: "set", key: target.key, patch: { title: next } });
        pushHistory({ kind: "renamed", from: target.title, to: next });
      }
    }
    if (hasDescription) {
      const prevDesc = target.description ?? void 0;
      if (prevDesc !== nextDescription) {
        ops.push({ type: "set", key: target.key, patch: { description: nextDescription ?? "" } });
        pushHistory({ kind: "description" });
      }
    }
    const finalOps = ops.length > 0 ? withStamps(ops, by, at) : [];
    return {
      ops: [...finalOps, recordCollaboratorOp(by, opts)],
      result: (after) => buildView(after, findByKey(after.items, target.key), {})
    };
  });
}
function stateFilterOption(value, name) {
  if (value === void 0) return null;
  if (!Array.isArray(value) || !value.every((s) => typeof s === "string" && ITEM_STATES.includes(s))) {
    usage("option-misused", `${name} must be a list of states (${ITEM_STATES.join(", ")})`, { verb: "show", option: name });
  }
  return new Set(value);
}
function filterViewByState(view, includeSet, excludeSet) {
  if (!view || !includeSet && (!excludeSet || excludeSet.size === 0)) return view;
  const matches = (node) => {
    const s = itemStateOf(node);
    if (includeSet && !includeSet.has(s)) return false;
    if (excludeSet && excludeSet.has(s)) return false;
    return true;
  };
  const walk = (nodes) => {
    const out = [];
    for (const node of nodes) {
      const hasChildren = Array.isArray(node.children);
      const children = hasChildren ? walk(node.children) : void 0;
      const keepSelf = view.targetKey !== null && node.key === view.targetKey || matches(node);
      if (keepSelf || children && children.length > 0) {
        out.push(hasChildren ? { ...node, children } : node);
      }
    }
    return out;
  };
  return { ...view, items: walk(view.items) };
}
async function verbShow(noggin, opts = {}, ctx) {
  const by = typeof opts.by === "string" ? opts.by.trim() : "";
  const hasKey = opts.key !== void 0 && opts.key !== null && opts.key !== "";
  const includeStates = stateFilterOption(opts.includeStates, "includeStates");
  const excludeStates = stateFilterOption(opts.excludeStates, "excludeStates");
  const viewOpts = {
    includeChildren: opts.includeChildren !== false,
    withSiblings: opts.withSiblings === true,
    withDescendants: opts.withDescendants === true
  };
  const shape = (view) => filterViewByState(view, includeStates, excludeStates);
  if (noggin.readOnly) {
    const snap = nogginSnapshot(noggin);
    if (!hasKey) return shape(buildTreeView(snap));
    return shape(buildView(snap, resolveKey(snap, opts.key, "show"), viewOpts));
  }
  return runTransaction(noggin, ctx, (doc) => {
    const resolvedEntry = hasKey ? resolveKey(doc, opts.key, "show") : null;
    const resolvedKey = resolvedEntry ? resolvedEntry.key : null;
    const ops = [];
    if (by) {
      const existing = doc.collaborators?.find((c) => c.id === by);
      const name = cleanCollaboratorName(opts.byName);
      const isUnchanged = existing && !existing.archived && (!name || existing.name === name);
      if (!isUnchanged) ops.push(recordCollaboratorOp(by, opts));
    }
    return {
      ops,
      result: (after) => shape(
        resolvedKey === null ? buildTreeView(after) : buildView(after, findByKey(after.items, resolvedKey), viewOpts)
      )
    };
  });
}
async function verbNote(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "note");
  const text = (opts.text || "").toString().trim();
  if (!text) usage("text-required", "note text required", { verb: "note" });
  return runTransaction(noggin, ctx, (doc) => {
    const target = itemOf(doc.items, requiredTarget(doc, opts, "note"));
    const at = nowIso(ctx);
    return {
      ops: [
        ...withStamps([{
          type: "history",
          key: target.key,
          entry: { timestamp: at, by, kind: "note", text }
        }], by, at),
        recordCollaboratorOp(by, opts)
      ],
      result: (after) => buildView(after, findByKey(after.items, target.key), {})
    };
  });
}
async function verbSetTitle(noggin, opts = {}, ctx) {
  if (typeof opts.title !== "string") usage("title-required", "title text required", { verb: "setTitle" });
  const trimmed = opts.title.trim();
  requireOneLineTitle(trimmed, "setTitle");
  return runTransaction(noggin, ctx, () => ({
    ops: [{ type: "setTitle", title: trimmed }],
    result: (after) => ({ title: after.title || "" })
  }));
}
async function verbSetInstructions(noggin, opts = {}, ctx) {
  if (typeof opts.text !== "string") usage("text-required", "instructions text required", { verb: "setInstructions" });
  if (opts.append && !opts.text.trim()) {
    usage("text-required", "instructions text required", { verb: "setInstructions" });
  }
  return runTransaction(noggin, ctx, (doc) => {
    let text = opts.text;
    if (opts.append) {
      const current = (doc.instructions || "").replace(/\s+$/, "");
      text = current ? `${current}

${text}` : text;
    } else if (!text.trim()) {
      text = "";
    }
    return {
      ops: [{ type: "setInstructions", text }],
      result: (after) => ({ instructions: after.instructions || "" })
    };
  });
}
async function verbSetSkill(noggin, opts = {}, ctx) {
  const skill = normalizeSkillEntry(
    { name: opts.name, description: opts.description, scope: opts.scope, appliesTo: opts.appliesTo, body: opts.body },
    "invalid-skill",
    { verb: "setSkill" },
    { defaultScope: "noggin" }
  );
  let renameFrom;
  if (opts.renameFrom !== void 0) {
    if (typeof opts.renameFrom !== "string" || !opts.renameFrom.trim()) {
      usage("invalid-skill", "renameFrom must be a non-empty string when provided", { verb: "setSkill" });
    }
    renameFrom = opts.renameFrom.trim();
  }
  return runTransaction(noggin, ctx, () => ({
    ops: [{ type: "setSkill", skill, ...renameFrom ? { renameFrom } : {} }],
    result: (after) => ({ skill, skills: cloneSkills(after.skills) })
  }));
}
async function verbDeleteSkill(noggin, opts = {}, ctx) {
  const name = typeof opts.name === "string" ? opts.name.trim() : "";
  if (!name) usage("invalid-skill", "skill name required", { verb: "deleteSkill" });
  return runTransaction(noggin, ctx, (doc) => {
    const needle = name.toLowerCase();
    const existing = (doc.skills || []).find((s) => s.name.toLowerCase() === needle);
    if (!existing) {
      runtime("skill-not-found", `no skill named '${name}'`, { verb: "deleteSkill", name });
    }
    return {
      ops: [{ type: "deleteSkill", name: existing.name }],
      result: (after) => ({ deleted: existing.name, skills: cloneSkills(after.skills) })
    };
  });
}
async function verbArchiveCollaborator(noggin, opts = {}, ctx) {
  const id = typeof opts.id === "string" ? opts.id.trim() : "";
  if (!id) usage("id-required", "collaborator id required", { verb: "archiveCollaborator" });
  if (opts.archived !== void 0 && typeof opts.archived !== "boolean") {
    usage("invalid-option", "archived must be a boolean", { verb: "archiveCollaborator" });
  }
  const archived = opts.archived ?? true;
  return runTransaction(noggin, ctx, (doc) => {
    const existing = Array.isArray(doc.collaborators) ? doc.collaborators.find((c) => c.id === id) : void 0;
    if (!existing || Boolean(existing.archived) === archived) {
      return { ops: [], result: () => ({ id, archived, changed: false }) };
    }
    return {
      ops: [{ type: "archiveCollaborator", id, archived }],
      result: () => ({ id, archived, changed: true })
    };
  });
}
async function verbSetCollaboratorAppearance(noggin, opts = {}, ctx) {
  const id = typeof opts.id === "string" ? opts.id.trim() : "";
  if (!id) usage("id-required", "collaborator id required", { verb: "setCollaboratorAppearance" });
  const hasColor = opts.color !== void 0;
  const hasIcon = opts.icon !== void 0;
  if (!hasColor && !hasIcon) {
    usage("invalid-option", "color or icon is required", { verb: "setCollaboratorAppearance" });
  }
  if (hasColor && opts.color !== null && opts.color !== "default" && (!Number.isInteger(opts.color) || opts.color < 0)) {
    usage("invalid-option", 'color must be a non-negative integer, null, or "default"', { verb: "setCollaboratorAppearance" });
  }
  if (hasIcon && opts.icon !== null && (typeof opts.icon !== "string" || !COLLABORATOR_ICON_SET.has(opts.icon))) {
    usage("invalid-option", "icon must be a valid collaborator icon or null", { verb: "setCollaboratorAppearance", icon: opts.icon });
  }
  return runTransaction(noggin, ctx, (doc) => {
    const existing = Array.isArray(doc.collaborators) ? doc.collaborators.find((c) => c.id === id) : void 0;
    if (!existing) {
      return { ops: [], result: () => ({ id, color: null, changed: false }) };
    }
    const nextColor = !hasColor ? existing.color : opts.color === "default" ? defaultCollaboratorColor(id, doc.collaborators.filter((c) => c.id !== id)) : opts.color;
    const nextIcon = !hasIcon ? existing.icon : opts.icon === null ? void 0 : opts.icon;
    if (nextColor === existing.color && nextIcon === existing.icon) {
      return {
        ops: [],
        result: () => ({
          id,
          color: existing.color,
          ...existing.icon ? { icon: existing.icon } : {},
          changed: false
        })
      };
    }
    const op = {
      type: "setCollaboratorAppearance",
      id,
      ...hasColor ? { color: nextColor } : {},
      ...hasIcon ? { icon: opts.icon } : {}
    };
    return {
      ops: [op],
      result: () => ({
        id,
        color: nextColor,
        ...nextIcon ? { icon: nextIcon } : {},
        changed: true
      })
    };
  });
}
async function verbReplaceCollaborator(noggin, opts = {}, ctx) {
  const verb = "replaceCollaborator";
  const from = typeof opts.from === "string" ? opts.from.trim() : "";
  const to = typeof opts.to === "string" ? opts.to.trim() : "";
  if (!from || !to) usage("id-required", "from and to collaborator ids required", { verb });
  if (from === to) usage("invalid-option", "from and to must be different", { verb });
  const name = cleanCollaboratorName(opts.name);
  return runTransaction(noggin, ctx, (doc) => {
    const has = (record) => record.createdBy === from || record.lastChangedBy === from || (record.history ?? []).some((entry) => entry.by === from);
    const isUsed = doc.collaborators?.some((c) => c.id === from) || doc.items.some(has) || (doc.deleted ?? []).some(has);
    return {
      ops: isUsed ? [{ type: verb, from, to, ...name ? { name } : {} }] : [],
      result: () => ({ from, to, changed: Boolean(isUsed) })
    };
  });
}
async function verbDelete(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "delete");
  return runTransaction(noggin, ctx, (doc) => {
    const target = requiredTarget(doc, opts, "delete");
    const targetKey = target.key;
    const targetPath = _pathOf(doc.items, target);
    const linked = itemOf(doc.items, target);
    const targetTitle = linked ? linked.title : "";
    const descendants = collectDescendants(doc.items, target);
    if (descendants.length > 0 && opts.recursive !== true) {
      runtime(
        "has-descendants",
        "item has descendants",
        { verb: "delete", path: targetPath, title: targetTitle, descendantCount: descendants.length }
      );
    }
    const at = nowIso(ctx);
    const removeKeys = [target.key, ...descendants.map((d) => d.key)];
    const removed = new Set(removeKeys);
    for (const e of doc.items) {
      if (isLinkEntry(e) && removed.has(e.linkTo) && !removed.has(e.key)) removeKeys.push(e.key);
    }
    const ops = [{ type: "remove", keys: removeKeys }];
    if (isLinkEntry(target)) {
      if (linked && !removed.has(linked.key)) {
        ops.push(...withStamps([{
          type: "history",
          key: linked.key,
          entry: { timestamp: at, by, kind: "unlinked", parentKey: target.parentKey ?? null }
        }], by, at));
      }
    } else if (targetTitle.trim()) {
      const tombstones = [target, ...descendants.filter((d) => !isLinkEntry(d))].map((item) => ({
        ...item,
        lastChangedBy: by,
        lastChangedAt: at,
        history: [...item.history || [], { timestamp: at, by, kind: "deleted" }]
      }));
      ops.push({ type: "recordDeleted", items: tombstones });
    }
    for (const e of doc.items) {
      const after = afterKeysOf(e);
      if (removed.has(e.key) || !after.some((k) => removed.has(k))) continue;
      const dropped = after.filter((k) => removed.has(k));
      const kept = after.filter((k) => !removed.has(k));
      ops.push(...withStamps([
        { type: "set", key: e.key, patch: { after: kept } },
        { type: "history", key: e.key, entry: { timestamp: at, by, kind: "prerequisites", removed: dropped } }
      ], by, at));
    }
    return {
      ops: [...ops, recordCollaboratorOp(by, opts)],
      result: (after) => {
        const parent = target.parentKey ? findByKey(after.items, target.parentKey) : null;
        return {
          deleted: {
            key: targetKey,
            path: targetPath,
            title: targetTitle,
            ...isLinkEntry(target) ? { linkTo: target.linkTo } : {}
          },
          descendantCount: descendants.length,
          view: parent ? buildView(after, parent, {}) : null
        };
      }
    };
  });
}
async function verbRestore(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "restore");
  const key = typeof opts.key === "string" ? opts.key.trim() : "";
  if (!key) usage("key-required", "key required", { verb: "restore" });
  return runTransaction(noggin, ctx, (doc) => {
    const deletedList = doc.deleted ?? EMPTY_DELETED;
    const target = deletedList.find((it) => it.key === key);
    if (!target) runtime("not-found", `deleted item not found: ${key}`, { verb: "restore", key });
    const ordered = [target];
    const restoredKeys = /* @__PURE__ */ new Set([target.key]);
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const candidate of deletedList) {
        if (restoredKeys.has(candidate.key)) continue;
        if (candidate.parentKey && restoredKeys.has(candidate.parentKey)) {
          ordered.push(candidate);
          restoredKeys.add(candidate.key);
          expanded = true;
        }
      }
    }
    const at = nowIso(ctx);
    const liveParent = target.parentKey ? findByKey(doc.items, target.parentKey) : null;
    const rootParentKey = liveParent && !isLinkEntry(liveParent) ? liveParent.key : null;
    const validKeys = /* @__PURE__ */ new Set([
      ...doc.items.filter((e) => !isLinkEntry(e)).map((e) => e.key),
      ...restoredKeys
    ]);
    const ops = [{ type: "removeDeleted", keys: [...restoredKeys] }];
    for (const item of ordered) {
      const parentKey = item.key === target.key ? rootParentKey : item.parentKey;
      const after = afterKeysOf(item).filter((k) => validKeys.has(k) && k !== item.key);
      const history = [...item.history || [], { timestamp: at, by, kind: "restored" }];
      ops.push({
        type: "add",
        parentKey,
        position: "end",
        item: {
          key: item.key,
          parentKey,
          title: item.title,
          ...typeof item.description === "string" && item.description ? { description: item.description } : {},
          status: item.status,
          ...item.paused ? { paused: true } : {},
          ...item.archived ? { archived: true } : {},
          ...createdOf(item),
          lastChangedBy: by,
          lastChangedAt: at,
          history,
          ...after.length ? { after } : {},
          ...attachmentsOf(item).length ? { attachments: cloneAttachments(attachmentsOf(item)) } : {}
        }
      });
    }
    return {
      ops: [...ops, recordCollaboratorOp(by, opts)],
      result: (after) => {
        const live = findByKey(after.items, target.key);
        return {
          restoredKey: target.key,
          restoredCount: ordered.length,
          path: live ? _pathOf(after.items, live) : "",
          title: target.title
        };
      }
    };
  });
}
async function verbCopy(source, dest, opts = {}, ctx) {
  const by = requireBy(opts, "copy");
  if (!source || typeof source.transact !== "function") usage("source-required", "source noggin required", { verb: "copy" });
  if (!dest || typeof dest.transact !== "function") usage("dest-required", "dest noggin required", { verb: "copy" });
  const srcItems = source.items.map(cloneEntry);
  if (srcItems.length === 0) {
    return { copied: 0, mapping: {} };
  }
  const childrenByParent = /* @__PURE__ */ new Map();
  for (const it of srcItems) {
    const parent = it.parentKey ?? null;
    if (!childrenByParent.has(parent)) childrenByParent.set(parent, []);
    childrenByParent.get(parent).push(it);
  }
  const ordered = [];
  function walk(parentKey) {
    const kids = childrenByParent.get(parentKey) || [];
    for (const kid of kids) {
      ordered.push(kid);
      walk(kid.key);
    }
  }
  walk(null);
  const mapping = /* @__PURE__ */ Object.create(null);
  for (const it of ordered) mapping[it.key] = newKey(ctx);
  const at = nowIso(ctx);
  const remapKey = (k) => k && k in mapping ? mapping[k] : k;
  const remapHistory = (entry) => {
    switch (entry.kind) {
      case "moved":
        return {
          ...entry,
          fromParentKey: entry.fromParentKey ? remapKey(entry.fromParentKey) : null,
          toParentKey: entry.toParentKey ? remapKey(entry.toParentKey) : null
        };
      case "prerequisites":
        return {
          ...entry,
          ...entry.added ? { added: entry.added.map(remapKey) } : {},
          ...entry.removed ? { removed: entry.removed.map(remapKey) } : {}
        };
      case "attachments":
        return {
          ...entry,
          ...entry.added ? { added: [...entry.added] } : {},
          ...entry.removed ? { removed: [...entry.removed] } : {}
        };
      case "linked":
      case "unlinked":
        return {
          ...entry,
          parentKey: entry.parentKey ? remapKey(entry.parentKey) : null
        };
      default:
        return { ...entry };
    }
  };
  const ops = ordered.map((it) => {
    const newParentKey = it.parentKey ? mapping[it.parentKey] : null;
    const item = isLinkEntry(it) ? { key: mapping[it.key], parentKey: newParentKey, linkTo: mapping[it.linkTo], createdAt: it.createdAt } : {
      key: mapping[it.key],
      parentKey: newParentKey,
      title: it.title,
      ...typeof it.description === "string" && it.description ? { description: it.description } : {},
      status: it.status,
      ...it.paused ? { paused: true } : {},
      ...it.archived ? { archived: true } : {},
      ...createdOf(it),
      lastChangedBy: by,
      lastChangedAt: at,
      history: (it.history || []).map(remapHistory),
      ...afterKeysOf(it).length ? { after: afterKeysOf(it).map((k) => mapping[k]) } : {},
      ...attachmentsOf(it).length ? { attachments: cloneAttachments(attachmentsOf(it)) } : {}
    };
    return { type: "add", item, parentKey: newParentKey, position: "end" };
  });
  return runTransaction(dest, ctx, () => ({
    ops: [...ops, recordCollaboratorOp(by, opts)],
    result: () => ({ copied: ordered.length, mapping })
  }));
}
async function verbLink(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "link");
  return runTransaction(noggin, ctx, (doc) => {
    const target = itemOf(doc.items, requiredTarget(doc, opts, "link"));
    const placement = resolvePlacement(doc, opts.placement, "link");
    const parentKey = placement ? placementToTarget(doc, placement).parentKey : null;
    const at = nowIso(ctx);
    const link = { key: newKey(ctx), parentKey, linkTo: target.key, createdAt: at };
    const ops = [
      placement ? { type: "add", item: link, placement: { kind: placement.kind, anchor: placement.anchor.key } } : { type: "add", item: link, parentKey: null, position: "end" }
    ];
    assertNoLinkLoop(projectOps(doc, ops).items, "link", link.key);
    const historyOps = withStamps([{
      type: "history",
      key: target.key,
      entry: { timestamp: at, by, kind: "linked", parentKey }
    }], by, at);
    return {
      ops: [...ops, ...historyOps, recordCollaboratorOp(by, opts)],
      result: (after) => buildView(after, findByKey(after.items, link.key), {})
    };
  });
}
function assertNoLinkLoop(items, verb, firstKey) {
  const bad = findLinkLoop(items, firstKey);
  if (!bad) return;
  const target = findByKey(items, bad.linkTo);
  runtime(
    "cycle",
    "a link cannot put an item inside itself",
    { verb, path: _pathOf(items, target), title: target ? target.title : "", link: true }
  );
}
function buildCloseOps(doc, target, opts, verb, at, by, afterKeys = afterKeysOf(target)) {
  const force = opts.force === true;
  const closeAll = opts.closeAll === true;
  const ops = [];
  const ts = at;
  const closing = closeAll ? collectDescendants(doc.items, target).filter((d) => !isLinkEntry(d) && !isDone(d) && !isArchived(d)) : [];
  if (!force && !closeAll) {
    const open = countOpenDescendants(doc.items, target);
    if (open > 0) {
      runtime(
        "open-descendants",
        "item has open descendants",
        { verb, path: _pathOf(doc.items, target), title: target.title, openCount: open }
      );
    }
  }
  if (!force) {
    const closingKeys = /* @__PURE__ */ new Set([target.key, ...closing.map((d) => d.key)]);
    const checks = [...isDone(target) ? [] : [[target, afterKeys]], ...closing.map((d) => [d, afterKeysOf(d)])];
    for (const [item, keys] of checks) {
      const open = keys.map((k) => findByKey(doc.items, k)).filter((p) => p && !isDone(p) && !closingKeys.has(p.key));
      if (open.length > 0) {
        runtime("open-prerequisites", "item has open prerequisites", {
          verb,
          path: _pathOf(doc.items, item),
          title: item.title,
          openCount: open.length,
          prerequisites: open.map((p) => ({ key: p.key, path: _pathOf(doc.items, p), title: p.title }))
        });
      }
    }
  }
  const closePatch = (item) => ({ status: "done", ...item.paused ? { paused: false } : {} });
  for (const d of closing) {
    ops.push({ type: "set", key: d.key, patch: closePatch(d) });
    ops.push({ type: "history", key: d.key, entry: { timestamp: ts, by, kind: "status", from: d.status, to: "done" } });
  }
  if (!isDone(target)) {
    ops.push({ type: "set", key: target.key, patch: closePatch(target) });
    ops.push({ type: "history", key: target.key, entry: { timestamp: ts, by, kind: "status", from: target.status, to: "done" } });
  }
  return ops;
}
function createRegistry() {
  const byScheme = /* @__PURE__ */ new Map();
  return {
    register(provider) {
      if (!provider || typeof provider.scheme !== "string" || !provider.scheme) {
        throw new TypeError("providers.register: provider.scheme (non-empty string) required");
      }
      if (typeof provider.open !== "function") {
        throw new TypeError("providers.register: provider.open function required");
      }
      byScheme.set(provider.scheme, provider);
    },
    unregister(scheme) {
      return byScheme.delete(scheme);
    },
    get(scheme) {
      return byScheme.get(scheme) || null;
    },
    list() {
      return Array.from(byScheme.values()).map((p) => ({ scheme: p.scheme }));
    }
  };
}
function parseLocation(s) {
  const m = String(s == null ? "" : s).match(/^([a-z][a-z0-9+.-]*):\/\/(.*)$/i);
  return m ? { scheme: m[1].toLowerCase(), rest: m[2] } : { scheme: null, rest: String(s == null ? "" : s) };
}
async function openNoggin(location, opts) {
  if (!location) {
    throw new NogginError("location required", { code: "no-location", exitCode: 2 });
  }
  const { scheme, rest } = parseLocation(location);
  if (!scheme) {
    usage(
      "no-scheme",
      'openNoggin requires a URI with an explicit scheme (e.g. "file:///path.yaml")',
      { location }
    );
  }
  const provider = providers.get(scheme);
  if (!provider) {
    usage("no-provider", "no provider registered for scheme", { scheme, location });
  }
  const providerOpts = { ...opts, location };
  if (opts && opts.shared === false) {
    const underlying2 = await provider.open(rest, providerOpts);
    return createSharedHandle(underlying2, null, null);
  }
  const canonicalKey = `${scheme}://${rest}`;
  let entry = sharedHandles.get(canonicalKey);
  if (entry) {
    let underlying2;
    try {
      underlying2 = await entry.openPromise;
    } catch (err) {
      throw err;
    }
    entry.refCount++;
    return createSharedHandle(underlying2, entry, canonicalKey);
  }
  const openPromise = provider.open(rest, providerOpts);
  entry = { handle: null, refCount: 1, openPromise };
  sharedHandles.set(canonicalKey, entry);
  let underlying;
  try {
    underlying = await openPromise;
    entry.handle = underlying;
  } catch (err) {
    sharedHandles.delete(canonicalKey);
    throw err;
  }
  return createSharedHandle(underlying, entry, canonicalKey);
}
function createSharedHandle(underlying, entry, key) {
  let disposed = false;
  const subs = /* @__PURE__ */ new Set();
  function track(sub) {
    subs.add(sub);
    return {
      dispose: () => {
        try {
          sub.dispose();
        } catch {
        }
        subs.delete(sub);
      }
    };
  }
  return {
    get items() {
      return underlying.items;
    },
    get roots() {
      return underlying.roots;
    },
    get title() {
      return underlying.title ?? "";
    },
    get instructions() {
      return underlying.instructions;
    },
    get skills() {
      return underlying.skills ?? EMPTY_SKILLS;
    },
    get collaborators() {
      return underlying.collaborators ?? EMPTY_COLLABORATORS;
    },
    get deleted() {
      return underlying.deleted ?? EMPTY_DELETED;
    },
    /** Provider-set descriptor. Surface it on the handle so callers
     *  (UI code, recents lists, tests) don't have to drill through
     *  `describe()` to reach the canonical URL. */
    get location() {
      return underlying.location;
    },
    /** Optional provider flag: when truthy, the provider has declared
     *  the noggin read-only and every `apply()` will reject. Surfaced
     *  here so UIs can gate mutation affordances preemptively rather
     *  than catching errors after the fact. */
    get readOnly() {
      return underlying.readOnly === true;
    },
    /** Optional: where a person can look at what's stored. */
    get sourceUri() {
      return underlying.sourceUri;
    },
    findByKey: (k) => underlying.findByKey(k),
    childrenOf: (k) => underlying.childrenOf(k),
    pathOf: (i) => underlying.pathOf(i),
    resolvePath: (p) => underlying.resolvePath(p),
    tryResolvePath: (p) => underlying.tryResolvePath(p),
    describe: () => underlying.describe(),
    transact(plan, options) {
      if (disposed) {
        return Promise.reject(new NogginError("noggin: handle disposed", { code: "disposed", exitCode: 2 }));
      }
      return underlying.transact(plan, options);
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      for (const s of [...subs]) {
        try {
          s.dispose();
        } catch {
        }
      }
      subs.clear();
      if (entry) {
        entry.refCount--;
        if (entry.refCount <= 0) {
          sharedHandles.delete(key);
          await underlying.dispose();
        }
      } else {
        await underlying.dispose();
      }
    },
    onDidChange(fn) {
      if (disposed) return { dispose: () => {
      } };
      return track(underlying.onDidChange(fn));
    },
    onDidError(fn) {
      if (disposed) return { dispose: () => {
      } };
      return track(underlying.onDidError(fn));
    }
  };
}
function documentsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if ((a.title ?? "") !== (b.title ?? "")) return false;
  if ((a.instructions ?? "") !== (b.instructions ?? "")) return false;
  if (!skillsEqual(a.skills, b.skills)) return false;
  if (!collaboratorsEqual(a.collaborators, b.collaborators)) return false;
  if (!itemListsEqual(a.deleted, b.deleted)) return false;
  if (a.items.length !== b.items.length) return false;
  for (let i = 0; i < a.items.length; i++) {
    if (!itemsEqual(a.items[i], b.items[i])) return false;
  }
  return true;
}
function itemListsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    if (!itemsEqual(al[i], bl[i])) return false;
  }
  return true;
}
function collaboratorsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    if (al[i].id !== bl[i].id) return false;
    if ((al[i].name ?? "") !== (bl[i].name ?? "")) return false;
    if (al[i].color !== bl[i].color) return false;
    if ((al[i].icon ?? "") !== (bl[i].icon ?? "")) return false;
    if (Boolean(al[i].archived) !== Boolean(bl[i].archived)) return false;
  }
  return true;
}
function itemsEqual(a, b) {
  if (a === b) return true;
  if (a.key !== b.key) return false;
  if (a.parentKey !== b.parentKey) return false;
  if (a.linkTo !== b.linkTo) return false;
  if (a.title !== b.title) return false;
  if ((a.description ?? "") !== (b.description ?? "")) return false;
  if (a.status !== b.status) return false;
  if (Boolean(a.paused) !== Boolean(b.paused)) return false;
  if (Boolean(a.archived) !== Boolean(b.archived)) return false;
  if (a.createdAt !== b.createdAt) return false;
  if (a.createdBy !== b.createdBy) return false;
  if (a.lastChangedBy !== b.lastChangedBy) return false;
  if (a.lastChangedAt !== b.lastChangedAt) return false;
  if (!keyListsEqual(a.after, b.after)) return false;
  if (!attachmentsEqual(a.attachments, b.attachments)) return false;
  if (!historyEqual(a.history, b.history)) return false;
  return true;
}
function keyListsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  return al.length === bl.length && al.every((k, i) => k === bl[i]);
}
function freezeHistoryEntry(entry) {
  if (entry.kind === "prerequisites" || entry.kind === "attachments") {
    if (entry.added) Object.freeze(entry.added);
    if (entry.removed) Object.freeze(entry.removed);
  }
  Object.freeze(entry);
}
function freezeAttachments(attachments) {
  if (!Array.isArray(attachments)) return;
  for (const a of attachments) Object.freeze(a);
  Object.freeze(attachments);
}
function freezeDocument(doc) {
  if (Array.isArray(doc.skills)) {
    for (const s of doc.skills) Object.freeze(s);
    Object.freeze(doc.skills);
  }
  if (Array.isArray(doc.collaborators)) {
    for (const c of doc.collaborators) Object.freeze(c);
    Object.freeze(doc.collaborators);
  }
  if (Array.isArray(doc.deleted)) {
    for (const item of doc.deleted) {
      for (const entry of item.history || []) freezeHistoryEntry(entry);
      if (item.history) Object.freeze(item.history);
      if (item.after) Object.freeze(item.after);
      freezeAttachments(item.attachments);
      Object.freeze(item);
    }
    Object.freeze(doc.deleted);
  }
  for (const item of doc.items) {
    for (const entry of item.history || []) freezeHistoryEntry(entry);
    if (item.history) Object.freeze(item.history);
    if (item.after) Object.freeze(item.after);
    freezeAttachments(item.attachments);
    Object.freeze(item);
  }
  Object.freeze(doc.items);
  Object.freeze(doc);
  return doc;
}
function diffDocuments(prev, next) {
  const changes = [];
  const prevItems = prev && prev.items || [];
  const nextItems = next && next.items || [];
  const prevByKey = new Map(prevItems.map((it) => [it.key, it]));
  const nextByKey = new Map(nextItems.map((it) => [it.key, it]));
  function positionIn(items, item) {
    let pos = 0;
    for (const it of items) {
      if ((it.parentKey ?? null) !== (item.parentKey ?? null)) continue;
      if (it.key === item.key) return pos;
      pos++;
    }
    return -1;
  }
  for (const [key] of prevByKey) {
    if (!nextByKey.has(key)) changes.push({ kind: "removed", key });
  }
  for (const [key, nextItem] of nextByKey) {
    const prevItem = prevByKey.get(key);
    if (!prevItem) {
      changes.push({
        kind: "added",
        key,
        parentKey: nextItem.parentKey ?? null,
        position: positionIn(nextItems, nextItem)
      });
      continue;
    }
    const prevParent = prevItem.parentKey ?? null;
    const nextParent = nextItem.parentKey ?? null;
    const prevPos = positionIn(prevItems, prevItem);
    const nextPos = positionIn(nextItems, nextItem);
    if (prevParent !== nextParent || prevPos !== nextPos) {
      changes.push({
        kind: "moved",
        key,
        from: { parentKey: prevParent, position: prevPos },
        to: { parentKey: nextParent, position: nextPos }
      });
    }
    const fields = [];
    if (prevItem.title !== nextItem.title) fields.push("title");
    if ((prevItem.description ?? "") !== (nextItem.description ?? "")) fields.push("description");
    if (prevItem.status !== nextItem.status) fields.push("status");
    if (Boolean(prevItem.paused) !== Boolean(nextItem.paused)) fields.push("paused");
    if (Boolean(prevItem.archived) !== Boolean(nextItem.archived)) fields.push("archived");
    if (!historyEqual(prevItem.history, nextItem.history)) fields.push("history");
    if (!keyListsEqual(prevItem.after, nextItem.after)) fields.push("after");
    if (!attachmentsEqual(prevItem.attachments, nextItem.attachments)) fields.push("attachments");
    if (prevItem.createdBy !== nextItem.createdBy) fields.push("createdBy");
    if (prevItem.lastChangedBy !== nextItem.lastChangedBy) fields.push("lastChangedBy");
    if (prevItem.lastChangedAt !== nextItem.lastChangedAt) fields.push("lastChangedAt");
    if (fields.length) changes.push({ kind: "updated", key, fields });
  }
  if (((prev && prev.title) ?? "") !== ((next && next.title) ?? "")) {
    changes.push({ kind: "title" });
  }
  if (((prev && prev.instructions) ?? "") !== ((next && next.instructions) ?? "")) {
    changes.push({ kind: "instructions" });
  }
  if (!skillsEqual(prev && prev.skills, next && next.skills)) {
    changes.push({ kind: "skills" });
  }
  if (!collaboratorsEqual(prev && prev.collaborators, next && next.collaborators)) {
    changes.push({ kind: "collaborators" });
  }
  if (!itemListsEqual(prev && prev.deleted, next && next.deleted)) {
    changes.push({ kind: "deleted" });
  }
  return changes;
}
function historyEntryEqual(a, b) {
  if (a === b) return true;
  if (a.timestamp !== b.timestamp || a.by !== b.by || a.kind !== b.kind) return false;
  switch (a.kind) {
    case "created":
    case "description":
    case "deleted":
    case "restored":
      return true;
    case "note":
      return a.text === b.text;
    case "status":
      return a.from === b.from && a.to === b.to;
    case "paused":
      return a.paused === b.paused;
    case "archived":
      return a.archived === b.archived;
    case "renamed":
      return a.from === b.from && a.to === b.to;
    case "moved":
      return a.fromParentKey === b.fromParentKey && a.toParentKey === b.toParentKey && a.fromPosition === b.fromPosition && a.toPosition === b.toPosition;
    case "prerequisites":
    case "attachments":
      return keyListsEqual(a.added, b.added) && keyListsEqual(a.removed, b.removed);
    case "linked":
    case "unlinked":
      return a.parentKey === b.parentKey;
    default:
      return false;
  }
}
function historyEqual(a, b) {
  const ah = a || [];
  const bh = b || [];
  if (ah.length !== bh.length) return false;
  for (let i = 0; i < ah.length; i++) {
    if (!historyEntryEqual(ah[i], bh[i])) return false;
  }
  return true;
}
var SCHEMA_VERSION, RESPONSE_ENVELOPE_VERSION, JSON_SCHEMA_VERSION, STATUSES, ITEM_STATES, HISTORY_KINDS, NogginError, COLLABORATOR_COLOR_COUNT, COLLABORATOR_ICONS, COLLABORATOR_ICON_SET, EMPTY_COLLABORATORS, EMPTY_DELETED, RFC3339_DATE_TIME, EMPTY_SKILLS, LEGACY_PERSON_ID, PERSON_ID, KEY_PATTERN, BATCH_REF_PATTERN, LINE_BREAK, OUTLINE_PATH, STATE_MARKS, PRUNABLE_DEFAULTS, verbs, ADD_ITEM_FIELDS, providers, sharedHandles;
var init_noggin_api = __esm({
  "engine/noggin-api.mjs"() {
    init_skills();
    SCHEMA_VERSION = 1;
    RESPONSE_ENVELOPE_VERSION = 3;
    JSON_SCHEMA_VERSION = RESPONSE_ENVELOPE_VERSION;
    STATUSES = ["draft", "pending", "in_progress", "done"];
    ITEM_STATES = ["draft", "ready", "waiting", "in_progress", "paused", "done", "archived"];
    HISTORY_KINDS = /* @__PURE__ */ new Set([
      "created",
      "note",
      "description",
      "status",
      "paused",
      "archived",
      "renamed",
      "moved",
      "prerequisites",
      "attachments",
      "linked",
      "unlinked",
      "deleted",
      "restored"
    ]);
    NogginError = class extends Error {
      /**
       * @param {string} message
       * @param {{ code?: string, exitCode?: number, data?: Record<string, unknown> }} [opts]
       */
      constructor(message, opts = {}) {
        super(message);
        this.name = "NogginError";
        this.code = opts.code || "noggin-error";
        this.exitCode = typeof opts.exitCode === "number" ? opts.exitCode : 2;
        this.data = Object.freeze(opts.data ? { ...opts.data } : {});
      }
    };
    COLLABORATOR_COLOR_COUNT = 6;
    COLLABORATOR_ICONS = Object.freeze([
      // Identity & AI
      "bot",
      "person",
      "team",
      "sparkle",
      "wand",
      "bolt",
      "chip",
      "bulb",
      // Code, Debug & Quality
      "code",
      "terminal",
      "bug",
      "flask",
      "tools",
      "gear",
      "layers",
      "package",
      // Research, Planning & Docs
      "telescope",
      "compass",
      "map",
      "target",
      "book",
      "notebook",
      "chat",
      "search",
      // Systems, Data & Security
      "database",
      "server",
      "cloud",
      "globe",
      "shield",
      "key",
      "pulse",
      "graph",
      // Ship, Design & Extras
      "rocket",
      "flame",
      "palette",
      "browser",
      "megaphone",
      "star",
      "heart",
      "coffee"
    ]);
    COLLABORATOR_ICON_SET = new Set(COLLABORATOR_ICONS);
    EMPTY_COLLABORATORS = Object.freeze([]);
    EMPTY_DELETED = Object.freeze([]);
    RFC3339_DATE_TIME = /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})$/;
    EMPTY_SKILLS = Object.freeze([]);
    LEGACY_PERSON_ID = "user";
    PERSON_ID = /^person:([a-z]+)\/(\S+)$/;
    KEY_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
    BATCH_REF_PATTERN = /^%[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
    LINE_BREAK = /[\r\n]/;
    OUTLINE_PATH = /^\d+(?:\.\d+)*\.?$/;
    STATE_MARKS = Object.freeze({
      archived: "\u2339",
      done: "\u2713",
      paused: "\u29B7",
      in_progress: "\u25D1",
      draft: "\u25CC",
      waiting: "\u2296",
      ready: "\u25CB"
    });
    PRUNABLE_DEFAULTS = {
      parentKey: (v) => v === null,
      waiting: (v) => v === false,
      history: (v) => Array.isArray(v) && v.length === 0,
      prerequisites: (v) => Array.isArray(v) && v.length === 0,
      descendantCount: (v) => v === 0,
      exists: (v) => v === false,
      env: (v) => v === null,
      view: (v) => v === null
    };
    verbs = {
      add: verbAdd,
      move: verbMove,
      done: verbDone,
      edit: verbEdit,
      show: verbShow,
      note: verbNote,
      delete: verbDelete,
      restore: verbRestore,
      copy: verbCopy,
      link: verbLink,
      setTitle: verbSetTitle,
      setInstructions: verbSetInstructions,
      setSkill: verbSetSkill,
      deleteSkill: verbDeleteSkill,
      archiveCollaborator: verbArchiveCollaborator,
      setCollaboratorAppearance: verbSetCollaboratorAppearance,
      replaceCollaborator: verbReplaceCollaborator
    };
    ADD_ITEM_FIELDS = ["title", "description", "ref", "status", "paused", "notes", "attachments", "prerequisites", "children"];
    providers = createRegistry();
    sharedHandles = /* @__PURE__ */ new Map();
  }
});

// engine/node_modules/js-yaml/dist/js-yaml.mjs
var __create, __defProp2, __getOwnPropDesc, __getOwnPropNames2, __getProtoOf, __hasOwnProp, __commonJSMin, __copyProps, __toESM, require_common, require_exception, require_snippet, require_type, require_schema, require_str, require_seq, require_map, require_failsafe, require_null, require_bool, require_int, require_float, require_json, require_core, require_timestamp, require_merge, require_binary, require_omap, require_pairs, require_set, require_default, require_loader, require_dumper, import_js_yaml, Type, Schema, FAILSAFE_SCHEMA, JSON_SCHEMA, CORE_SCHEMA, DEFAULT_SCHEMA, load, loadAll, dump, YAMLException, types, safeLoad, safeLoadAll, safeDump, index_vite_proxy_tmp_default;
var init_js_yaml = __esm({
  "engine/node_modules/js-yaml/dist/js-yaml.mjs"() {
    __create = Object.create;
    __defProp2 = Object.defineProperty;
    __getOwnPropDesc = Object.getOwnPropertyDescriptor;
    __getOwnPropNames2 = Object.getOwnPropertyNames;
    __getProtoOf = Object.getPrototypeOf;
    __hasOwnProp = Object.prototype.hasOwnProperty;
    __commonJSMin = (cb, mod) => () => (mod || (cb((mod = { exports: {} }).exports, mod), cb = null), mod.exports);
    __copyProps = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") for (var keys = __getOwnPropNames2(from), i = 0, n = keys.length, key; i < n; i++) {
        key = keys[i];
        if (!__hasOwnProp.call(to, key) && key !== except) __defProp2(to, key, {
          get: ((k) => from[k]).bind(null, key),
          enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
        });
      }
      return to;
    };
    __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule ? __defProp2(target, "default", {
      value: mod,
      enumerable: true
    }) : target, mod));
    require_common = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      function isNothing(subject) {
        return typeof subject === "undefined" || subject === null;
      }
      function isObject(subject) {
        return typeof subject === "object" && subject !== null;
      }
      function toArray(sequence) {
        if (Array.isArray(sequence)) return sequence;
        else if (isNothing(sequence)) return [];
        return [sequence];
      }
      function extend(target, source) {
        if (source) {
          const sourceKeys = Object.keys(source);
          for (let index = 0, length = sourceKeys.length; index < length; index += 1) {
            const key = sourceKeys[index];
            target[key] = source[key];
          }
        }
        return target;
      }
      function repeat(string, count) {
        let result = "";
        for (let cycle = 0; cycle < count; cycle += 1) result += string;
        return result;
      }
      function isNegativeZero(number) {
        return number === 0 && Number.NEGATIVE_INFINITY === 1 / number;
      }
      module.exports.isNothing = isNothing;
      module.exports.isObject = isObject;
      module.exports.toArray = toArray;
      module.exports.repeat = repeat;
      module.exports.isNegativeZero = isNegativeZero;
      module.exports.extend = extend;
    }));
    require_exception = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      function formatError2(exception, compact) {
        let where = "";
        const message = exception.reason || "(unknown reason)";
        if (!exception.mark) return message;
        if (exception.mark.name) where += 'in "' + exception.mark.name + '" ';
        where += "(" + (exception.mark.line + 1) + ":" + (exception.mark.column + 1) + ")";
        if (!compact && exception.mark.snippet) where += "\n\n" + exception.mark.snippet;
        return message + " " + where;
      }
      function YAMLException2(reason, mark) {
        Error.call(this);
        this.name = "YAMLException";
        this.reason = reason;
        this.mark = mark;
        this.message = formatError2(this, false);
        if (Error.captureStackTrace) Error.captureStackTrace(this, this.constructor);
        else this.stack = (/* @__PURE__ */ new Error()).stack || "";
      }
      YAMLException2.prototype = Object.create(Error.prototype);
      YAMLException2.prototype.constructor = YAMLException2;
      YAMLException2.prototype.toString = function toString(compact) {
        return this.name + ": " + formatError2(this, compact);
      };
      module.exports = YAMLException2;
    }));
    require_snippet = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var common = require_common();
      function getLine(buffer, lineStart, lineEnd, position, maxLineLength) {
        let head = "";
        let tail = "";
        const maxHalfLength = Math.floor(maxLineLength / 2) - 1;
        if (position - lineStart > maxHalfLength) {
          head = " ... ";
          lineStart = position - maxHalfLength + head.length;
        }
        if (lineEnd - position > maxHalfLength) {
          tail = " ...";
          lineEnd = position + maxHalfLength - tail.length;
        }
        return {
          str: head + buffer.slice(lineStart, lineEnd).replace(/\t/g, "\u2192") + tail,
          pos: position - lineStart + head.length
        };
      }
      function padStart(string, max) {
        return common.repeat(" ", max - string.length) + string;
      }
      function makeSnippet(mark, options) {
        options = Object.create(options || null);
        if (!mark.buffer) return null;
        if (!options.maxLength) options.maxLength = 79;
        if (typeof options.indent !== "number") options.indent = 1;
        if (typeof options.linesBefore !== "number") options.linesBefore = 3;
        if (typeof options.linesAfter !== "number") options.linesAfter = 2;
        const re = /\r?\n|\r|\0/g;
        const lineStarts = [0];
        const lineEnds = [];
        let match;
        let foundLineNo = -1;
        while (match = re.exec(mark.buffer)) {
          lineEnds.push(match.index);
          lineStarts.push(match.index + match[0].length);
          if (mark.position <= match.index && foundLineNo < 0) foundLineNo = lineStarts.length - 2;
        }
        if (foundLineNo < 0) foundLineNo = lineStarts.length - 1;
        let result = "";
        const lineNoLength = Math.min(mark.line + options.linesAfter, lineEnds.length).toString().length;
        const maxLineLength = options.maxLength - (options.indent + lineNoLength + 3);
        for (let i = 1; i <= options.linesBefore; i++) {
          if (foundLineNo - i < 0) break;
          const line2 = getLine(mark.buffer, lineStarts[foundLineNo - i], lineEnds[foundLineNo - i], mark.position - (lineStarts[foundLineNo] - lineStarts[foundLineNo - i]), maxLineLength);
          result = common.repeat(" ", options.indent) + padStart((mark.line - i + 1).toString(), lineNoLength) + " | " + line2.str + "\n" + result;
        }
        const line = getLine(mark.buffer, lineStarts[foundLineNo], lineEnds[foundLineNo], mark.position, maxLineLength);
        result += common.repeat(" ", options.indent) + padStart((mark.line + 1).toString(), lineNoLength) + " | " + line.str + "\n";
        result += common.repeat("-", options.indent + lineNoLength + 3 + line.pos) + "^\n";
        for (let i = 1; i <= options.linesAfter; i++) {
          if (foundLineNo + i >= lineEnds.length) break;
          const line2 = getLine(mark.buffer, lineStarts[foundLineNo + i], lineEnds[foundLineNo + i], mark.position - (lineStarts[foundLineNo] - lineStarts[foundLineNo + i]), maxLineLength);
          result += common.repeat(" ", options.indent) + padStart((mark.line + i + 1).toString(), lineNoLength) + " | " + line2.str + "\n";
        }
        return result.replace(/\n$/, "");
      }
      module.exports = makeSnippet;
    }));
    require_type = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var YAMLException2 = require_exception();
      var TYPE_CONSTRUCTOR_OPTIONS = [
        "kind",
        "multi",
        "resolve",
        "construct",
        "instanceOf",
        "predicate",
        "represent",
        "representName",
        "defaultStyle",
        "styleAliases"
      ];
      var YAML_NODE_KINDS = [
        "scalar",
        "sequence",
        "mapping"
      ];
      function compileStyleAliases(map) {
        const result = {};
        if (map !== null) Object.keys(map).forEach(function(style) {
          map[style].forEach(function(alias) {
            result[String(alias)] = style;
          });
        });
        return result;
      }
      function Type2(tag, options) {
        options = options || {};
        Object.keys(options).forEach(function(name) {
          if (TYPE_CONSTRUCTOR_OPTIONS.indexOf(name) === -1) throw new YAMLException2('Unknown option "' + name + '" is met in definition of "' + tag + '" YAML type.');
        });
        this.options = options;
        this.tag = tag;
        this.kind = options["kind"] || null;
        this.resolve = options["resolve"] || function() {
          return true;
        };
        this.construct = options["construct"] || function(data) {
          return data;
        };
        this.instanceOf = options["instanceOf"] || null;
        this.predicate = options["predicate"] || null;
        this.represent = options["represent"] || null;
        this.representName = options["representName"] || null;
        this.defaultStyle = options["defaultStyle"] || null;
        this.multi = options["multi"] || false;
        this.styleAliases = compileStyleAliases(options["styleAliases"] || null);
        if (YAML_NODE_KINDS.indexOf(this.kind) === -1) throw new YAMLException2('Unknown kind "' + this.kind + '" is specified for "' + tag + '" YAML type.');
      }
      module.exports = Type2;
    }));
    require_schema = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var YAMLException2 = require_exception();
      var Type2 = require_type();
      function compileList(schema, name) {
        const result = [];
        schema[name].forEach(function(currentType) {
          let newIndex = result.length;
          result.forEach(function(previousType, previousIndex) {
            if (previousType.tag === currentType.tag && previousType.kind === currentType.kind && previousType.multi === currentType.multi) newIndex = previousIndex;
          });
          result[newIndex] = currentType;
        });
        return result;
      }
      function compileMap() {
        const result = {
          scalar: {},
          sequence: {},
          mapping: {},
          fallback: {},
          multi: {
            scalar: [],
            sequence: [],
            mapping: [],
            fallback: []
          }
        };
        function collectType(type) {
          if (type.multi) {
            result.multi[type.kind].push(type);
            result.multi["fallback"].push(type);
          } else result[type.kind][type.tag] = result["fallback"][type.tag] = type;
        }
        for (let index = 0, length = arguments.length; index < length; index += 1) arguments[index].forEach(collectType);
        return result;
      }
      function Schema2(definition) {
        return this.extend(definition);
      }
      Schema2.prototype.extend = function extend(definition) {
        let implicit = [];
        let explicit = [];
        if (definition instanceof Type2) explicit.push(definition);
        else if (Array.isArray(definition)) explicit = explicit.concat(definition);
        else if (definition && (Array.isArray(definition.implicit) || Array.isArray(definition.explicit))) {
          if (definition.implicit) implicit = implicit.concat(definition.implicit);
          if (definition.explicit) explicit = explicit.concat(definition.explicit);
        } else throw new YAMLException2("Schema.extend argument should be a Type, [ Type ], or a schema definition ({ implicit: [...], explicit: [...] })");
        implicit.forEach(function(type) {
          if (!(type instanceof Type2)) throw new YAMLException2("Specified list of YAML types (or a single Type object) contains a non-Type object.");
          if (type.loadKind && type.loadKind !== "scalar") throw new YAMLException2("There is a non-scalar type in the implicit list of a schema. Implicit resolving of such types is not supported.");
          if (type.multi) throw new YAMLException2("There is a multi type in the implicit list of a schema. Multi tags can only be listed as explicit.");
        });
        explicit.forEach(function(type) {
          if (!(type instanceof Type2)) throw new YAMLException2("Specified list of YAML types (or a single Type object) contains a non-Type object.");
        });
        const result = Object.create(Schema2.prototype);
        result.implicit = (this.implicit || []).concat(implicit);
        result.explicit = (this.explicit || []).concat(explicit);
        result.compiledImplicit = compileList(result, "implicit");
        result.compiledExplicit = compileList(result, "explicit");
        result.compiledTypeMap = compileMap(result.compiledImplicit, result.compiledExplicit);
        return result;
      };
      module.exports = Schema2;
    }));
    require_str = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      module.exports = new (require_type())("tag:yaml.org,2002:str", {
        kind: "scalar",
        construct: function(data) {
          return data !== null ? data : "";
        }
      });
    }));
    require_seq = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      module.exports = new (require_type())("tag:yaml.org,2002:seq", {
        kind: "sequence",
        construct: function(data) {
          return data !== null ? data : [];
        }
      });
    }));
    require_map = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      module.exports = new (require_type())("tag:yaml.org,2002:map", {
        kind: "mapping",
        construct: function(data) {
          return data !== null ? data : {};
        }
      });
    }));
    require_failsafe = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      module.exports = new (require_schema())({ explicit: [
        require_str(),
        require_seq(),
        require_map()
      ] });
    }));
    require_null = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var Type2 = require_type();
      function resolveYamlNull(data) {
        if (data === null) return true;
        const max = data.length;
        return max === 1 && data === "~" || max === 4 && (data === "null" || data === "Null" || data === "NULL");
      }
      function constructYamlNull() {
        return null;
      }
      function isNull(object) {
        return object === null;
      }
      module.exports = new Type2("tag:yaml.org,2002:null", {
        kind: "scalar",
        resolve: resolveYamlNull,
        construct: constructYamlNull,
        predicate: isNull,
        represent: {
          canonical: function() {
            return "~";
          },
          lowercase: function() {
            return "null";
          },
          uppercase: function() {
            return "NULL";
          },
          camelcase: function() {
            return "Null";
          },
          empty: function() {
            return "";
          }
        },
        defaultStyle: "lowercase"
      });
    }));
    require_bool = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var Type2 = require_type();
      function resolveYamlBoolean(data) {
        if (data === null) return false;
        const max = data.length;
        return max === 4 && (data === "true" || data === "True" || data === "TRUE") || max === 5 && (data === "false" || data === "False" || data === "FALSE");
      }
      function constructYamlBoolean(data) {
        return data === "true" || data === "True" || data === "TRUE";
      }
      function isBoolean(object) {
        return Object.prototype.toString.call(object) === "[object Boolean]";
      }
      module.exports = new Type2("tag:yaml.org,2002:bool", {
        kind: "scalar",
        resolve: resolveYamlBoolean,
        construct: constructYamlBoolean,
        predicate: isBoolean,
        represent: {
          lowercase: function(object) {
            return object ? "true" : "false";
          },
          uppercase: function(object) {
            return object ? "TRUE" : "FALSE";
          },
          camelcase: function(object) {
            return object ? "True" : "False";
          }
        },
        defaultStyle: "lowercase"
      });
    }));
    require_int = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var common = require_common();
      var Type2 = require_type();
      function isHexCode(c) {
        return c >= 48 && c <= 57 || c >= 65 && c <= 70 || c >= 97 && c <= 102;
      }
      function isOctCode(c) {
        return c >= 48 && c <= 55;
      }
      function isDecCode(c) {
        return c >= 48 && c <= 57;
      }
      function resolveYamlInteger(data) {
        if (data === null) return false;
        const max = data.length;
        let index = 0;
        let hasDigits = false;
        if (!max) return false;
        let ch = data[index];
        if (ch === "-" || ch === "+") ch = data[++index];
        if (ch === "0") {
          if (index + 1 === max) return true;
          ch = data[++index];
          if (ch === "b") {
            index++;
            for (; index < max; index++) {
              ch = data[index];
              if (ch !== "0" && ch !== "1") return false;
              hasDigits = true;
            }
            return hasDigits && Number.isFinite(parseYamlInteger(data));
          }
          if (ch === "x") {
            index++;
            for (; index < max; index++) {
              if (!isHexCode(data.charCodeAt(index))) return false;
              hasDigits = true;
            }
            return hasDigits && Number.isFinite(parseYamlInteger(data));
          }
          if (ch === "o") {
            index++;
            for (; index < max; index++) {
              if (!isOctCode(data.charCodeAt(index))) return false;
              hasDigits = true;
            }
            return hasDigits && Number.isFinite(parseYamlInteger(data));
          }
        }
        for (; index < max; index++) {
          if (!isDecCode(data.charCodeAt(index))) return false;
          hasDigits = true;
        }
        if (!hasDigits) return false;
        return Number.isFinite(parseYamlInteger(data));
      }
      function parseYamlInteger(data) {
        let value = data;
        let sign = 1;
        let ch = value[0];
        if (ch === "-" || ch === "+") {
          if (ch === "-") sign = -1;
          value = value.slice(1);
          ch = value[0];
        }
        if (value === "0") return 0;
        if (ch === "0") {
          if (value[1] === "b") return sign * parseInt(value.slice(2), 2);
          if (value[1] === "x") return sign * parseInt(value.slice(2), 16);
          if (value[1] === "o") return sign * parseInt(value.slice(2), 8);
        }
        return sign * parseInt(value, 10);
      }
      function constructYamlInteger(data) {
        return parseYamlInteger(data);
      }
      function isInteger(object) {
        return Object.prototype.toString.call(object) === "[object Number]" && object % 1 === 0 && !common.isNegativeZero(object);
      }
      module.exports = new Type2("tag:yaml.org,2002:int", {
        kind: "scalar",
        resolve: resolveYamlInteger,
        construct: constructYamlInteger,
        predicate: isInteger,
        represent: {
          binary: function(obj) {
            return obj >= 0 ? "0b" + obj.toString(2) : "-0b" + obj.toString(2).slice(1);
          },
          octal: function(obj) {
            return obj >= 0 ? "0o" + obj.toString(8) : "-0o" + obj.toString(8).slice(1);
          },
          decimal: function(obj) {
            return obj.toString(10);
          },
          hexadecimal: function(obj) {
            return obj >= 0 ? "0x" + obj.toString(16).toUpperCase() : "-0x" + obj.toString(16).toUpperCase().slice(1);
          }
        },
        defaultStyle: "decimal",
        styleAliases: {
          binary: [2, "bin"],
          octal: [8, "oct"],
          decimal: [10, "dec"],
          hexadecimal: [16, "hex"]
        }
      });
    }));
    require_float = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var common = require_common();
      var Type2 = require_type();
      var YAML_FLOAT_PATTERN = /* @__PURE__ */ new RegExp("^(?:[-+]?(?:[0-9]+)(?:\\.[0-9]*)?(?:[eE][-+]?[0-9]+)?|\\.[0-9]+(?:[eE][-+]?[0-9]+)?|[-+]?\\.(?:inf|Inf|INF)|\\.(?:nan|NaN|NAN))$");
      var YAML_FLOAT_SPECIAL_PATTERN = /* @__PURE__ */ new RegExp("^(?:[-+]?\\.(?:inf|Inf|INF)|\\.(?:nan|NaN|NAN))$");
      function resolveYamlFloat(data) {
        if (data === null) return false;
        if (!YAML_FLOAT_PATTERN.test(data)) return false;
        if (Number.isFinite(parseFloat(data, 10))) return true;
        return YAML_FLOAT_SPECIAL_PATTERN.test(data);
      }
      function constructYamlFloat(data) {
        let value = data.toLowerCase();
        const sign = value[0] === "-" ? -1 : 1;
        if ("+-".indexOf(value[0]) >= 0) value = value.slice(1);
        if (value === ".inf") return sign === 1 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
        else if (value === ".nan") return NaN;
        return sign * parseFloat(value, 10);
      }
      var SCIENTIFIC_WITHOUT_DOT = /^[-+]?[0-9]+e/;
      function representYamlFloat(object, style) {
        if (isNaN(object)) switch (style) {
          case "lowercase":
            return ".nan";
          case "uppercase":
            return ".NAN";
          case "camelcase":
            return ".NaN";
        }
        else if (Number.POSITIVE_INFINITY === object) switch (style) {
          case "lowercase":
            return ".inf";
          case "uppercase":
            return ".INF";
          case "camelcase":
            return ".Inf";
        }
        else if (Number.NEGATIVE_INFINITY === object) switch (style) {
          case "lowercase":
            return "-.inf";
          case "uppercase":
            return "-.INF";
          case "camelcase":
            return "-.Inf";
        }
        else if (common.isNegativeZero(object)) return "-0.0";
        const res = object.toString(10);
        return SCIENTIFIC_WITHOUT_DOT.test(res) ? res.replace("e", ".e") : res;
      }
      function isFloat(object) {
        return Object.prototype.toString.call(object) === "[object Number]" && (object % 1 !== 0 || common.isNegativeZero(object));
      }
      module.exports = new Type2("tag:yaml.org,2002:float", {
        kind: "scalar",
        resolve: resolveYamlFloat,
        construct: constructYamlFloat,
        predicate: isFloat,
        represent: representYamlFloat,
        defaultStyle: "lowercase"
      });
    }));
    require_json = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      module.exports = require_failsafe().extend({ implicit: [
        require_null(),
        require_bool(),
        require_int(),
        require_float()
      ] });
    }));
    require_core = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      module.exports = require_json();
    }));
    require_timestamp = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var Type2 = require_type();
      var YAML_DATE_REGEXP = /* @__PURE__ */ new RegExp("^([0-9][0-9][0-9][0-9])-([0-9][0-9])-([0-9][0-9])$");
      var YAML_TIMESTAMP_REGEXP = /* @__PURE__ */ new RegExp("^([0-9][0-9][0-9][0-9])-([0-9][0-9]?)-([0-9][0-9]?)(?:[Tt]|[ \\t]+)([0-9][0-9]?):([0-9][0-9]):([0-9][0-9])(?:\\.([0-9]*))?(?:[ \\t]*(Z|([-+])([0-9][0-9]?)(?::([0-9][0-9]))?))?$");
      function resolveYamlTimestamp(data) {
        if (data === null) return false;
        if (YAML_DATE_REGEXP.exec(data) !== null) return true;
        if (YAML_TIMESTAMP_REGEXP.exec(data) !== null) return true;
        return false;
      }
      function constructYamlTimestamp(data) {
        let fraction = 0;
        let delta = null;
        let match = YAML_DATE_REGEXP.exec(data);
        if (match === null) match = YAML_TIMESTAMP_REGEXP.exec(data);
        if (match === null) throw new Error("Date resolve error");
        const year = +match[1];
        const month = +match[2] - 1;
        const day = +match[3];
        if (!match[4]) return new Date(Date.UTC(year, month, day));
        const hour = +match[4];
        const minute = +match[5];
        const second = +match[6];
        if (match[7]) {
          fraction = match[7].slice(0, 3);
          while (fraction.length < 3) fraction += "0";
          fraction = +fraction;
        }
        if (match[9]) {
          const tzHour = +match[10];
          const tzMinute = +(match[11] || 0);
          delta = (tzHour * 60 + tzMinute) * 6e4;
          if (match[9] === "-") delta = -delta;
        }
        const date = new Date(Date.UTC(year, month, day, hour, minute, second, fraction));
        if (delta) date.setTime(date.getTime() - delta);
        return date;
      }
      function representYamlTimestamp(object) {
        return object.toISOString();
      }
      module.exports = new Type2("tag:yaml.org,2002:timestamp", {
        kind: "scalar",
        resolve: resolveYamlTimestamp,
        construct: constructYamlTimestamp,
        instanceOf: Date,
        represent: representYamlTimestamp
      });
    }));
    require_merge = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var Type2 = require_type();
      function resolveYamlMerge(data) {
        return data === "<<" || data === null;
      }
      module.exports = new Type2("tag:yaml.org,2002:merge", {
        kind: "scalar",
        resolve: resolveYamlMerge
      });
    }));
    require_binary = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var Type2 = require_type();
      var BASE64_MAP = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=\n\r";
      function resolveYamlBinary(data) {
        if (data === null) return false;
        let bitlen = 0;
        const max = data.length;
        const map = BASE64_MAP;
        for (let idx = 0; idx < max; idx++) {
          const code = map.indexOf(data.charAt(idx));
          if (code > 64) continue;
          if (code < 0) return false;
          bitlen += 6;
        }
        return bitlen % 8 === 0;
      }
      function constructYamlBinary(data) {
        const input = data.replace(/[\r\n=]/g, "");
        const max = input.length;
        const map = BASE64_MAP;
        let bits = 0;
        const result = [];
        for (let idx = 0; idx < max; idx++) {
          if (idx % 4 === 0 && idx) {
            result.push(bits >> 16 & 255);
            result.push(bits >> 8 & 255);
            result.push(bits & 255);
          }
          bits = bits << 6 | map.indexOf(input.charAt(idx));
        }
        const tailbits = max % 4 * 6;
        if (tailbits === 0) {
          result.push(bits >> 16 & 255);
          result.push(bits >> 8 & 255);
          result.push(bits & 255);
        } else if (tailbits === 18) {
          result.push(bits >> 10 & 255);
          result.push(bits >> 2 & 255);
        } else if (tailbits === 12) result.push(bits >> 4 & 255);
        return new Uint8Array(result);
      }
      function representYamlBinary(object) {
        let result = "";
        let bits = 0;
        const max = object.length;
        const map = BASE64_MAP;
        for (let idx = 0; idx < max; idx++) {
          if (idx % 3 === 0 && idx) {
            result += map[bits >> 18 & 63];
            result += map[bits >> 12 & 63];
            result += map[bits >> 6 & 63];
            result += map[bits & 63];
          }
          bits = (bits << 8) + object[idx];
        }
        const tail = max % 3;
        if (tail === 0) {
          result += map[bits >> 18 & 63];
          result += map[bits >> 12 & 63];
          result += map[bits >> 6 & 63];
          result += map[bits & 63];
        } else if (tail === 2) {
          result += map[bits >> 10 & 63];
          result += map[bits >> 4 & 63];
          result += map[bits << 2 & 63];
          result += map[64];
        } else if (tail === 1) {
          result += map[bits >> 2 & 63];
          result += map[bits << 4 & 63];
          result += map[64];
          result += map[64];
        }
        return result;
      }
      function isBinary(obj) {
        return Object.prototype.toString.call(obj) === "[object Uint8Array]";
      }
      module.exports = new Type2("tag:yaml.org,2002:binary", {
        kind: "scalar",
        resolve: resolveYamlBinary,
        construct: constructYamlBinary,
        predicate: isBinary,
        represent: representYamlBinary
      });
    }));
    require_omap = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var Type2 = require_type();
      var _hasOwnProperty = Object.prototype.hasOwnProperty;
      var _toString = Object.prototype.toString;
      function resolveYamlOmap(data) {
        if (data === null) return true;
        const objectKeys = [];
        const object = data;
        for (let index = 0, length = object.length; index < length; index += 1) {
          const pair = object[index];
          let pairHasKey = false;
          if (_toString.call(pair) !== "[object Object]") return false;
          let pairKey;
          for (pairKey in pair) if (_hasOwnProperty.call(pair, pairKey)) if (!pairHasKey) pairHasKey = true;
          else return false;
          if (!pairHasKey) return false;
          if (objectKeys.indexOf(pairKey) === -1) objectKeys.push(pairKey);
          else return false;
        }
        return true;
      }
      function constructYamlOmap(data) {
        return data !== null ? data : [];
      }
      module.exports = new Type2("tag:yaml.org,2002:omap", {
        kind: "sequence",
        resolve: resolveYamlOmap,
        construct: constructYamlOmap
      });
    }));
    require_pairs = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var Type2 = require_type();
      var _toString = Object.prototype.toString;
      function resolveYamlPairs(data) {
        if (data === null) return true;
        const object = data;
        const result = new Array(object.length);
        for (let index = 0, length = object.length; index < length; index += 1) {
          const pair = object[index];
          if (_toString.call(pair) !== "[object Object]") return false;
          const keys = Object.keys(pair);
          if (keys.length !== 1) return false;
          result[index] = [keys[0], pair[keys[0]]];
        }
        return true;
      }
      function constructYamlPairs(data) {
        if (data === null) return [];
        const object = data;
        const result = new Array(object.length);
        for (let index = 0, length = object.length; index < length; index += 1) {
          const pair = object[index];
          const keys = Object.keys(pair);
          result[index] = [keys[0], pair[keys[0]]];
        }
        return result;
      }
      module.exports = new Type2("tag:yaml.org,2002:pairs", {
        kind: "sequence",
        resolve: resolveYamlPairs,
        construct: constructYamlPairs
      });
    }));
    require_set = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var Type2 = require_type();
      var _hasOwnProperty = Object.prototype.hasOwnProperty;
      function resolveYamlSet(data) {
        if (data === null) return true;
        const object = data;
        for (const key in object) if (_hasOwnProperty.call(object, key)) {
          if (object[key] !== null) return false;
        }
        return true;
      }
      function constructYamlSet(data) {
        return data !== null ? data : {};
      }
      module.exports = new Type2("tag:yaml.org,2002:set", {
        kind: "mapping",
        resolve: resolveYamlSet,
        construct: constructYamlSet
      });
    }));
    require_default = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      module.exports = require_core().extend({
        implicit: [require_timestamp(), require_merge()],
        explicit: [
          require_binary(),
          require_omap(),
          require_pairs(),
          require_set()
        ]
      });
    }));
    require_loader = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var common = require_common();
      var YAMLException2 = require_exception();
      var makeSnippet = require_snippet();
      var DEFAULT_SCHEMA2 = require_default();
      var _hasOwnProperty = Object.prototype.hasOwnProperty;
      var CONTEXT_FLOW_IN = 1;
      var CONTEXT_FLOW_OUT = 2;
      var CONTEXT_BLOCK_IN = 3;
      var CONTEXT_BLOCK_OUT = 4;
      var CHOMPING_CLIP = 1;
      var CHOMPING_STRIP = 2;
      var CHOMPING_KEEP = 3;
      var PATTERN_NON_PRINTABLE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x84\x86-\x9F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/;
      var PATTERN_NON_ASCII_LINE_BREAKS = /[\x85\u2028\u2029]/;
      var PATTERN_FLOW_INDICATORS = /[,\[\]{}]/;
      var PATTERN_TAG_HANDLE = /^(?:!|!!|![0-9A-Za-z-]+!)$/;
      var PATTERN_TAG_URI = /^(?:!|[^,\[\]{}])(?:%[0-9a-f]{2}|[0-9a-z\-#;/?:@&=+$,_.!~*'()\[\]])*$/i;
      function _class(obj) {
        return Object.prototype.toString.call(obj);
      }
      function isEol(c) {
        return c === 10 || c === 13;
      }
      function isWhiteSpace(c) {
        return c === 9 || c === 32;
      }
      function isWsOrEol(c) {
        return c === 9 || c === 32 || c === 10 || c === 13;
      }
      function isFlowIndicator(c) {
        return c === 44 || c === 91 || c === 93 || c === 123 || c === 125;
      }
      function fromHexCode(c) {
        if (c >= 48 && c <= 57) return c - 48;
        const lc = c | 32;
        if (lc >= 97 && lc <= 102) return lc - 97 + 10;
        return -1;
      }
      function escapedHexLen(c) {
        if (c === 120) return 2;
        if (c === 117) return 4;
        if (c === 85) return 8;
        return 0;
      }
      function fromDecimalCode(c) {
        if (c >= 48 && c <= 57) return c - 48;
        return -1;
      }
      function simpleEscapeSequence(c) {
        switch (c) {
          case 48:
            return "\0";
          case 97:
            return "\x07";
          case 98:
            return "\b";
          case 116:
            return "	";
          case 9:
            return "	";
          case 110:
            return "\n";
          case 118:
            return "\v";
          case 102:
            return "\f";
          case 114:
            return "\r";
          case 101:
            return "\x1B";
          case 32:
            return " ";
          case 34:
            return '"';
          case 47:
            return "/";
          case 92:
            return "\\";
          case 78:
            return "\x85";
          case 95:
            return "\xA0";
          case 76:
            return "\u2028";
          case 80:
            return "\u2029";
          default:
            return "";
        }
      }
      function charFromCodepoint(c) {
        if (c <= 65535) return String.fromCharCode(c);
        return String.fromCharCode((c - 65536 >> 10) + 55296, (c - 65536 & 1023) + 56320);
      }
      function setProperty(object, key, value) {
        if (key === "__proto__") Object.defineProperty(object, key, {
          configurable: true,
          enumerable: true,
          writable: true,
          value
        });
        else object[key] = value;
      }
      var simpleEscapeCheck = new Array(256);
      var simpleEscapeMap = new Array(256);
      for (let i = 0; i < 256; i++) {
        simpleEscapeCheck[i] = simpleEscapeSequence(i) ? 1 : 0;
        simpleEscapeMap[i] = simpleEscapeSequence(i);
      }
      function State(input, options) {
        this.input = input;
        this.filename = options["filename"] || null;
        this.schema = options["schema"] || DEFAULT_SCHEMA2;
        this.onWarning = options["onWarning"] || null;
        this.legacy = options["legacy"] || false;
        this.json = options["json"] || false;
        this.listener = options["listener"] || null;
        this.maxDepth = typeof options["maxDepth"] === "number" ? options["maxDepth"] : 100;
        this.maxMergeSeqLength = typeof options["maxMergeSeqLength"] === "number" ? options["maxMergeSeqLength"] : 20;
        this.implicitTypes = this.schema.compiledImplicit;
        this.typeMap = this.schema.compiledTypeMap;
        this.length = input.length;
        this.position = 0;
        this.line = 0;
        this.lineStart = 0;
        this.lineIndent = 0;
        this.depth = 0;
        this.firstTabInLine = -1;
        this.documents = [];
        this.anchorMapTransactions = [];
      }
      function generateError(state, message) {
        const mark = {
          name: state.filename,
          buffer: state.input.slice(0, -1),
          position: state.position,
          line: state.line,
          column: state.position - state.lineStart
        };
        mark.snippet = makeSnippet(mark);
        return new YAMLException2(message, mark);
      }
      function throwError(state, message) {
        throw generateError(state, message);
      }
      function throwWarning(state, message) {
        if (state.onWarning) state.onWarning.call(null, generateError(state, message));
      }
      function storeAnchor(state, name, value) {
        const transactions = state.anchorMapTransactions;
        if (transactions.length !== 0) {
          const transaction = transactions[transactions.length - 1];
          if (!_hasOwnProperty.call(transaction, name)) transaction[name] = {
            existed: _hasOwnProperty.call(state.anchorMap, name),
            value: state.anchorMap[name]
          };
        }
        state.anchorMap[name] = value;
      }
      function beginAnchorTransaction(state) {
        state.anchorMapTransactions.push(/* @__PURE__ */ Object.create(null));
      }
      function commitAnchorTransaction(state) {
        const transaction = state.anchorMapTransactions.pop();
        const transactions = state.anchorMapTransactions;
        if (transactions.length === 0) return;
        const parent = transactions[transactions.length - 1];
        const names = Object.keys(transaction);
        for (let index = 0, length = names.length; index < length; index += 1) {
          const name = names[index];
          if (!_hasOwnProperty.call(parent, name)) parent[name] = transaction[name];
        }
      }
      function rollbackAnchorTransaction(state) {
        const transaction = state.anchorMapTransactions.pop();
        const names = Object.keys(transaction);
        for (let index = names.length - 1; index >= 0; index -= 1) {
          const entry = transaction[names[index]];
          if (entry.existed) state.anchorMap[names[index]] = entry.value;
          else delete state.anchorMap[names[index]];
        }
      }
      function snapshotState(state) {
        return {
          position: state.position,
          line: state.line,
          lineStart: state.lineStart,
          lineIndent: state.lineIndent,
          firstTabInLine: state.firstTabInLine,
          tag: state.tag,
          anchor: state.anchor,
          kind: state.kind,
          result: state.result
        };
      }
      function restoreState(state, snapshot) {
        state.position = snapshot.position;
        state.line = snapshot.line;
        state.lineStart = snapshot.lineStart;
        state.lineIndent = snapshot.lineIndent;
        state.firstTabInLine = snapshot.firstTabInLine;
        state.tag = snapshot.tag;
        state.anchor = snapshot.anchor;
        state.kind = snapshot.kind;
        state.result = snapshot.result;
      }
      var directiveHandlers = {
        YAML: function handleYamlDirective(state, name, args) {
          if (state.version !== null) throwError(state, "duplication of %YAML directive");
          if (args.length !== 1) throwError(state, "YAML directive accepts exactly one argument");
          const match = /^([0-9]+)\.([0-9]+)$/.exec(args[0]);
          if (match === null) throwError(state, "ill-formed argument of the YAML directive");
          const major = parseInt(match[1], 10);
          const minor = parseInt(match[2], 10);
          if (major !== 1) throwError(state, "unacceptable YAML version of the document");
          state.version = args[0];
          state.checkLineBreaks = minor < 2;
          if (minor !== 1 && minor !== 2) throwWarning(state, "unsupported YAML version of the document");
        },
        TAG: function handleTagDirective(state, name, args) {
          let prefix;
          if (args.length !== 2) throwError(state, "TAG directive accepts exactly two arguments");
          const handle = args[0];
          prefix = args[1];
          if (!PATTERN_TAG_HANDLE.test(handle)) throwError(state, "ill-formed tag handle (first argument) of the TAG directive");
          if (_hasOwnProperty.call(state.tagMap, handle)) throwError(state, 'there is a previously declared suffix for "' + handle + '" tag handle');
          if (!PATTERN_TAG_URI.test(prefix)) throwError(state, "ill-formed tag prefix (second argument) of the TAG directive");
          try {
            prefix = decodeURIComponent(prefix);
          } catch (err) {
            throwError(state, "tag prefix is malformed: " + prefix);
          }
          state.tagMap[handle] = prefix;
        }
      };
      function captureSegment(state, start, end, checkJson) {
        if (start < end) {
          const _result = state.input.slice(start, end);
          if (checkJson) for (let _position = 0, _length = _result.length; _position < _length; _position += 1) {
            const _character = _result.charCodeAt(_position);
            if (!(_character === 9 || _character >= 32 && _character <= 1114111)) throwError(state, "expected valid JSON character");
          }
          else if (PATTERN_NON_PRINTABLE.test(_result)) throwError(state, "the stream contains non-printable characters");
          state.result += _result;
        }
      }
      function mergeMappings(state, destination, source, overridableKeys) {
        if (!common.isObject(source)) throwError(state, "cannot merge mappings; the provided source object is unacceptable");
        const sourceKeys = Object.keys(source);
        for (let index = 0, quantity = sourceKeys.length; index < quantity; index += 1) {
          const key = sourceKeys[index];
          if (!_hasOwnProperty.call(destination, key)) {
            setProperty(destination, key, source[key]);
            overridableKeys[key] = true;
          }
        }
      }
      function storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, valueNode, startLine, startLineStart, startPos) {
        if (Array.isArray(keyNode)) {
          keyNode = Array.prototype.slice.call(keyNode);
          for (let index = 0, quantity = keyNode.length; index < quantity; index += 1) {
            if (Array.isArray(keyNode[index])) throwError(state, "nested arrays are not supported inside keys");
            if (typeof keyNode === "object" && _class(keyNode[index]) === "[object Object]") keyNode[index] = "[object Object]";
          }
        }
        if (typeof keyNode === "object" && _class(keyNode) === "[object Object]") keyNode = "[object Object]";
        keyNode = String(keyNode);
        if (_result === null) _result = {};
        if (keyTag === "tag:yaml.org,2002:merge") if (Array.isArray(valueNode)) {
          if (valueNode.length > state.maxMergeSeqLength) throwError(state, "merge sequence length exceeded maxMergeSeqLength (" + state.maxMergeSeqLength + ")");
          const seen = /* @__PURE__ */ new Set();
          for (let index = 0, quantity = valueNode.length; index < quantity; index += 1) {
            const src = valueNode[index];
            if (seen.has(src)) continue;
            seen.add(src);
            mergeMappings(state, _result, src, overridableKeys);
          }
        } else mergeMappings(state, _result, valueNode, overridableKeys);
        else {
          if (!state.json && !_hasOwnProperty.call(overridableKeys, keyNode) && _hasOwnProperty.call(_result, keyNode)) {
            state.line = startLine || state.line;
            state.lineStart = startLineStart || state.lineStart;
            state.position = startPos || state.position;
            throwError(state, "duplicated mapping key");
          }
          setProperty(_result, keyNode, valueNode);
          delete overridableKeys[keyNode];
        }
        return _result;
      }
      function readLineBreak(state) {
        const ch = state.input.charCodeAt(state.position);
        if (ch === 10) state.position++;
        else if (ch === 13) {
          state.position++;
          if (state.input.charCodeAt(state.position) === 10) state.position++;
        } else throwError(state, "a line break is expected");
        state.line += 1;
        state.lineStart = state.position;
        state.firstTabInLine = -1;
      }
      function skipSeparationSpace(state, allowComments, checkIndent) {
        let lineBreaks = 0;
        let ch = state.input.charCodeAt(state.position);
        while (ch !== 0) {
          while (isWhiteSpace(ch)) {
            if (ch === 9 && state.firstTabInLine === -1) state.firstTabInLine = state.position;
            ch = state.input.charCodeAt(++state.position);
          }
          if (allowComments && ch === 35) do
            ch = state.input.charCodeAt(++state.position);
          while (ch !== 10 && ch !== 13 && ch !== 0);
          if (isEol(ch)) {
            readLineBreak(state);
            ch = state.input.charCodeAt(state.position);
            lineBreaks++;
            state.lineIndent = 0;
            while (ch === 32) {
              state.lineIndent++;
              ch = state.input.charCodeAt(++state.position);
            }
          } else break;
        }
        if (checkIndent !== -1 && lineBreaks !== 0 && state.lineIndent < checkIndent) throwWarning(state, "deficient indentation");
        return lineBreaks;
      }
      function testDocumentSeparator(state) {
        let _position = state.position;
        let ch = state.input.charCodeAt(_position);
        if ((ch === 45 || ch === 46) && ch === state.input.charCodeAt(_position + 1) && ch === state.input.charCodeAt(_position + 2)) {
          _position += 3;
          ch = state.input.charCodeAt(_position);
          if (ch === 0 || isWsOrEol(ch)) return true;
        }
        return false;
      }
      function writeFoldedLines(state, count) {
        if (count === 1) state.result += " ";
        else if (count > 1) state.result += common.repeat("\n", count - 1);
      }
      function readPlainScalar(state, nodeIndent, withinFlowCollection) {
        let captureStart;
        let captureEnd;
        let hasPendingContent;
        let _line;
        let _lineStart;
        let _lineIndent;
        const _kind = state.kind;
        const _result = state.result;
        let ch = state.input.charCodeAt(state.position);
        if (isWsOrEol(ch) || isFlowIndicator(ch) || ch === 35 || ch === 38 || ch === 42 || ch === 33 || ch === 124 || ch === 62 || ch === 39 || ch === 34 || ch === 37 || ch === 64 || ch === 96) return false;
        if (ch === 63 || ch === 45) {
          const following = state.input.charCodeAt(state.position + 1);
          if (isWsOrEol(following) || withinFlowCollection && isFlowIndicator(following)) return false;
        }
        state.kind = "scalar";
        state.result = "";
        captureStart = captureEnd = state.position;
        hasPendingContent = false;
        while (ch !== 0) {
          if (ch === 58) {
            const following = state.input.charCodeAt(state.position + 1);
            if (isWsOrEol(following) || withinFlowCollection && isFlowIndicator(following)) break;
          } else if (ch === 35) {
            if (isWsOrEol(state.input.charCodeAt(state.position - 1))) break;
          } else if (state.position === state.lineStart && testDocumentSeparator(state) || withinFlowCollection && isFlowIndicator(ch)) break;
          else if (isEol(ch)) {
            _line = state.line;
            _lineStart = state.lineStart;
            _lineIndent = state.lineIndent;
            skipSeparationSpace(state, false, -1);
            if (state.lineIndent >= nodeIndent) {
              hasPendingContent = true;
              ch = state.input.charCodeAt(state.position);
              continue;
            } else {
              state.position = captureEnd;
              state.line = _line;
              state.lineStart = _lineStart;
              state.lineIndent = _lineIndent;
              break;
            }
          }
          if (hasPendingContent) {
            captureSegment(state, captureStart, captureEnd, false);
            writeFoldedLines(state, state.line - _line);
            captureStart = captureEnd = state.position;
            hasPendingContent = false;
          }
          if (!isWhiteSpace(ch)) captureEnd = state.position + 1;
          ch = state.input.charCodeAt(++state.position);
        }
        captureSegment(state, captureStart, captureEnd, false);
        if (state.result) return true;
        state.kind = _kind;
        state.result = _result;
        return false;
      }
      function readSingleQuotedScalar(state, nodeIndent) {
        let captureStart;
        let captureEnd;
        let ch = state.input.charCodeAt(state.position);
        if (ch !== 39) return false;
        state.kind = "scalar";
        state.result = "";
        state.position++;
        captureStart = captureEnd = state.position;
        while ((ch = state.input.charCodeAt(state.position)) !== 0) if (ch === 39) {
          captureSegment(state, captureStart, state.position, true);
          ch = state.input.charCodeAt(++state.position);
          if (ch === 39) {
            captureStart = state.position;
            state.position++;
            captureEnd = state.position;
          } else return true;
        } else if (isEol(ch)) {
          captureSegment(state, captureStart, captureEnd, true);
          writeFoldedLines(state, skipSeparationSpace(state, false, nodeIndent));
          captureStart = captureEnd = state.position;
        } else if (state.position === state.lineStart && testDocumentSeparator(state)) throwError(state, "unexpected end of the document within a single quoted scalar");
        else {
          state.position++;
          if (!isWhiteSpace(ch)) captureEnd = state.position;
        }
        throwError(state, "unexpected end of the stream within a single quoted scalar");
      }
      function readDoubleQuotedScalar(state, nodeIndent) {
        let captureStart;
        let captureEnd;
        let tmp;
        let ch = state.input.charCodeAt(state.position);
        if (ch !== 34) return false;
        state.kind = "scalar";
        state.result = "";
        state.position++;
        captureStart = captureEnd = state.position;
        while ((ch = state.input.charCodeAt(state.position)) !== 0) if (ch === 34) {
          captureSegment(state, captureStart, state.position, true);
          state.position++;
          return true;
        } else if (ch === 92) {
          captureSegment(state, captureStart, state.position, true);
          ch = state.input.charCodeAt(++state.position);
          if (isEol(ch)) skipSeparationSpace(state, false, nodeIndent);
          else if (ch < 256 && simpleEscapeCheck[ch]) {
            state.result += simpleEscapeMap[ch];
            state.position++;
          } else if ((tmp = escapedHexLen(ch)) > 0) {
            let hexLength = tmp;
            let hexResult = 0;
            for (; hexLength > 0; hexLength--) {
              ch = state.input.charCodeAt(++state.position);
              if ((tmp = fromHexCode(ch)) >= 0) hexResult = (hexResult << 4) + tmp;
              else throwError(state, "expected hexadecimal character");
            }
            state.result += charFromCodepoint(hexResult);
            state.position++;
          } else throwError(state, "unknown escape sequence");
          captureStart = captureEnd = state.position;
        } else if (isEol(ch)) {
          captureSegment(state, captureStart, captureEnd, true);
          writeFoldedLines(state, skipSeparationSpace(state, false, nodeIndent));
          captureStart = captureEnd = state.position;
        } else if (state.position === state.lineStart && testDocumentSeparator(state)) throwError(state, "unexpected end of the document within a double quoted scalar");
        else {
          state.position++;
          if (!isWhiteSpace(ch)) captureEnd = state.position;
        }
        throwError(state, "unexpected end of the stream within a double quoted scalar");
      }
      function readFlowCollection(state, nodeIndent) {
        let readNext = true;
        let _line;
        let _lineStart;
        let _pos;
        const _tag = state.tag;
        let _result;
        const _anchor = state.anchor;
        let terminator;
        let isPair;
        let isExplicitPair;
        let isMapping;
        const overridableKeys = /* @__PURE__ */ Object.create(null);
        let keyNode;
        let keyTag;
        let valueNode;
        let ch = state.input.charCodeAt(state.position);
        if (ch === 91) {
          terminator = 93;
          isMapping = false;
          _result = [];
        } else if (ch === 123) {
          terminator = 125;
          isMapping = true;
          _result = {};
        } else return false;
        if (state.anchor !== null) storeAnchor(state, state.anchor, _result);
        ch = state.input.charCodeAt(++state.position);
        while (ch !== 0) {
          skipSeparationSpace(state, true, nodeIndent);
          ch = state.input.charCodeAt(state.position);
          if (ch === terminator) {
            state.position++;
            state.tag = _tag;
            state.anchor = _anchor;
            state.kind = isMapping ? "mapping" : "sequence";
            state.result = _result;
            return true;
          } else if (!readNext) throwError(state, "missed comma between flow collection entries");
          else if (ch === 44) throwError(state, "expected the node content, but found ','");
          keyTag = keyNode = valueNode = null;
          isPair = isExplicitPair = false;
          if (ch === 63) {
            if (isWsOrEol(state.input.charCodeAt(state.position + 1))) {
              isPair = isExplicitPair = true;
              state.position++;
              skipSeparationSpace(state, true, nodeIndent);
            }
          }
          _line = state.line;
          _lineStart = state.lineStart;
          _pos = state.position;
          composeNode(state, nodeIndent, CONTEXT_FLOW_IN, false, true);
          keyTag = state.tag;
          keyNode = state.result;
          skipSeparationSpace(state, true, nodeIndent);
          ch = state.input.charCodeAt(state.position);
          if ((isExplicitPair || state.line === _line) && ch === 58) {
            isPair = true;
            ch = state.input.charCodeAt(++state.position);
            skipSeparationSpace(state, true, nodeIndent);
            composeNode(state, nodeIndent, CONTEXT_FLOW_IN, false, true);
            valueNode = state.result;
          }
          if (isMapping) storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, valueNode, _line, _lineStart, _pos);
          else if (isPair) _result.push(storeMappingPair(state, null, overridableKeys, keyTag, keyNode, valueNode, _line, _lineStart, _pos));
          else _result.push(keyNode);
          skipSeparationSpace(state, true, nodeIndent);
          ch = state.input.charCodeAt(state.position);
          if (ch === 44) {
            readNext = true;
            ch = state.input.charCodeAt(++state.position);
          } else readNext = false;
        }
        throwError(state, "unexpected end of the stream within a flow collection");
      }
      function readBlockScalar(state, nodeIndent) {
        let folding;
        let chomping = CHOMPING_CLIP;
        let didReadContent = false;
        let detectedIndent = false;
        let textIndent = nodeIndent;
        let emptyLines = 0;
        let atMoreIndented = false;
        let tmp;
        let ch = state.input.charCodeAt(state.position);
        if (ch === 124) folding = false;
        else if (ch === 62) folding = true;
        else return false;
        state.kind = "scalar";
        state.result = "";
        while (ch !== 0) {
          ch = state.input.charCodeAt(++state.position);
          if (ch === 43 || ch === 45) if (CHOMPING_CLIP === chomping) chomping = ch === 43 ? CHOMPING_KEEP : CHOMPING_STRIP;
          else throwError(state, "repeat of a chomping mode identifier");
          else if ((tmp = fromDecimalCode(ch)) >= 0) if (tmp === 0) throwError(state, "bad explicit indentation width of a block scalar; it cannot be less than one");
          else if (!detectedIndent) {
            textIndent = nodeIndent + tmp - 1;
            detectedIndent = true;
          } else throwError(state, "repeat of an indentation width identifier");
          else break;
        }
        if (isWhiteSpace(ch)) {
          do
            ch = state.input.charCodeAt(++state.position);
          while (isWhiteSpace(ch));
          if (ch === 35) do
            ch = state.input.charCodeAt(++state.position);
          while (!isEol(ch) && ch !== 0);
        }
        while (ch !== 0) {
          readLineBreak(state);
          state.lineIndent = 0;
          ch = state.input.charCodeAt(state.position);
          while ((!detectedIndent || state.lineIndent < textIndent) && ch === 32) {
            state.lineIndent++;
            ch = state.input.charCodeAt(++state.position);
          }
          if (!detectedIndent && state.lineIndent > textIndent) textIndent = state.lineIndent;
          if (isEol(ch)) {
            emptyLines++;
            continue;
          }
          if (!detectedIndent && textIndent === 0) throwError(state, "missing indentation for block scalar");
          if (state.lineIndent < textIndent) {
            if (chomping === CHOMPING_KEEP) state.result += common.repeat("\n", didReadContent ? 1 + emptyLines : emptyLines);
            else if (chomping === CHOMPING_CLIP) {
              if (didReadContent) state.result += "\n";
            }
            break;
          }
          if (folding) if (isWhiteSpace(ch)) {
            atMoreIndented = true;
            state.result += common.repeat("\n", didReadContent ? 1 + emptyLines : emptyLines);
          } else if (atMoreIndented) {
            atMoreIndented = false;
            state.result += common.repeat("\n", emptyLines + 1);
          } else if (emptyLines === 0) {
            if (didReadContent) state.result += " ";
          } else state.result += common.repeat("\n", emptyLines);
          else state.result += common.repeat("\n", didReadContent ? 1 + emptyLines : emptyLines);
          didReadContent = true;
          detectedIndent = true;
          emptyLines = 0;
          const captureStart = state.position;
          while (!isEol(ch) && ch !== 0) ch = state.input.charCodeAt(++state.position);
          captureSegment(state, captureStart, state.position, false);
        }
        return true;
      }
      function readBlockSequence(state, nodeIndent) {
        const _tag = state.tag;
        const _anchor = state.anchor;
        const _result = [];
        let detected = false;
        if (state.firstTabInLine !== -1) return false;
        if (state.anchor !== null) storeAnchor(state, state.anchor, _result);
        let ch = state.input.charCodeAt(state.position);
        while (ch !== 0) {
          if (state.firstTabInLine !== -1) {
            state.position = state.firstTabInLine;
            throwError(state, "tab characters must not be used in indentation");
          }
          if (ch !== 45) break;
          if (!isWsOrEol(state.input.charCodeAt(state.position + 1))) break;
          detected = true;
          state.position++;
          if (skipSeparationSpace(state, true, -1)) {
            if (state.lineIndent <= nodeIndent) {
              _result.push(null);
              ch = state.input.charCodeAt(state.position);
              continue;
            }
          }
          const _line = state.line;
          composeNode(state, nodeIndent, CONTEXT_BLOCK_IN, false, true);
          _result.push(state.result);
          skipSeparationSpace(state, true, -1);
          ch = state.input.charCodeAt(state.position);
          if ((state.line === _line || state.lineIndent > nodeIndent) && ch !== 0) throwError(state, "bad indentation of a sequence entry");
          else if (state.lineIndent < nodeIndent) break;
        }
        if (detected) {
          state.tag = _tag;
          state.anchor = _anchor;
          state.kind = "sequence";
          state.result = _result;
          return true;
        }
        return false;
      }
      function readBlockMapping(state, nodeIndent, flowIndent) {
        let allowCompact;
        let _keyLine;
        let _keyLineStart;
        let _keyPos;
        const _tag = state.tag;
        const _anchor = state.anchor;
        const _result = {};
        const overridableKeys = /* @__PURE__ */ Object.create(null);
        let keyTag = null;
        let keyNode = null;
        let valueNode = null;
        let atExplicitKey = false;
        let detected = false;
        if (state.firstTabInLine !== -1) return false;
        if (state.anchor !== null) storeAnchor(state, state.anchor, _result);
        let ch = state.input.charCodeAt(state.position);
        while (ch !== 0) {
          if (!atExplicitKey && state.firstTabInLine !== -1) {
            state.position = state.firstTabInLine;
            throwError(state, "tab characters must not be used in indentation");
          }
          const following = state.input.charCodeAt(state.position + 1);
          const _line = state.line;
          if ((ch === 63 || ch === 58) && isWsOrEol(following)) {
            if (ch === 63) {
              if (atExplicitKey) {
                storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, null, _keyLine, _keyLineStart, _keyPos);
                keyTag = keyNode = valueNode = null;
              }
              detected = true;
              atExplicitKey = true;
              allowCompact = true;
            } else if (atExplicitKey) {
              atExplicitKey = false;
              allowCompact = true;
            } else throwError(state, "incomplete explicit mapping pair; a key node is missed; or followed by a non-tabulated empty line");
            state.position += 1;
            ch = following;
          } else {
            _keyLine = state.line;
            _keyLineStart = state.lineStart;
            _keyPos = state.position;
            if (!composeNode(state, flowIndent, CONTEXT_FLOW_OUT, false, true)) break;
            if (state.line === _line) {
              ch = state.input.charCodeAt(state.position);
              while (isWhiteSpace(ch)) ch = state.input.charCodeAt(++state.position);
              if (ch === 58) {
                ch = state.input.charCodeAt(++state.position);
                if (!isWsOrEol(ch)) throwError(state, "a whitespace character is expected after the key-value separator within a block mapping");
                if (atExplicitKey) {
                  storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, null, _keyLine, _keyLineStart, _keyPos);
                  keyTag = keyNode = valueNode = null;
                }
                detected = true;
                atExplicitKey = false;
                allowCompact = false;
                keyTag = state.tag;
                keyNode = state.result;
              } else if (detected) throwError(state, "can not read an implicit mapping pair; a colon is missed");
              else {
                state.tag = _tag;
                state.anchor = _anchor;
                return true;
              }
            } else if (detected) throwError(state, "can not read a block mapping entry; a multiline key may not be an implicit key");
            else {
              state.tag = _tag;
              state.anchor = _anchor;
              return true;
            }
          }
          if (state.line === _line || state.lineIndent > nodeIndent) {
            if (atExplicitKey) {
              _keyLine = state.line;
              _keyLineStart = state.lineStart;
              _keyPos = state.position;
            }
            if (composeNode(state, nodeIndent, CONTEXT_BLOCK_OUT, true, allowCompact)) if (atExplicitKey) keyNode = state.result;
            else valueNode = state.result;
            if (!atExplicitKey) {
              storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, valueNode, _keyLine, _keyLineStart, _keyPos);
              keyTag = keyNode = valueNode = null;
            }
            skipSeparationSpace(state, true, -1);
            ch = state.input.charCodeAt(state.position);
          }
          if ((state.line === _line || state.lineIndent > nodeIndent) && ch !== 0) throwError(state, "bad indentation of a mapping entry");
          else if (state.lineIndent < nodeIndent) break;
        }
        if (atExplicitKey) storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, null, _keyLine, _keyLineStart, _keyPos);
        if (detected) {
          state.tag = _tag;
          state.anchor = _anchor;
          state.kind = "mapping";
          state.result = _result;
        }
        return detected;
      }
      function readTagProperty(state) {
        let isVerbatim = false;
        let isNamed = false;
        let tagHandle;
        let tagName;
        let ch = state.input.charCodeAt(state.position);
        if (ch !== 33) return false;
        if (state.tag !== null) throwError(state, "duplication of a tag property");
        ch = state.input.charCodeAt(++state.position);
        if (ch === 60) {
          isVerbatim = true;
          ch = state.input.charCodeAt(++state.position);
        } else if (ch === 33) {
          isNamed = true;
          tagHandle = "!!";
          ch = state.input.charCodeAt(++state.position);
        } else tagHandle = "!";
        let _position = state.position;
        if (isVerbatim) {
          do
            ch = state.input.charCodeAt(++state.position);
          while (ch !== 0 && ch !== 62);
          if (state.position < state.length) {
            tagName = state.input.slice(_position, state.position);
            ch = state.input.charCodeAt(++state.position);
          } else throwError(state, "unexpected end of the stream within a verbatim tag");
        } else {
          while (ch !== 0 && !isWsOrEol(ch)) {
            if (ch === 33) if (!isNamed) {
              tagHandle = state.input.slice(_position - 1, state.position + 1);
              if (!PATTERN_TAG_HANDLE.test(tagHandle)) throwError(state, "named tag handle cannot contain such characters");
              isNamed = true;
              _position = state.position + 1;
            } else throwError(state, "tag suffix cannot contain exclamation marks");
            ch = state.input.charCodeAt(++state.position);
          }
          tagName = state.input.slice(_position, state.position);
          if (PATTERN_FLOW_INDICATORS.test(tagName)) throwError(state, "tag suffix cannot contain flow indicator characters");
        }
        if (tagName && !PATTERN_TAG_URI.test(tagName)) throwError(state, "tag name cannot contain such characters: " + tagName);
        try {
          tagName = decodeURIComponent(tagName);
        } catch (err) {
          throwError(state, "tag name is malformed: " + tagName);
        }
        if (isVerbatim) state.tag = tagName;
        else if (_hasOwnProperty.call(state.tagMap, tagHandle)) state.tag = state.tagMap[tagHandle] + tagName;
        else if (tagHandle === "!") state.tag = "!" + tagName;
        else if (tagHandle === "!!") state.tag = "tag:yaml.org,2002:" + tagName;
        else throwError(state, 'undeclared tag handle "' + tagHandle + '"');
        return true;
      }
      function readAnchorProperty(state) {
        let ch = state.input.charCodeAt(state.position);
        if (ch !== 38) return false;
        if (state.anchor !== null) throwError(state, "duplication of an anchor property");
        ch = state.input.charCodeAt(++state.position);
        const _position = state.position;
        while (ch !== 0 && !isWsOrEol(ch) && !isFlowIndicator(ch)) ch = state.input.charCodeAt(++state.position);
        if (state.position === _position) throwError(state, "name of an anchor node must contain at least one character");
        state.anchor = state.input.slice(_position, state.position);
        return true;
      }
      function readAlias(state) {
        let ch = state.input.charCodeAt(state.position);
        if (ch !== 42) return false;
        ch = state.input.charCodeAt(++state.position);
        const _position = state.position;
        while (ch !== 0 && !isWsOrEol(ch) && !isFlowIndicator(ch)) ch = state.input.charCodeAt(++state.position);
        if (state.position === _position) throwError(state, "name of an alias node must contain at least one character");
        const alias = state.input.slice(_position, state.position);
        if (!_hasOwnProperty.call(state.anchorMap, alias)) throwError(state, 'unidentified alias "' + alias + '"');
        state.result = state.anchorMap[alias];
        skipSeparationSpace(state, true, -1);
        return true;
      }
      function tryReadBlockMappingFromProperty(state, propertyStart, nodeIndent, flowIndent) {
        const fallbackState = snapshotState(state);
        beginAnchorTransaction(state);
        restoreState(state, propertyStart);
        state.tag = null;
        state.anchor = null;
        state.kind = null;
        state.result = null;
        if (readBlockMapping(state, nodeIndent, flowIndent) && state.kind === "mapping") {
          commitAnchorTransaction(state);
          return true;
        }
        rollbackAnchorTransaction(state);
        restoreState(state, fallbackState);
        return false;
      }
      function composeNode(state, parentIndent, nodeContext, allowToSeek, allowCompact) {
        let allowBlockScalars;
        let allowBlockCollections;
        let indentStatus = 1;
        let atNewLine = false;
        let hasContent = false;
        let propertyStart = null;
        let type;
        let flowIndent;
        let blockIndent;
        if (state.depth >= state.maxDepth) throwError(state, "nesting exceeded maxDepth (" + state.maxDepth + ")");
        state.depth += 1;
        if (state.listener !== null) state.listener("open", state);
        state.tag = null;
        state.anchor = null;
        state.kind = null;
        state.result = null;
        const allowBlockStyles = allowBlockScalars = allowBlockCollections = CONTEXT_BLOCK_OUT === nodeContext || CONTEXT_BLOCK_IN === nodeContext;
        if (allowToSeek) {
          if (skipSeparationSpace(state, true, -1)) {
            atNewLine = true;
            if (state.lineIndent > parentIndent) indentStatus = 1;
            else if (state.lineIndent === parentIndent) indentStatus = 0;
            else if (state.lineIndent < parentIndent) indentStatus = -1;
          }
        }
        if (indentStatus === 1) while (true) {
          const ch = state.input.charCodeAt(state.position);
          const propertyState = snapshotState(state);
          if (atNewLine && (ch === 33 && state.tag !== null || ch === 38 && state.anchor !== null)) break;
          if (!readTagProperty(state) && !readAnchorProperty(state)) break;
          if (propertyStart === null) propertyStart = propertyState;
          if (skipSeparationSpace(state, true, -1)) {
            atNewLine = true;
            allowBlockCollections = allowBlockStyles;
            if (state.lineIndent > parentIndent) indentStatus = 1;
            else if (state.lineIndent === parentIndent) indentStatus = 0;
            else if (state.lineIndent < parentIndent) indentStatus = -1;
          } else allowBlockCollections = false;
        }
        if (allowBlockCollections) allowBlockCollections = atNewLine || allowCompact;
        if (indentStatus === 1 || CONTEXT_BLOCK_OUT === nodeContext) {
          if (CONTEXT_FLOW_IN === nodeContext || CONTEXT_FLOW_OUT === nodeContext) flowIndent = parentIndent;
          else flowIndent = parentIndent + 1;
          blockIndent = state.position - state.lineStart;
          if (indentStatus === 1) if (allowBlockCollections && (readBlockSequence(state, blockIndent) || readBlockMapping(state, blockIndent, flowIndent)) || readFlowCollection(state, flowIndent)) hasContent = true;
          else {
            const ch = state.input.charCodeAt(state.position);
            if (propertyStart !== null && allowBlockStyles && !allowBlockCollections && ch !== 124 && ch !== 62 && tryReadBlockMappingFromProperty(state, propertyStart, propertyStart.position - propertyStart.lineStart, flowIndent)) hasContent = true;
            else if (allowBlockScalars && readBlockScalar(state, flowIndent) || readSingleQuotedScalar(state, flowIndent) || readDoubleQuotedScalar(state, flowIndent)) hasContent = true;
            else if (readAlias(state)) {
              hasContent = true;
              if (state.tag !== null || state.anchor !== null) throwError(state, "alias node should not have any properties");
            } else if (readPlainScalar(state, flowIndent, CONTEXT_FLOW_IN === nodeContext)) {
              hasContent = true;
              if (state.tag === null) state.tag = "?";
            }
            if (state.anchor !== null) storeAnchor(state, state.anchor, state.result);
          }
          else if (indentStatus === 0) hasContent = allowBlockCollections && readBlockSequence(state, blockIndent);
        }
        if (state.tag === null) {
          if (state.anchor !== null) storeAnchor(state, state.anchor, state.result);
        } else if (state.tag === "?") {
          if (state.result !== null && state.kind !== "scalar") throwError(state, 'unacceptable node kind for !<?> tag; it should be "scalar", not "' + state.kind + '"');
          for (let typeIndex = 0, typeQuantity = state.implicitTypes.length; typeIndex < typeQuantity; typeIndex += 1) {
            type = state.implicitTypes[typeIndex];
            if (type.resolve(state.result)) {
              state.result = type.construct(state.result);
              state.tag = type.tag;
              if (state.anchor !== null) storeAnchor(state, state.anchor, state.result);
              break;
            }
          }
        } else if (state.tag !== "!") {
          if (_hasOwnProperty.call(state.typeMap[state.kind || "fallback"], state.tag)) type = state.typeMap[state.kind || "fallback"][state.tag];
          else {
            type = null;
            const typeList = state.typeMap.multi[state.kind || "fallback"];
            for (let typeIndex = 0, typeQuantity = typeList.length; typeIndex < typeQuantity; typeIndex += 1) if (state.tag.slice(0, typeList[typeIndex].tag.length) === typeList[typeIndex].tag) {
              type = typeList[typeIndex];
              break;
            }
          }
          if (!type) throwError(state, "unknown tag !<" + state.tag + ">");
          if (state.result !== null && type.kind !== state.kind) throwError(state, "unacceptable node kind for !<" + state.tag + '> tag; it should be "' + type.kind + '", not "' + state.kind + '"');
          if (!type.resolve(state.result, state.tag)) throwError(state, "cannot resolve a node with !<" + state.tag + "> explicit tag");
          else {
            state.result = type.construct(state.result, state.tag);
            if (state.anchor !== null) storeAnchor(state, state.anchor, state.result);
          }
        }
        if (state.listener !== null) state.listener("close", state);
        state.depth -= 1;
        return state.tag !== null || state.anchor !== null || hasContent;
      }
      function readDocument(state) {
        const documentStart = state.position;
        let hasDirectives = false;
        let ch;
        state.version = null;
        state.checkLineBreaks = state.legacy;
        state.tagMap = /* @__PURE__ */ Object.create(null);
        state.anchorMap = /* @__PURE__ */ Object.create(null);
        while ((ch = state.input.charCodeAt(state.position)) !== 0) {
          skipSeparationSpace(state, true, -1);
          ch = state.input.charCodeAt(state.position);
          if (state.lineIndent > 0 || ch !== 37) break;
          hasDirectives = true;
          ch = state.input.charCodeAt(++state.position);
          let _position = state.position;
          while (ch !== 0 && !isWsOrEol(ch)) ch = state.input.charCodeAt(++state.position);
          const directiveName = state.input.slice(_position, state.position);
          const directiveArgs = [];
          if (directiveName.length < 1) throwError(state, "directive name must not be less than one character in length");
          while (ch !== 0) {
            while (isWhiteSpace(ch)) ch = state.input.charCodeAt(++state.position);
            if (ch === 35) {
              do
                ch = state.input.charCodeAt(++state.position);
              while (ch !== 0 && !isEol(ch));
              break;
            }
            if (isEol(ch)) break;
            _position = state.position;
            while (ch !== 0 && !isWsOrEol(ch)) ch = state.input.charCodeAt(++state.position);
            directiveArgs.push(state.input.slice(_position, state.position));
          }
          if (ch !== 0) readLineBreak(state);
          if (_hasOwnProperty.call(directiveHandlers, directiveName)) directiveHandlers[directiveName](state, directiveName, directiveArgs);
          else throwWarning(state, 'unknown document directive "' + directiveName + '"');
        }
        skipSeparationSpace(state, true, -1);
        if (state.lineIndent === 0 && state.input.charCodeAt(state.position) === 45 && state.input.charCodeAt(state.position + 1) === 45 && state.input.charCodeAt(state.position + 2) === 45) {
          state.position += 3;
          skipSeparationSpace(state, true, -1);
        } else if (hasDirectives) throwError(state, "directives end mark is expected");
        composeNode(state, state.lineIndent - 1, CONTEXT_BLOCK_OUT, false, true);
        skipSeparationSpace(state, true, -1);
        if (state.checkLineBreaks && PATTERN_NON_ASCII_LINE_BREAKS.test(state.input.slice(documentStart, state.position))) throwWarning(state, "non-ASCII line breaks are interpreted as content");
        state.documents.push(state.result);
        if (state.position === state.lineStart && testDocumentSeparator(state)) {
          if (state.input.charCodeAt(state.position) === 46) {
            state.position += 3;
            skipSeparationSpace(state, true, -1);
          }
          return;
        }
        if (state.position < state.length - 1) throwError(state, "end of the stream or a document separator is expected");
      }
      function loadDocuments(input, options) {
        input = String(input);
        options = options || {};
        if (input.length !== 0) {
          if (input.charCodeAt(input.length - 1) !== 10 && input.charCodeAt(input.length - 1) !== 13) input += "\n";
          if (input.charCodeAt(0) === 65279) input = input.slice(1);
        }
        const state = new State(input, options);
        const nullpos = input.indexOf("\0");
        if (nullpos !== -1) {
          state.position = nullpos;
          throwError(state, "null byte is not allowed in input");
        }
        state.input += "\0";
        while (state.input.charCodeAt(state.position) === 32) {
          state.lineIndent += 1;
          state.position += 1;
        }
        while (state.position < state.length - 1) readDocument(state);
        return state.documents;
      }
      function loadAll2(input, iterator, options) {
        if (iterator !== null && typeof iterator === "object" && typeof options === "undefined") {
          options = iterator;
          iterator = null;
        }
        const documents = loadDocuments(input, options);
        if (typeof iterator !== "function") return documents;
        for (let index = 0, length = documents.length; index < length; index += 1) iterator(documents[index]);
      }
      function load2(input, options) {
        const documents = loadDocuments(input, options);
        if (documents.length === 0) return;
        else if (documents.length === 1) return documents[0];
        throw new YAMLException2("expected a single document in the stream, but found more");
      }
      module.exports.loadAll = loadAll2;
      module.exports.load = load2;
    }));
    require_dumper = /* @__PURE__ */ __commonJSMin(((exports, module) => {
      var common = require_common();
      var YAMLException2 = require_exception();
      var DEFAULT_SCHEMA2 = require_default();
      var _toString = Object.prototype.toString;
      var _hasOwnProperty = Object.prototype.hasOwnProperty;
      var CHAR_BOM = 65279;
      var CHAR_TAB = 9;
      var CHAR_LINE_FEED = 10;
      var CHAR_CARRIAGE_RETURN = 13;
      var CHAR_SPACE = 32;
      var CHAR_EXCLAMATION = 33;
      var CHAR_DOUBLE_QUOTE = 34;
      var CHAR_SHARP = 35;
      var CHAR_PERCENT = 37;
      var CHAR_AMPERSAND = 38;
      var CHAR_SINGLE_QUOTE = 39;
      var CHAR_ASTERISK = 42;
      var CHAR_COMMA = 44;
      var CHAR_MINUS = 45;
      var CHAR_COLON = 58;
      var CHAR_EQUALS = 61;
      var CHAR_GREATER_THAN = 62;
      var CHAR_QUESTION = 63;
      var CHAR_COMMERCIAL_AT = 64;
      var CHAR_LEFT_SQUARE_BRACKET = 91;
      var CHAR_RIGHT_SQUARE_BRACKET = 93;
      var CHAR_GRAVE_ACCENT = 96;
      var CHAR_LEFT_CURLY_BRACKET = 123;
      var CHAR_VERTICAL_LINE = 124;
      var CHAR_RIGHT_CURLY_BRACKET = 125;
      var ESCAPE_SEQUENCES = {};
      ESCAPE_SEQUENCES[0] = "\\0";
      ESCAPE_SEQUENCES[7] = "\\a";
      ESCAPE_SEQUENCES[8] = "\\b";
      ESCAPE_SEQUENCES[9] = "\\t";
      ESCAPE_SEQUENCES[10] = "\\n";
      ESCAPE_SEQUENCES[11] = "\\v";
      ESCAPE_SEQUENCES[12] = "\\f";
      ESCAPE_SEQUENCES[13] = "\\r";
      ESCAPE_SEQUENCES[27] = "\\e";
      ESCAPE_SEQUENCES[34] = '\\"';
      ESCAPE_SEQUENCES[92] = "\\\\";
      ESCAPE_SEQUENCES[133] = "\\N";
      ESCAPE_SEQUENCES[160] = "\\_";
      ESCAPE_SEQUENCES[8232] = "\\L";
      ESCAPE_SEQUENCES[8233] = "\\P";
      var DEPRECATED_BOOLEANS_SYNTAX = [
        "y",
        "Y",
        "yes",
        "Yes",
        "YES",
        "on",
        "On",
        "ON",
        "n",
        "N",
        "no",
        "No",
        "NO",
        "off",
        "Off",
        "OFF"
      ];
      var DEPRECATED_BASE60_SYNTAX = /^[-+]?[0-9_]+(?::[0-9_]+)+(?:\.[0-9_]*)?$/;
      function compileStyleMap(schema, map) {
        if (map === null) return {};
        const result = {};
        const keys = Object.keys(map);
        for (let index = 0, length = keys.length; index < length; index += 1) {
          let tag = keys[index];
          let style = String(map[tag]);
          if (tag.slice(0, 2) === "!!") tag = "tag:yaml.org,2002:" + tag.slice(2);
          const type = schema.compiledTypeMap["fallback"][tag];
          if (type && _hasOwnProperty.call(type.styleAliases, style)) style = type.styleAliases[style];
          result[tag] = style;
        }
        return result;
      }
      function encodeHex(character) {
        let handle;
        let length;
        const string = character.toString(16).toUpperCase();
        if (character <= 255) {
          handle = "x";
          length = 2;
        } else if (character <= 65535) {
          handle = "u";
          length = 4;
        } else if (character <= 4294967295) {
          handle = "U";
          length = 8;
        } else throw new YAMLException2("code point within a string may not be greater than 0xFFFFFFFF");
        return "\\" + handle + common.repeat("0", length - string.length) + string;
      }
      var QUOTING_TYPE_SINGLE = 1;
      var QUOTING_TYPE_DOUBLE = 2;
      function State(options) {
        this.schema = options["schema"] || DEFAULT_SCHEMA2;
        this.indent = Math.max(1, options["indent"] || 2);
        this.noArrayIndent = options["noArrayIndent"] || false;
        this.skipInvalid = options["skipInvalid"] || false;
        this.flowLevel = common.isNothing(options["flowLevel"]) ? -1 : options["flowLevel"];
        this.styleMap = compileStyleMap(this.schema, options["styles"] || null);
        this.sortKeys = options["sortKeys"] || false;
        this.lineWidth = options["lineWidth"] || 80;
        this.noRefs = options["noRefs"] || false;
        this.noCompatMode = options["noCompatMode"] || false;
        this.condenseFlow = options["condenseFlow"] || false;
        this.quotingType = options["quotingType"] === '"' ? QUOTING_TYPE_DOUBLE : QUOTING_TYPE_SINGLE;
        this.forceQuotes = options["forceQuotes"] || false;
        this.replacer = typeof options["replacer"] === "function" ? options["replacer"] : null;
        this.implicitTypes = this.schema.compiledImplicit;
        this.explicitTypes = this.schema.compiledExplicit;
        this.tag = null;
        this.result = "";
        this.duplicates = [];
        this.usedDuplicates = null;
      }
      function indentString(string, spaces) {
        const ind = common.repeat(" ", spaces);
        let position = 0;
        let result = "";
        const length = string.length;
        while (position < length) {
          let line;
          const next = string.indexOf("\n", position);
          if (next === -1) {
            line = string.slice(position);
            position = length;
          } else {
            line = string.slice(position, next + 1);
            position = next + 1;
          }
          if (line.length && line !== "\n") result += ind;
          result += line;
        }
        return result;
      }
      function generateNextLine(state, level) {
        return "\n" + common.repeat(" ", state.indent * level);
      }
      function testImplicitResolving(state, str) {
        for (let index = 0, length = state.implicitTypes.length; index < length; index += 1) if (state.implicitTypes[index].resolve(str)) return true;
        return false;
      }
      function isWhitespace(c) {
        return c === CHAR_SPACE || c === CHAR_TAB;
      }
      function isPrintable(c) {
        return c >= 32 && c <= 126 || c >= 161 && c <= 55295 && c !== 8232 && c !== 8233 || c >= 57344 && c <= 65533 && c !== CHAR_BOM || c >= 65536 && c <= 1114111;
      }
      function isNsCharOrWhitespace(c) {
        return isPrintable(c) && c !== CHAR_BOM && c !== CHAR_CARRIAGE_RETURN && c !== CHAR_LINE_FEED;
      }
      function isPlainSafe(c, prev, inblock) {
        const cIsNsCharOrWhitespace = isNsCharOrWhitespace(c);
        const cIsNsChar = cIsNsCharOrWhitespace && !isWhitespace(c);
        return (inblock ? cIsNsCharOrWhitespace : cIsNsCharOrWhitespace && c !== CHAR_COMMA && c !== CHAR_LEFT_SQUARE_BRACKET && c !== CHAR_RIGHT_SQUARE_BRACKET && c !== CHAR_LEFT_CURLY_BRACKET && c !== CHAR_RIGHT_CURLY_BRACKET) && c !== CHAR_SHARP && !(prev === CHAR_COLON && !cIsNsChar) || isNsCharOrWhitespace(prev) && !isWhitespace(prev) && c === CHAR_SHARP || prev === CHAR_COLON && cIsNsChar;
      }
      function isPlainSafeFirst(c) {
        return isPrintable(c) && c !== CHAR_BOM && !isWhitespace(c) && c !== CHAR_MINUS && c !== CHAR_QUESTION && c !== CHAR_COLON && c !== CHAR_COMMA && c !== CHAR_LEFT_SQUARE_BRACKET && c !== CHAR_RIGHT_SQUARE_BRACKET && c !== CHAR_LEFT_CURLY_BRACKET && c !== CHAR_RIGHT_CURLY_BRACKET && c !== CHAR_SHARP && c !== CHAR_AMPERSAND && c !== CHAR_ASTERISK && c !== CHAR_EXCLAMATION && c !== CHAR_VERTICAL_LINE && c !== CHAR_EQUALS && c !== CHAR_GREATER_THAN && c !== CHAR_SINGLE_QUOTE && c !== CHAR_DOUBLE_QUOTE && c !== CHAR_PERCENT && c !== CHAR_COMMERCIAL_AT && c !== CHAR_GRAVE_ACCENT;
      }
      function isPlainSafeLast(c) {
        return !isWhitespace(c) && c !== CHAR_COLON;
      }
      function codePointAt(string, pos) {
        const first = string.charCodeAt(pos);
        let second;
        if (first >= 55296 && first <= 56319 && pos + 1 < string.length) {
          second = string.charCodeAt(pos + 1);
          if (second >= 56320 && second <= 57343) return (first - 55296) * 1024 + second - 56320 + 65536;
        }
        return first;
      }
      function needIndentIndicator(string) {
        return /^\n* /.test(string);
      }
      var STYLE_PLAIN = 1;
      var STYLE_SINGLE = 2;
      var STYLE_LITERAL = 3;
      var STYLE_FOLDED = 4;
      var STYLE_DOUBLE = 5;
      function chooseScalarStyle(string, singleLineOnly, indentPerLevel, lineWidth, testAmbiguousType, quotingType, forceQuotes, inblock) {
        let i;
        let char = 0;
        let prevChar = null;
        let hasLineBreak = false;
        let hasFoldableLine = false;
        const shouldTrackWidth = lineWidth !== -1;
        let previousLineBreak = -1;
        let plain = isPlainSafeFirst(codePointAt(string, 0)) && isPlainSafeLast(codePointAt(string, string.length - 1));
        if (singleLineOnly || forceQuotes) for (i = 0; i < string.length; char >= 65536 ? i += 2 : i++) {
          char = codePointAt(string, i);
          if (!isPrintable(char)) return STYLE_DOUBLE;
          plain = plain && isPlainSafe(char, prevChar, inblock);
          prevChar = char;
        }
        else {
          for (i = 0; i < string.length; char >= 65536 ? i += 2 : i++) {
            char = codePointAt(string, i);
            if (char === CHAR_LINE_FEED) {
              hasLineBreak = true;
              if (shouldTrackWidth) {
                hasFoldableLine = hasFoldableLine || i - previousLineBreak - 1 > lineWidth && string[previousLineBreak + 1] !== " ";
                previousLineBreak = i;
              }
            } else if (!isPrintable(char)) return STYLE_DOUBLE;
            plain = plain && isPlainSafe(char, prevChar, inblock);
            prevChar = char;
          }
          hasFoldableLine = hasFoldableLine || shouldTrackWidth && i - previousLineBreak - 1 > lineWidth && string[previousLineBreak + 1] !== " ";
        }
        if (!hasLineBreak && !hasFoldableLine) {
          if (plain && !forceQuotes && !testAmbiguousType(string)) return STYLE_PLAIN;
          return quotingType === QUOTING_TYPE_DOUBLE ? STYLE_DOUBLE : STYLE_SINGLE;
        }
        if (indentPerLevel > 9 && needIndentIndicator(string)) return STYLE_DOUBLE;
        if (!forceQuotes) return hasFoldableLine ? STYLE_FOLDED : STYLE_LITERAL;
        return quotingType === QUOTING_TYPE_DOUBLE ? STYLE_DOUBLE : STYLE_SINGLE;
      }
      function writeScalar(state, string, level, iskey, inblock) {
        state.dump = (function() {
          if (string.length === 0) return state.quotingType === QUOTING_TYPE_DOUBLE ? '""' : "''";
          if (!state.noCompatMode) {
            if (DEPRECATED_BOOLEANS_SYNTAX.indexOf(string) !== -1 || DEPRECATED_BASE60_SYNTAX.test(string)) return state.quotingType === QUOTING_TYPE_DOUBLE ? '"' + string + '"' : "'" + string + "'";
          }
          const indent = state.indent * Math.max(1, level);
          const lineWidth = state.lineWidth === -1 ? -1 : Math.max(Math.min(state.lineWidth, 40), state.lineWidth - indent);
          const singleLineOnly = iskey || state.flowLevel > -1 && level >= state.flowLevel;
          function testAmbiguity(string2) {
            return testImplicitResolving(state, string2);
          }
          switch (chooseScalarStyle(string, singleLineOnly, state.indent, lineWidth, testAmbiguity, state.quotingType, state.forceQuotes && !iskey, inblock)) {
            case STYLE_PLAIN:
              return string;
            case STYLE_SINGLE:
              return "'" + string.replace(/'/g, "''") + "'";
            case STYLE_LITERAL:
              return "|" + blockHeader(string, state.indent) + dropEndingNewline(indentString(string, indent));
            case STYLE_FOLDED:
              return ">" + blockHeader(string, state.indent) + dropEndingNewline(indentString(foldString(string, lineWidth), indent));
            case STYLE_DOUBLE:
              return '"' + escapeString(string, lineWidth) + '"';
            default:
              throw new YAMLException2("impossible error: invalid scalar style");
          }
        })();
      }
      function blockHeader(string, indentPerLevel) {
        const indentIndicator = needIndentIndicator(string) ? String(indentPerLevel) : "";
        const clip = string[string.length - 1] === "\n";
        return indentIndicator + (clip && (string[string.length - 2] === "\n" || string === "\n") ? "+" : clip ? "" : "-") + "\n";
      }
      function dropEndingNewline(string) {
        return string[string.length - 1] === "\n" ? string.slice(0, -1) : string;
      }
      function foldString(string, width) {
        const lineRe = /(\n+)([^\n]*)/g;
        let result = (function() {
          let nextLF = string.indexOf("\n");
          nextLF = nextLF !== -1 ? nextLF : string.length;
          lineRe.lastIndex = nextLF;
          return foldLine(string.slice(0, nextLF), width);
        })();
        let prevMoreIndented = string[0] === "\n" || string[0] === " ";
        let moreIndented;
        let match;
        while (match = lineRe.exec(string)) {
          const prefix = match[1];
          const line = match[2];
          moreIndented = line[0] === " ";
          result += prefix + (!prevMoreIndented && !moreIndented && line !== "" ? "\n" : "") + foldLine(line, width);
          prevMoreIndented = moreIndented;
        }
        return result;
      }
      function foldLine(line, width) {
        if (line === "" || line[0] === " ") return line;
        const breakRe = / [^ ]/g;
        let match;
        let start = 0;
        let end;
        let curr = 0;
        let next = 0;
        let result = "";
        while (match = breakRe.exec(line)) {
          next = match.index;
          if (next - start > width) {
            end = curr > start ? curr : next;
            result += "\n" + line.slice(start, end);
            start = end + 1;
          }
          curr = next;
        }
        result += "\n";
        if (line.length - start > width && curr > start) result += line.slice(start, curr) + "\n" + line.slice(curr + 1);
        else result += line.slice(start);
        return result.slice(1);
      }
      function escapeString(string) {
        let result = "";
        let char = 0;
        for (let i = 0; i < string.length; char >= 65536 ? i += 2 : i++) {
          char = codePointAt(string, i);
          const escapeSeq = ESCAPE_SEQUENCES[char];
          if (!escapeSeq && isPrintable(char)) {
            result += string[i];
            if (char >= 65536) result += string[i + 1];
          } else result += escapeSeq || encodeHex(char);
        }
        return result;
      }
      function writeFlowSequence(state, level, object) {
        let _result = "";
        const _tag = state.tag;
        for (let index = 0, length = object.length; index < length; index += 1) {
          let value = object[index];
          if (state.replacer) value = state.replacer.call(object, String(index), value);
          if (writeNode(state, level, value, false, false) || typeof value === "undefined" && writeNode(state, level, null, false, false)) {
            if (_result !== "") _result += "," + (!state.condenseFlow ? " " : "");
            _result += state.dump;
          }
        }
        state.tag = _tag;
        state.dump = "[" + _result + "]";
      }
      function writeBlockSequence(state, level, object, compact) {
        let _result = "";
        const _tag = state.tag;
        for (let index = 0, length = object.length; index < length; index += 1) {
          let value = object[index];
          if (state.replacer) value = state.replacer.call(object, String(index), value);
          if (writeNode(state, level + 1, value, true, true, false, true) || typeof value === "undefined" && writeNode(state, level + 1, null, true, true, false, true)) {
            if (!compact || _result !== "") _result += generateNextLine(state, level);
            if (state.dump && CHAR_LINE_FEED === state.dump.charCodeAt(0)) _result += "-";
            else _result += "- ";
            _result += state.dump;
          }
        }
        state.tag = _tag;
        state.dump = _result || "[]";
      }
      function writeFlowMapping(state, level, object) {
        let _result = "";
        const _tag = state.tag;
        const objectKeyList = Object.keys(object);
        for (let index = 0, length = objectKeyList.length; index < length; index += 1) {
          let pairBuffer = "";
          if (_result !== "") pairBuffer += ", ";
          if (state.condenseFlow) pairBuffer += '"';
          const objectKey = objectKeyList[index];
          let objectValue = object[objectKey];
          if (state.replacer) objectValue = state.replacer.call(object, objectKey, objectValue);
          if (!writeNode(state, level, objectKey, false, false)) continue;
          if (state.dump.length > 1024) pairBuffer += "? ";
          pairBuffer += state.dump + (state.condenseFlow ? '"' : "") + ":" + (state.condenseFlow ? "" : " ");
          if (!writeNode(state, level, objectValue, false, false)) continue;
          pairBuffer += state.dump;
          _result += pairBuffer;
        }
        state.tag = _tag;
        state.dump = "{" + _result + "}";
      }
      function writeBlockMapping(state, level, object, compact) {
        let _result = "";
        const _tag = state.tag;
        const objectKeyList = Object.keys(object);
        if (state.sortKeys === true) objectKeyList.sort();
        else if (typeof state.sortKeys === "function") objectKeyList.sort(state.sortKeys);
        else if (state.sortKeys) throw new YAMLException2("sortKeys must be a boolean or a function");
        for (let index = 0, length = objectKeyList.length; index < length; index += 1) {
          let pairBuffer = "";
          if (!compact || _result !== "") pairBuffer += generateNextLine(state, level);
          const objectKey = objectKeyList[index];
          let objectValue = object[objectKey];
          if (state.replacer) objectValue = state.replacer.call(object, objectKey, objectValue);
          if (!writeNode(state, level + 1, objectKey, true, true, true)) continue;
          const explicitPair = state.tag !== null && state.tag !== "?" || state.dump && state.dump.length > 1024;
          if (explicitPair) if (state.dump && CHAR_LINE_FEED === state.dump.charCodeAt(0)) pairBuffer += "?";
          else pairBuffer += "? ";
          pairBuffer += state.dump;
          if (explicitPair) pairBuffer += generateNextLine(state, level);
          if (!writeNode(state, level + 1, objectValue, true, explicitPair)) continue;
          if (state.dump && CHAR_LINE_FEED === state.dump.charCodeAt(0)) pairBuffer += ":";
          else pairBuffer += ": ";
          pairBuffer += state.dump;
          _result += pairBuffer;
        }
        state.tag = _tag;
        state.dump = _result || "{}";
      }
      function detectType(state, object, explicit) {
        const typeList = explicit ? state.explicitTypes : state.implicitTypes;
        for (let index = 0, length = typeList.length; index < length; index += 1) {
          const type = typeList[index];
          if ((type.instanceOf || type.predicate) && (!type.instanceOf || typeof object === "object" && object instanceof type.instanceOf) && (!type.predicate || type.predicate(object))) {
            if (explicit) if (type.multi && type.representName) state.tag = type.representName(object);
            else state.tag = type.tag;
            else state.tag = "?";
            if (type.represent) {
              const style = state.styleMap[type.tag] || type.defaultStyle;
              let _result;
              if (_toString.call(type.represent) === "[object Function]") _result = type.represent(object, style);
              else if (_hasOwnProperty.call(type.represent, style)) _result = type.represent[style](object, style);
              else throw new YAMLException2("!<" + type.tag + '> tag resolver accepts not "' + style + '" style');
              state.dump = _result;
            }
            return true;
          }
        }
        return false;
      }
      function writeNode(state, level, object, block, compact, iskey, isblockseq) {
        state.tag = null;
        state.dump = object;
        if (!detectType(state, object, false)) detectType(state, object, true);
        const type = _toString.call(state.dump);
        const inblock = block;
        if (block) block = state.flowLevel < 0 || state.flowLevel > level;
        const objectOrArray = type === "[object Object]" || type === "[object Array]";
        let duplicateIndex;
        let duplicate;
        if (objectOrArray) {
          duplicateIndex = state.duplicates.indexOf(object);
          duplicate = duplicateIndex !== -1;
        }
        if (state.tag !== null && state.tag !== "?" || duplicate || state.indent !== 2 && level > 0) compact = false;
        if (duplicate && state.usedDuplicates[duplicateIndex]) state.dump = "*ref_" + duplicateIndex;
        else {
          if (objectOrArray && duplicate && !state.usedDuplicates[duplicateIndex]) state.usedDuplicates[duplicateIndex] = true;
          if (type === "[object Object]") if (block && Object.keys(state.dump).length !== 0) {
            writeBlockMapping(state, level, state.dump, compact);
            if (duplicate) state.dump = "&ref_" + duplicateIndex + state.dump;
          } else {
            writeFlowMapping(state, level, state.dump);
            if (duplicate) state.dump = "&ref_" + duplicateIndex + " " + state.dump;
          }
          else if (type === "[object Array]") if (block && state.dump.length !== 0) {
            if (state.noArrayIndent && !isblockseq && level > 0) writeBlockSequence(state, level - 1, state.dump, compact);
            else writeBlockSequence(state, level, state.dump, compact);
            if (duplicate) state.dump = "&ref_" + duplicateIndex + state.dump;
          } else {
            writeFlowSequence(state, level, state.dump);
            if (duplicate) state.dump = "&ref_" + duplicateIndex + " " + state.dump;
          }
          else if (type === "[object String]") {
            if (state.tag !== "?") writeScalar(state, state.dump, level, iskey, inblock);
          } else if (type === "[object Undefined]") return false;
          else {
            if (state.skipInvalid) return false;
            throw new YAMLException2("unacceptable kind of an object to dump " + type);
          }
          if (state.tag !== null && state.tag !== "?") {
            let tagStr = encodeURI(state.tag[0] === "!" ? state.tag.slice(1) : state.tag).replace(/!/g, "%21");
            if (state.tag[0] === "!") tagStr = "!" + tagStr;
            else if (tagStr.slice(0, 18) === "tag:yaml.org,2002:") tagStr = "!!" + tagStr.slice(18);
            else tagStr = "!<" + tagStr + ">";
            state.dump = tagStr + " " + state.dump;
          }
        }
        return true;
      }
      function getDuplicateReferences(object, state) {
        const objects = [];
        const duplicatesIndexes = [];
        inspectNode(object, objects, duplicatesIndexes);
        const length = duplicatesIndexes.length;
        for (let index = 0; index < length; index += 1) state.duplicates.push(objects[duplicatesIndexes[index]]);
        state.usedDuplicates = new Array(length);
      }
      function inspectNode(object, objects, duplicatesIndexes) {
        if (object !== null && typeof object === "object") {
          const index = objects.indexOf(object);
          if (index !== -1) {
            if (duplicatesIndexes.indexOf(index) === -1) duplicatesIndexes.push(index);
          } else {
            objects.push(object);
            if (Array.isArray(object)) for (let i = 0, length = object.length; i < length; i += 1) inspectNode(object[i], objects, duplicatesIndexes);
            else {
              const objectKeyList = Object.keys(object);
              for (let i = 0, length = objectKeyList.length; i < length; i += 1) inspectNode(object[objectKeyList[i]], objects, duplicatesIndexes);
            }
          }
        }
      }
      function dump2(input, options) {
        options = options || {};
        const state = new State(options);
        if (!state.noRefs) getDuplicateReferences(input, state);
        let value = input;
        if (state.replacer) value = state.replacer.call({ "": value }, "", value);
        if (writeNode(state, 0, value, true, true)) return state.dump + "\n";
        return "";
      }
      module.exports.dump = dump2;
    }));
    import_js_yaml = /* @__PURE__ */ __toESM((/* @__PURE__ */ __commonJSMin(((exports, module) => {
      var loader = require_loader();
      var dumper = require_dumper();
      function renamed(from, to) {
        return function() {
          throw new Error("Function yaml." + from + " is removed in js-yaml 4. Use yaml." + to + " instead, which is now safe by default.");
        };
      }
      module.exports.Type = require_type();
      module.exports.Schema = require_schema();
      module.exports.FAILSAFE_SCHEMA = require_failsafe();
      module.exports.JSON_SCHEMA = require_json();
      module.exports.CORE_SCHEMA = require_core();
      module.exports.DEFAULT_SCHEMA = require_default();
      module.exports.load = loader.load;
      module.exports.loadAll = loader.loadAll;
      module.exports.dump = dumper.dump;
      module.exports.YAMLException = require_exception();
      module.exports.types = {
        binary: require_binary(),
        float: require_float(),
        map: require_map(),
        null: require_null(),
        pairs: require_pairs(),
        set: require_set(),
        timestamp: require_timestamp(),
        bool: require_bool(),
        int: require_int(),
        merge: require_merge(),
        omap: require_omap(),
        seq: require_seq(),
        str: require_str()
      };
      module.exports.safeLoad = renamed("safeLoad", "load");
      module.exports.safeLoadAll = renamed("safeLoadAll", "loadAll");
      module.exports.safeDump = renamed("safeDump", "dump");
    })))(), 1);
    ({ Type, Schema, FAILSAFE_SCHEMA, JSON_SCHEMA, CORE_SCHEMA, DEFAULT_SCHEMA, load, loadAll, dump, YAMLException, types, safeLoad, safeLoadAll, safeDump } = import_js_yaml.default);
    index_vite_proxy_tmp_default = import_js_yaml.default;
  }
});

// engine/serializers/yaml.mjs
function invalid(message) {
  throw new NogginError(message, { code: "invalid-document", exitCode: 2 });
}
function unsupported(message) {
  throw new NogginError(message, { code: "unsupported-schema", exitCode: 2 });
}
function fromYaml(text) {
  if (typeof text !== "string") invalid("fromYaml: expected a string");
  if (!text.trim()) {
    return { schemaVersion: SCHEMA_VERSION, items: [] };
  }
  let data;
  try {
    data = index_vite_proxy_tmp_default.load(text);
  } catch (e) {
    invalid(`failed to parse YAML: ${e.message}`);
  }
  return normalizeParsed(data);
}
function toYaml(doc) {
  return index_vite_proxy_tmp_default.dump(withInstructionsFirst(doc), { noRefs: true, lineWidth: 100, sortKeys: false });
}
function withInstructionsFirst(doc) {
  if (!doc || doc.title === void 0 && doc.instructions === void 0 && doc.skills === void 0 && doc.collaborators === void 0 && doc.deleted === void 0) return doc;
  const { schemaVersion, title, instructions, skills, collaborators, items, deleted, ...rest } = doc;
  return {
    schemaVersion,
    ...title !== void 0 ? { title } : {},
    ...instructions !== void 0 ? { instructions } : {},
    ...skills !== void 0 && skills.length > 0 ? { skills } : {},
    ...collaborators !== void 0 ? { collaborators } : {},
    items,
    ...rest,
    ...deleted !== void 0 && deleted.length > 0 ? { deleted } : {}
  };
}
function normalizeParsed(data) {
  if (!data || typeof data !== "object") invalid("expected a mapping at the top level");
  if (data.schemaVersion !== SCHEMA_VERSION) {
    unsupported(
      `schemaVersion ${data.schemaVersion} not supported by this build (expected ${SCHEMA_VERSION}).`
    );
  }
  if (!Array.isArray(data.items)) invalid("expected items array");
  delete data.active;
  for (const f of data.items) {
    if (f && typeof f.linkTo === "string") continue;
    normalizeItemHistory(f, (msg) => invalid(msg));
    if ("closedAt" in f) delete f.closedAt;
    if ("pushedAt" in f) delete f.pushedAt;
  }
  if (data.deleted !== void 0) {
    if (!Array.isArray(data.deleted)) invalid("expected deleted array");
    for (const f of data.deleted) {
      if (!f || typeof f !== "object") invalid("deleted entry must be an object");
      normalizeItemHistory(f, (msg) => invalid(msg));
    }
  }
  data.schemaVersion = SCHEMA_VERSION;
  return data;
}
var init_yaml = __esm({
  "engine/serializers/yaml.mjs"() {
    init_js_yaml();
    init_noggin_api();
  }
});

// engine/providers/sqlite.mjs
function loadSqlite() {
  if (sqlite) return sqlite;
  const { emitWarning } = process;
  process.emitWarning = (warning, ...rest) => {
    if (!/SQLite/.test(String(warning?.message ?? warning))) emitWarning.call(process, warning, ...rest);
  };
  try {
    sqlite = process.getBuiltinModule?.("node:sqlite") ?? null;
  } finally {
    process.emitWarning = emitWarning;
  }
  if (!sqlite) throw new Error(`noggin needs Node 22.16 or later, and this is ${process.version}`);
  return sqlite;
}
function openDatabase(file) {
  const { DatabaseSync } = loadSqlite();
  return new DatabaseSync(file);
}
async function pause(file) {
  const turn = turns.get(file);
  const times = turn && performance.now() < turn.stepBackUntil ? STEP_BACK : 1;
  const ms = times * (PAUSE_MIN_MS + Math.random() * (PAUSE_MAX_MS - PAUSE_MIN_MS));
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
  if (turn) turn.waited = performance.now() - turn.began;
}
async function takeTurn(file, deadline, signal) {
  const turn = turns.get(file) ?? { last: Promise.resolve(), began: 0, waited: 0, left: -Infinity, since: 0, stepBackUntil: 0, free: 0 };
  turns.set(file, turn);
  const before = turn.last;
  let leave;
  const left = new Promise((resolve) => {
    leave = resolve;
  });
  turn.last = before.then(() => left);
  if (!await isDoneBy(before, deadline, signal)) {
    leave();
    signal?.throwIfAborted();
    return null;
  }
  const front = performance.now();
  if (front - turn.left > PAUSE_MAX_MS) {
    turn.since = front;
  } else if (front - turn.since > TURN_MS || front < turn.stepBackUntil) {
    await pause(file);
    turn.since = performance.now();
  }
  turn.began = performance.now();
  turn.waited = 0;
  return () => {
    turn.left = performance.now();
    turn.free = turn.waited === 0 ? turn.free + 1 : 0;
    if (turn.free >= FREE_TRIES) turn.stepBackUntil = 0;
    else if (turn.waited > LONG_WAIT_MS) turn.stepBackUntil = turn.left + turn.waited;
    leave();
  };
}
function isDoneBy(promise, deadline, signal) {
  let timer;
  let stop2;
  const late = new Promise((resolve) => {
    stop2 = () => resolve(false);
    timer = setTimeout(stop2, Math.max(0, deadline - performance.now()));
    signal?.addEventListener("abort", stop2);
    if (signal?.aborted) stop2();
  });
  return Promise.race([promise.then(() => true), late]).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop2);
  });
}
function isBusy(error) {
  const code = resultCode(error);
  return code === BUSY || code === LOCKED;
}
function isCantOpen(error) {
  return resultCode(error) === CANT_OPEN;
}
var BUSY, LOCKED, CANT_OPEN, sqlite, PAUSE_MIN_MS, PAUSE_MAX_MS, TURN_MS, LONG_WAIT_MS, STEP_BACK, FREE_TRIES, turns, resultCode;
var init_sqlite = __esm({
  "engine/providers/sqlite.mjs"() {
    BUSY = 5;
    LOCKED = 6;
    CANT_OPEN = 14;
    sqlite = null;
    PAUSE_MIN_MS = 5;
    PAUSE_MAX_MS = 15;
    TURN_MS = 100;
    LONG_WAIT_MS = 200;
    STEP_BACK = 8;
    FREE_TRIES = 5;
    turns = /* @__PURE__ */ new Map();
    resultCode = (error) => typeof error?.errcode === "number" ? error.errcode & 255 : null;
  }
});

// engine/providers/safe-file.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
function sameBytes(a, b) {
  return a === null || b === null ? a === b : a.equals(b);
}
function fileStamp(file) {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat ? stampOf2(stat) : null;
}
function fileId(file) {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat ? `${stat.dev}:${stat.ino}` : null;
}
function realFile(file) {
  const rest = [];
  let at = path.resolve(file);
  for (let links = 0; ; ) {
    try {
      return path.join(fs.realpathSync.native(at), ...rest);
    } catch (error) {
      if (error.code !== "ENOENT") return path.join(at, ...rest);
    }
    const link = readLink(at);
    if (link !== null && links < 40) {
      links += 1;
      at = path.resolve(path.dirname(at), link);
      continue;
    }
    const parent = path.dirname(at);
    if (parent === at) return path.join(at, ...rest);
    rest.unshift(path.basename(at));
    at = parent;
  }
}
function readLink(file) {
  try {
    return fs.readlinkSync(file);
  } catch {
    return null;
  }
}
function createIfMissing(file, text) {
  try {
    fs.writeFileSync(file, text, { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
}
function createReader(file, opts = {}) {
  return readerFor(realFile(file), opts);
}
function readerFor(real, { hadContents = false, missingIsNew = false, anyContents = false, settleMs = SETTLE_MS } = {}) {
  const folder = lockFolder(real);
  const folderWasThere = fs.existsSync(folder);
  let unsettledSince = null;
  let deniedSince = null;
  let quiet = null;
  const isLastSave = (stamp) => {
    try {
      return fs.readFileSync(path.join(folder, "last-save"), "utf8") === stamp;
    } catch {
      return false;
    }
  };
  const isQuiet = (stat, stamp) => {
    const age = Date.now() - Number(stat.mtimeMs);
    if (age >= QUIET_MS) return true;
    if (quiet?.stamp !== stamp) quiet = { stamp, since: now() };
    return now() - quiet.since >= QUIET_MS;
  };
  const wasSavedBefore = () => hadContents || folderWasThere || fs.existsSync(path.join(folder, "last-save"));
  function look() {
    const stat = fs.statSync(real, { bigint: true, throwIfNoEntry: false });
    if (stat && !stat.isFile()) throw new SafeFileError("denied", "It isn't a file.");
    if (!anyContents && (stat ? stat.size === 0n : wasSavedBefore())) {
      unsettledSince ??= now();
      if (now() - unsettledSince < settleMs) return null;
      if (stat) throw new SafeFileError("empty", "The file is empty.");
      if (hadContents && !missingIsNew) throw new SafeFileError("gone", "The file is gone.");
    }
    if (!stat) return { bytes: null, stamp: null };
    unsettledSince = null;
    const stamp = stampOf2(stat);
    if (!anyContents && !isLastSave(stamp) && !isQuiet(stat, stamp)) return null;
    const bytes = fs.readFileSync(real);
    if (fileStamp(real) !== stamp) return null;
    hadContents = true;
    return { bytes, stamp };
  }
  return {
    attempt() {
      try {
        const found = look();
        deniedSince = null;
        return found;
      } catch (error) {
        if (error instanceof SafeFileError) throw error;
        if (error.code === "ENOENT") return null;
        deniedSince ??= now();
        if (isPassing(error) && now() - deniedSince < DENIED_GRACE_MS) return null;
        throw denied(error);
      }
    }
  };
}
async function readWhenSafe(reader, deadline, signal) {
  for (; ; ) {
    signal?.throwIfAborted();
    try {
      const found = reader.attempt();
      if (found) return found;
      if (now() >= deadline) throw new SafeFileError("timeout", "Another program was still changing the file.");
    } catch (error) {
      const openElsewhere = error.cause?.code === "EBUSY";
      if (!openElsewhere || now() >= deadline) throw error;
    }
    await pause();
  }
}
function readFileSafely(file, opts = {}) {
  return readWhenSafe(createReader(file, opts), now() + (opts.timeoutMs ?? SAVE_TIMEOUT_MS));
}
async function takeLock(folder, deadline, signal) {
  const file = path.join(folder, "lock.db");
  let deniedSince = null;
  for (; ; ) {
    let db = null;
    let taken = false;
    try {
      fs.mkdirSync(folder, { recursive: true });
      createIfMissing(path.join(folder, ".gitignore"), "*\n");
      createIfMissing(file, "");
      const id = fileId(file);
      db = openDatabase(file);
      db.exec("PRAGMA journal_mode = MEMORY");
      while (id !== null && fileId(file) === id) {
        if (!tryLock(db)) {
          if (now() >= deadline) throw heldError(folder);
          signal?.throwIfAborted();
          await pause(folder);
          continue;
        }
        writeHolder(folder);
        taken = true;
        return {
          isOurs: () => fileId(file) === id,
          release() {
            try {
              db.exec("ROLLBACK");
            } catch {
            }
            db.close();
          }
        };
      }
    } catch (error) {
      if (error instanceof SafeFileError) throw error;
      signal?.throwIfAborted();
      const folderWentAway = error.code === "ENOENT" || isCantOpen(error) && !fs.existsSync(folder);
      if (!folderWentAway && !isBusy(error)) {
        deniedSince ??= now();
        const mayPass = isPassing(error) || process.platform === "win32" && isCantOpen(error);
        if (!mayPass || now() - deniedSince >= DENIED_GRACE_MS) throw cantLock(file, error);
      }
    } finally {
      if (!taken) db?.close();
    }
    if (now() >= deadline) throw new SafeFileError("timeout", "The lock folder keeps going away.");
    await pause();
  }
}
function cantLock(file, error) {
  return new SafeFileError("denied", error.path ? error.message : `Couldn't lock ${file}: ${error.message}`, error);
}
function tryLock(db) {
  try {
    db.exec("BEGIN IMMEDIATE");
    db.exec("PRAGMA user_version = 1");
    return true;
  } catch (error) {
    if (!isBusy(error)) throw error;
    if (db.isTransaction) db.exec("ROLLBACK");
    return false;
  }
}
function writeHolder(folder) {
  const holder = { pid: process.pid, name: path.parse(process.execPath).name, since: Date.now() };
  try {
    fs.writeFileSync(path.join(folder, "holder"), JSON.stringify(holder));
  } catch {
  }
}
function heldError(folder) {
  try {
    const { pid, name, since } = JSON.parse(fs.readFileSync(path.join(folder, "holder"), "utf8"));
    const time = new Date(since).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    return new SafeFileError("held", `Process ${pid} (${name}) has had the file locked since ${time}.`);
  } catch {
    return new SafeFileError("held", "Another process has had the file locked for too long.");
  }
}
async function saveFile(file, change, { deadline = now() + SAVE_TIMEOUT_MS, signal, onStep, ...readerOpts } = {}) {
  const real = realFile(file);
  const folder = lockFolder(real);
  const reader = readerFor(real, readerOpts);
  let attempted = null;
  const stopSignal = () => attempted ? void 0 : signal;
  await onStep?.(1);
  for (; ; ) {
    const endTurn = await takeTurn(folder, deadline, stopSignal());
    if (!endTurn) throw heldError(folder);
    let lock = null;
    try {
      lock = await takeLock(folder, deadline, stopSignal());
      await onStep?.(2);
      const saved = await saveWithLock(lock);
      if (saved) {
        await onStep?.(8);
        return saved;
      }
    } finally {
      lock?.release();
      endTurn();
    }
    if (now() >= deadline) throw new SafeFileError("timeout", "The lock folder keeps going away.");
    await pause();
  }
  async function saveWithLock(lock) {
    let version = null;
    for (; ; ) {
      const current = await readWhenSafe(reader, deadline, stopSignal());
      if (attempted && sameBytes(current.bytes, attempted.bytes)) return finish2(attempted);
      signal?.throwIfAborted();
      if (!version || !sameBytes(current.bytes, version.madeFrom)) {
        await onStep?.(3);
        if (current.bytes) checkWritable(real);
        const { next, value } = change(current.bytes);
        await onStep?.(4);
        if (next === null) return { value, bytes: current.bytes, stamp: current.stamp };
        version = writeNext(Buffer.from(next), value, current.bytes);
        if (!version) return null;
        await onStep?.(5);
        continue;
      }
      if (!lock.isOurs()) return null;
      await onStep?.(6);
      if (now() >= deadline) {
        const why = attempted ? `Another program has the file open. (${attempted.error.message})` : "It took too long.";
        throw new SafeFileError("timeout", why);
      }
      signal?.throwIfAborted();
      try {
        fs.renameSync(version.path, real);
      } catch (error) {
        attempted = { ...version, error };
        if (error.code === "ENOENT") version = null;
        else if (!isPassing(error)) throw denied(error);
        await pause();
        continue;
      }
      await onStep?.(7);
      return finish2(version);
    }
  }
  function writeNext(bytes, value, madeFrom) {
    const next = path.join(folder, `next-${crypto.randomBytes(6).toString("hex")}`);
    try {
      for (const name of fs.readdirSync(folder)) {
        if (name.startsWith("next-")) removeIfPossible(path.join(folder, name));
      }
      const mode = fs.statSync(real, { throwIfNoEntry: false })?.mode;
      const fd = fs.openSync(next, "wx", mode === void 0 ? 438 : 384);
      try {
        fs.writeFileSync(fd, bytes);
        if (mode !== void 0 && process.platform !== "win32") fs.fchmodSync(fd, mode & 4095);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      return { path: next, bytes, value, madeFrom, stamp: fileStamp(next) };
    } catch (error) {
      if (error.code === "ENOENT") return null;
      removeIfPossible(next);
      throw denied(error);
    }
  }
  function finish2({ bytes, value, stamp }) {
    try {
      fs.writeFileSync(path.join(folder, "last-save"), stamp);
    } catch {
    }
    return { value, bytes, stamp };
  }
}
function removeIfPossible(file) {
  try {
    fs.rmSync(file, { force: true });
  } catch {
  }
}
function checkWritable(file) {
  try {
    fs.accessSync(file, fs.constants.W_OK);
  } catch (error) {
    if (error.code !== "ENOENT") throw new SafeFileError("denied", "The file is read-only.", error);
  }
}
var SAVE_TIMEOUT_MS, SETTLE_MS, QUIET_MS, DENIED_GRACE_MS, WINDOWS_PASSING_CODES, SafeFileError, now, isPassing, denied, stampOf2, lockFolder;
var init_safe_file = __esm({
  "engine/providers/safe-file.mjs"() {
    init_sqlite();
    SAVE_TIMEOUT_MS = 3e4;
    SETTLE_MS = 3e3;
    QUIET_MS = 100;
    DENIED_GRACE_MS = 1e3;
    WINDOWS_PASSING_CODES = /* @__PURE__ */ new Set(["EPERM", "EBUSY", "EACCES"]);
    SafeFileError = class extends Error {
      constructor(reason, message, cause) {
        super(message, cause ? { cause } : void 0);
        this.name = "SafeFileError";
        this.reason = reason;
      }
    };
    now = () => performance.now();
    isPassing = (error) => process.platform === "win32" && WINDOWS_PASSING_CODES.has(error?.code);
    denied = (error) => new SafeFileError("denied", error.message, error);
    stampOf2 = (stat) => `${stat.mtimeNs}:${stat.size}:${stat.dev}:${stat.ino}`;
    lockFolder = (real) => `${real}.saving`;
  }
});

// engine/providers/file.mjs
var file_exports = {};
__export(file_exports, {
  createFileNoggin: () => createFileNoggin,
  fileProvider: () => fileProvider,
  normalizeAttachmentTarget: () => normalizeAttachmentTarget,
  openFileNoggin: () => openFileNoggin,
  resolveAttachmentTarget: () => resolveAttachmentTarget
});
import fs2 from "node:fs";
import os from "node:os";
import path2 from "node:path";
import url from "node:url";
async function openFileNoggin(filePath, opts) {
  return fileProvider.open(filePath, opts);
}
async function createFileNoggin(filePath, { title, from, replace = false, signal } = {}) {
  const resolved = resolveFilePath(filePath, filePath);
  if (!resolved) throw new NogginError("location required", { code: "no-location", exitCode: 2 });
  const file = path2.resolve(resolved);
  const uri = url.pathToFileURL(file).href;
  if (!replace && fs2.existsSync(file)) return uri;
  const doc = { schemaVersion: SCHEMA_VERSION, items: [] };
  if (from) {
    const { items, title: fromTitle, instructions, skills, collaborators, deleted } = from;
    Object.assign(doc, structuredClone({ title: fromTitle, instructions, skills, collaborators, deleted, items }));
  }
  if (title !== void 0) doc.title = title;
  const contents = toYaml(normalizeDocument(doc));
  try {
    await saveFile(file, (bytes) => ({ next: bytes === null || replace ? contents : null }), { anyContents: replace, signal });
  } catch (e) {
    signal?.throwIfAborted();
    throw fileProblem(e, file, { saving: true });
  }
  return uri;
}
function isNonFileUrl(value) {
  return URL_SCHEME_RE.test(value) && !/^file:/i.test(value);
}
function toLocalNogginDir(nogginLocation) {
  if (typeof nogginLocation !== "string" || !nogginLocation.trim()) return null;
  const trimmed = nogginLocation.trim();
  if (/^file:\/\//i.test(trimmed)) {
    try {
      return path2.dirname(url.fileURLToPath(trimmed));
    } catch {
      return null;
    }
  }
  if (URL_SCHEME_RE.test(trimmed)) return null;
  return path2.dirname(path2.resolve(expandHome(trimmed)));
}
function findGitRoot(startDir) {
  let dir = path2.resolve(startDir);
  while (true) {
    try {
      if (fs2.existsSync(path2.join(dir, ".git"))) return dir;
    } catch {
    }
    const parent = path2.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}
function isWithinDir(dir, targetPath) {
  const rel = path2.relative(dir, targetPath);
  return rel !== "" && !rel.startsWith("..") && !path2.isAbsolute(rel);
}
function toPosix(p) {
  return p.split(path2.sep).join("/");
}
function stripSurroundingQuotes(value) {
  let s = typeof value === "string" ? value.trim() : "";
  if (s.length >= 2) {
    const first = s[0];
    const last = s[s.length - 1];
    if (first === '"' && last === '"' || first === "'" && last === "'") {
      s = s.slice(1, -1).trim();
    }
  }
  return s;
}
function normalizeAttachmentTarget(rawTarget, nogginLocation) {
  const trimmed = stripSurroundingQuotes(rawTarget);
  if (!trimmed) return "";
  if (isNonFileUrl(trimmed)) return trimmed;
  let absPath = null;
  if (/^file:\/\//i.test(trimmed)) {
    try {
      absPath = url.fileURLToPath(trimmed);
    } catch {
      return trimmed;
    }
  } else if (trimmed === "~" || trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    absPath = path2.resolve(expandHome(trimmed));
  } else if (path2.isAbsolute(trimmed) || WIN_DRIVE_RE.test(trimmed)) {
    absPath = path2.resolve(trimmed);
  } else {
    return trimmed.replace(/\\/g, "/").replace(/^\.\//, "");
  }
  const nogginDir = toLocalNogginDir(nogginLocation);
  if (nogginDir) {
    const anchorDir = findGitRoot(nogginDir) ?? nogginDir;
    if (isWithinDir(anchorDir, absPath)) {
      return toPosix(path2.relative(anchorDir, absPath));
    }
  }
  const home = path2.resolve(os.homedir());
  if (isWithinDir(home, absPath)) {
    return `~/${toPosix(path2.relative(home, absPath))}`;
  }
  if (path2.relative(home, absPath) === "") return "~";
  return url.pathToFileURL(absPath).href;
}
function resolveAttachmentTarget(target, nogginLocation) {
  const trimmed = stripSurroundingQuotes(target);
  if (isNonFileUrl(trimmed)) return { kind: "url", url: trimmed };
  if (/^file:\/\//i.test(trimmed)) {
    return { kind: "file", path: url.fileURLToPath(trimmed) };
  }
  if (trimmed === "~" || trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return { kind: "file", path: path2.resolve(expandHome(trimmed)) };
  }
  if (path2.isAbsolute(trimmed) || WIN_DRIVE_RE.test(trimmed)) {
    return { kind: "file", path: path2.resolve(trimmed) };
  }
  const nogginDir = toLocalNogginDir(nogginLocation);
  const anchorDir = nogginDir ? findGitRoot(nogginDir) ?? nogginDir : process.cwd();
  return { kind: "file", path: path2.resolve(anchorDir, trimmed) };
}
function parseDocument(bytes) {
  return freezeDocument(bytes === null ? { schemaVersion: SCHEMA_VERSION, items: [] } : normalizeDocument(fromYaml(bytes.toString("utf8"))));
}
function hasContents(doc) {
  return Boolean(doc.items?.length || doc.title || doc.instructions || doc.skills?.length || doc.collaborators?.length || doc.deleted?.length);
}
function fileProblem(error, file, { saving = false } = {}) {
  const { code = "io", exitCode = 2, data } = error instanceof NogginError ? error : error.reason === "held" ? { code: "lock-timeout", exitCode: 1 } : error.reason === "gone" ? { code: "no-file" } : {};
  const what = error instanceof NogginError ? `The file isn't a noggin this version can read: ${error.message}` : error.message;
  const message = `${saving ? "NOT saved. " : ""}${what}${WHAT_TO_DO[error.reason] ?? ""}`;
  return new NogginError(message, { code, exitCode, data: { ...data, path: file } });
}
function stampOrProblem(file) {
  try {
    return fileStamp(file);
  } catch (error) {
    return String(error.code);
  }
}
function expandHome(p) {
  if (!p) return p;
  if (p === "~") return os.homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) return path2.join(os.homedir(), p.slice(2));
  return p;
}
function resolveFilePath(location, original) {
  const orig = String(original || "");
  if (orig.startsWith("file://")) {
    try {
      return url.fileURLToPath(orig);
    } catch {
    }
  }
  return expandHome(String(location || ""));
}
function findByKey2(items, key) {
  if (!key) return null;
  return items.find((f) => f.key === key) || null;
}
function childrenOfImpl(items, parentKey) {
  return items.filter((f) => (f.parentKey ?? null) === (parentKey ?? null));
}
var DEFAULT_POLL_INTERVAL_MS, WINDOWS_WATCH_POLL_INTERVAL_MS, fileProvider, URL_SCHEME_RE, WIN_DRIVE_RE, FileNoggin, WHAT_TO_DO;
var init_file = __esm({
  "engine/providers/file.mjs"() {
    init_noggin_api();
    init_yaml();
    init_safe_file();
    DEFAULT_POLL_INTERVAL_MS = 2e3;
    WINDOWS_WATCH_POLL_INTERVAL_MS = 250;
    fileProvider = {
      scheme: "file",
      async open(location, opts) {
        const original = opts && typeof opts.location === "string" && opts.location || String(location || "");
        const filePath = resolveFilePath(location, original);
        if (!filePath) throw new NogginError("location required", { code: "no-location", exitCode: 2 });
        const noggin = new FileNoggin(path2.resolve(filePath), { ...opts, _originalLocation: original });
        await noggin._init();
        return noggin;
      }
    };
    providers.register(fileProvider);
    URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]+:/;
    WIN_DRIVE_RE = /^[a-zA-Z]:[/\\]/;
    FileNoggin = class {
      constructor(filePath, opts = {}) {
        this.file = filePath;
        this.location = url.pathToFileURL(filePath).href;
        this.sourceUri = this.location;
        this._describe = typeof opts._originalLocation === "string" && opts._originalLocation || filePath;
        this.readOnly = false;
        this._doc = { schemaVersion: SCHEMA_VERSION, items: [] };
        this._changeListeners = /* @__PURE__ */ new Set();
        this._errorListeners = /* @__PURE__ */ new Set();
        this._watcher = null;
        this._reloadTimer = null;
        this._pollTimer = null;
        this._lastStamp = null;
        this._lastErrorKey = null;
        this._reader = null;
        this._disposed = false;
        this._queue = createQueue();
        this._watchOnInit = opts.watch === true;
        this._saveTimeoutMs = opts.lockTimeout || SAVE_TIMEOUT_MS;
        this._settleMs = opts.emptyFileWaitMs;
        const isWindows = process.platform === "win32";
        this._pollIntervalMs = typeof opts.pollIntervalMs === "number" ? opts.pollIntervalMs : isWindows && this._watchOnInit ? WINDOWS_WATCH_POLL_INTERVAL_MS : DEFAULT_POLL_INTERVAL_MS;
        if (isWindows && this._pollIntervalMs > 0) this._watchOnInit = false;
        this.onDidChange = (handler) => {
          this._changeListeners.add(handler);
          return { dispose: () => this._changeListeners.delete(handler) };
        };
        this.onDidError = (handler) => {
          this._errorListeners.add(handler);
          return { dispose: () => this._errorListeners.delete(handler) };
        };
        bindNogginVerbs(this);
      }
      async _init() {
        try {
          const { bytes, stamp } = await readFileSafely(this.file, { settleMs: this._settleMs, timeoutMs: this._saveTimeoutMs });
          this._doc = parseDocument(bytes);
          this._lastStamp = stamp;
        } catch (e) {
          throw fileProblem(e, this.file);
        }
        if (this._watchOnInit) this._startWatch();
        if (this._pollIntervalMs > 0) this._startPoll();
        return this;
      }
      // ── Read accessors ──────────────────────────────────────────────────
      get items() {
        return this._doc.items;
      }
      get roots() {
        return childrenOfImpl(this._doc.items, null);
      }
      get title() {
        return this._doc.title ?? "";
      }
      get instructions() {
        return this._doc.instructions ?? "";
      }
      get skills() {
        return this._doc.skills ?? [];
      }
      get collaborators() {
        return this._doc.collaborators ?? [];
      }
      get deleted() {
        return this._doc.deleted ?? [];
      }
      findByKey(key) {
        return findByKey2(this._doc.items, key);
      }
      childrenOf(parentKey) {
        return childrenOfImpl(this._doc.items, parentKey || null);
      }
      pathOf(item) {
        return pathOf({ items: this._doc.items }, item);
      }
      resolvePath(p) {
        return resolvePath({ items: this._doc.items }, p);
      }
      tryResolvePath(p) {
        return tryResolvePath({ items: this._doc.items }, p);
      }
      describe() {
        return this._describe;
      }
      // ── The single mutator ──────────────────────────────────────────────
      transact(plan, { signal } = {}) {
        if (typeof plan !== "function") {
          return Promise.reject(new NogginError("transact requires a plan function", { code: "invalid-op", exitCode: 2 }));
        }
        const deadline = performance.now() + this._saveTimeoutMs;
        return this._queue.run(async () => {
          const prevHandleDoc = this._doc;
          const change = (bytes) => {
            let before;
            try {
              before = parseDocument(bytes);
            } catch (e) {
              throw fileProblem(e, this.file, { saving: true });
            }
            const done2 = runTransactionPlan(before, plan);
            return { next: done2.after === before ? null : toYaml(done2.after), value: done2 };
          };
          let saved;
          try {
            saved = await saveFile(this.file, change, {
              deadline,
              signal,
              hadContents: hasContents(prevHandleDoc),
              settleMs: this._settleMs
            });
          } catch (e) {
            throw e instanceof SafeFileError ? fileProblem(e, this.file, { saving: true }) : e;
          }
          const done = saved.value;
          this._lastStamp = saved.stamp;
          this._reader = null;
          this._show(done.after);
          return done;
        }, signal);
      }
      // ── Lifecycle ───────────────────────────────────────────────────────
      async dispose() {
        if (this._disposed) return;
        this._disposed = true;
        if (this._reloadTimer) {
          clearTimeout(this._reloadTimer);
          this._reloadTimer = null;
        }
        if (this._pollTimer) {
          clearInterval(this._pollTimer);
          this._pollTimer = null;
        }
        if (this._watcher) {
          try {
            this._watcher.close();
          } catch {
          }
          this._watcher = null;
        }
        this._changeListeners.clear();
        this._errorListeners.clear();
        await this._queue.idle();
      }
      // ── Internals ───────────────────────────────────────────────────────
      _fireChange(event) {
        for (const h of this._changeListeners) {
          try {
            h(event);
          } catch {
          }
        }
      }
      _fireError(err) {
        for (const h of this._errorListeners) {
          try {
            h(err);
          } catch {
          }
        }
      }
      _startWatch() {
        const dir = path2.dirname(this.file);
        if (!fs2.existsSync(dir)) return;
        try {
          this._watcher = fs2.watch(dir, { persistent: false }, (_event, name) => {
            if (!name) {
              this._scheduleReload();
              return;
            }
            if (path2.basename(this.file) === name) this._scheduleReload();
          });
          this._watcher.on("error", () => {
            try {
              this._watcher?.close();
            } catch {
            }
            this._watcher = null;
          });
        } catch {
        }
      }
      /**
       * Same-tab / same-process drift poll. Runs a cheap `fs.statSync`
       * on the tracked file; if it's a different version from the last
       * known one, schedules a full reload. The reload path is idempotent
       * with the watcher — both funnel through `_maybeReload`, which is
       * serialised via the mutation queue.
       *
       * Runs unconditionally (unless disabled with `pollIntervalMs: 0`)
       * because it's the safety net for filesystems where `fs.watch`
       * silently drops events.
       */
      _startPoll() {
        if (typeof setInterval !== "function") return;
        this._pollTimer = setInterval(() => {
          if (this._disposed) return;
          if (stampOrProblem(this.file) === this._lastStamp) return;
          this._scheduleReload();
        }, this._pollIntervalMs);
        if (this._pollTimer && typeof this._pollTimer.unref === "function") {
          this._pollTimer.unref();
        }
      }
      _scheduleReload() {
        if (this._reloadTimer) return;
        this._reloadTimer = setTimeout(() => {
          this._reloadTimer = null;
          if (this._disposed) return;
          void this._maybeReload();
        }, 50);
        if (this._reloadTimer && typeof this._reloadTimer.unref === "function") {
          this._reloadTimer.unref();
        }
      }
      _maybeReload() {
        return this._queue.run(() => {
          if (this._disposed) return;
          this._reader ??= createReader(this.file, { hadContents: hasContents(this._doc), settleMs: this._settleMs });
          const stamp = stampOrProblem(this.file);
          let next;
          try {
            const found = this._reader.attempt();
            if (!found) {
              this._scheduleReload();
              return;
            }
            this._reader = null;
            this._lastStamp = found.stamp;
            next = parseDocument(found.bytes);
          } catch (e) {
            this._reader = null;
            if (e.reason !== "denied") this._lastStamp = stamp;
            const problem = fileProblem(e, this.file);
            const errorKey = `${stamp}:${problem.code}:${problem.message}`;
            if (errorKey !== this._lastErrorKey) {
              this._lastErrorKey = errorKey;
              this._fireError(problem);
            }
            return;
          }
          this._show(next);
        });
      }
      /** Take on contents that were read without a problem. */
      _show(next) {
        const problemOver = this._lastErrorKey !== null;
        const changes = diffDocuments(this._doc, next);
        this._lastErrorKey = null;
        this._doc = next;
        if (changes.length > 0 || problemOver) this._fireChange(changes);
      }
    };
    WHAT_TO_DO = {
      empty: " Delete it to start a new noggin.",
      gone: " Open it again to start a new noggin."
    };
  }
});

// settings/src/definitions.ts
function isSettingId(id) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(SETTINGS, id);
}
function isSkillAppliesTo(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.entries(value).every(([key, v]) => key === "status" ? Array.isArray(v) && v.length > 0 && v.every((s) => APPLIES_TO_STATUSES2.includes(s)) : APPLIES_TO_FLAGS2.includes(key) && typeof v === "boolean");
}
function isSkillRecord(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value;
  if (typeof v.name !== "string" || v.name.length < 1 || v.name.length > 64 || !SKILL_NAME_RE.test(v.name)) return false;
  if (typeof v.description !== "string" || SKILL_LINE_BREAK_RE.test(v.description)) return false;
  if (v.scope !== "noggin" && v.scope !== "item" && v.scope !== "both") return false;
  if (typeof v.body !== "string" || !v.body.trim()) return false;
  if (v.appliesTo !== void 0 && (v.scope === "noggin" || !isSkillAppliesTo(v.appliesTo))) return false;
  return true;
}
function isPersonRecord(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { id, label, name } = value;
  return typeof id === "string" && /^person:[a-z]+\/\S+$/.test(id) && [label, name].every((text) => text === void 0 || typeof text === "string");
}
function matchesSettingType(type, value) {
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "string[]") return Array.isArray(value) && value.every((v) => typeof v === "string");
  if (type === "skill[]") {
    if (!Array.isArray(value)) return false;
    const seen = /* @__PURE__ */ new Set();
    for (const v of value) {
      if (!isSkillRecord(v)) return false;
      const key = v.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
    }
    return true;
  }
  if (type === "person[]") {
    return Array.isArray(value) && value.every(isPersonRecord) && new Set(value.map((v) => v.id)).size === value.length;
  }
  return typeof value === type;
}
function sameEntry(a, b) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sameEntry(v, b[i]));
  }
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const ao = a;
    const bo = b;
    const aKeys = Object.keys(ao);
    const bKeys = Object.keys(bo);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((k) => Object.prototype.hasOwnProperty.call(bo, k) && sameEntry(ao[k], bo[k]));
  }
  return false;
}
function sameSettingValue(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sameEntry(v, b[i]));
  }
  return Object.is(a, b);
}
var SETTINGS, SKILL_NAME_RE, SKILL_LINE_BREAK_RE, APPLIES_TO_STATUSES2, APPLIES_TO_FLAGS2;
var init_definitions = __esm({
  "settings/src/definitions.ts"() {
    "use strict";
    SETTINGS = {
      "item.titlePrefix": {
        id: "item.titlePrefix",
        kind: "noggin",
        type: "string",
        default: "path",
        description: "Prefix shown before each item title across views and chat summaries: 'none', 'position', 'path', or 'key'."
      },
      "tree.hiddenStates": {
        id: "tree.hiddenStates",
        kind: "noggin",
        type: "string[]",
        default: ["archived"],
        description: "Item states the tree hides: any of 'draft', 'ready', 'in_progress', 'done', 'paused', 'waiting', 'archived' (paused and archived hide their whole branch; waiting hides unstarted descendants)."
      },
      "tree.autoFold": {
        id: "tree.autoFold",
        kind: "noggin",
        type: "boolean",
        default: false,
        description: "Automatically collapse paused/archived branches, waiting branches without active work, and uniform draft or done branches."
      },
      "tree.view": {
        id: "tree.view",
        kind: "noggin",
        type: "string",
        default: "natural",
        description: "How the tree lays out items: 'orient' (orientation summary), 'natural' (the noggin's own outline), 'flow' (grouped by state), or 'timeline' (recently observed changes)."
      },
      "tree.stateColoredTitles": {
        id: "tree.stateColoredTitles",
        kind: "global",
        type: "boolean",
        default: true,
        description: "Whether each tree row's title takes its state icon's color."
      },
      "tree.wordWrap": {
        id: "tree.wordWrap",
        kind: "global",
        type: "boolean",
        default: false,
        description: "Wrap long item titles onto multiple lines instead of clipping them."
      },
      "item.recentCommands": {
        id: "item.recentCommands",
        kind: "global",
        type: "string[]",
        default: [],
        description: "Item card: recently used actions, newest first (used to recommend actions)."
      },
      "menus.pinned": {
        id: "menus.pinned",
        kind: "global",
        type: "string[]",
        default: [],
        description: "Submenus kept open inside their menu."
      },
      "quickAdd.action": {
        id: "quickAdd.action",
        kind: "global",
        type: "string",
        default: "add",
        description: "What the quick add button does, remembered from its menu: 'add', 'child', 'peer', 'new-session', or 'skill:<name>'."
      },
      "quickAdd.collapsed": {
        id: "quickAdd.collapsed",
        kind: "global",
        type: "boolean",
        default: false,
        description: `Show quick add as a "+" while it isn't in use.`
      },
      "skills.runIn": {
        id: "skills.runIn",
        kind: "global",
        type: "string",
        default: "nested",
        description: "Where skills run when you click them: 'nested' (a new chat nested under this one) or 'chat' (the current chat)."
      },
      "ui.ignoreReducedMotion": {
        id: "ui.ignoreReducedMotion",
        kind: "global",
        type: "boolean",
        default: false,
        description: "Keep noggin animations running even when the OS or RDP reports prefers-reduced-motion."
      },
      "ui.animations": {
        id: "ui.animations",
        kind: "global",
        type: "string",
        default: "neuron",
        description: "How noggin shows what just changed: 'off', 'simple', 'neuron', 'cell', or 'droplet'. The last three use 'simple' where WebGL 2 isn't available."
      },
      "theme": {
        id: "theme",
        kind: "global",
        type: "string",
        default: "system",
        description: "Color theme for hosts that offer a Theme menu: 'system' (follow the OS), 'light', or 'dark'."
      },
      "panes.autoCollapseOnOpen": {
        id: "panes.autoCollapseOnOpen",
        kind: "global",
        type: "boolean",
        default: true,
        description: "Collapse other expanded noggin panes when opening a noggin."
      },
      "noggin.openInNewChats": {
        id: "noggin.openInNewChats",
        kind: "global",
        type: "boolean",
        default: true,
        description: "The first time a new chat adds or changes an item, open the noggin next to it, showing only that chat's items."
      },
      "recents": {
        id: "recents",
        kind: "global",
        type: "string[]",
        default: [],
        description: "Recently opened noggin URIs, most recent first, shared across hosts on this machine."
      },
      "agentTodos.enabled": {
        id: "agentTodos.enabled",
        kind: "global",
        type: "boolean",
        default: true,
        description: "Whether the Agent todos panel is shown."
      },
      "agentTodos.open": {
        id: "agentTodos.open",
        kind: "global",
        type: "boolean",
        default: true,
        description: "Whether the Agent todos panel is expanded."
      },
      "agentTodos.hiddenStatuses": {
        id: "agentTodos.hiddenStatuses",
        kind: "global",
        type: "string[]",
        default: [],
        description: "Statuses the Agent todos panel filters out: any of 'ready', 'in_progress', 'done', 'paused', 'waiting', 'unknown'."
      },
      "demos.enabled": {
        id: "demos.enabled",
        kind: "global",
        type: "boolean",
        default: false,
        description: "Show a bar at the bottom for playing short demos of how noggin works."
      },
      "agent.instructions": {
        id: "agent.instructions",
        kind: "global",
        type: "string",
        default: "",
        description: "Your instructions (markdown) for how agents keep all your noggins up to date. Each noggin can add its own on top."
      },
      "agent.skills": {
        id: "agent.skills",
        kind: "global",
        type: "skill[]",
        default: [],
        description: "Your custom noggin skills available across all your noggins on this machine."
      },
      "agent.sessionStartContext": {
        id: "agent.sessionStartContext",
        kind: "global",
        type: "boolean",
        default: true,
        description: "At the start of a chat, give the agent the noggin protocol, your and the noggin's instructions, and which noggin file is in use."
      },
      "agent.promptContext": {
        id: "agent.promptContext",
        kind: "global",
        type: "boolean",
        default: true,
        description: "With each prompt, list the open items this chat changed last. From the second message on, if the chat hasn't worked on any item, remind the agent to start or add one. Also give the agent the full context again when it hasn't had it yet, after a compaction, or when the instructions change."
      },
      "agent.midTurnNudge": {
        id: "agent.midTurnNudge",
        kind: "global",
        type: "boolean",
        default: true,
        description: "Mid-turn, remind the agent to update the noggin when its todo list changes or once per turn after file edits while the noggin has not changed."
      },
      "agent.progressReminder": {
        id: "agent.progressReminder",
        kind: "global",
        type: "boolean",
        default: true,
        description: "While the noggin shows an agent as working, remind the agent to post a one-line status when it hasn't said what it's doing soon after starting, or hasn't posted for about two minutes."
      },
      "agent.stopCheck": {
        id: "agent.stopCheck",
        kind: "global",
        type: "boolean",
        default: false,
        description: "When a turn that edited files ends without changing the noggin, send the agent back once to reconcile it. Costs an extra model turn. In apps that collapse finished replies, the follow-up turn can fold the agent's real answer behind the collapsed steps."
      },
      "agent.nextPromptReminder": {
        id: "agent.nextPromptReminder",
        kind: "global",
        type: "boolean",
        default: false,
        description: "When the previous turn did work without changing the noggin, remind the agent to reconcile it before the new request."
      },
      "agent.changeSummary": {
        id: "agent.changeSummary",
        kind: "global",
        type: "boolean",
        default: true,
        description: "Keep the protocol rule that a reply which changed the noggin ends with a one-line summary of the changes."
      },
      "agent.subagentContext": {
        id: "agent.subagentContext",
        kind: "global",
        type: "boolean",
        default: false,
        description: "Give helper agents the same noggin context as the main agent."
      },
      "agent.replaceAskUser": {
        id: "agent.replaceAskUser",
        kind: "global",
        type: "boolean",
        default: true,
        description: "When an agent asks you a question, show it as a card in the noggin instead of a form in the chat. The agent waits for your answer either way. You still get the form when there's no noggin to show it in. Turning this on applies to new chats."
      },
      "identity.current": {
        id: "identity.current",
        kind: "noggin",
        type: "string",
        default: "",
        description: "Which of your IDs you work under in this noggin. Chosen for you the first time it's needed."
      },
      "identity.mine": {
        id: "identity.mine",
        kind: "global",
        type: "person[]",
        default: [],
        description: "IDs known to be yours: found on this computer, or typed in. Changes made under any of them are shown as yours."
      },
      "identity.unnamedIsOther": {
        id: "identity.unnamedIsOther",
        kind: "noggin",
        type: "boolean",
        default: false,
        description: "The changes saved in this noggin as 'user', before noggin could tell people apart, are someone else's."
      }
    };
    SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
    SKILL_LINE_BREAK_RE = /[\r\n]/;
    APPLIES_TO_STATUSES2 = ["draft", "pending", "in_progress", "done"];
    APPLIES_TO_FLAGS2 = ["waiting", "paused", "archived"];
  }
});

// settings/src/errors.ts
var NogginSettingsError;
var init_errors = __esm({
  "settings/src/errors.ts"() {
    "use strict";
    NogginSettingsError = class extends Error {
      code;
      constructor(code, message, options) {
        super(message, options);
        this.name = "NogginSettingsError";
        this.code = code;
      }
    };
  }
});

// settings/src/document.ts
function emptySettingsDocument() {
  return { format: SETTINGS_FORMAT, version: SETTINGS_FORMAT_VERSION, global: {}, noggins: {} };
}
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function parseSettingsDocument(text, source) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new NogginSettingsError("corrupt-settings", `${source} isn't valid JSON: ${err.message}`);
  }
  if (!isPlainObject(raw) || raw.format !== SETTINGS_FORMAT) {
    throw new NogginSettingsError("corrupt-settings", `${source} isn't a noggin settings file (no "format": "${SETTINGS_FORMAT}")`);
  }
  if (raw.version !== SETTINGS_FORMAT_VERSION) {
    throw new NogginSettingsError("corrupt-settings", `${source} has settings version ${JSON.stringify(raw.version)}; this noggin understands version ${SETTINGS_FORMAT_VERSION}`);
  }
  const global = raw.global ?? {};
  const noggins = raw.noggins ?? {};
  if (!isPlainObject(global) || !isPlainObject(noggins) || !Object.values(noggins).every(isPlainObject)) {
    throw new NogginSettingsError("corrupt-settings", `${source} has a malformed "global" or "noggins" section`);
  }
  return {
    ...raw,
    format: SETTINGS_FORMAT,
    version: SETTINGS_FORMAT_VERSION,
    global,
    noggins
  };
}
function serializeSettingsDocument(doc) {
  return JSON.stringify(doc, null, 2) + "\n";
}
function readSetting(doc, def, key) {
  const scope = key === null ? doc.global : doc.noggins[key];
  const stored = scope?.[def.id];
  return matchesSettingType(def.type, stored) ? stored : def.default;
}
function withSetting(doc, id, value, key) {
  if (key === null) return { ...doc, global: { ...doc.global, [id]: value } };
  return { ...doc, noggins: { ...doc.noggins, [key]: { ...doc.noggins[key], [id]: value } } };
}
function diffSettingsDocuments(before, after) {
  const changes = [];
  const nogginKeys = /* @__PURE__ */ new Set([...Object.keys(before.noggins), ...Object.keys(after.noggins)]);
  for (const def of Object.values(SETTINGS)) {
    const id = def.id;
    if (def.kind === "global") {
      const value = readSetting(after, def, null);
      if (!sameSettingValue(value, readSetting(before, def, null))) changes.push({ id, value });
      continue;
    }
    for (const noggin of nogginKeys) {
      const value = readSetting(after, def, noggin);
      if (!sameSettingValue(value, readSetting(before, def, noggin))) changes.push({ id, value, noggin });
    }
  }
  return changes;
}
var SETTINGS_FORMAT, SETTINGS_FORMAT_VERSION;
var init_document = __esm({
  "settings/src/document.ts"() {
    "use strict";
    init_definitions();
    init_errors();
    SETTINGS_FORMAT = "noggin-settings";
    SETTINGS_FORMAT_VERSION = 1;
  }
});

// settings/src/normalize.ts
function nogginSettingsKey(location) {
  if (typeof location !== "string" || !location.trim()) {
    throw new NogginSettingsError("invalid-noggin", "a noggin location is required");
  }
  if (WINDOWS_DRIVE_PATH.test(location) || UNC_PATH.test(location)) {
    return fileUrl(location.replace(/\\/g, "/"));
  }
  if (location.startsWith("/")) return fileUrl(location);
  if (/^file:/i.test(location)) {
    let url2;
    try {
      url2 = new URL(location);
    } catch {
      throw new NogginSettingsError("invalid-noggin", `not a valid file URL: ${location}`);
    }
    return lowercaseDrive(url2.href);
  }
  if (SCHEME.test(location)) return location;
  throw new NogginSettingsError("invalid-noggin", `noggin location must be absolute: ${location}`);
}
function fileUrl(slashedPath) {
  const prefix = slashedPath.startsWith("//") ? "file:" : slashedPath.startsWith("/") ? "file://" : "file:///";
  return lowercaseDrive(new URL(prefix + slashedPath).href);
}
function lowercaseDrive(href) {
  return href.replace(/^file:\/\/\/([A-Za-z]):/, (_m, drive) => `file:///${drive.toLowerCase()}:`);
}
var WINDOWS_DRIVE_PATH, UNC_PATH, SCHEME;
var init_normalize = __esm({
  "settings/src/normalize.ts"() {
    "use strict";
    init_errors();
    WINDOWS_DRIVE_PATH = /^[A-Za-z]:[\\/]/;
    UNC_PATH = /^[\\/]{2}[^\\/]/;
    SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
  }
});

// settings/src/store.ts
function checkSettingAccess(id, noggin, normalize = nogginSettingsKey) {
  if (!isSettingId(id)) throw new NogginSettingsError("unknown-setting", `unknown setting '${id}'`);
  const def = SETTINGS[id];
  const hasNoggin = noggin !== void 0 && noggin !== null;
  if (def.kind === "global" && hasNoggin) {
    throw new NogginSettingsError("noggin-not-allowed", `'${id}' is a global setting; it can't be set per noggin`);
  }
  if (def.kind === "noggin" && !hasNoggin) {
    throw new NogginSettingsError("noggin-required", `'${id}' is a per-noggin setting; name the noggin`);
  }
  return { def, key: hasNoggin ? normalize(noggin) : null };
}
function checkSettingValue(def, value) {
  if (!matchesSettingType(def.type, value)) {
    throw new NogginSettingsError("invalid-value", `'${def.id}' must be a ${def.type}; got ${JSON.stringify(value)}`);
  }
}
function createDocumentSettingsStore(backend) {
  const listeners = /* @__PURE__ */ new Set();
  const report = (error) => {
    const err = error instanceof NogginSettingsError ? error : new NogginSettingsError("settings-io", String(error?.message ?? error), { cause: error });
    backend.onError?.(err);
  };
  let doc = emptySettingsDocument();
  try {
    doc = backend.load() ?? doc;
  } catch (err) {
    report(err);
  }
  function replace(next) {
    const changes = diffSettingsDocuments(doc, next);
    doc = next;
    for (const change of changes) {
      for (const listener of [...listeners]) {
        try {
          listener(change);
        } catch {
        }
      }
    }
  }
  return {
    get(id, noggin) {
      const { def, key } = checkSettingAccess(id, noggin, backend.normalize);
      return readSetting(doc, def, key);
    },
    async set(id, value, noggin, opts) {
      const { def, key } = checkSettingAccess(id, noggin, backend.normalize);
      checkSettingValue(def, value);
      const saved = backend.update((stored) => withSetting(stored, id, value, key), opts);
      replace(saved instanceof Promise ? await saved : saved);
    },
    onDidChange(listener) {
      listeners.add(listener);
      return { dispose: () => {
        listeners.delete(listener);
      } };
    },
    refresh() {
      try {
        const next = backend.load();
        if (next !== void 0) replace(next ?? emptySettingsDocument());
      } catch (err) {
        report(err);
      }
    }
  };
}
var init_store = __esm({
  "settings/src/store.ts"() {
    "use strict";
    init_definitions();
    init_document();
    init_errors();
    init_normalize();
  }
});

// settings/src/file-store.ts
var file_store_exports = {};
__export(file_store_exports, {
  defaultSettingsPath: () => defaultSettingsPath,
  openFileSettingsStore: () => openFileSettingsStore
});
import fs3 from "node:fs";
import os2 from "node:os";
import path3 from "node:path";
function defaultSettingsPath(env = process.env) {
  const home = env.NOGGIN_HOME?.trim() || path3.join(os2.homedir(), ".noggin");
  return path3.resolve(home, "settings.json");
}
function openFileSettingsStore(opts = {}) {
  const file = path3.resolve(opts.path ?? defaultSettingsPath());
  let tail = Promise.resolve();
  let stamp = null;
  let hadContents = false;
  let reader = null;
  let firstLoad = true;
  const load2 = () => {
    const isFirst = firstLoad;
    firstLoad = false;
    reader ??= createReader(file, { hadContents, missingIsNew: true });
    const seen = stampOrProblem2(file);
    try {
      const found = reader.attempt();
      if (!found) return isFirst ? readAsItIs(file) : void 0;
      reader = null;
      stamp = found.stamp;
      hadContents = found.bytes !== null;
      return parse(found.bytes, file);
    } catch (error) {
      reader = null;
      stamp = seen;
      throw settingsProblem(error, file);
    }
  };
  const store = createDocumentSettingsStore({
    load: load2,
    update(change, { signal } = {}) {
      const deadline = performance.now() + SAVE_TIMEOUT_MS;
      const saving = tail.then(async () => {
        try {
          const saved = await saveFile(file, (bytes) => {
            const value = change(parse(bytes, file) ?? emptySettingsDocument());
            return { next: serializeSettingsDocument(value), value };
          }, { deadline, hadContents, missingIsNew: true, signal });
          reader = null;
          stamp = saved.stamp;
          hadContents = true;
          return saved.value;
        } catch (error) {
          if (signal?.aborted && error === signal.reason) throw error;
          throw settingsProblem(error, file, "NOT saved. ");
        }
      });
      tail = saving.catch(() => {
      });
      return saving;
    },
    normalize: (location) => nogginSettingsKey(isUrlOrAbsolute(location) ? location : path3.resolve(location)),
    onError: opts.onError
  });
  const timer = opts.watch === false ? null : setInterval(() => {
    if (reader || stampOrProblem2(file) !== stamp) store.refresh();
  }, opts.pollIntervalMs ?? 500);
  timer?.unref();
  return {
    path: file,
    get: store.get,
    set: store.set,
    onDidChange: store.onDidChange,
    dispose() {
      if (timer) clearInterval(timer);
    }
  };
}
function isUrlOrAbsolute(location) {
  return path3.isAbsolute(location) || /^[A-Za-z][A-Za-z0-9+.-]+:/.test(location);
}
function parse(bytes, file) {
  return bytes && parseSettingsDocument(new TextDecoder().decode(bytes), file);
}
function readAsItIs(file) {
  try {
    return parse(fs3.readFileSync(file), file) ?? void 0;
  } catch {
    return void 0;
  }
}
function stampOrProblem2(file) {
  try {
    return fileStamp(file);
  } catch (error) {
    return String(error.code);
  }
}
function settingsProblem(error, file, prefix = "") {
  if (error instanceof NogginSettingsError) {
    return prefix ? new NogginSettingsError(error.code, prefix + error.message, { cause: error }) : error;
  }
  const { message, reason } = error;
  const advice = reason === "empty" ? " Delete it to go back to the default settings." : "";
  return new NogginSettingsError("settings-io", `${prefix}${message}${advice} (${file})`, { cause: error });
}
var init_file_store = __esm({
  "settings/src/file-store.ts"() {
    "use strict";
    init_safe_file();
    init_document();
    init_errors();
    init_normalize();
    init_store();
  }
});

// identity/accounts.mjs
import fs4 from "node:fs/promises";
import os3 from "node:os";
import path4 from "node:path";
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return void 0;
  }
}
async function hasGit(run, options, platform) {
  if (platform !== "darwin") return true;
  return await run("xcode-select", ["-p"], options) !== void 0;
}
async function findGit({ folder, run, signal, platform = process.platform }) {
  if (!await hasGit(run, { signal }, platform)) return [];
  const get = (...args) => run("git", ["-C", folder, "config", ...args], { signal });
  const [emails, name] = await Promise.all([get("--get-all", "user.email"), get("user.name")]);
  const label = name?.trim();
  const unique = /* @__PURE__ */ new Map();
  for (const email of lines(emails).reverse()) {
    if (/^[^\s@]+@[^\s@]+$/.test(email)) unique.set(email.toLowerCase(), email);
  }
  return [...unique].map(([key, email]) => ({ id: `person:email/${key}`, label: email, ...label && { name: label } }));
}
function githubPerson(user) {
  if (!Number.isInteger(user?.id) || typeof user.login !== "string") return void 0;
  return { id: `person:github/${user.id}`, label: user.login, name: user.name?.trim() || user.login };
}
async function askAsAccount(login, { run, signal }) {
  const folder = await fs4.mkdtemp(path4.join(os3.tmpdir(), "noggin-gh-"));
  try {
    await fs4.writeFile(path4.join(folder, "config.yml"), 'version: "1"\n');
    await fs4.writeFile(path4.join(folder, "hosts.yml"), [
      `${HOST}:`,
      "    git_protocol: https",
      "    users:",
      `        ${login}:`,
      `    user: ${login}`,
      ""
    ].join("\n"));
    const user = parseJson(await run("gh", ["api", "--hostname", HOST, "user"], {
      signal,
      // Either of these would make it answer for a different account.
      env: { GH_CONFIG_DIR: folder, GH_TOKEN: void 0, GITHUB_TOKEN: void 0 }
    }));
    return user?.login?.toLowerCase() === login.toLowerCase() ? githubPerson(user) : void 0;
  } finally {
    await fs4.rm(folder, { recursive: true, force: true }).catch(() => {
    });
  }
}
async function findGitHub({ run, signal }) {
  const status = parseJson(await run("gh", ["auth", "status", "--json", "hosts"], { signal }));
  if (!status) {
    const person = githubPerson(parseJson(await run("gh", ["api", "--hostname", HOST, "user"], { signal })));
    return person ? [person] : [];
  }
  const logins = [...new Set((status.hosts?.[HOST] ?? []).map((account) => account.login))].filter((login) => typeof login === "string" && /^[\w-]+$/.test(login));
  const people = await Promise.all(logins.map(async (login) => githubPerson(parseJson(await run("gh", ["api", "--hostname", HOST, `users/${login}`], { signal }))) ?? askAsAccount(login, { run, signal })));
  return people.filter(Boolean);
}
async function findEntra({ run, signal }) {
  const account = parseJson(await run("az", ["account", "show", "--output", "json"], { signal }));
  if (!account?.tenantId || account.user?.type !== "user") return [];
  const user = parseJson(await run("az", ["ad", "signed-in-user", "show", "--output", "json"], { signal }));
  if (!user?.id) return [];
  const label = user.userPrincipalName ?? account.user.name;
  return [{
    id: `person:entra/${account.tenantId}/${user.id}`.toLowerCase(),
    label,
    name: user.displayName?.trim() || label
  }];
}
function thisComputer() {
  let name;
  try {
    name = os3.userInfo().username;
  } catch {
    name = process.env.USERNAME ?? process.env.USER;
  }
  name ||= "person";
  const label = `${name}@${os3.hostname()}`;
  return { id: `person:local/${label.toLowerCase().replace(/\s+/g, "-")}`, label, name };
}
var HOST, lines;
var init_accounts = __esm({
  "identity/accounts.mjs"() {
    HOST = "github.com";
    lines = (text) => (text ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  }
});

// identity/run-command.mjs
import { spawn } from "node:child_process";
import os4 from "node:os";
import path5 from "node:path";
function withUsualFolders(env) {
  if (process.platform === "win32") return env;
  const folders = (env.PATH ?? "").split(path5.delimiter);
  const missing = ["/opt/homebrew/bin", "/usr/local/bin"].filter((folder) => !folders.includes(folder));
  return { ...env, PATH: [...folders, ...missing].filter(Boolean).join(path5.delimiter) };
}
function stop(child, viaShell) {
  if (viaShell && process.platform === "win32" && child.pid) {
    spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" }).on("error", () => {
    });
  } else {
    child.kill();
  }
}
function runCommand(command, args, { env, signal } = {}) {
  signal?.throwIfAborted();
  const viaShell = process.platform === "win32" && command === "az";
  return new Promise((resolve, reject) => {
    const options = {
      cwd: os4.homedir(),
      env: withUsualFolders({ ...process.env, ...env }),
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
      shell: viaShell
    };
    let child;
    try {
      child = viaShell ? spawn([command, ...args].join(" "), options) : spawn(command, args, options);
    } catch {
      resolve(void 0);
      return;
    }
    const chunks = [];
    const timer = setTimeout(() => {
      stop(child, viaShell);
      finish2(void 0);
    }, LIMIT_MS);
    const onAbort = () => {
      stop(child, viaShell);
      finish2(void 0, signal.reason);
    };
    let isFinished = false;
    function finish2(output, error) {
      if (isFinished) return;
      isFinished = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (error) reject(error);
      else resolve(output);
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.on("error", () => finish2(void 0));
    child.on("close", (code) => finish2(code === 0 ? Buffer.concat(chunks).toString("utf8") : void 0));
  });
}
var LIMIT_MS;
var init_run_command = __esm({
  "identity/run-command.mjs"() {
    LIMIT_MS = 2e4;
  }
});

// identity/index.mjs
var identity_exports = {};
__export(identity_exports, {
  ACCOUNT_SOURCES: () => ACCOUNT_SOURCES,
  createIdentity: () => createIdentity
});
import fs5 from "node:fs";
import os5 from "node:os";
import path6 from "node:path";
import { fileURLToPath } from "node:url";
function folderOf(location) {
  let file;
  try {
    if (/^file:/i.test(location)) file = fileURLToPath(location);
    else if (path6.isAbsolute(location)) file = location;
  } catch {
  }
  if (!file) return os5.homedir();
  let folder = path6.dirname(file);
  while (!fs5.existsSync(folder)) {
    const parent = path6.dirname(folder);
    if (parent === folder) return os5.homedir();
    folder = parent;
  }
  return folder;
}
function createIdentity({ choices, run = runCommand, onError = () => {
} }) {
  const picking = /* @__PURE__ */ new Map();
  let saving = Promise.resolve();
  const tried = /* @__PURE__ */ new Set();
  const mine = () => choices.get("identity.mine") ?? [];
  const recall = (id) => mine().find((person) => person.id === id) ?? { id };
  async function save(...args) {
    try {
      await choices.set(...args);
    } catch (error) {
      onError(error);
    }
  }
  function remember(people) {
    return saving = saving.then(async () => {
      const known = mine();
      const next = [...known];
      for (const person of people) {
        const at = next.findIndex((other) => other.id === person.id);
        if (at < 0) next.push(person);
        else next[at] = { ...next[at], ...person };
      }
      if (JSON.stringify(next) !== JSON.stringify(known)) await save("identity.mine", next);
    });
  }
  async function find(location, source, { signal } = {}) {
    const lookup = LOOKUPS[source];
    if (!lookup) throw new TypeError(`unknown account source: ${source}`);
    const people = await lookup({ folder: folderOf(location), run, signal });
    await remember(people);
    return people;
  }
  async function pick(location) {
    const [person = thisComputer()] = await find(location, "git");
    await remember([person]);
    await save("identity.current", person.id, location);
    return person;
  }
  return {
    find,
    async current(location) {
      const chosen = choices.get("identity.current", location);
      if (chosen) return recall(chosen);
      let picked = picking.get(location);
      if (!picked) {
        picked = pick(location).finally(() => picking.delete(location));
        picking.set(location, picked);
      }
      return picked;
    },
    async recognize(location, ids) {
      const known = new Set(mine().map((person) => kindOf(person.id)));
      const sources = new Set(ids.map(kindOf).filter((kind) => kind && !known.has(kind)).map((kind) => SOURCE_OF_KIND[kind]));
      await Promise.all([...sources].filter((source) => source && !tried.has(source)).map(async (source) => {
        tried.add(source);
        try {
          await find(location, source);
        } catch (error) {
          onError(error);
        }
      }));
    }
  };
}
var LOOKUPS, ACCOUNT_SOURCES, SOURCE_OF_KIND, kindOf;
var init_identity = __esm({
  "identity/index.mjs"() {
    init_accounts();
    init_run_command();
    LOOKUPS = { git: findGit, github: findGitHub, entra: findEntra };
    ACCOUNT_SOURCES = Object.freeze(Object.keys(LOOKUPS));
    SOURCE_OF_KIND = { email: "git", github: "github", entra: "entra" };
    kindOf = (id) => /^person:([a-z]+)\/./.exec(id)?.[1];
  }
});

// cli/noggin.mjs
init_noggin_api();
init_skills();

// cli/error-messages.mjs
function cliErrorMessage(ctx) {
  const { code, data = {}, message } = ctx;
  const verb = data && data.verb || ctx.verb || "";
  const v = verb ? `${verb}: ` : "";
  switch (code) {
    case "no-location":
      return `${v}location required`;
    case "no-provider":
      if (data.scheme) {
        return `${v}no provider registered for scheme '${data.scheme}://'`;
      }
      return `${v}no default provider registered; cannot open '${data.location ?? ""}'`;
    case "path-not-found":
      return `${v}${data.detail || message}`;
    case "item-not-found":
    case "invalid-key":
      return `${v}${message}`;
    case "key-required":
    case "path-required":
      return `${v}path required (an outline number like 1.2, or an item key)`;
    case "cycle":
      if (data.prerequisite) {
        if (data.path && data.prerequisitePath) {
          return `${v}cannot add ${data.prerequisitePath} as a prerequisite of ${data.path}: ${data.path === data.prerequisitePath ? "an item cannot be its own prerequisite" : `${data.prerequisitePath} already waits on ${data.path}`}`;
        }
        return `${v}prerequisites cannot form a loop`;
      }
      if (data.placementKind === "into") {
        if (data.title) {
          return `${v}cannot move ${data.path} into itself or its subtree (would create a cycle)`;
        }
      }
      return `${v}${message}`;
    case "placement-missing":
      return `${v}choose exactly one of --before, --after, or --into`;
    case "placement-invalid":
      return `${v}unknown placement kind '${data.kind}'`;
    case "title-required":
      return `${v}title required`;
    case "invalid-title":
      return `${v}title must be one line`;
    case "text-required":
      return `${v}text required`;
    case "nothing-to-edit":
      return `${v}nothing to edit; pass at least one of --done, --open, --draft, --status, --pause, --resume, --archive, --unarchive, --title, --description, --add-prerequisite, --remove-prerequisite, --add-attachment, --remove-attachment`;
    case "option-misused":
      if (/force/.test(message)) {
        return `${v}--force only applies when closing (--done) or archiving (--archive)`;
      }
      if (/close-all/.test(message)) {
        return `${v}--close-all only applies when closing (with --done)`;
      }
      if (/subtree/.test(message)) {
        return `${v}--subtree only applies when archiving or unarchiving (--archive / --unarchive)`;
      }
      if (data.option === "paused") {
        return data.path ? `${v}${data.path} is done and can't be paused; reopen it first (--open)` : `${v}--pause can't be combined with closing`;
      }
      return `${v}${message}`;
    case "has-descendants":
      return `${v}${data.path} has ${data.descendantCount} descendant(s); pass --recursive to delete the whole subtree`;
    case "open-descendants":
      if (!data.path) {
        return `${v}${JSON.stringify(data.title ?? "")} cannot be created as done while it has ${data.openCount} open descendant(s)`;
      }
      return `${v}${data.path} has ${data.openCount} open descendant(s); pass --close-all to close them too, or --force to close ${data.title} anyway`;
    case "unarchived-descendants":
      return `${v}${data.path} has ${data.unarchivedCount} unarchived descendant(s); pass --subtree to archive them too, or --force to archive ${data.title} anyway`;
    case "open-prerequisites": {
      const list = (data.prerequisites ?? []).map((p) => p.path ? `${p.path} ${p.title}` : p.title).join(", ");
      if (!data.path) {
        return `${v}${JSON.stringify(data.title ?? "")} cannot be created as done while waiting on ${data.openCount} open prerequisite(s): ${list}`;
      }
      return `${v}${data.path} is waiting on ${data.openCount} open prerequisite(s): ${list}; pass --force to close it anyway`;
    }
    case "invalid-note":
    case "invalid-op":
    case "invalid-document":
    case "unsupported-schema":
      return `${v}${message}`;
    case "source-required":
    case "dest-required":
      return `${v}${message}`;
    case "by-required":
      return `${v}${message}; pass --by <who> or set NOGGIN_BY`;
    case "io":
      return `${v}${message}`;
    case "lock-timeout":
      return `${v}${message}`;
    default:
      return `${v}${message}`;
  }
}

// cli/noggin.mjs
var VALUE_FLAGS = /* @__PURE__ */ new Set([
  "noggin",
  "title",
  "before",
  "after",
  "into",
  "add-prerequisite",
  "remove-prerequisite",
  "add-attachment",
  "remove-attachment",
  "status",
  "state",
  "hide-state",
  "by",
  "replace",
  "append",
  "note",
  "from-json",
  "from-file",
  "description",
  "scope",
  "applies-to",
  "body",
  "rename-from"
]);
var LIST_FLAGS = /* @__PURE__ */ new Set([
  "add-prerequisite",
  "remove-prerequisite",
  "add-attachment",
  "remove-attachment",
  "state",
  "hide-state",
  "note"
]);
var BOOL_FLAGS = /* @__PURE__ */ new Set([
  "json",
  "with-json",
  "help",
  "no-children",
  "with-descriptions",
  "with-notes",
  "with-history",
  "done",
  "open",
  "draft",
  "pause",
  "resume",
  "archive",
  "unarchive",
  "subtree",
  "clear",
  "recursive",
  "with-siblings",
  "with-descendants",
  "with-all",
  "force",
  "close-all"
]);
var ExitSignal = class extends Error {
  constructor(code) {
    super(`exit:${code}`);
    this.code = code;
    this.name = "ExitSignal";
  }
};
function fail(ctx, msg, code = 2, errCode = "noggin-error", data) {
  if (ctx.json) {
    const envelope = formatError({
      verb: ctx.verb,
      error: new NogginError(msg, { code: errCode, exitCode: code, data })
    });
    ctx.io.stderr(JSON.stringify(envelope, null, 2) + "\n");
  } else {
    ctx.io.stderr(`noggin: ${msg}
`);
  }
  throw new ExitSignal(code);
}
function failWithNogginError(ctx, err) {
  const msg = cliErrorMessage({
    verb: ctx.verb,
    code: err.code,
    message: err.message,
    data: err.data
  });
  if (ctx.json) {
    const cliErr = new NogginError(msg, { code: err.code, exitCode: err.exitCode, data: err.data });
    ctx.io.stderr(JSON.stringify(formatError({ verb: ctx.verb, error: cliErr }), null, 2) + "\n");
  } else {
    ctx.io.stderr(`noggin: ${msg}
`);
  }
  throw new ExitSignal(err.exitCode);
}
function parseFlagToken(token) {
  const eq = token.indexOf("=");
  if (eq < 0) return { key: token.slice(2), value: void 0, hasInlineValue: false };
  return { key: token.slice(2, eq), value: token.slice(eq + 1), hasInlineValue: true };
}
function parseArgs(ctx, argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      flags.help = true;
      continue;
    }
    if (a.startsWith("--")) {
      const { key, value, hasInlineValue } = parseFlagToken(a);
      if (BOOL_FLAGS.has(key)) {
        flags[key] = true;
        continue;
      }
      if (VALUE_FLAGS.has(key)) {
        const val = hasInlineValue ? value : argv[i + 1];
        if (val === void 0 || val.startsWith("--")) {
          fail(ctx, `flag --${key} requires a value`);
        }
        flags[key] = LIST_FLAGS.has(key) ? [...flags[key] ?? [], val] : val;
        if (!hasInlineValue) i++;
        continue;
      }
      fail(ctx, `unknown flag: --${key}`);
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}
function splitCommand(ctx, argv) {
  const leading = [];
  let i = 0;
  while (i < argv.length && (argv[i].startsWith("--") || argv[i] === "-h")) {
    const a = argv[i];
    leading.push(a);
    const parsedFlag = a.startsWith("--") ? parseFlagToken(a) : null;
    const key = a === "--help" || a === "-h" ? "help" : parsedFlag ? parsedFlag.key : null;
    if (key && VALUE_FLAGS.has(key)) {
      if (parsedFlag?.hasInlineValue) {
        i++;
      } else if (argv[i + 1] === void 0 || argv[i + 1].startsWith("--")) {
        fail(ctx, `flag --${key} requires a value`);
      } else {
        leading.push(argv[i + 1]);
        i += 2;
      }
    } else {
      i++;
    }
  }
  return {
    verb: argv[i],
    args: [...leading, ...argv.slice(i + 1)]
  };
}
function printJson(ctx, envelope) {
  ctx.io.stdout(JSON.stringify(envelope, null, 2) + "\n");
}
function emitOutput(ctx, flags, human, data) {
  if (flags.json) {
    printJson(ctx, formatSuccess({ verb: ctx.verb, data }));
    return;
  }
  human();
  if (flags["with-json"]) {
    ctx.io.stdout("\n");
    printJson(ctx, formatSuccess({ verb: ctx.verb, data }));
  }
}
function emitChanged(ctx, view, flags) {
  emitOutput(ctx, flags, () => ctx.io.stdout(formatTarget(view)), view ?? null);
}
function resolveToKey(noggin, raw) {
  return noggin.resolvePath(raw).key;
}
function parsePlacement(ctx, noggin, flags, commandName) {
  const present = ["before", "after", "into"].filter((k) => flags[k] !== void 0);
  if (present.length === 0) return void 0;
  if (present.length > 1) fail(ctx, `${commandName}: --before, --after, and --into are mutually exclusive`);
  const kind = present[0];
  return { kind, anchor: resolveToKey(noggin, flags[kind]) };
}
function closeFlags(flags) {
  return {
    force: flags.force === true,
    closeAll: flags["close-all"] === true
  };
}
async function resolveBy(ctx, flags, noggin) {
  if (flags.by) return { by: flags.by };
  if (typeof process !== "undefined" && process.env && process.env.NOGGIN_BY) return { by: process.env.NOGGIN_BY };
  const person = await ctx.getPerson?.(noggin.location);
  return person ? { by: person.id, ...person.name ? { byName: person.name } : {} } : {};
}
async function readFromFileOrStdin(ctx, filePath) {
  if (filePath === "-") {
    if (ctx.io && typeof ctx.io.stdin === "function") return await ctx.io.stdin();
    if (typeof process === "undefined" || !process.stdin) {
      fail(ctx, "add: stdin is not available in this host");
    }
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    return Buffer.concat(chunks.map((c) => typeof c === "string" ? Buffer.from(c) : c)).toString("utf8");
  }
  const { readFileSync } = await import("node:fs");
  try {
    return readFileSync(filePath, "utf8");
  } catch (e) {
    fail(ctx, `add: cannot read '${filePath}': ${e && e.message ? e.message : e}`, 1, "io");
  }
}
var CLI_ADD_NODE_KEYS = /* @__PURE__ */ new Set(["title", "description", "ref", "status", "paused", "notes", "attachments", "prerequisites", "children"]);
function normalizeCliAddNode(ctx, noggin, raw, label = "item") {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    fail(ctx, `add: ${label} must be a JSON object`, 2, "option-misused");
  }
  const unknown = Object.keys(raw).filter((k) => !CLI_ADD_NODE_KEYS.has(k));
  if (unknown.length > 0) {
    fail(ctx, `add: unknown field '${unknown[0]}' on ${label}`, 2, "option-misused");
  }
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!title) fail(ctx, `add: ${label}: title required`, 2, "title-required");
  const out = { title };
  if (raw.description !== void 0) out.description = raw.description;
  if (raw.ref !== void 0) out.ref = raw.ref;
  if (raw.status !== void 0) {
    const mapped = typeof raw.status === "string" ? STATUS_ARGS[raw.status] : void 0;
    if (!mapped) fail(ctx, `add: ${label}: status must be draft, pending, in-progress, or done`, 2, "option-misused");
    out.status = mapped;
  }
  if (raw.paused !== void 0) out.paused = raw.paused;
  if (raw.notes !== void 0) out.notes = raw.notes;
  if (raw.attachments !== void 0) out.attachments = raw.attachments;
  if (raw.prerequisites !== void 0) {
    if (!Array.isArray(raw.prerequisites) || !raw.prerequisites.every((p) => typeof p === "string" && p)) {
      fail(ctx, `add: ${label}: prerequisites must be a list of paths, keys, or %refs`, 2, "option-misused");
    }
    out.prerequisites = raw.prerequisites.map((p) => p.startsWith("%") ? p : resolveToKey(noggin, p));
  }
  if (raw.children !== void 0) {
    if (!Array.isArray(raw.children)) fail(ctx, `add: ${label}: children must be an array`, 2, "option-misused");
    out.children = raw.children.map((c, i) => normalizeCliAddNode(ctx, noggin, c, `${label}.children[${i}]`));
  }
  return out;
}
async function cmdAdd(ctx, { positional, flags }) {
  const hasFromJson = flags["from-json"] !== void 0;
  const hasFromFile = flags["from-file"] !== void 0;
  if (hasFromJson && hasFromFile) {
    fail(ctx, "add: --from-json and --from-file are mutually exclusive");
  }
  if (hasFromJson || hasFromFile) {
    const conflicts = [
      positional.length > 0,
      flags.title !== void 0,
      flags.description !== void 0,
      flags.draft === true,
      flags.status !== void 0,
      flags.pause === true,
      flags.note !== void 0,
      flags["add-prerequisite"] !== void 0,
      flags["add-attachment"] !== void 0
    ];
    if (conflicts.some(Boolean)) {
      fail(ctx, "add: --from-json/--from-file cannot be combined with positional title or single-item flags");
    }
    const rawText = hasFromJson ? flags["from-json"] : await readFromFileOrStdin(ctx, flags["from-file"]);
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (e) {
      fail(ctx, `add: invalid JSON: ${e && e.message ? e.message : e}`);
    }
    const noggin2 = await ctx.openNoggin(flags);
    const placement = parsePlacement(ctx, noggin2, flags, "add");
    const by = await resolveBy(ctx, flags, noggin2);
    let addOpts2;
    if (Array.isArray(parsed)) {
      if (parsed.length === 0) fail(ctx, "add: JSON array must not be empty", 2, "option-misused");
      addOpts2 = { items: parsed.map((n, i) => normalizeCliAddNode(ctx, noggin2, n, `items[${i}]`)), placement, ...by };
    } else if (parsed && typeof parsed === "object") {
      addOpts2 = { ...normalizeCliAddNode(ctx, noggin2, parsed, "root"), placement, ...by };
    } else {
      fail(ctx, "add: JSON must be an item object or an array of item objects", 2, "option-misused");
    }
    const result2 = await verbs.add(noggin2, addOpts2);
    emitOutput(ctx, flags, () => ctx.io.stdout(formatAddResult(result2)), result2);
    return;
  }
  if (flags.draft === true && flags.status !== void 0) {
    fail(ctx, "add: --draft and --status are mutually exclusive");
  }
  let status;
  if (flags.draft === true) {
    status = "draft";
  } else if (flags.status !== void 0) {
    status = STATUS_ARGS[flags.status];
    if (!status) fail(ctx, "add: --status must be draft, pending, in-progress, or done");
  }
  const title = (flags.title || positional.join(" ")).trim();
  if (!title) fail(ctx, "add: title required (--title, positional, --from-json, or --from-file)", 2, "title-required");
  const noggin = await ctx.openNoggin(flags);
  const addOpts = {
    title,
    ...flags.description !== void 0 ? { description: flags.description } : {},
    ...status !== void 0 ? { status } : {},
    ...flags.pause === true ? { paused: true } : {},
    ...flags.note ? { notes: flags.note } : {},
    ...flags["add-prerequisite"] ? { prerequisites: flags["add-prerequisite"].map((p) => resolveToKey(noggin, p)) } : {},
    ...flags["add-attachment"] ? { attachments: flags["add-attachment"] } : {},
    placement: parsePlacement(ctx, noggin, flags, "add"),
    ...await resolveBy(ctx, flags, noggin)
  };
  const result = await verbs.add(noggin, addOpts);
  emitOutput(ctx, flags, () => ctx.io.stdout(formatAddResult(result)), result);
}
async function cmdMove(ctx, { positional, flags }) {
  if (positional.length > 1) fail(ctx, "move: accepts at most one path");
  const noggin = await ctx.openNoggin(flags);
  const key = positional[0] !== void 0 ? resolveToKey(noggin, positional[0]) : void 0;
  emitChanged(ctx, await verbs.move(noggin, {
    key,
    placement: parsePlacement(ctx, noggin, flags, "move"),
    ...await resolveBy(ctx, flags, noggin)
  }), flags);
}
async function cmdDone(ctx, { positional, flags }) {
  if (positional.length > 1) fail(ctx, "done: accepts at most one path");
  const noggin = await ctx.openNoggin(flags);
  const key = positional[0] !== void 0 ? resolveToKey(noggin, positional[0]) : void 0;
  emitChanged(ctx, await verbs.done(noggin, {
    key,
    ...closeFlags(flags),
    ...await resolveBy(ctx, flags, noggin)
  }), flags);
}
var STATUS_ARGS = {
  draft: "draft",
  pending: "pending",
  "in-progress": "in_progress",
  in_progress: "in_progress",
  done: "done"
};
var STATE_FILTER_ARGS = {
  draft: "draft",
  ready: "ready",
  waiting: "waiting",
  "in-progress": "in_progress",
  in_progress: "in_progress",
  paused: "paused",
  done: "done",
  archived: "archived"
};
function parseStateFlags(ctx, values, flagName) {
  if (!values || values.length === 0) return void 0;
  const out = [];
  for (const raw of values) {
    for (const part of String(raw).split(",")) {
      const token = part.trim().toLowerCase();
      if (!token) continue;
      const mapped = STATE_FILTER_ARGS[token];
      if (!mapped) {
        fail(ctx, `show: --${flagName} unknown state '${part.trim()}' (expected draft, ready, waiting, in-progress, paused, done, or archived)`);
      }
      if (!out.includes(mapped)) out.push(mapped);
    }
  }
  return out;
}
async function cmdEdit(ctx, { positional, flags }) {
  const statusFlags = [flags.done === true, flags.open === true, flags.draft === true, flags.status !== void 0];
  if (statusFlags.filter(Boolean).length > 1) {
    fail(ctx, "edit: --done, --open, --draft, and --status are mutually exclusive");
  }
  if (flags.pause === true && flags.resume === true) {
    fail(ctx, "edit: --pause and --resume are mutually exclusive");
  }
  if (flags.archive === true && flags.unarchive === true) {
    fail(ctx, "edit: --archive and --unarchive are mutually exclusive");
  }
  let status;
  if (flags.status !== void 0) {
    status = STATUS_ARGS[flags.status];
    if (!status) fail(ctx, "edit: --status must be draft, pending, in-progress, or done");
  }
  if (positional.length > 1) fail(ctx, "edit: accepts at most one path");
  const noggin = await ctx.openNoggin(flags);
  const opts = {
    key: positional[0] !== void 0 ? resolveToKey(noggin, positional[0]) : void 0,
    ...closeFlags(flags),
    ...await resolveBy(ctx, flags, noggin)
  };
  if (flags.done === true) opts.status = "done";
  else if (flags.open === true) opts.status = "pending";
  else if (flags.draft === true) opts.status = "draft";
  else if (status) opts.status = status;
  if (flags.pause === true) opts.paused = true;
  else if (flags.resume === true) opts.paused = false;
  if (flags.archive === true) opts.archived = true;
  else if (flags.unarchive === true) opts.archived = false;
  if (flags.subtree === true) opts.subtree = true;
  if (flags.title !== void 0) opts.title = flags.title;
  if (flags.description !== void 0) opts.description = flags.description;
  if (flags["add-prerequisite"]) opts.addPrerequisites = flags["add-prerequisite"].map((p) => resolveToKey(noggin, p));
  if (flags["remove-prerequisite"]) opts.removePrerequisites = flags["remove-prerequisite"].map((p) => resolveToKey(noggin, p));
  if (flags["add-attachment"]) opts.addAttachments = flags["add-attachment"];
  if (flags["remove-attachment"]) opts.removeAttachments = flags["remove-attachment"];
  emitChanged(ctx, await verbs.edit(noggin, opts), flags);
}
async function cmdShow(ctx, { positional, flags }) {
  if (positional.length > 1) fail(ctx, "show: accepts at most one path");
  const noggin = await ctx.openNoggin(flags);
  const withSiblings = flags["with-siblings"] === true || flags["with-all"] === true;
  const withDescendants = flags["with-descendants"] === true || flags["with-all"] === true;
  const noChildren = flags["no-children"] === true;
  if (withDescendants && noChildren) {
    fail(ctx, "show: --with-descendants and --no-children are mutually exclusive");
  }
  const includeStates = parseStateFlags(ctx, flags.state, "state");
  const excludeStates = parseStateFlags(ctx, flags["hide-state"], "hide-state");
  const key = positional[0] !== void 0 ? resolveToKey(noggin, positional[0]) : void 0;
  const view = await verbs.show(noggin, {
    key,
    includeChildren: !noChildren,
    withDescriptions: flags["with-descriptions"] === true,
    withNotes: flags["with-notes"] === true,
    withHistory: flags["with-history"] === true,
    withSiblings,
    withDescendants,
    ...includeStates ? { includeStates } : {},
    ...excludeStates ? { excludeStates } : {},
    ...await resolveBy(ctx, flags, noggin)
  });
  emitOutput(ctx, flags, () => ctx.io.stdout(formatTree(view, {
    descriptions: flags["with-descriptions"] === true,
    notes: flags["with-notes"] === true,
    history: flags["with-history"] === true
  })), view);
}
async function cmdNote(ctx, { positional, flags }) {
  if (positional.length === 0) fail(ctx, "note: path required; usage: noggin note <path> <text\u2026>", 2, "path-required");
  if (positional.length === 1) fail(ctx, "note: text required; usage: noggin note <path> <text\u2026>", 2, "text-required");
  const noggin = await ctx.openNoggin(flags);
  emitChanged(ctx, await verbs.note(noggin, {
    key: resolveToKey(noggin, positional[0]),
    text: positional.slice(1).join(" ").trim(),
    ...await resolveBy(ctx, flags, noggin)
  }), flags);
}
async function cmdDelete(ctx, { positional, flags }) {
  if (positional.length > 1) fail(ctx, "delete: accepts at most one path");
  const noggin = await ctx.openNoggin(flags);
  const key = positional[0] !== void 0 ? resolveToKey(noggin, positional[0]) : void 0;
  const result = await verbs.delete(noggin, {
    key,
    recursive: flags.recursive === true,
    ...await resolveBy(ctx, flags, noggin)
  });
  emitOutput(ctx, flags, () => ctx.io.stdout(`${formatDeleteResult(result)}
`), result);
}
async function cmdLink(ctx, { positional, flags }) {
  if (positional.length > 1) fail(ctx, "link: accepts at most one path");
  const noggin = await ctx.openNoggin(flags);
  const key = positional[0] !== void 0 ? resolveToKey(noggin, positional[0]) : void 0;
  emitChanged(ctx, await verbs.link(noggin, {
    key,
    placement: parsePlacement(ctx, noggin, flags, "link"),
    ...await resolveBy(ctx, flags, noggin)
  }), flags);
}
async function cmdTitle(ctx, { positional, flags }) {
  if (flags.clear && positional.length > 0) {
    fail(ctx, "title: --clear cannot be combined with a title argument");
  }
  const noggin = await ctx.openNoggin(flags);
  let result;
  if (flags.clear) {
    result = await verbs.setTitle(noggin, { title: "" });
  } else if (positional.length > 0) {
    result = await verbs.setTitle(noggin, { title: positional.join(" ") });
  } else {
    result = { title: noggin.title || "" };
  }
  emitOutput(
    ctx,
    flags,
    () => {
      ctx.io.stdout(result.title ? `${result.title}
` : "(no title)\n");
    },
    result
  );
}
async function cmdInstructions(ctx, { positional, flags }) {
  if (positional.length > 0) fail(ctx, "instructions: takes no positional arguments; use --replace <text> or --append <text>");
  if (flags.replace !== void 0 && flags.append !== void 0) {
    fail(ctx, "instructions: --replace and --append are mutually exclusive");
  }
  const noggin = await ctx.openNoggin(flags);
  let result;
  if (flags.replace !== void 0) result = await verbs.setInstructions(noggin, { text: flags.replace });
  else if (flags.append !== void 0) result = await verbs.setInstructions(noggin, { text: flags.append, append: true });
  else result = { instructions: noggin.instructions };
  emitOutput(
    ctx,
    flags,
    () => {
      const text = result.instructions;
      ctx.io.stdout(text ? text.endsWith("\n") ? text : text + "\n" : "(no instructions)\n");
    },
    result
  );
}
function parseAppliesTo(ctx, text) {
  const appliesTo = {};
  for (const term of text.split(",").map((s) => s.trim()).filter(Boolean)) {
    const flag = /^(not-)?(waiting|paused|archived)$/.exec(term);
    if (flag) {
      const value = !flag[1];
      if (appliesTo[flag[2]] === !value) fail(ctx, `skill set: --applies-to has both '${flag[2]}' and 'not-${flag[2]}'`);
      appliesTo[flag[2]] = value;
    } else if (["draft", "pending", "in_progress", "done"].includes(term)) {
      (appliesTo.status ??= []).push(term);
    } else {
      fail(ctx, `skill set: unknown --applies-to condition '${term}'; use draft, pending, in_progress, done, or [not-]waiting, [not-]paused, [not-]archived`);
    }
  }
  return appliesTo;
}
async function cmdSkill(ctx, { positional, flags }) {
  const noggin = await ctx.openNoggin(flags);
  const sub = positional[0];
  if (sub === "set") {
    const name = positional[1];
    if (!name || positional.length > 2) {
      fail(ctx, "skill set: usage: skill set <name> [--description <text>] [--scope noggin|item|both] [--applies-to <conditions>] (--body <text>|--from-file <path|->) [--rename-from <old>]");
    }
    if (flags.body !== void 0 && flags["from-file"] !== void 0) {
      fail(ctx, "skill set: --body and --from-file are mutually exclusive");
    }
    const body = flags["from-file"] !== void 0 ? await readFromFileOrStdin(ctx, flags["from-file"]) : flags.body;
    const result = await verbs.setSkill(noggin, {
      name,
      ...flags.description !== void 0 ? { description: flags.description } : {},
      ...flags.scope !== void 0 ? { scope: flags.scope } : {},
      ...flags["applies-to"] !== void 0 ? { appliesTo: parseAppliesTo(ctx, flags["applies-to"]) } : {},
      body,
      ...flags["rename-from"] !== void 0 ? { renameFrom: flags["rename-from"] } : {}
    });
    const hidesBuiltin = isBuiltinSkillName(result.skill.name);
    emitOutput(
      ctx,
      flags,
      () => {
        ctx.io.stdout(`Saved skill '${result.skill.name}' (${formatSkillReach(result.skill)}).
`);
        if (hidesBuiltin) {
          ctx.io.stdout(`Warning: '${result.skill.name}' has the same name as a built-in skill and hides it until deleted or renamed.
`);
        }
      },
      { ...result, hidesBuiltin }
    );
    return;
  }
  if (sub === "delete") {
    const name = positional[1];
    if (!name || positional.length > 2) {
      fail(ctx, "skill delete: usage: skill delete <name>");
    }
    const result = await verbs.deleteSkill(noggin, { name });
    emitOutput(
      ctx,
      flags,
      () => {
        ctx.io.stdout(`Deleted skill '${result.deleted}'.
`);
      },
      result
    );
    return;
  }
  if (positional.length > 1) {
    fail(ctx, "skill: usage: skill [<name>] | skill set <name> \u2026 | skill delete <name>");
  }
  const skills = resolveSkills({
    nogginSkills: Array.isArray(noggin.skills) ? noggin.skills : []
  });
  if (!sub) {
    emitOutput(
      ctx,
      flags,
      () => {
        if (!skills.length) {
          ctx.io.stdout("(no skills)\n");
          return;
        }
        for (const s of skills) {
          const desc = s.description ? ` \u2014 ${s.description}` : "";
          ctx.io.stdout(`- ${s.name} (${s.layer}, scope: ${formatSkillReach(s)})${desc}
`);
        }
      },
      { skills }
    );
    return;
  }
  const skill = findSkill(sub, skills);
  if (!skill) {
    fail(ctx, `unknown skill '${sub}'`, 1, "skill-not-found", { name: sub });
  }
  emitOutput(
    ctx,
    flags,
    () => {
      ctx.io.stdout(`${formatSkillMarkdown(skill)}
`);
    },
    { skill }
  );
}
async function cmdWhere(ctx, { flags }) {
  const noggin = await ctx.openNoggin(flags);
  const location = noggin.describe();
  emitOutput(
    ctx,
    flags,
    () => {
      ctx.io.stdout(`${location}
`);
    },
    location
  );
}
async function cmdCopy(ctx, { positional, flags }) {
  if (positional.length < 2) {
    fail(ctx, "copy: usage: noggin copy <from> <to>", 2, "usage");
  }
  const [fromLoc, toLoc] = positional;
  const source = await ctx.openNogginAt(fromLoc);
  const dest = await ctx.openNogginAt(toLoc);
  const result = await verbs.copy(source, dest, await resolveBy(ctx, flags, dest));
  emitOutput(
    ctx,
    flags,
    () => {
      ctx.io.stdout(`copied ${result.copied} item(s) from ${source.describe()} to ${dest.describe()}
`);
    },
    result
  );
}
async function cmdProviders(ctx, { flags }) {
  const list = providers.list();
  emitOutput(
    ctx,
    flags,
    () => {
      if (list.length === 0) {
        ctx.io.stdout("(no providers registered)\n");
        return;
      }
      const w = Math.max(...list.map((f) => f.scheme.length), 6);
      ctx.io.stdout(`${"scheme".padEnd(w)}
`);
      ctx.io.stdout(`${"-".repeat(w)}
`);
      for (const f of list) {
        ctx.io.stdout(`${f.scheme.padEnd(w)}
`);
      }
    },
    list
  );
}
async function cmdHelp(ctx) {
  ctx.io.stdout([
    "noggin \u2014 working-memory tree CLI",
    "",
    "An item has: title, status (pending, in progress, done), a paused flag, timestamps,",
    "and an append-only history log (structured audit events + free-form notes).",
    "",
    "Addressing:",
    "  path   an outline number like 1.2.3 (1-based positions from the top level),",
    "         or an item key (the [key] at the end of each row); paths shift as items",
    "         are added, moved, or deleted, keys never change",
    '  tree   "- <path> <state> <title> [<key>]", indented two spaces per level;',
    "         state: \u2339 archived, \u2713 done, \u29B7 paused, \u25D1 in progress, \u25CC draft, \u2296 waiting on a prerequisite, \u25CB ready;",
    `         a link row ends "[<key> \u2192 <linked key>]"; a target's prerequisites`,
    '         appear under "- prerequisites:", attachments under "- attachments:",',
    '         prose notes under "- notes:" (--with-notes),',
    '         and full structured history under "- history:" (--with-history);',
    "         an empty tree prints nothing",
    "",
    "Verbs:",
    "  add  <title> [--description D] [--draft|--status S] [--pause] [--note T]\u2026",
    "       [--add-prerequisite P]\u2026 [--add-attachment T]\u2026 [--before|--after|--into <path>]",
    "  add  (--from-json <json>|--from-file <path|->) [--before|--after|--into <path>]",
    "                                  add one item or a bulk JSON object/array (supports nested children, notes,",
    "                                  attachments, prerequisites, and intra-batch %ref handles); end of top level by default",
    "  move <path> (--before|--after|--into <path>)",
    "                                  relocate an item; required placement flag picks the destination",
    "  done <path> [--force|--close-all]",
    "                                  mark done (idempotent);",
    "                                  --close-all closes any open descendants first;",
    "                                  --force closes the target anyway, leaving kids open",
    "                                  and ignoring open prerequisites",
    "  edit <path> [--done|--open|--draft|--status S] [--pause|--resume] [--archive|--unarchive [--subtree]] [--title T] [--description D]",
    "       [--add-prerequisite P]\u2026 [--remove-prerequisite P]\u2026",
    "       [--add-attachment T]\u2026 [--remove-attachment T]\u2026 [--force|--close-all]",
    "                                  edit an item's state, title, description, prerequisites, and/or attachments (idempotent);",
    "                                  --status S sets draft, pending, in-progress, or done",
    "                                  (--done = --status done, --open = --status pending, --draft = --status draft);",
    "                                  --pause/--resume set the item aside or bring it back, keeping its status;",
    "                                  --archive/--unarchive shelve or restore an item (--subtree applies to descendants too);",
    '                                  --title T renames the item; --description D sets or clears (with "") the Markdown description;',
    "                                  --add-prerequisite/--remove-prerequisite P (repeatable) change",
    "                                  which items must be done first;",
    "                                  --add-attachment/--remove-attachment T (repeatable) attach or",
    "                                  remove file paths or URLs; pass at least one of these",
    "  show [<path>] [--no-children|--with-descendants] [--with-siblings] [--with-all] [--with-descriptions] [--with-notes|--with-history]",
    "       [--state S]\u2026 [--hide-state S]\u2026",
    "                                  no path: the whole tree; with a path: that item in context",
    "                                  (its ancestors, their children, and its own children);",
    "                                  --state/--hide-state S filter by projected state (draft, ready, waiting, in-progress, paused, done, archived);",
    "                                  --with-descriptions adds item descriptions (also shown with --with-notes/--with-history);",
    "                                  --with-notes adds prose note bodies;",
    "                                  --with-history adds full structured history (audit events + notes);",
    "                                  --with-siblings includes all sibling rows along the spine;",
    "                                  --with-descendants expands the target subtree recursively;",
    "                                  --with-all = --with-siblings --with-descendants",
    "  note <path> <text\u2026>             append a timestamped note",
    "  delete <path> [--recursive]     remove an item; --recursive also removes its subtree;",
    "                                  on a link, removes only the link",
    "  link <path> [--before|--after|--into <path>]",
    "                                  show an existing item in a second place (same item, not a copy);",
    "                                  end of the top level by default; remove it with `delete <link path>`",
    "  title [<text>|--clear]          show, set, or clear this noggin's display title",
    "  instructions [--replace <text>|--append <text>]",
    "                                  this noggin's instructions for agents (markdown);",
    '                                  no flag prints them; --replace replaces them (--replace "" clears);',
    "                                  --append adds a paragraph",
    "  skill [<name>]                  list skills or print one skill's full instructions",
    "  skill set <name> [--description D] [--scope noggin|item|both] [--applies-to C] (--body B|--from-file F) [--rename-from R]",
    "                                  create, update, or rename a custom skill in this noggin;",
    "                                  --applies-to limits which items offer it, e.g. pending,in_progress,not-waiting",
    "                                  (statuses, plus [not-]waiting, [not-]paused, [not-]archived)",
    "  skill delete <name>             delete a custom skill from this noggin",
    "  where                           print which noggin would be used and why",
    "  copy <from> <to>                append every item from <from> into <to> (whole-noggin, append-only, fresh keys; notes and timestamps preserved)",
    "  providers                       list registered providers (file://, etc.)",
    "  help",
    "",
    "Item creation flags (add):",
    "  --title T                       title (alternative to positional)",
    "",
    "Common:",
    "  --noggin <location>             override the noggin location (highest priority)",
    "  --by <who>                      who is making the change, recorded on the items it changes;",
    "                                  default: $NOGGIN_BY, then the ID you use in noggin's apps",
    "                                  (your git email, unless you picked another);",
    "                                  agents pass --by agent:<host>",
    "  --json                          structured output",
    "  --with-json                     human output followed by structured output",
    "",
    "Noggin location (highest first):",
    "  1. --noggin <location>",
    "  2. $NOGGIN env var",
    `  3. ${ctx.defaultLocationLabel}`,
    "",
    "Locations may be a bare filesystem path (handled by the file",
    "provider directly) or a URI like `file:///abs/path.yaml` or",
    "`memory://demo`. Run `noggin providers` to see all registered",
    "providers. A URI without a scheme (e.g. just `myfile`) is treated",
    "as a filesystem path.",
    ""
  ].join("\n"));
}
async function runCommand2(argv, opts = {}) {
  const io = opts.io || defaultNodeIo();
  const openNogginFn = opts.openNoggin || await defaultNodeOpenNoggin();
  const openNogginAtFn = opts.openNogginAt || await defaultNodeOpenNogginAt();
  const defaultLocationLabel = opts.defaultLocationLabel || (opts.openNoggin ? "(injected)" : await defaultNodeLocationLabel());
  const ctx = {
    verb: null,
    json: false,
    io,
    openNoggin: openNogginFn,
    openNogginAt: openNogginAtFn,
    getPerson: opts.getPerson || (opts.openNoggin ? void 0 : defaultNodeGetPerson),
    defaultLocationLabel
  };
  let exitCode = 0;
  try {
    if (!argv || argv.length === 0) {
      await cmdHelp(ctx);
      return finish(io, 0);
    }
    const { verb, args } = splitCommand(ctx, argv);
    const parsed = parseArgs(ctx, args);
    ctx.verb = verb || null;
    ctx.json = Boolean(parsed.flags.json);
    if (parsed.flags.help) {
      await cmdHelp(ctx);
      return finish(io, 0);
    }
    try {
      await dispatch(ctx, verb, parsed);
    } catch (e) {
      if (e instanceof NogginError) {
        failWithNogginError(ctx, e);
      }
      throw e;
    }
  } catch (e) {
    if (e instanceof ExitSignal) {
      exitCode = e.code;
    } else {
      io.stderr(`noggin: ${e && e.message ? e.message : e}
`);
      exitCode = 1;
    }
  }
  return finish(io, exitCode);
}
function finish(io, code) {
  if (typeof io.exit === "function") io.exit(code);
  return code;
}
async function dispatch(ctx, verb, parsed) {
  switch (verb) {
    case "add":
      return await cmdAdd(ctx, parsed);
    case "move":
      return await cmdMove(ctx, parsed);
    case "done":
      return await cmdDone(ctx, parsed);
    case "edit":
      return await cmdEdit(ctx, parsed);
    case "show":
      return await cmdShow(ctx, parsed);
    case "note":
      return await cmdNote(ctx, parsed);
    case "delete":
      return await cmdDelete(ctx, parsed);
    case "link":
      return await cmdLink(ctx, parsed);
    case "title":
      return await cmdTitle(ctx, parsed);
    case "instructions":
      return await cmdInstructions(ctx, parsed);
    case "skill":
      return await cmdSkill(ctx, parsed);
    case "where":
      return await cmdWhere(ctx, parsed);
    case "copy":
      return await cmdCopy(ctx, parsed);
    case "providers":
      return await cmdProviders(ctx, parsed);
    case "help":
    case "--help":
    case "-h":
      await cmdHelp(ctx);
      return;
    default:
      fail(ctx, `unknown command: ${verb} (try 'help')`);
  }
}
function defaultNodeIo() {
  return {
    stdout: (s) => process.stdout.write(s),
    stderr: (s) => process.stderr.write(s),
    exit: (code) => process.exit(code)
  };
}
async function defaultNodeOpenNoggin() {
  const { openFileNoggin: openFileNoggin2 } = await Promise.resolve().then(() => (init_file(), file_exports));
  const { openNoggin: openNoggin2 } = await Promise.resolve().then(() => (init_noggin_api(), noggin_api_exports));
  const defaultLoc = await defaultNodeLocationLabel();
  return (flags) => openByLocation(openNoggin2, openFileNoggin2, resolveLocation(flags, defaultLoc));
}
async function defaultNodeOpenNogginAt() {
  const { openFileNoggin: openFileNoggin2 } = await Promise.resolve().then(() => (init_file(), file_exports));
  const { openNoggin: openNoggin2 } = await Promise.resolve().then(() => (init_noggin_api(), noggin_api_exports));
  return (location) => openByLocation(openNoggin2, openFileNoggin2, location);
}
async function defaultNodeGetPerson(location) {
  const { openFileSettingsStore: openFileSettingsStore2 } = await Promise.resolve().then(() => (init_file_store(), file_store_exports));
  const { createIdentity: createIdentity2 } = await Promise.resolve().then(() => (init_identity(), identity_exports));
  const onError = (error) => process.stderr.write(`noggin: settings: ${error?.message ?? error}
`);
  const settings = openFileSettingsStore2({ watch: false, onError });
  try {
    return await createIdentity2({ choices: settings, onError }).current(location);
  } finally {
    settings.dispose();
  }
}
function openByLocation(openNoggin2, openFileNoggin2, location) {
  if (typeof location === "string" && /^[a-z][a-z0-9+.-]*:\/\//i.test(location)) {
    return openNoggin2(location);
  }
  return openFileNoggin2(location, { location });
}
async function defaultNodeLocationLabel() {
  return "~/.noggin.yaml";
}
function resolveLocation(flags, defaultLocation) {
  if (flags && flags.noggin) return flags.noggin;
  if (typeof process !== "undefined" && process.env && process.env.NOGGIN) return process.env.NOGGIN;
  return defaultLocation;
}
if (typeof process !== "undefined" && Array.isArray(process.argv)) {
  runCommand2(process.argv.slice(2)).catch((e) => {
    process.stderr.write(`noggin: ${e && e.message ? e.message : e}
`);
    process.exit(1);
  });
}
export {
  runCommand2 as runCommand
};
