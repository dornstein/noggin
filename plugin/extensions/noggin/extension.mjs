// AUTO-GENERATED BUNDLE — DO NOT EDIT.
// Source: copilot/extension.mjs (+ inlined deps).
// Rebuild: node scripts/sync-skill.mjs


// copilot/extension.mjs
import { randomUUID as randomUUID4 } from "node:crypto";
import fs14 from "node:fs";
import os11 from "node:os";
import path16 from "node:path";
import { fileURLToPath as fileURLToPath7, pathToFileURL as pathToFileURL3 } from "node:url";

// engine/skills.mjs
var SKILL_SCOPES = Object.freeze(["noggin", "item", "both"]);
var SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
var MAX_SKILL_NAME_LENGTH = 64;
var SKILL_LINE_BREAK = /[\r\n]/;
var APPLIES_TO_STATUSES = Object.freeze(["draft", "pending", "in_progress", "done"]);
var APPLIES_TO_FLAGS = Object.freeze(["waiting", "paused", "archived"]);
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
var STATUS_BODY = `Produce a clear, scannable Markdown status report from the target noggin (or the specified item/branch).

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
var PLAN_BODY = `Review any partial plan and surrounding context for a target noggin item, resolve gaps with the user, and build out the plan directly in the noggin.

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
var BUILD_BODY = `Implement a target noggin item (and its subtree), verifying plan readiness first and keeping the noggin up to date as you build.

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
var VALIDATE_BODY = `Validate a target noggin item and its subtree against existing validation criteria or derived checks, and record concrete outcomes in the noggin.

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
var EXPLAIN_BODY = `Provide a brief, scannable explanation (10\u201340 lines) of a target noggin item and its subtree.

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
var CLOSE_BODY = `Review a target noggin item and its subtree to help close it out cleanly \u2014 checking for forgotten work, confirming what happened matches what was described, and applying the appropriate status changes.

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
var BUILTIN_SKILLS = Object.freeze([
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
function formatSkillCatalog(skills) {
  if (!Array.isArray(skills) || skills.length === 0) return "";
  const rows = skills.map((s) => {
    const desc = s.description ? ` \u2014 ${s.description}` : "";
    return `- \`${s.name}\` (${s.layer}, scope: ${formatSkillReach(s)})${desc}`;
  });
  return [
    "## Noggin skills",
    "On-demand skills available for this noggin. When the user asks for one of these workflows (or invokes `/noggin-skill`), call `noggin_skill` with `name` to load its full instructions before executing.",
    ...skills.some((s) => s.appliesTo) ? [`"Applies to" says which items a skill is meant for. Don't suggest it on other items, but run it if the user asks for it by name.`] : [],
    rows.join("\n")
  ].join("\n\n");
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
function skillCatalogSignature(skills) {
  if (!Array.isArray(skills) || skills.length === 0) return "";
  return skills.map((s) => `${s.layer}:${s.name}:${formatSkillReach(s)}:${s.description}`).join("\n");
}

// engine/noggin-api.mjs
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
var SCHEMA_VERSION = 1;
var RESPONSE_ENVELOPE_VERSION = 3;
var STATUSES = ["draft", "pending", "in_progress", "done"];
var ITEM_STATES = ["draft", "ready", "waiting", "in_progress", "paused", "done", "archived"];
var HISTORY_KINDS = /* @__PURE__ */ new Set([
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
function isDone(item) {
  return !!item && item.status === "done";
}
function isArchived(item) {
  return !!item && item.archived === true;
}
var NogginError = class extends Error {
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
var COLLABORATOR_COLOR_COUNT = 6;
var COLLABORATOR_ICONS = Object.freeze([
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
var COLLABORATOR_ICON_SET = new Set(COLLABORATOR_ICONS);
var EMPTY_COLLABORATORS = Object.freeze([]);
var EMPTY_DELETED = Object.freeze([]);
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
var RFC3339_DATE_TIME = /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})$/;
function normalizeTimestamp(raw, code, label) {
  const timestamp = raw instanceof Date ? raw.toISOString() : raw;
  if (typeof timestamp !== "string" || !RFC3339_DATE_TIME.test(timestamp)) {
    usage(code, `${label} timestamp must be an RFC 3339 date-time`, { timestamp: timestamp == null ? null : String(timestamp) });
  }
  return timestamp;
}
function normalizeKeyList(raw, field2) {
  if (raw === void 0) return void 0;
  if (!Array.isArray(raw) || !raw.every((k) => typeof k === "string" && k)) {
    usage("invalid-history", `history ${field2} must be a list of item keys`);
  }
  return raw.length > 0 ? [...raw] : void 0;
}
function normalizeParentKey(raw, field2) {
  if (raw === null || raw === void 0) return null;
  if (typeof raw !== "string" || !raw) {
    usage("invalid-history", `history ${field2} must be an item key or null`);
  }
  return raw;
}
function normalizePosition(raw, field2) {
  if (raw === void 0) return void 0;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1) {
    usage("invalid-history", `history ${field2} must be a positive integer`);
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
function normalizeItemHistory(item, fail = (msg, data) => usage("invalid-document", msg, data)) {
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
  fail("item history must be an array", { key: item?.key });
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
    const trimmed3 = raw.label.trim();
    if (LINE_BREAK.test(trimmed3)) {
      usage(code, "attachment label must be one line", data);
    }
    if (trimmed3) label = trimmed3;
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
var EMPTY_SKILLS = Object.freeze([]);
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
    const trimmed3 = doc.title.trim();
    if (!trimmed3) delete doc.title;
    else {
      if (LINE_BREAK.test(trimmed3)) usage("invalid-document", "document title must be one line");
      doc.title = trimmed3;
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
function assertLinkShape(entry, fail) {
  if (!entry.linkTo) fail("link entry missing linkTo", { key: entry.key });
  for (const field2 of ["title", "description", "status", "paused", "archived", "history", "notes", "after", "attachments", "createdBy", "lastChangedBy", "lastChangedAt"]) {
    if (field2 in entry) fail(`link entries carry no ${field2}`, { key: entry.key });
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
    for (const field2 of ["lastChangedBy", "lastChangedAt"]) {
      if (f[field2] !== void 0 && (typeof f[field2] !== "string" || !f[field2])) {
        usage("invalid-document", `item ${field2} must be a non-empty string when present`, { key: f.key });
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
var LEGACY_PERSON_ID = "user";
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
var KEY_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
var BATCH_REF_PATTERN = /^%[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
var LINE_BREAK = /[\r\n]/;
var OUTLINE_PATH = /^\d+(?:\.\d+)*\.?$/;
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
var STATE_MARKS = Object.freeze({
  archived: "\u2339",
  done: "\u2713",
  paused: "\u29B7",
  in_progress: "\u25D1",
  draft: "\u25CC",
  waiting: "\u2296",
  ready: "\u25CB"
});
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
  const path17 = node.path ? `${node.path} ` : "";
  const key = node.linkTo ? `${node.key} \u2192 ${node.linkTo}` : node.key;
  return `${"  ".repeat(depth)}- ${path17}${stateMarkOf(node)} ${node.title ?? ""} [${key}]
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
function resolvePlacement(snapshot2, placement, commandName) {
  if (!placement) return null;
  const { kind, anchor } = placement;
  if (!kind || anchor === void 0 || anchor === null || anchor === "") {
    usage("placement-missing", "placement requires both kind and anchor", { verb: commandName });
  }
  if (kind !== "before" && kind !== "after" && kind !== "into") {
    usage("placement-invalid", "unknown placement kind", { verb: commandName, kind });
  }
  const anchorItem = resolveKey(snapshot2, anchor, commandName);
  return { kind, anchor: anchorItem };
}
function placementToTarget(snapshot2, placement) {
  const { kind, anchor } = placement;
  if (kind === "into") {
    return { parentKey: itemOf(snapshot2.items, anchor).key, position: "end" };
  }
  const siblings = _childrenOf(snapshot2.items, anchor.parentKey ?? null);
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
  const trimmed3 = op.title.trim();
  if (LINE_BREAK.test(trimmed3)) usage("invalid-title", "title must be one line", { verb: "setTitle" });
  if (trimmed3) doc.title = trimmed3;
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
  const swap = (record, field2) => {
    if (record[field2] === from) record[field2] = to;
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
var verbs = {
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
var ADD_ITEM_FIELDS = ["title", "description", "ref", "status", "paused", "notes", "attachments", "prerequisites", "children"];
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
    for (const field2 of ADD_ITEM_FIELDS) {
      if (opts[field2] !== void 0) {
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
  const hasStatus2 = opts.status !== void 0;
  if (hasStatus2 && !STATUSES.includes(opts.status)) {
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
  if (!hasStatus2 && !hasPaused && !hasArchived && !hasTitle && !hasDescription && !hasPrerequisites && !hasAttachments) {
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
    } else if (hasStatus2 && opts.status !== target.status) {
      ops.push({ type: "set", key: target.key, patch: { status: opts.status } });
      pushHistory({ kind: "status", from: target.status, to: opts.status });
    }
    if (hasPaused && !closing) {
      if (opts.paused && !target.paused) {
        if (!hasStatus2 && isDone(target)) {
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
  const trimmed3 = opts.title.trim();
  requireOneLineTitle(trimmed3, "setTitle");
  return runTransaction(noggin, ctx, () => ({
    ops: [{ type: "setTitle", title: trimmed3 }],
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
var providers = createRegistry();
function parseLocation(s) {
  const m = String(s == null ? "" : s).match(/^([a-z][a-z0-9+.-]*):\/\/(.*)$/i);
  return m ? { scheme: m[1].toLowerCase(), rest: m[2] } : { scheme: null, rest: String(s == null ? "" : s) };
}
var sharedHandles = /* @__PURE__ */ new Map();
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

// engine/node_modules/js-yaml/dist/js-yaml.mjs
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJSMin = (cb, mod) => () => (mod || (cb((mod = { exports: {} }).exports, mod), cb = null), mod.exports);
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") for (var keys = __getOwnPropNames(from), i = 0, n = keys.length, key; i < n; i++) {
    key = keys[i];
    if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
      get: ((k) => from[k]).bind(null, key),
      enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
    });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", {
  value: mod,
  enumerable: true
}) : target, mod));
var require_common = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  function isNothing(subject) {
    return typeof subject === "undefined" || subject === null;
  }
  function isObject2(subject) {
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
  function repeat(string2, count) {
    let result = "";
    for (let cycle = 0; cycle < count; cycle += 1) result += string2;
    return result;
  }
  function isNegativeZero(number) {
    return number === 0 && Number.NEGATIVE_INFINITY === 1 / number;
  }
  module.exports.isNothing = isNothing;
  module.exports.isObject = isObject2;
  module.exports.toArray = toArray;
  module.exports.repeat = repeat;
  module.exports.isNegativeZero = isNegativeZero;
  module.exports.extend = extend;
}));
var require_exception = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
var require_snippet = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
  function padStart(string2, max) {
    return common.repeat(" ", max - string2.length) + string2;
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
var require_type = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
var require_schema = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
var require_str = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  module.exports = new (require_type())("tag:yaml.org,2002:str", {
    kind: "scalar",
    construct: function(data) {
      return data !== null ? data : "";
    }
  });
}));
var require_seq = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  module.exports = new (require_type())("tag:yaml.org,2002:seq", {
    kind: "sequence",
    construct: function(data) {
      return data !== null ? data : [];
    }
  });
}));
var require_map = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  module.exports = new (require_type())("tag:yaml.org,2002:map", {
    kind: "mapping",
    construct: function(data) {
      return data !== null ? data : {};
    }
  });
}));
var require_failsafe = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  module.exports = new (require_schema())({ explicit: [
    require_str(),
    require_seq(),
    require_map()
  ] });
}));
var require_null = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
var require_bool = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
var require_int = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
var require_float = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
var require_json = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  module.exports = require_failsafe().extend({ implicit: [
    require_null(),
    require_bool(),
    require_int(),
    require_float()
  ] });
}));
var require_core = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  module.exports = require_json();
}));
var require_timestamp = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
var require_merge = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var Type2 = require_type();
  function resolveYamlMerge(data) {
    return data === "<<" || data === null;
  }
  module.exports = new Type2("tag:yaml.org,2002:merge", {
    kind: "scalar",
    resolve: resolveYamlMerge
  });
}));
var require_binary = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
var require_omap = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
var require_pairs = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
var require_set = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
var require_default = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
var require_loader = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
  function restoreState(state, snapshot2) {
    state.position = snapshot2.position;
    state.line = snapshot2.line;
    state.lineStart = snapshot2.lineStart;
    state.lineIndent = snapshot2.lineIndent;
    state.firstTabInLine = snapshot2.firstTabInLine;
    state.tag = snapshot2.tag;
    state.anchor = snapshot2.anchor;
    state.kind = snapshot2.kind;
    state.result = snapshot2.result;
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
var require_dumper = /* @__PURE__ */ __commonJSMin(((exports, module) => {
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
    const string2 = character.toString(16).toUpperCase();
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
    return "\\" + handle + common.repeat("0", length - string2.length) + string2;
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
  function indentString(string2, spaces) {
    const ind = common.repeat(" ", spaces);
    let position = 0;
    let result = "";
    const length = string2.length;
    while (position < length) {
      let line;
      const next = string2.indexOf("\n", position);
      if (next === -1) {
        line = string2.slice(position);
        position = length;
      } else {
        line = string2.slice(position, next + 1);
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
  function codePointAt(string2, pos) {
    const first = string2.charCodeAt(pos);
    let second;
    if (first >= 55296 && first <= 56319 && pos + 1 < string2.length) {
      second = string2.charCodeAt(pos + 1);
      if (second >= 56320 && second <= 57343) return (first - 55296) * 1024 + second - 56320 + 65536;
    }
    return first;
  }
  function needIndentIndicator(string2) {
    return /^\n* /.test(string2);
  }
  var STYLE_PLAIN = 1;
  var STYLE_SINGLE = 2;
  var STYLE_LITERAL = 3;
  var STYLE_FOLDED = 4;
  var STYLE_DOUBLE = 5;
  function chooseScalarStyle(string2, singleLineOnly, indentPerLevel, lineWidth, testAmbiguousType, quotingType, forceQuotes, inblock) {
    let i;
    let char = 0;
    let prevChar = null;
    let hasLineBreak = false;
    let hasFoldableLine = false;
    const shouldTrackWidth = lineWidth !== -1;
    let previousLineBreak = -1;
    let plain = isPlainSafeFirst(codePointAt(string2, 0)) && isPlainSafeLast(codePointAt(string2, string2.length - 1));
    if (singleLineOnly || forceQuotes) for (i = 0; i < string2.length; char >= 65536 ? i += 2 : i++) {
      char = codePointAt(string2, i);
      if (!isPrintable(char)) return STYLE_DOUBLE;
      plain = plain && isPlainSafe(char, prevChar, inblock);
      prevChar = char;
    }
    else {
      for (i = 0; i < string2.length; char >= 65536 ? i += 2 : i++) {
        char = codePointAt(string2, i);
        if (char === CHAR_LINE_FEED) {
          hasLineBreak = true;
          if (shouldTrackWidth) {
            hasFoldableLine = hasFoldableLine || i - previousLineBreak - 1 > lineWidth && string2[previousLineBreak + 1] !== " ";
            previousLineBreak = i;
          }
        } else if (!isPrintable(char)) return STYLE_DOUBLE;
        plain = plain && isPlainSafe(char, prevChar, inblock);
        prevChar = char;
      }
      hasFoldableLine = hasFoldableLine || shouldTrackWidth && i - previousLineBreak - 1 > lineWidth && string2[previousLineBreak + 1] !== " ";
    }
    if (!hasLineBreak && !hasFoldableLine) {
      if (plain && !forceQuotes && !testAmbiguousType(string2)) return STYLE_PLAIN;
      return quotingType === QUOTING_TYPE_DOUBLE ? STYLE_DOUBLE : STYLE_SINGLE;
    }
    if (indentPerLevel > 9 && needIndentIndicator(string2)) return STYLE_DOUBLE;
    if (!forceQuotes) return hasFoldableLine ? STYLE_FOLDED : STYLE_LITERAL;
    return quotingType === QUOTING_TYPE_DOUBLE ? STYLE_DOUBLE : STYLE_SINGLE;
  }
  function writeScalar(state, string2, level, iskey, inblock) {
    state.dump = (function() {
      if (string2.length === 0) return state.quotingType === QUOTING_TYPE_DOUBLE ? '""' : "''";
      if (!state.noCompatMode) {
        if (DEPRECATED_BOOLEANS_SYNTAX.indexOf(string2) !== -1 || DEPRECATED_BASE60_SYNTAX.test(string2)) return state.quotingType === QUOTING_TYPE_DOUBLE ? '"' + string2 + '"' : "'" + string2 + "'";
      }
      const indent = state.indent * Math.max(1, level);
      const lineWidth = state.lineWidth === -1 ? -1 : Math.max(Math.min(state.lineWidth, 40), state.lineWidth - indent);
      const singleLineOnly = iskey || state.flowLevel > -1 && level >= state.flowLevel;
      function testAmbiguity(string3) {
        return testImplicitResolving(state, string3);
      }
      switch (chooseScalarStyle(string2, singleLineOnly, state.indent, lineWidth, testAmbiguity, state.quotingType, state.forceQuotes && !iskey, inblock)) {
        case STYLE_PLAIN:
          return string2;
        case STYLE_SINGLE:
          return "'" + string2.replace(/'/g, "''") + "'";
        case STYLE_LITERAL:
          return "|" + blockHeader(string2, state.indent) + dropEndingNewline(indentString(string2, indent));
        case STYLE_FOLDED:
          return ">" + blockHeader(string2, state.indent) + dropEndingNewline(indentString(foldString(string2, lineWidth), indent));
        case STYLE_DOUBLE:
          return '"' + escapeString(string2, lineWidth) + '"';
        default:
          throw new YAMLException2("impossible error: invalid scalar style");
      }
    })();
  }
  function blockHeader(string2, indentPerLevel) {
    const indentIndicator = needIndentIndicator(string2) ? String(indentPerLevel) : "";
    const clip = string2[string2.length - 1] === "\n";
    return indentIndicator + (clip && (string2[string2.length - 2] === "\n" || string2 === "\n") ? "+" : clip ? "" : "-") + "\n";
  }
  function dropEndingNewline(string2) {
    return string2[string2.length - 1] === "\n" ? string2.slice(0, -1) : string2;
  }
  function foldString(string2, width) {
    const lineRe = /(\n+)([^\n]*)/g;
    let result = (function() {
      let nextLF = string2.indexOf("\n");
      nextLF = nextLF !== -1 ? nextLF : string2.length;
      lineRe.lastIndex = nextLF;
      return foldLine(string2.slice(0, nextLF), width);
    })();
    let prevMoreIndented = string2[0] === "\n" || string2[0] === " ";
    let moreIndented;
    let match;
    while (match = lineRe.exec(string2)) {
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
  function escapeString(string2) {
    let result = "";
    let char = 0;
    for (let i = 0; i < string2.length; char >= 65536 ? i += 2 : i++) {
      char = codePointAt(string2, i);
      const escapeSeq = ESCAPE_SEQUENCES[char];
      if (!escapeSeq && isPrintable(char)) {
        result += string2[i];
        if (char >= 65536) result += string2[i + 1];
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
var import_js_yaml = /* @__PURE__ */ __toESM((/* @__PURE__ */ __commonJSMin(((exports, module) => {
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
var { Type, Schema, FAILSAFE_SCHEMA, JSON_SCHEMA, CORE_SCHEMA, DEFAULT_SCHEMA, load, loadAll, dump, YAMLException, types, safeLoad, safeLoadAll, safeDump } = import_js_yaml.default;
var index_vite_proxy_tmp_default = import_js_yaml.default;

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

// engine/providers/http.mjs
function makeProvider(scheme) {
  return {
    scheme,
    /**
     * @param {string} rest  Post-scheme portion of the URL (e.g.
     *   `raw.githubusercontent.com/...`).
     * @param {object} [opts]
     */
    async open(rest, opts) {
      const url2 = `${scheme}://${rest}`;
      const noggin = new HttpNoggin(url2, opts);
      await noggin._init();
      return noggin;
    }
  };
}
var httpsProvider = makeProvider("https");
var httpProvider = makeProvider("http");
providers.register(httpsProvider);
providers.register(httpProvider);
var HttpNoggin = class {
  constructor(url2, _opts = {}) {
    this.location = url2;
    this.readOnly = true;
    this.sourceUri = url2;
    this._doc = { schemaVersion: SCHEMA_VERSION, items: [] };
    this._changeListeners = /* @__PURE__ */ new Set();
    this._errorListeners = /* @__PURE__ */ new Set();
    this._disposed = false;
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
    let res;
    try {
      res = await fetch(this.location);
    } catch (err) {
      throw new NogginError(`http: ${err.message}`, {
        code: "http-fetch-failed",
        exitCode: 2
      });
    }
    if (!res.ok) {
      throw new NogginError(`http: ${res.status} ${res.statusText}`, {
        code: "http-error",
        exitCode: 2
      });
    }
    const text = await res.text();
    let doc;
    try {
      doc = fromYaml(text);
    } catch (err) {
      throw new NogginError(
        `http: response is not a valid noggin YAML document (${err.message})`,
        { code: "http-invalid-yaml", exitCode: 2 }
      );
    }
    this._doc = freezeDocument(normalizeDocument(doc));
  }
  // ── Read accessors ──────────────────────────────────────────────────
  get items() {
    return this._doc.items;
  }
  get roots() {
    return childrenOf({ items: this._doc.items }, null);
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
  findByKey(k) {
    return k ? findByKey2(this._doc.items, k) : null;
  }
  childrenOf(k) {
    return childrenOf({ items: this._doc.items }, k ?? null);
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
  // ── The (rejected) mutator ──────────────────────────────────────────
  transact(_plan) {
    return Promise.reject(new NogginError(
      "this noggin was loaded over HTTP and is read-only",
      { code: "read-only", exitCode: 2 }
    ));
  }
  async dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._changeListeners.clear();
    this._errorListeners.clear();
  }
  describe() {
    return this.location;
  }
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
};
function findByKey2(items, key) {
  for (const it of items) if (it.key === key) return it;
  return null;
}

// engine/providers/file.mjs
import fs2 from "node:fs";
import os from "node:os";
import path2 from "node:path";
import url from "node:url";

// engine/providers/safe-file.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// engine/providers/sqlite.mjs
var BUSY = 5;
var LOCKED = 6;
var CORRUPT = 11;
var CANT_OPEN = 14;
var NOT_A_DATABASE = 26;
var sqlite = null;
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
var PAUSE_MIN_MS = 5;
var PAUSE_MAX_MS = 15;
var TURN_MS = 100;
var LONG_WAIT_MS = 200;
var STEP_BACK = 8;
var FREE_TRIES = 5;
var turns = /* @__PURE__ */ new Map();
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
var resultCode = (error) => typeof error?.errcode === "number" ? error.errcode & 255 : null;
function isBusy(error) {
  const code = resultCode(error);
  return code === BUSY || code === LOCKED;
}
function isCantOpen(error) {
  return resultCode(error) === CANT_OPEN;
}
function isDamaged(error) {
  const code = resultCode(error);
  return code === CORRUPT || code === NOT_A_DATABASE;
}

// engine/providers/safe-file.mjs
var SAVE_TIMEOUT_MS = 3e4;
var SETTLE_MS = 3e3;
var QUIET_MS = 100;
var DENIED_GRACE_MS = 1e3;
var WINDOWS_PASSING_CODES = /* @__PURE__ */ new Set(["EPERM", "EBUSY", "EACCES"]);
var SafeFileError = class extends Error {
  constructor(reason, message, cause) {
    super(message, cause ? { cause } : void 0);
    this.name = "SafeFileError";
    this.reason = reason;
  }
};
var now = () => performance.now();
var isPassing = (error) => process.platform === "win32" && WINDOWS_PASSING_CODES.has(error?.code);
var denied = (error) => new SafeFileError("denied", error.message, error);
function sameBytes(a, b) {
  return a === null || b === null ? a === b : a.equals(b);
}
function fileStamp(file) {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat ? stampOf2(stat) : null;
}
var stampOf2 = (stat) => `${stat.mtimeNs}:${stat.size}:${stat.dev}:${stat.ino}`;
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
var lockFolder = (real) => `${real}.saving`;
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
      if (attempted && sameBytes(current.bytes, attempted.bytes)) return finish(attempted);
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
      return finish(version);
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
  function finish({ bytes, value, stamp }) {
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

// engine/providers/file.mjs
var DEFAULT_POLL_INTERVAL_MS = 2e3;
var WINDOWS_WATCH_POLL_INTERVAL_MS = 250;
var fileProvider = {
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
var URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]+:/;
var WIN_DRIVE_RE = /^[a-zA-Z]:[/\\]/;
function isNonFileUrl(value) {
  return URL_SCHEME_RE.test(value) && !/^file:/i.test(value);
}
function toLocalNogginDir(nogginLocation) {
  if (typeof nogginLocation !== "string" || !nogginLocation.trim()) return null;
  const trimmed3 = nogginLocation.trim();
  if (/^file:\/\//i.test(trimmed3)) {
    try {
      return path2.dirname(url.fileURLToPath(trimmed3));
    } catch {
      return null;
    }
  }
  if (URL_SCHEME_RE.test(trimmed3)) return null;
  return path2.dirname(path2.resolve(expandHome(trimmed3)));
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
  const trimmed3 = stripSurroundingQuotes(rawTarget);
  if (!trimmed3) return "";
  if (isNonFileUrl(trimmed3)) return trimmed3;
  let absPath = null;
  if (/^file:\/\//i.test(trimmed3)) {
    try {
      absPath = url.fileURLToPath(trimmed3);
    } catch {
      return trimmed3;
    }
  } else if (trimmed3 === "~" || trimmed3.startsWith("~/") || trimmed3.startsWith("~\\")) {
    absPath = path2.resolve(expandHome(trimmed3));
  } else if (path2.isAbsolute(trimmed3) || WIN_DRIVE_RE.test(trimmed3)) {
    absPath = path2.resolve(trimmed3);
  } else {
    return trimmed3.replace(/\\/g, "/").replace(/^\.\//, "");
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
  const trimmed3 = stripSurroundingQuotes(target);
  if (isNonFileUrl(trimmed3)) return { kind: "url", url: trimmed3 };
  if (/^file:\/\//i.test(trimmed3)) {
    return { kind: "file", path: url.fileURLToPath(trimmed3) };
  }
  if (trimmed3 === "~" || trimmed3.startsWith("~/") || trimmed3.startsWith("~\\")) {
    return { kind: "file", path: path2.resolve(expandHome(trimmed3)) };
  }
  if (path2.isAbsolute(trimmed3) || WIN_DRIVE_RE.test(trimmed3)) {
    return { kind: "file", path: path2.resolve(trimmed3) };
  }
  const nogginDir = toLocalNogginDir(nogginLocation);
  const anchorDir = nogginDir ? findGitRoot(nogginDir) ?? nogginDir : process.cwd();
  return { kind: "file", path: path2.resolve(anchorDir, trimmed3) };
}
var FileNoggin = class {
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
    return findByKey3(this._doc.items, key);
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
function parseDocument(bytes) {
  return freezeDocument(bytes === null ? { schemaVersion: SCHEMA_VERSION, items: [] } : normalizeDocument(fromYaml(bytes.toString("utf8"))));
}
function hasContents(doc) {
  return Boolean(doc.items?.length || doc.title || doc.instructions || doc.skills?.length || doc.collaborators?.length || doc.deleted?.length);
}
var WHAT_TO_DO = {
  empty: " Delete it to start a new noggin.",
  gone: " Open it again to start a new noggin."
};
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
function findByKey3(items, key) {
  if (!key) return null;
  return items.find((f) => f.key === key) || null;
}
function childrenOfImpl(items, parentKey) {
  return items.filter((f) => (f.parentKey ?? null) === (parentKey ?? null));
}

// mcp/error-messages.mjs
function mcpErrorMessage(ctx) {
  return ctx.message;
}

// mcp/tools.mjs
var _noggins = /* @__PURE__ */ new Map();
async function openNogginByLocation(location, opts = {}) {
  let p = _noggins.get(location);
  if (!p) {
    p = /^[a-z][a-z0-9+.-]*:\/\//i.test(location) ? openNoggin(location, opts) : openFileNoggin(location, { ...opts, location });
    _noggins.set(location, p);
    p.catch(() => _noggins.delete(location));
  }
  return p;
}
function placementFrom(input, { required }) {
  const kinds = ["before", "after", "into"];
  const present = kinds.filter((k) => input?.[k]);
  if (present.length === 0) {
    if (required) throw new Error("exactly one of before/after/into is required");
    return void 0;
  }
  if (present.length > 1) throw new Error("choose at most one of before/after/into");
  const kind = present[0];
  return { kind, anchor: String(input[kind]) };
}
var NOGGIN_PROP = {
  type: "string",
  description: "canonical location of the noggin to operate on \u2014 e.g. `~/.noggin.yaml`, `./.noggin.yaml`, `/abs/path.yaml`, or `file:///abs/path.yaml`. Required on every tool call."
};
var KEY_PROP = { type: "string", description: "the item key (the stable identifier in brackets at the end of a row in noggin_show; keys never shift, outline paths like 1.2 are rejected)" };
var TITLE_PROP = { type: "string", description: "item title (one line)" };
var PLACEMENT_PROPS = {
  before: { type: "string", description: "place as sibling before this anchor key" },
  after: { type: "string", description: "place as sibling after this anchor key" },
  into: { type: "string", description: "place as last child of this anchor key" }
};
var CLOSE_FLAGS = {
  force: { type: "boolean", description: "close even if open descendants or open prerequisites exist (leaves them open)" },
  closeAll: { type: "boolean", description: "cascade-close all open descendants first (never closes prerequisites)" }
};
function schemaWithNoggin({ properties = {}, required = [] } = {}) {
  return {
    type: "object",
    required: ["noggin", ...required],
    properties: { noggin: NOGGIN_PROP, ...properties },
    additionalProperties: false
  };
}
function attributionOf(by, byName) {
  return { by, ...byName ? { byName } : {} };
}
function rejectUnknownArguments(tool) {
  const known = Object.keys(tool.inputSchema.properties ?? {});
  const { handler } = tool;
  return {
    ...tool,
    handler: (input, noggin, by, settings2, byName, ctx, byMeta) => {
      const unknown = Object.keys(input ?? {}).filter((k) => !known.includes(k));
      if (unknown.length > 0) {
        const names = unknown.map((k) => `\`${k}\``).join(", ");
        throw new Error(`unknown argument${unknown.length > 1 ? "s" : ""} ${names} for ${tool.name}; valid arguments: ${known.join(", ") || "(none)"}`);
      }
      return handler(input, noggin, by, settings2, byName, ctx, byMeta);
    }
  };
}
var USER_INSTRUCTIONS_SETTING = "agent.instructions";
var USER_SKILLS_SETTING = "agent.skills";
async function skillHandler(input, noggin, _by, settings2, _byName, ctx) {
  if (input.delete !== void 0 && typeof input.delete !== "boolean") {
    throw new Error("delete must be a boolean");
  }
  const isDelete = input.delete === true;
  const isSave = input.body !== void 0 || input.description !== void 0 || input.scope !== void 0 || input.appliesTo !== void 0 || input.renameFrom !== void 0;
  if (isDelete && isSave) {
    throw new Error("delete cannot be combined with body, description, scope, appliesTo, or renameFrom");
  }
  if (!isDelete && !isSave && input.layer !== void 0) {
    throw new Error("layer is only used when saving or deleting a skill");
  }
  if (isSave || isDelete) {
    if (input.layer === "builtin") {
      throw new Error("built-in skills are read-only");
    }
    if (input.layer !== "noggin" && input.layer !== "user") {
      throw new Error(`layer is required when ${isDelete ? "deleting" : "saving"} a skill: "noggin" or "user"`);
    }
    const rawName2 = typeof input.name === "string" ? input.name.trim() : "";
    if (!rawName2) {
      throw new Error(`name is required when ${isDelete ? "deleting" : "saving"} a skill`);
    }
    if (isDelete) {
      if (input.layer === "noggin") {
        const res = await verbs.deleteSkill(noggin, { name: rawName2 }, ctx);
        return { deleted: res.deleted, layer: "noggin" };
      }
      if (!settings2) throw new Error("user skills aren't available in this host");
      const current2 = cloneSkills(settings2.get(USER_SKILLS_SETTING));
      const idx = current2.findIndex((s) => s.name.toLowerCase() === rawName2.toLowerCase());
      if (idx === -1) throw new Error(`no user skill named '${rawName2}'`);
      const [removed] = current2.splice(idx, 1);
      await settings2.set(USER_SKILLS_SETTING, current2);
      return { deleted: removed.name, layer: "user" };
    }
    const normalized = normalizeSkill(
      { name: rawName2, description: input.description, scope: input.scope, appliesTo: input.appliesTo, body: input.body },
      { defaultScope: "noggin" }
    );
    let renameFrom;
    if (input.renameFrom !== void 0) {
      if (typeof input.renameFrom !== "string" || !input.renameFrom.trim()) {
        throw new Error("renameFrom must be a non-empty string when provided");
      }
      renameFrom = input.renameFrom.trim();
    }
    const hidesBuiltin = isBuiltinSkillName(normalized.name);
    if (input.layer === "noggin") {
      await verbs.setSkill(noggin, { ...normalized, ...renameFrom ? { renameFrom } : {} }, ctx);
      return { saved: normalized, layer: "noggin", hidesBuiltin };
    }
    if (!settings2) throw new Error("user skills aren't available in this host");
    const current = cloneSkills(settings2.get(USER_SKILLS_SETTING));
    const nextKey = normalized.name.toLowerCase();
    if (renameFrom) {
      const fromIdx = current.findIndex((s) => s.name.toLowerCase() === renameFrom.toLowerCase());
      if (fromIdx === -1) throw new Error(`no user skill named '${renameFrom}'`);
      const collisionIdx = current.findIndex((s, i) => i !== fromIdx && s.name.toLowerCase() === nextKey);
      if (collisionIdx !== -1) throw new Error(`user skill '${normalized.name}' already exists`);
      current[fromIdx] = normalized;
    } else {
      const existingIdx = current.findIndex((s) => s.name.toLowerCase() === nextKey);
      if (existingIdx !== -1) current[existingIdx] = normalized;
      else current.push(normalized);
    }
    await settings2.set(USER_SKILLS_SETTING, current);
    return { saved: normalized, layer: "user", hidesBuiltin };
  }
  const userSkills = settings2 ? settings2.get(USER_SKILLS_SETTING) : [];
  const skills = resolveSkills({
    nogginSkills: Array.isArray(noggin?.skills) ? noggin.skills : [],
    userSkills: Array.isArray(userSkills) ? userSkills : []
  });
  const rawName = input.name;
  if (rawName === void 0) return { skills };
  if (typeof rawName !== "string") throw new Error("name must be a string");
  const name = rawName.trim();
  if (!name) return { skills };
  const skill = findSkill(name, skills);
  if (!skill) {
    const available = skills.map((s) => s.name).join(", ") || "(none)";
    throw new Error(`unknown skill '${name}'; available skills: ${available}`);
  }
  return { skill };
}
async function instructionsHandler(input, noggin, _by, settings2, _byName, ctx) {
  const hasReplace = input.replace !== void 0;
  const hasAppend = input.append !== void 0;
  if (hasReplace && hasAppend) throw new Error("pass at most one of replace or append");
  if (hasReplace || hasAppend) {
    const text = hasReplace ? input.replace : input.append;
    if (typeof text !== "string") throw new Error(`${hasReplace ? "replace" : "append"} must be a string`);
    if (input.layer === "noggin") {
      await verbs.setInstructions(noggin, { text, append: hasAppend }, ctx);
    } else if (input.layer === "user") {
      if (!settings2) throw new Error("user instructions aren't available in this host");
      if (hasAppend && !text.trim()) throw new Error("append text is required");
      const current = settings2.get(USER_INSTRUCTIONS_SETTING).replace(/\s+$/, "");
      const next = hasAppend ? current ? `${current}

${text}` : text : text.trim() ? text : "";
      await settings2.set(USER_INSTRUCTIONS_SETTING, next);
    } else {
      throw new Error('layer is required with replace or append: "noggin" or "user"');
    }
  }
  return {
    noggin: noggin.instructions,
    ...settings2 ? { user: settings2.get(USER_INSTRUCTIONS_SETTING) } : {}
  };
}
var ATTACHMENT_ITEM_SCHEMA = {
  type: "object",
  required: ["target"],
  properties: {
    target: { type: "string", description: "URL (https://..., file:///...), ~/..., or repo-relative POSIX file path" },
    label: { type: "string", description: "optional single-line display label" }
  },
  additionalProperties: false
};
var ADD_NODE_PROPERTIES = {
  title: TITLE_PROP,
  description: { type: "string", description: "Markdown description: a few plain sentences on why the item exists, what it covers, and where it came from. Give one for every item you add, children included" },
  ref: { type: "string", description: "optional local handle starting with % (e.g. %design) so other items in this add call can list it in prerequisites; discarded after keys are generated" },
  status: { type: "string", enum: ["draft", "pending", "in_progress", "done"], description: "initial status (defaults to pending)" },
  paused: { type: "boolean", description: "create the item paused (refused when status is done)" },
  notes: { type: "array", items: { type: "string" }, description: "initial prose notes to record on the item" },
  attachments: { type: "array", items: ATTACHMENT_ITEM_SCHEMA, description: "files or URLs to attach (deduplicated by target)" },
  prerequisites: { type: "array", items: { type: "string" }, description: "existing item keys or %refs from this add call that must be done first" }
};
var ADD_NODE_SCHEMA = {
  type: "object",
  required: ["title"],
  properties: {
    ...ADD_NODE_PROPERTIES,
    children: {
      type: "array",
      items: { type: "object" },
      description: "nested child items (same shape: title, description, optional ref, status, paused, notes, attachments, prerequisites, children)"
    }
  },
  additionalProperties: false
};
var KNOWN_ADD_NODE_KEYS = /* @__PURE__ */ new Set([...Object.keys(ADD_NODE_PROPERTIES), "children"]);
function normalizeMcpAddNode(raw, pathLabel = "item") {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${pathLabel} must be an object`);
  }
  const unknown = Object.keys(raw).filter((k) => !KNOWN_ADD_NODE_KEYS.has(k));
  if (unknown.length > 0) {
    const names = unknown.map((k) => `\`${k}\``).join(", ");
    throw new Error(`unknown field${unknown.length > 1 ? "s" : ""} ${names} on ${pathLabel}; valid fields: ${[...KNOWN_ADD_NODE_KEYS].join(", ")}`);
  }
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!title) throw new Error(`${pathLabel}: title is required`);
  const out = { title };
  if (raw.description !== void 0) out.description = raw.description;
  if (raw.ref !== void 0) out.ref = raw.ref;
  if (raw.status !== void 0) out.status = raw.status;
  if (raw.paused !== void 0) out.paused = raw.paused;
  if (raw.notes !== void 0) out.notes = raw.notes;
  if (raw.attachments !== void 0) out.attachments = raw.attachments;
  if (raw.prerequisites !== void 0) out.prerequisites = raw.prerequisites;
  if (raw.children !== void 0) {
    if (!Array.isArray(raw.children)) throw new Error(`${pathLabel}.children must be an array`);
    out.children = raw.children.map((c, i) => normalizeMcpAddNode(c, `${pathLabel}.children[${i}]`));
  }
  return out;
}
var CHANGED_ITEM = "Returns the changed item as a one-entry text tree (see noggin_show).";
var changedItem = (data) => formatTarget(data);
var TOOLS = [
  {
    name: "noggin_show",
    description: "Show the tree as text, one row per item: `- <path> <state> <title> [<key>]`, children indented two spaces under their parent. States: \u25CC draft, \u25CB ready, \u2296 waiting on a prerequisite, \u25D1 in progress, \u29B7 paused, \u2713 done, \u2339 archived. A link row ends `[<link key> \u2192 <item key>]`. An item's prerequisites, attachments, prose notes (with withNotes), or full structured history (with withHistory) are listed under it. An empty result means the noggin has no items. Without a key: the whole tree, fully expanded. With a key: that item in context (spine + peers + first-level children). Use includeStates / excludeStates to filter by state. Look before your first change in a chat (or when a user names an outline path like 1.2), so you have the stable item keys.",
    inputSchema: schemaWithNoggin({
      properties: {
        key: KEY_PROP,
        noChildren: { type: "boolean", description: "omit first-level children of the target" },
        withSiblings: { type: "boolean", description: "also include ancestor sibling rows at every depth" },
        withDescendants: { type: "boolean", description: "expand the target subtree recursively" },
        withAll: { type: "boolean", description: "shorthand for withSiblings + withDescendants" },
        withDescriptions: { type: "boolean", description: "include item descriptions: for the target and everything under it, or for every item without a key (also included with withNotes / withHistory)" },
        withNotes: { type: "boolean", description: "include prose notes (and descriptions): for the target and everything under it, or for every item without a key" },
        withHistory: { type: "boolean", description: "include full structured history (notes + audit events + descriptions): for the target and everything under it, or for every item without a key; supersedes withNotes" },
        includeStates: {
          type: "array",
          items: { type: "string", enum: ["draft", "ready", "waiting", "in_progress", "paused", "done", "archived"] },
          description: "keep only items in these projected states (plus ancestors needed as path context)"
        },
        excludeStates: {
          type: "array",
          items: { type: "string", enum: ["draft", "ready", "waiting", "in_progress", "paused", "done", "archived"] },
          description: "omit items in these projected states (unless needed as path context for a matching descendant)"
        }
      }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => verbs.show(noggin, {
      key: input.key,
      includeChildren: input.noChildren === true ? false : void 0,
      withSiblings: input.withSiblings === true || input.withAll === true,
      withDescendants: input.withDescendants === true || input.withAll === true,
      withDescriptions: input.withDescriptions === true,
      withNotes: input.withNotes === true,
      withHistory: input.withHistory === true,
      ...input.includeStates !== void 0 ? { includeStates: input.includeStates } : {},
      ...input.excludeStates !== void 0 ? { excludeStates: input.excludeStates } : {},
      ...attributionOf(by, byName)
    }, ctx),
    format: (data, input) => formatTree(data, {
      descriptions: input.withDescriptions === true,
      notes: input.withNotes === true,
      history: input.withHistory === true
    })
  },
  {
    name: "noggin_add",
    description: "Add one or more items (optionally nested subtrees with rich initial fields) in a single atomic call. Give every item, children included, a `description` saying why it exists, what it covers, and where it came from; a title alone means little once this chat is gone. Pass top-level `title` and `description` (plus optional `children`, `status`, `paused`, `notes`, `attachments`, `prerequisites`, `ref`) for a single item or subtree, OR pass `items` (mutually exclusive with top-level item fields) to insert multiple sibling items/subtrees in order. Without before/after/into it goes at the end of the top level; pass into=<key> to add under an existing item. Use `%ref` handles (starting with `%`, e.g. `%step1`) to wire prerequisites between items created in the same call. Prefer one bulk call over repeated single adds when creating a subtree or multiple siblings. Use without being asked for work that outlives the chat, needs a human (a decision, input, or review), changes the shape of the work, or blocks or is blocked by something; put it under the most closely related item. Execution steps stay in your own todo list; when unsure, add a note instead. Returns the added item(s) and their full added subtree(s) as a text tree (see noggin_show).",
    inputSchema: schemaWithNoggin({
      properties: {
        ...ADD_NODE_PROPERTIES,
        children: {
          type: "array",
          items: ADD_NODE_SCHEMA,
          description: "nested child items to create under this item in order"
        },
        items: {
          type: "array",
          items: ADD_NODE_SCHEMA,
          description: "sibling items (each optionally with nested children) to create in order at the placement; mutually exclusive with top-level item fields"
        },
        ...PLACEMENT_PROPS
      }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const placement = placementFrom(input, { required: false });
      const attr = attributionOf(by, byName);
      if (input.items !== void 0) {
        for (const k of KNOWN_ADD_NODE_KEYS) {
          if (input[k] !== void 0) {
            throw new Error("items cannot be combined with top-level item fields");
          }
        }
        if (!Array.isArray(input.items) || input.items.length === 0) {
          throw new Error("items must be a non-empty array");
        }
        const items = input.items.map((node2, i) => normalizeMcpAddNode(node2, `items[${i}]`));
        return verbs.add(noggin, { items, placement, ...attr }, ctx);
      }
      const title = typeof input.title === "string" ? input.title.trim() : "";
      if (!title) throw new Error("title is required");
      const node = { title };
      if (input.description !== void 0) node.description = input.description;
      if (input.ref !== void 0) node.ref = input.ref;
      if (input.status !== void 0) node.status = input.status;
      if (input.paused !== void 0) node.paused = input.paused;
      if (input.notes !== void 0) node.notes = input.notes;
      if (input.attachments !== void 0) node.attachments = input.attachments;
      if (input.prerequisites !== void 0) node.prerequisites = input.prerequisites;
      if (input.children !== void 0) {
        if (!Array.isArray(input.children)) throw new Error("children must be an array");
        node.children = input.children.map((c, i) => normalizeMcpAddNode(c, `children[${i}]`));
      }
      return verbs.add(noggin, { ...node, placement, ...attr }, ctx);
    },
    format: (data) => formatAddResult(data)
  },
  {
    name: "noggin_done",
    description: `Mark an item done (appends a "closed" note). Idempotent. Use when you finish the work an item tracks; add a closing note only if the outcome isn't obvious from the title. ${CHANGED_ITEM}`,
    inputSchema: schemaWithNoggin({
      required: ["key"],
      properties: { key: KEY_PROP, ...CLOSE_FLAGS }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => verbs.done(noggin, {
      key: input.key,
      force: input.force === true,
      closeAll: input.closeAll === true,
      ...attributionOf(by, byName)
    }, ctx),
    format: changedItem
  },
  {
    name: "noggin_edit",
    description: `Idempotent mutation of an item's status, pause, archive, title, description, prerequisites (items that must be done before it), and/or attachments (files or URLs). status: draft, pending (not started), in_progress, or done (closes like noggin_done). paused: true sets the item aside until resumed (false), keeping its status. archived: true shelves the item in place until unarchived (false), keeping its status; pass subtree=true to apply to descendants too, or force=true to archive a parent alone despite unarchived descendants. Pass at least one of status, paused, archived, title, description, addPrerequisites, removePrerequisites, addAttachments, or removeAttachments. Set in_progress when you start work on an item. When you're stuck on the user or something external, add that as an item and make it a prerequisite here. ${CHANGED_ITEM}`,
    inputSchema: schemaWithNoggin({
      required: ["key"],
      properties: {
        key: KEY_PROP,
        status: { type: "string", enum: ["draft", "pending", "in_progress", "done"], description: "new status" },
        paused: { type: "boolean", description: "true pauses the item, false resumes it; a done item can't be paused" },
        archived: { type: "boolean", description: "true archives the item, false unarchives it; leaves status and pause intact" },
        subtree: { type: "boolean", description: "apply archived to descendants too (only valid with archived)" },
        title: { type: "string", description: "new title (rename)" },
        description: { type: "string", description: "multi-line Markdown description for the item (pass empty string to clear)" },
        addPrerequisites: {
          type: "array",
          items: { type: "string" },
          description: "keys of items that must be done before this one (a link key adds the linked item); loops are refused"
        },
        removePrerequisites: {
          type: "array",
          items: { type: "string" },
          description: "keys of prerequisites to remove (applied before adds)"
        },
        addAttachments: {
          type: "array",
          items: {
            type: "object",
            required: ["target"],
            properties: {
              target: { type: "string", description: "URL (https://..., file:///...), ~/..., or repo-relative POSIX file path" },
              label: { type: "string", description: "optional single-line display label" }
            },
            additionalProperties: false
          },
          description: "files or URLs to attach (deduplicated by target; re-adding with a label updates it)"
        },
        removeAttachments: {
          type: "array",
          items: { type: "string" },
          description: "attachment target strings to remove (applied before adds)"
        },
        ...CLOSE_FLAGS
      }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const hasStatus2 = input.status !== void 0;
      const hasPaused = typeof input.paused === "boolean";
      const hasArchived = typeof input.archived === "boolean";
      const rawTitle = typeof input.title === "string" ? input.title : void 0;
      const hasTitle = typeof rawTitle === "string" && rawTitle.trim() !== "";
      const hasDescription = typeof input.description === "string";
      const hasPrerequisites = (input.addPrerequisites?.length ?? 0) > 0 || (input.removePrerequisites?.length ?? 0) > 0;
      const hasAttachments = (input.addAttachments?.length ?? 0) > 0 || (input.removeAttachments?.length ?? 0) > 0;
      if (!hasStatus2 && !hasPaused && !hasArchived && !hasTitle && !hasDescription && !hasPrerequisites && !hasAttachments) {
        throw new Error("pass at least one of status, paused, archived, title, description, addPrerequisites, removePrerequisites, addAttachments, or removeAttachments");
      }
      return verbs.edit(noggin, {
        key: input.key,
        status: input.status,
        paused: hasPaused ? input.paused : void 0,
        archived: hasArchived ? input.archived : void 0,
        subtree: input.subtree === true,
        title: hasTitle ? rawTitle : void 0,
        description: hasDescription ? input.description : void 0,
        addPrerequisites: input.addPrerequisites,
        removePrerequisites: input.removePrerequisites,
        addAttachments: input.addAttachments,
        removeAttachments: input.removeAttachments,
        force: input.force === true,
        closeAll: input.closeAll === true,
        ...attributionOf(by, byName)
      }, ctx);
    },
    format: changedItem
  },
  {
    name: "noggin_note",
    description: `Append a timestamped note to an item. Use when you learn something about it (a decision, a finding, an approach ruled out), and for a handoff note when you leave it partway through. ${CHANGED_ITEM}`,
    inputSchema: schemaWithNoggin({
      required: ["key", "text"],
      properties: {
        key: KEY_PROP,
        text: { type: "string", description: "note body (free-form)" }
      }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const text = String(input.text ?? "");
      if (!text.trim()) throw new Error("text is required");
      return verbs.note(noggin, { key: input.key, text, ...attributionOf(by, byName) }, ctx);
    },
    format: changedItem
  },
  {
    name: "noggin_move",
    description: `Relocate an item. Exactly one of before/after/into is required. ${CHANGED_ITEM}`,
    inputSchema: schemaWithNoggin({
      required: ["key"],
      properties: { key: KEY_PROP, ...PLACEMENT_PROPS }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => verbs.move(noggin, {
      key: input.key,
      placement: placementFrom(input, { required: true }),
      ...attributionOf(by, byName)
    }, ctx),
    format: changedItem
  },
  {
    name: "noggin_delete",
    description: "Remove an item, or remove a link (deleting a link removes only that placement). Pass recursive=true if the item has descendants. Deleting an item also removes every link to it or to anything under it. Ask the user first before deleting an item that has notes or children. Returns one sentence saying what was deleted.",
    inputSchema: schemaWithNoggin({
      required: ["key"],
      properties: {
        key: KEY_PROP,
        recursive: { type: "boolean", description: "also delete descendants" }
      }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const k = String(input.key ?? "").trim();
      if (!k) throw new Error("key is required");
      return verbs.delete(noggin, { key: k, recursive: input.recursive === true, ...attributionOf(by, byName) }, ctx);
    },
    format: (data) => formatDeleteResult(data)
  },
  {
    name: "noggin_link",
    description: `Show an existing item in a second place: a link is the same item, not a copy. Default placement is the end of the top level. Remove a link with noggin_delete on the link's key. Returns the new link as a one-entry text tree.`,
    inputSchema: schemaWithNoggin({
      required: ["key"],
      properties: {
        key: { type: "string", description: "key of the item to link to (a link key links to its target item)" },
        ...PLACEMENT_PROPS
      }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const k = String(input.key ?? "").trim();
      if (!k) throw new Error("key is required");
      return verbs.link(noggin, { key: k, placement: placementFrom(input, { required: false }), ...attributionOf(by, byName) }, ctx);
    },
    format: changedItem
  },
  {
    name: "noggin_title",
    description: "Read, set, or clear this noggin's optional single-line display title. Omit `set` to read the current title; pass `set` to update it (an empty string clears it).",
    inputSchema: schemaWithNoggin({
      properties: {
        set: { type: "string", description: "new single-line title for the noggin; an empty string clears it" }
      }
    }),
    handler: async (input, noggin, _by, _settings, _byName, ctx) => {
      if (input.set !== void 0) {
        if (typeof input.set !== "string") throw new Error("set must be a string");
        return verbs.setTitle(noggin, { title: input.set }, ctx);
      }
      return { title: noggin.title || "" };
    },
    format: (data) => data.title || "(no title)"
  },
  {
    name: "noggin_instructions",
    description: "Read or change the instructions (markdown) for how agents keep noggins up to date. Two layers: `noggin` (this noggin's own, stored in the noggin file) and `user` (the user's, for all their noggins). With neither replace nor append, returns both layers. With one of them, changes the named layer and returns both. When the user corrects how you keep the noggin, append the lesson to the `noggin` layer; use `user` only when they say it applies everywhere.",
    inputSchema: schemaWithNoggin({
      properties: {
        layer: { type: "string", enum: ["noggin", "user"], description: "which layer to change; required with replace or append" },
        replace: { type: "string", description: "replace the layer's instructions with this markdown; an empty string clears them" },
        append: { type: "string", description: "add this markdown to the layer as a new paragraph" }
      }
    }),
    handler: instructionsHandler,
    format: (data) => JSON.stringify(data, null, 2)
  },
  {
    name: "noggin_skill",
    description: "List available noggin skills, load one skill's full instructions, or (only when the user explicitly asks) save or delete custom skills in the `noggin` or `user` layer. Omit `name` to list all skills resolved across This noggin > All my noggins > Built-in. Pass `name` alone to load a skill's recipe. Pass `layer`, `name`, and `body` (plus optional `description`, `scope`, `appliesTo`, `renameFrom`) to create/update a custom skill, or `layer`, `name`, and `delete: true` to remove one. Built-in skills are read-only.",
    inputSchema: schemaWithNoggin({
      properties: {
        name: { type: "string", description: "skill name (lowercase kebab-case, e.g. `status`, `plan`, `build`, `validate`, `close`, `explain`, or a custom name); omit to list available skills" },
        layer: { type: "string", enum: ["noggin", "user"], description: "target layer when saving or deleting a custom skill (`noggin` for this noggin, `user` for all your noggins); omit when reading" },
        description: { type: "string", description: "single-line summary shown in menus and skill catalogs (when saving)" },
        scope: { type: "string", enum: ["noggin", "item", "both"], description: "where the skill can be invoked when saving (defaults to `noggin`)" },
        appliesTo: {
          type: "object",
          additionalProperties: false,
          description: "which items the skill is offered on (when saving; needs scope `item` or `both`). Leave out a condition that doesn't matter; every condition given must match. Saving replaces the whole skill, so pass this again to keep it",
          properties: {
            status: { type: "array", items: { type: "string", enum: ["draft", "pending", "in_progress", "done"] }, description: "the item has one of these statuses" },
            waiting: { type: "boolean", description: "whether the item has a prerequisite that isn't done, whatever its status" },
            paused: { type: "boolean", description: "whether the item is paused" },
            archived: { type: "boolean", description: "whether the item is archived" }
          }
        },
        body: { type: "string", description: "markdown instructions for the skill (required when saving)" },
        renameFrom: { type: "string", description: "existing skill name in `layer` to rename in place while preserving order (when saving)" },
        delete: { type: "boolean", description: "set true (with `layer` and `name`) to delete a custom skill" }
      }
    }),
    handler: skillHandler,
    format: (data) => {
      if (data.saved) {
        const where = data.layer === "user" ? "all my noggins" : "this noggin";
        const base = `Saved skill \`${data.saved.name}\` (${where}, scope: ${formatSkillReach(data.saved)}).`;
        return data.hidesBuiltin ? `${base}
Warning: \`${data.saved.name}\` has the same name as a built-in skill and hides it until deleted or renamed.` : base;
      }
      if (data.deleted) {
        const where = data.layer === "user" ? "all my noggins" : "this noggin";
        return `Deleted skill \`${data.deleted}\` from ${where}.`;
      }
      if (data.skill) return formatSkillMarkdown(data.skill);
      if (!data.skills?.length) return "(no skills available)";
      return data.skills.map((s) => `- ${s.name} (${s.layer}, scope: ${formatSkillReach(s)}) \u2014 ${s.description}`).join("\n");
    }
  },
  {
    name: "noggin_where",
    description: "Return the canonical location string of the given noggin (echoes back the `noggin` parameter, useful for confirming the value the server interpreted).",
    inputSchema: schemaWithNoggin(),
    handler: (_input, noggin) => noggin.describe(),
    format: (data) => String(data)
  },
  {
    name: "noggin_copy",
    description: "Append every item from `from` into `to` (whole-noggin, append-only). New keys are generated; notes, status, pause, and createdAt timestamps are preserved verbatim. Use to migrate a noggin between locations or duplicate a tree under one root.",
    inputSchema: {
      type: "object",
      required: ["from", "to"],
      properties: {
        from: { type: "string", description: "canonical location of the SOURCE noggin (read-only)" },
        to: { type: "string", description: "canonical location of the DESTINATION noggin (mutated)" }
      },
      additionalProperties: false
    },
    // Two noggins, neither of them the standard `noggin` arg, so we
    // bypass the single-noggin dispatch path and open both ourselves.
    skipNoggin: true,
    handler: async (input, _noggin, by, _settings, byName) => {
      const fromLoc = typeof input.from === "string" ? input.from.trim() : "";
      const toLoc = typeof input.to === "string" ? input.to.trim() : "";
      if (!fromLoc) throw new Error("`from` is required: the source noggin location");
      if (!toLoc) throw new Error("`to` is required: the destination noggin location");
      const source = await openNogginByLocation(fromLoc);
      const dest = await openNogginByLocation(toLoc);
      return verbs.copy(source, dest, attributionOf(by, byName));
    },
    format: (data) => `Copied ${data.copied} item${data.copied === 1 ? "" : "s"}.`
  },
  {
    name: "noggin_notify",
    description: "Post (or dismiss) an asynchronous notification from this chat, shown in the noggin canvas \u2014 attached directly under an item (when `itemKey` is given) or at the noggin level (when omitted). Use whenever a skill or task finishes for user review/wrap-up, surfaces an actionable result, or hits a decision fork \u2014 whether this is a main chat or a nested one; post the notification and end your turn cleanly. Reserve it for real outcomes and checkpoints; progress goes on the running card instead. Pass `choices` for quick-reply buttons or direct wrap-up actions (`reply`, `close_item`, `archive_session`, `close_and_archive`), and `fields` to ask several questions, let the user pick several answers, or offer more than 6. The answer arrives as the user's next message, or pass `wait: true` to get it as this call's result. It stays up until the user answers or dismisses it, or you replace or clear it. Pass `dismiss: true` to clear prior pending notifications from this chat. Pass `running: true` instead to show that you're working: it puts up or updates a quiet running card that clears by itself when your work ends. Use it when the user typed a request about an item and you start on it, and to post a one-line status (`summary`) with your first tool call and then about every two minutes during any work that has a running card, including skills and replies sent from the noggin.",
    inputSchema: schemaWithNoggin({
      properties: {
        itemKey: { type: "string", description: "optional item key to anchor this notification under; omit for a noggin-level notification" },
        summary: { type: "string", description: "single-line headline shown on the collapsed notification bar (required unless `dismiss` or `running`). With `running: true`, one line on what's done and what you're doing now; it replaces the last one. Always pass it, from the first call on: until you do, the card says only \"Working\". At the start, say what you're looking into or about to do, specific to the request" },
        body: { type: "string", description: "optional short Markdown detail shown when the user expands the notification card" },
        choices: {
          type: "array",
          maxItems: 6,
          description: "optional quick action/reply buttons (up to 6; with more, nothing is posted and you get an error)",
          items: {
            type: "object",
            properties: {
              label: { type: "string", description: 'short button label. Required for `reply`. Leave it out for the other actions, whose labels are fixed: "Done" (`close_item`), "Archive" (`archive_session`), "Done & Archive" (`close_and_archive`)' },
              description: { type: "string", description: "what will happen if the user clicks this, shown as the button's tooltip. Give one for every `reply` whose label doesn't fully say what you'll do. The other actions have a default one" },
              action: {
                type: "string",
                enum: ["reply", "close_item", "archive_session", "close_and_archive"],
                description: "what clicking this button does (defaults to `reply` \u2014 sends `reply ?? label` back to this chat; `close_item` marks `itemKey` done; `archive_session` archives this chat, or the whole session with its nested chats when this is its main chat; `close_and_archive` does both)"
              },
              reply: { type: "string", description: "optional custom message sent back to this chat when `action` is `reply` (defaults to `label`)" },
              primary: { type: "boolean", description: "mark the single recommended button to surface on the collapsed 1-row bar" }
            },
            additionalProperties: false
          }
        },
        fields: {
          type: "array",
          description: "optional questions, in order, with no limit. The user can leave any unanswered, and answer all but `text` in their own words. One `select` with up to 6 options, or one `boolean`, shows as buttons; anything else shows as a form. Can be combined with `choices`",
          items: {
            type: "object",
            required: ["name", "type"],
            properties: {
              name: { type: "string", description: "names the answer; unique within `fields`" },
              type: { type: "string", enum: ["select", "multiselect", "boolean", "text", "number"], description: "`select`: pick one of `options`. `multiselect`: pick any number of them. `boolean`: yes or no" },
              label: { type: "string", description: "the question, shown instead of `name`" },
              description: { type: "string", description: "help text shown with it" },
              options: {
                type: "array",
                description: "suggested answers. Required for `select` and `multiselect`",
                items: {
                  type: "object",
                  required: ["value"],
                  properties: {
                    value: { type: "string", description: "the answer you get if the user picks this" },
                    label: { type: "string", description: "shown instead of `value`" },
                    description: { type: "string", description: "what picking it means, when the label doesn't fully say" }
                  },
                  additionalProperties: false
                }
              },
              default: { description: "answer filled in to begin with: an option's `value`, a list of them for `multiselect`, true or false, text, or a number. With buttons, it's the highlighted one" }
            },
            additionalProperties: false
          }
        },
        wait: { type: "boolean", description: "set true to wait for the user, and get the answer as this call's result instead of as their next message. Only when you can't usefully end your turn. Never replaces another notification" },
        allowReply: { type: "boolean", description: 'show a freeform "Reply to chat\u2026" input inside the expanded card (defaults to true; set false for pure FYI notifications)' },
        replace: { type: "boolean", description: "replace any earlier pending notification from this chat for the same `(noggin, itemKey)` (defaults to true)" },
        dismiss: { type: "boolean", description: "set true to dismiss this chat's pending notification(s) instead of posting" },
        id: { type: "string", description: "optional specific notification id to dismiss (only with `dismiss: true`)" },
        running: { type: "boolean", description: "set true to show that you're working on `itemKey` (or on the noggin as a whole, without one) instead of posting a notification, or to update the `summary` shown there. Skills and replies sent from the noggin show their card by themselves, but still need progress updates. Combine with `dismiss: true` when the user has just answered your notification there" },
        skill: { type: "string", description: "with `running: true`: the noggin skill you're running, if any; it names the card" }
      }
    }),
    handler: async (input, noggin, by, _settings, byName, ctx, byMeta) => {
      const store = ctx?.notifications;
      if (!store) throw new Error("notifications are not available in this host");
      const itemKey = typeof input.itemKey === "string" && input.itemKey.trim() ? input.itemKey.trim() : void 0;
      if (input.dismiss === true) {
        const id = typeof input.id === "string" && input.id.trim() ? input.id.trim() : void 0;
        const result = await store.dismiss({
          ...id ? { id } : {},
          kind: "notification",
          nogginUri: noggin.location,
          collaboratorId: by,
          ..."itemKey" in input ? { itemKey: itemKey ?? null } : {},
          ...id ? {} : { keepWaiting: true }
        });
        if (input.running !== true) return { kind: "dismissed", ...result };
      }
      const summary = typeof input.summary === "string" ? input.summary.replace(/[\r\n]+/g, " ").trim() : "";
      if (input.running === true) {
        if (itemKey && !noggin.findByKey(itemKey)) throw new Error(`item '${itemKey}' not found in ${noggin.location}`);
        if (typeof ctx.declareRunning !== "function") return { kind: "running-unsupported" };
        await ctx.declareRunning({
          nogginUri: noggin.location,
          ...itemKey ? { itemKey } : {},
          chat: {
            collaboratorId: by,
            ...byName ? { collaboratorName: byName } : {},
            ...byMeta?.sessionLink ? { sessionLink: byMeta.sessionLink } : {},
            ...typeof byMeta?.isNestedSession === "boolean" ? { isNestedSession: byMeta.isNestedSession } : {}
          },
          summary,
          skillName: typeof input.skill === "string" ? input.skill : void 0
        });
        return { kind: "running", ...itemKey ? { itemKey } : {} };
      }
      if (!summary) throw new Error("`summary` is required when posting a notification (or pass `dismiss: true`)");
      if (itemKey && !noggin.findByKey(itemKey)) {
        throw new Error(`item '${itemKey}' not found in ${noggin.location}`);
      }
      if (input.wait === true && input.allowReply === false && !input.choices?.length && !input.fields?.length) {
        throw new Error("`wait` needs something the user can answer: `fields`, `choices`, or a reply");
      }
      const wait = input.wait === true ? ctx.waitAs : void 0;
      const notification = await store.post({
        nogginUri: noggin.location,
        ...itemKey ? { itemKey } : {},
        collaboratorId: by,
        ...byName ? { collaboratorName: byName } : {},
        ...byMeta?.sessionLink ? { sessionLink: byMeta.sessionLink } : {},
        ...typeof byMeta?.isNestedSession === "boolean" ? { isNestedSession: byMeta.isNestedSession } : {},
        summary,
        ...typeof input.body === "string" && input.body.trim() ? { body: input.body.trim() } : {},
        ...Array.isArray(input.choices) ? { choices: input.choices } : {},
        ...input.fields !== void 0 ? { fields: input.fields } : {},
        ...wait ? { wait } : {},
        ...typeof input.allowReply === "boolean" ? { allowReply: input.allowReply } : {},
        ...typeof input.replace === "boolean" ? { replace: input.replace } : {}
      });
      if (!wait) ctx.onPosted?.({ nogginUri: noggin.location, ...itemKey ? { itemKey } : {}, within: ancestorKeys(noggin, itemKey) });
      return { kind: "posted", notification, ...input.wait === true ? { waiting: Boolean(wait) } : {} };
    },
    format: (data) => {
      if (data.kind === "dismissed") {
        const n = data.dismissedIds?.length ?? 0;
        return n === 0 ? "No matching pending notifications to dismiss." : `Dismissed ${n} notification${n === 1 ? "" : "s"}.`;
      }
      if (data.kind === "running") return `Showing ${data.itemKey ? `item ${data.itemKey}` : "the noggin"} as running until your work ends.`;
      if (data.kind === "running-unsupported") return "This host can't show running cards. Carry on without one, and don't post progress.";
      const ntf = data.notification;
      const scope = ntf.itemKey ? `item ${ntf.itemKey}` : "noggin";
      const posted = `Posted notification ${ntf.id} on ${scope}: "${ntf.summary}"`;
      return data.waiting === false ? `${posted}

This host can't wait for the answer, so don't expect one from this call.` : posted;
    }
  },
  {
    name: "noggin_providers",
    description: "List providers registered in this MCP server (e.g. file://). Useful for discovering what location forms the server accepts.",
    // No `noggin` param: this verb introspects the server itself, not a noggin.
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: () => providers.list(),
    format: (data) => data.map((p) => `${p.scheme}://`).join("\n"),
    skipNoggin: true
  }
].map(rejectUnknownArguments);
function ancestorKeys(noggin, key) {
  const keys = [];
  for (let at = key && noggin.findByKey(key)?.parentKey; at; at = noggin.findByKey(at)?.parentKey) keys.push(at);
  return keys;
}
var verbOf = (name) => name.replace(/^noggin_/, "").replace(/_/g, "-");
function activityOf(tool, input, noggin) {
  const seenAt = (/* @__PURE__ */ new Date()).toISOString();
  const entry = tool.name === "noggin_show" && typeof input?.key === "string" ? noggin?.findByKey(input.key.trim()) : null;
  return {
    seenAt,
    ...entry ? { reading: { nogginUri: noggin.location, key: entry.linkTo ?? entry.key, at: seenAt } } : {}
  };
}
function toolResultText(tool, data, input = {}) {
  return tool.format ? tool.format(data, input) : JSON.stringify(data, null, 2);
}
function toolErrorText(name, error) {
  const verb = verbOf(name);
  const { error: e } = formatError({ verb, error });
  return formatErrorText({ ...e, message: mcpErrorMessage({ verb, ...e }) });
}

// identity/index.mjs
import fs4 from "node:fs";
import os4 from "node:os";
import path5 from "node:path";
import { fileURLToPath } from "node:url";

// identity/accounts.mjs
import fs3 from "node:fs/promises";
import os2 from "node:os";
import path3 from "node:path";
var HOST = "github.com";
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return void 0;
  }
}
var lines = (text) => (text ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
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
  const folder = await fs3.mkdtemp(path3.join(os2.tmpdir(), "noggin-gh-"));
  try {
    await fs3.writeFile(path3.join(folder, "config.yml"), 'version: "1"\n');
    await fs3.writeFile(path3.join(folder, "hosts.yml"), [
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
    await fs3.rm(folder, { recursive: true, force: true }).catch(() => {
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
    name = os2.userInfo().username;
  } catch {
    name = process.env.USERNAME ?? process.env.USER;
  }
  name ||= "person";
  const label = `${name}@${os2.hostname()}`;
  return { id: `person:local/${label.toLowerCase().replace(/\s+/g, "-")}`, label, name };
}

// identity/run-command.mjs
import { spawn } from "node:child_process";
import os3 from "node:os";
import path4 from "node:path";
var LIMIT_MS = 2e4;
function withUsualFolders(env) {
  if (process.platform === "win32") return env;
  const folders = (env.PATH ?? "").split(path4.delimiter);
  const missing = ["/opt/homebrew/bin", "/usr/local/bin"].filter((folder) => !folders.includes(folder));
  return { ...env, PATH: [...folders, ...missing].filter(Boolean).join(path4.delimiter) };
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
      cwd: os3.homedir(),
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
      finish(void 0);
    }, LIMIT_MS);
    const onAbort = () => {
      stop(child, viaShell);
      finish(void 0, signal.reason);
    };
    let isFinished = false;
    function finish(output, error) {
      if (isFinished) return;
      isFinished = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (error) reject(error);
      else resolve(output);
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.on("error", () => finish(void 0));
    child.on("close", (code) => finish(code === 0 ? Buffer.concat(chunks).toString("utf8") : void 0));
  });
}

// identity/index.mjs
var LOOKUPS = { git: findGit, github: findGitHub, entra: findEntra };
var ACCOUNT_SOURCES = Object.freeze(Object.keys(LOOKUPS));
var SOURCE_OF_KIND = { email: "git", github: "github", entra: "entra" };
var kindOf = (id) => /^person:([a-z]+)\/./.exec(id)?.[1];
function folderOf(location) {
  let file;
  try {
    if (/^file:/i.test(location)) file = fileURLToPath(location);
    else if (path5.isAbsolute(location)) file = location;
  } catch {
  }
  if (!file) return os4.homedir();
  let folder = path5.dirname(file);
  while (!fs4.existsSync(folder)) {
    const parent = path5.dirname(folder);
    if (parent === folder) return os4.homedir();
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

// settings/src/file-store.ts
import fs5 from "node:fs";
import os5 from "node:os";
import path6 from "node:path";

// settings/src/definitions.ts
var SETTINGS = {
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
function isSettingId(id) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(SETTINGS, id);
}
var SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
var SKILL_LINE_BREAK_RE = /[\r\n]/;
var APPLIES_TO_STATUSES2 = ["draft", "pending", "in_progress", "done"];
var APPLIES_TO_FLAGS2 = ["waiting", "paused", "archived"];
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

// settings/src/errors.ts
var NogginSettingsError = class extends Error {
  code;
  constructor(code, message, options) {
    super(message, options);
    this.name = "NogginSettingsError";
    this.code = code;
  }
};

// settings/src/document.ts
var SETTINGS_FORMAT = "noggin-settings";
var SETTINGS_FORMAT_VERSION = 1;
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

// settings/src/normalize.ts
var WINDOWS_DRIVE_PATH = /^[A-Za-z]:[\\/]/;
var UNC_PATH = /^[\\/]{2}[^\\/]/;
var SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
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
function isNogginUri(value) {
  return typeof value === "string" && /^[a-z][a-z0-9+.-]*:\/\/\S/i.test(value);
}
function fileUrl(slashedPath) {
  const prefix = slashedPath.startsWith("//") ? "file:" : slashedPath.startsWith("/") ? "file://" : "file:///";
  return lowercaseDrive(new URL(prefix + slashedPath).href);
}
function lowercaseDrive(href) {
  return href.replace(/^file:\/\/\/([A-Za-z]):/, (_m, drive) => `file:///${drive.toLowerCase()}:`);
}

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
function settingsSnapshot(store, noggin) {
  const kind = noggin === void 0 ? "global" : "noggin";
  const values = {};
  for (const def of Object.values(SETTINGS)) {
    if (def.kind === kind) values[def.id] = store.get(def.id, noggin);
  }
  return values;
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

// settings/src/file-store.ts
function defaultSettingsPath(env = process.env) {
  const home = env.NOGGIN_HOME?.trim() || path6.join(os5.homedir(), ".noggin");
  return path6.resolve(home, "settings.json");
}
function openFileSettingsStore(opts = {}) {
  const file = path6.resolve(opts.path ?? defaultSettingsPath());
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
    normalize: (location) => nogginSettingsKey(isUrlOrAbsolute(location) ? location : path6.resolve(location)),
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
  return path6.isAbsolute(location) || /^[A-Za-z][A-Za-z0-9+.-]+:/.test(location);
}
function parse(bytes, file) {
  return bytes && parseSettingsDocument(new TextDecoder().decode(bytes), file);
}
function readAsItIs(file) {
  try {
    return parse(fs5.readFileSync(file), file) ?? void 0;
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

// settings/src/notifications.ts
var NOTIFICATIONS_FORMAT = "noggin-notifications";
var NOTIFICATIONS_VERSION = 1;
var MAX_STORED_NOTIFICATIONS = 200;
var MAX_NOTIFICATION_CHOICES = 6;
var VALID_ACTIONS = /* @__PURE__ */ new Set([
  "reply",
  "close_item",
  "archive_session",
  "close_and_archive"
]);
var BUILT_IN_NOTIFICATION_ACTIONS = {
  close_item: {
    label: "Done",
    description: "Mark this item done"
  },
  archive_session: {
    label: "Archive",
    description: "Archive the chat that sent this",
    mainChatDescription: "Archive the chat that sent this, and any chats nested under it"
  },
  close_and_archive: {
    label: "Done & Archive",
    description: "Mark this item done, then archive the chat that sent this",
    mainChatDescription: "Mark this item done, then archive the chat that sent this and any chats nested under it"
  }
};
function normalizeNotificationUri(uri) {
  const trimmed3 = String(uri ?? "").trim();
  if (!trimmed3) return "";
  return nogginSettingsKey(trimmed3);
}
function cleanSingleLine(value) {
  if (typeof value !== "string") return "";
  return value.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}
function cleanMultiline(value) {
  if (typeof value !== "string") return void 0;
  const trimmed3 = value.trim();
  return trimmed3 || void 0;
}
function choiceAction(rec) {
  const action = typeof rec.action === "string" ? rec.action.trim() : "reply";
  return VALID_ACTIONS.has(action) ? action : "reply";
}
function checkPostedChoices(raw) {
  if (!Array.isArray(raw)) return;
  if (raw.length > MAX_NOTIFICATION_CHOICES) {
    throw new Error(`a notification can have at most ${MAX_NOTIFICATION_CHOICES} choices, but this one has ${raw.length}. Nothing was posted: post it again with ${MAX_NOTIFICATION_CHOICES} or fewer`);
  }
  raw.forEach((entry, i) => {
    const rec = entry && typeof entry === "object" ? entry : {};
    if (choiceAction(rec) === "reply" && !cleanSingleLine(rec.label)) {
      throw new Error(`choice ${i + 1} is a reply, so it needs a \`label\`. Nothing was posted`);
    }
  });
}
function normalizeChoices(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return void 0;
  const out = [];
  let sawPrimary = false;
  for (let i = 0; i < raw.length && out.length < MAX_NOTIFICATION_CHOICES; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== "object") continue;
    const rec = entry;
    const action = choiceAction(rec);
    const label = action === "reply" ? cleanSingleLine(rec.label) : BUILT_IN_NOTIFICATION_ACTIONS[action].label;
    if (!label) continue;
    const description = cleanMultiline(rec.description);
    const id = cleanSingleLine(rec.id) || `c-${out.length + 1}`;
    const reply = action === "reply" ? cleanMultiline(rec.reply) : void 0;
    const primary = rec.primary === true && !sawPrimary;
    if (primary) sawPrimary = true;
    out.push({
      id,
      label,
      ...description ? { description } : {},
      action,
      ...reply ? { reply } : {},
      ...primary ? { primary: true } : {}
    });
  }
  return out.length > 0 ? out : void 0;
}
var FIELD_TYPES = /* @__PURE__ */ new Set(["select", "multiselect", "boolean", "text", "number"]);
var hasOptions = (type) => type === "select" || type === "multiselect";
var asRecord = (raw) => raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
function cleanValue(raw) {
  if (typeof raw === "string" || typeof raw === "boolean") return raw;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : void 0;
  return Array.isArray(raw) ? raw.filter((v) => typeof v === "string") : void 0;
}
function cleanOptions(raw) {
  const out = /* @__PURE__ */ new Map();
  for (const entry of Array.isArray(raw) ? raw : []) {
    const { value, label: rawLabel, description: rawDescription } = asRecord(entry);
    if (typeof value !== "string" || out.has(value)) continue;
    const label = cleanSingleLine(rawLabel);
    const description = cleanMultiline(rawDescription);
    out.set(value, { value, ...label ? { label } : {}, ...description ? { description } : {} });
  }
  return [...out.values()];
}
function checkPostedFields(raw) {
  if (raw === void 0) return;
  if (!Array.isArray(raw)) throw new Error("`fields` must be a list. Nothing was posted");
  const names = /* @__PURE__ */ new Set();
  raw.forEach((entry, i) => {
    const { name, type, options } = asRecord(entry);
    const fail = (why) => {
      throw new Error(`field ${i + 1} ${why}. Nothing was posted`);
    };
    if (typeof name !== "string" || !name) fail("needs a `name`");
    if (names.has(name)) fail(`has the same \`name\` as another ("${name}")`);
    names.add(name);
    if (!FIELD_TYPES.has(type)) fail(`needs a \`type\`: ${[...FIELD_TYPES].join(", ")}`);
    if (hasOptions(type) && cleanOptions(options).length === 0) fail(`is a ${type}, so it needs \`options\`, each with a \`value\``);
  });
}
function cleanFields(raw) {
  if (!Array.isArray(raw)) return void 0;
  const out = /* @__PURE__ */ new Map();
  for (const entry of raw) {
    const rec = asRecord(entry);
    const { name, type } = rec;
    if (typeof name !== "string" || !name || out.has(name) || !FIELD_TYPES.has(type)) continue;
    const options = hasOptions(type) ? cleanOptions(rec.options) : void 0;
    if (options?.length === 0) continue;
    const label = cleanSingleLine(rec.label);
    const description = cleanMultiline(rec.description);
    const value = cleanValue(rec.default);
    out.set(name, {
      name,
      type,
      ...label ? { label } : {},
      ...description ? { description } : {},
      ...options ? { options } : {},
      ...value !== void 0 ? { default: value } : {}
    });
  }
  return out.size > 0 ? [...out.values()] : void 0;
}
function cleanNotificationAnswer(raw) {
  if (!raw || typeof raw !== "object") return void 0;
  const rec = raw;
  const values = rec.values && typeof rec.values === "object" ? Object.fromEntries(Object.entries(rec.values).flatMap(([name, v]) => {
    const value = cleanValue(v);
    return value === void 0 ? [] : [[name, value]];
  })) : void 0;
  const text = cleanMultiline(rec.text);
  const action = typeof rec.action === "string" && rec.action !== "reply" && VALID_ACTIONS.has(rec.action) ? rec.action : void 0;
  if (!values && !text && !action) return void 0;
  return { ...values ? { values } : {}, ...text ? { text } : {}, ...action ? { action } : {} };
}
var isAnswer = (raw) => {
  const rec = raw;
  return typeof rec?.id === "string" && typeof rec.updatedAt === "string";
};
function cleanRun(raw) {
  if (!raw || typeof raw !== "object") return void 0;
  const rec = raw;
  return {
    ...rec.phase === "starting" || rec.phase === "blocked" ? { phase: rec.phase } : {},
    origin: rec.origin === "agent" ? "agent" : "item",
    ...typeof rec.request === "string" && rec.request ? { request: rec.request } : {},
    ...isAnswer(rec.answers) ? { answers: { id: rec.answers.id, updatedAt: rec.answers.updatedAt } } : {},
    ...rec.delivered === true ? { delivered: true } : {},
    ...typeof rec.conversationId === "string" && rec.conversationId ? { conversationId: rec.conversationId } : {},
    ...rec.posted === true ? { posted: true } : {},
    ...rec.hidden === true ? { hidden: true } : {},
    ...typeof rec.statusAt === "string" && rec.statusAt ? { statusAt: rec.statusAt } : {},
    ...typeof rec.pickedUpAt === "string" && rec.pickedUpAt ? { pickedUpAt: rec.pickedUpAt } : {}
  };
}
function cleanEnded(raw) {
  if (!raw || typeof raw !== "object") return void 0;
  const rec = raw;
  const [id, startedAt, endedAt, summary, status] = [rec.id, rec.startedAt, rec.endedAt, rec.summary, rec.status].map(cleanSingleLine);
  const run = cleanRun(rec.run);
  const body = cleanMultiline(rec.body);
  if (!id || !startedAt || !endedAt || !summary || !run) return void 0;
  return { id, startedAt, ...status ? { status } : {}, run, endedAt, summary, ...body ? { body } : {} };
}
function isSameNotificationScope(a, b) {
  return a.collaboratorId === b.collaboratorId && (a.itemKey ?? "") === (b.itemKey ?? "") && normalizeNotificationUri(a.nogginUri) === normalizeNotificationUri(b.nogginUri);
}
function replaceNotifications(doc, notifications, seq) {
  return { ...doc, seq, notifications: notifications.slice(-MAX_STORED_NOTIFICATIONS) };
}
function sanitizeNotification(raw) {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw;
  const id = cleanSingleLine(rec.id);
  const nogginUri = cleanSingleLine(rec.nogginUri);
  const collaboratorId = cleanSingleLine(rec.collaboratorId);
  const summary = cleanSingleLine(rec.summary);
  if (!id || !nogginUri || !collaboratorId || !summary && rec.kind !== "running") return null;
  const seq = typeof rec.seq === "number" && Number.isInteger(rec.seq) && rec.seq >= 0 ? rec.seq : 0;
  const kind = rec.kind === "running" ? "running" : void 0;
  const now3 = (/* @__PURE__ */ new Date()).toISOString();
  const createdAt = cleanSingleLine(rec.createdAt) || now3;
  const updatedAt = cleanSingleLine(rec.updatedAt) || createdAt;
  const itemKey = cleanSingleLine(rec.itemKey) || void 0;
  const collaboratorName = cleanSingleLine(rec.collaboratorName) || void 0;
  const sessionLink = cleanSingleLine(rec.sessionLink) || void 0;
  const isNestedSession = typeof rec.isNestedSession === "boolean" ? rec.isNestedSession : void 0;
  const skillName = cleanSingleLine(rec.skillName) || void 0;
  const body = cleanMultiline(rec.body);
  const choices = normalizeChoices(rec.choices);
  const allowReply = kind === "running" ? false : rec.allowReply === false ? false : true;
  const run = kind === "running" ? cleanRun(rec.run) : void 0;
  const ended = kind === "running" ? void 0 : cleanEnded(rec.ended);
  const fields = kind === "running" ? void 0 : cleanFields(rec.fields);
  const wait = kind === "running" ? void 0 : cleanSingleLine(rec.wait) || void 0;
  const answer = wait ? cleanNotificationAnswer(rec.answer) : void 0;
  return {
    id,
    seq,
    ...kind ? { kind } : {},
    nogginUri,
    ...itemKey ? { itemKey } : {},
    collaboratorId,
    ...collaboratorName ? { collaboratorName } : {},
    ...sessionLink ? { sessionLink } : {},
    ...isNestedSession !== void 0 ? { isNestedSession } : {},
    ...skillName ? { skillName } : {},
    ...skillName && rec.startedForSkill === true ? { startedForSkill: true } : {},
    summary,
    ...run ? { run } : {},
    ...ended ? { ended } : {},
    ...ended && rec.automatic === true ? { automatic: true } : {},
    ...body ? { body } : {},
    ...choices ? { choices } : {},
    ...fields ? { fields } : {},
    ...wait ? { wait } : {},
    ...answer ? { answer } : {},
    allowReply,
    createdAt,
    updatedAt
  };
}
function emptyNotificationsDocument() {
  return {
    format: NOTIFICATIONS_FORMAT,
    version: NOTIFICATIONS_VERSION,
    seq: 0,
    notifications: []
  };
}
function sanitizeNotificationsDocument(raw) {
  if (!raw || typeof raw !== "object") return emptyNotificationsDocument();
  const rec = raw;
  if (rec.format !== NOTIFICATIONS_FORMAT || rec.version !== NOTIFICATIONS_VERSION) {
    return emptyNotificationsDocument();
  }
  const seen = /* @__PURE__ */ new Set();
  const notifications = [];
  let maxSeq = typeof rec.seq === "number" && Number.isInteger(rec.seq) && rec.seq >= 0 ? rec.seq : 0;
  if (Array.isArray(rec.notifications)) {
    for (const entry of rec.notifications) {
      const clean = sanitizeNotification(entry);
      if (!clean || seen.has(clean.id)) continue;
      seen.add(clean.id);
      if (clean.seq > maxSeq) maxSeq = clean.seq;
      notifications.push(clean);
    }
  }
  notifications.sort((a, b) => a.seq - b.seq || a.id.localeCompare(b.id));
  const trimmed3 = notifications.length > MAX_STORED_NOTIFICATIONS ? notifications.slice(notifications.length - MAX_STORED_NOTIFICATIONS) : notifications;
  return {
    format: NOTIFICATIONS_FORMAT,
    version: NOTIFICATIONS_VERSION,
    seq: maxSeq,
    notifications: trimmed3
  };
}
function generateNotificationId() {
  const stamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10);
  return `ntf-${stamp}-${rand}`;
}
function applyPostNotification(doc, input) {
  const nogginUri = cleanSingleLine(input?.nogginUri);
  const collaboratorId = cleanSingleLine(input?.collaboratorId);
  const summary = cleanSingleLine(input?.summary);
  if (!nogginUri) throw new Error("notification nogginUri is required");
  if (!isNogginUri(nogginUri)) throw new Error(`notification nogginUri has to be a URI, not '${nogginUri}'`);
  if (!collaboratorId) throw new Error("notification collaboratorId is required");
  if (!summary && input?.kind !== "running") throw new Error("notification summary is required");
  checkPostedChoices(input.choices);
  checkPostedFields(input.fields);
  const kind = input.kind === "running" ? "running" : void 0;
  const itemKey = cleanSingleLine(input.itemKey) || void 0;
  const collaboratorName = cleanSingleLine(input.collaboratorName) || void 0;
  const sessionLink = cleanSingleLine(input.sessionLink) || void 0;
  const isNestedSession = typeof input.isNestedSession === "boolean" ? input.isNestedSession : void 0;
  const run = kind === "running" ? cleanRun(input.run) : void 0;
  const body = cleanMultiline(input.body);
  const choices = kind === "running" ? void 0 : normalizeChoices(input.choices);
  const allowReply = kind === "running" ? false : input.allowReply === false ? false : true;
  const fields = kind === "running" ? void 0 : cleanFields(input.fields);
  const wait = kind === "running" ? void 0 : cleanSingleLine(input.wait) || void 0;
  const replace = input.replace !== false && !wait;
  const now3 = (/* @__PURE__ */ new Date()).toISOString();
  const nextSeq = doc.seq + 1;
  const scope = { nogginUri, itemKey, collaboratorId };
  const existing = kind === void 0 && replace ? doc.notifications.find((n) => n.kind !== "running" && !n.wait && isSameNotificationScope(n, scope)) : void 0;
  const working = (n) => n.kind === "running" && n.run?.phase !== "starting" && n.collaboratorId === collaboratorId;
  const existingId = existing?.id;
  const existingCreatedAt = existing?.createdAt;
  const source = kind === void 0 ? [doc.notifications.find((n) => working(n) && isSameNotificationScope(n, scope)), existing].find((n) => n?.skillName) : void 0;
  const skillName = cleanSingleLine(input.skillName) || source?.skillName;
  const startedForSkill = Boolean(skillName) && (input.startedForSkill === true || source?.startedForSkill === true && source.skillName === skillName);
  const kept = doc.notifications.filter((n) => n !== existing);
  const notification = {
    id: existingId ?? generateNotificationId(),
    seq: nextSeq,
    ...kind ? { kind } : {},
    nogginUri,
    ...itemKey ? { itemKey } : {},
    collaboratorId,
    ...collaboratorName ? { collaboratorName } : {},
    ...sessionLink ? { sessionLink } : {},
    ...isNestedSession !== void 0 ? { isNestedSession } : {},
    ...skillName ? { skillName } : {},
    ...startedForSkill ? { startedForSkill } : {},
    summary,
    ...run ? { run } : {},
    ...body ? { body } : {},
    ...choices ? { choices } : {},
    ...fields ? { fields } : {},
    ...wait ? { wait } : {},
    allowReply,
    createdAt: existingCreatedAt ?? now3,
    updatedAt: now3
  };
  kept.push(notification);
  const trimmed3 = kept.length > MAX_STORED_NOTIFICATIONS ? kept.slice(kept.length - MAX_STORED_NOTIFICATIONS) : kept;
  return {
    doc: {
      format: NOTIFICATIONS_FORMAT,
      version: NOTIFICATIONS_VERSION,
      seq: nextSeq,
      notifications: trimmed3
    },
    notification
  };
}
function applyDismissNotifications(doc, input) {
  const id = cleanSingleLine(input?.id) || void 0;
  const expectedSeq = typeof input?.expectedSeq === "number" && Number.isInteger(input.expectedSeq) && input.expectedSeq >= 0 ? input.expectedSeq : void 0;
  const hasIdsParam = input?.ids !== void 0;
  const idSet2 = Array.isArray(input?.ids) ? new Set(input.ids.map((v) => cleanSingleLine(v)).filter(Boolean)) : void 0;
  if (hasIdsParam && (!idSet2 || idSet2.size === 0)) {
    return { doc, dismissedIds: [] };
  }
  const hasEntriesParam = input?.entries !== void 0;
  let entrySeqMap;
  if (Array.isArray(input?.entries)) {
    entrySeqMap = /* @__PURE__ */ new Map();
    for (const entry of input.entries) {
      const eid = cleanSingleLine(entry?.id);
      if (!eid) continue;
      if (typeof entry?.seq === "number" && Number.isInteger(entry.seq) && entry.seq >= 0) {
        entrySeqMap.set(eid, entry.seq);
      }
    }
  }
  if (hasEntriesParam && (!entrySeqMap || entrySeqMap.size === 0)) {
    return { doc, dismissedIds: [] };
  }
  const kind = input?.kind === "running" || input?.kind === "notification" ? input.kind : void 0;
  const uriKey = input?.nogginUri ? normalizeNotificationUri(input.nogginUri) : void 0;
  const collaboratorId = cleanSingleLine(input?.collaboratorId) || void 0;
  const hasItemFilter = input?.itemKey !== void 0;
  const itemKey = typeof input?.itemKey === "string" ? cleanSingleLine(input.itemKey) : "";
  if (!id && !(idSet2 && idSet2.size > 0) && !(entrySeqMap && entrySeqMap.size > 0) && !uriKey && !collaboratorId && !kind) {
    return { doc, dismissedIds: [] };
  }
  const dismissedIds = [];
  const kept = [];
  for (const n of doc.notifications) {
    let matches = true;
    const entryKind = n.kind === "running" ? "running" : "notification";
    if (id && n.id !== id) matches = false;
    if (expectedSeq !== void 0 && n.seq !== expectedSeq) matches = false;
    if (idSet2 && !idSet2.has(n.id)) matches = false;
    if (entrySeqMap && entrySeqMap.get(n.id) !== n.seq) matches = false;
    if (kind && entryKind !== kind) matches = false;
    if (uriKey && normalizeNotificationUri(n.nogginUri) !== uriKey) matches = false;
    if (collaboratorId && n.collaboratorId !== collaboratorId) matches = false;
    if (hasItemFilter && (n.itemKey ?? "") !== itemKey) matches = false;
    if (input?.keepWaiting && n.wait) matches = false;
    if (matches) dismissedIds.push(n.id);
    else kept.push(n);
  }
  if (dismissedIds.length === 0) {
    return { doc, dismissedIds: [] };
  }
  return {
    doc: {
      format: NOTIFICATIONS_FORMAT,
      version: NOTIFICATIONS_VERSION,
      seq: doc.seq + 1,
      notifications: kept
    },
    dismissedIds
  };
}
function applyPatchNotificationIdentity(doc, input) {
  const matchSet = new Set(
    (Array.isArray(input?.matchCollaboratorIds) ? input.matchCollaboratorIds : []).map((v) => cleanSingleLine(v)).filter(Boolean)
  );
  if (matchSet.size === 0) return { doc, updatedIds: [] };
  const nextCollabId = cleanSingleLine(input?.collaboratorId) || void 0;
  const nextCollabName = cleanSingleLine(input?.collaboratorName) || void 0;
  const nextSessionLink = cleanSingleLine(input?.sessionLink) || void 0;
  const nextIsNested = typeof input?.isNestedSession === "boolean" ? input.isNestedSession : void 0;
  if (!nextCollabId && !nextCollabName && !nextSessionLink && nextIsNested === void 0) {
    return { doc, updatedIds: [] };
  }
  let seq = doc.seq;
  const updatedIds = [];
  const nextList = [];
  for (const n of doc.notifications) {
    if (!matchSet.has(n.collaboratorId)) {
      nextList.push(n);
      continue;
    }
    const patchCollabId = nextCollabId && n.collaboratorId !== nextCollabId ? nextCollabId : void 0;
    const patchCollabName = nextCollabName && n.collaboratorName !== nextCollabName ? nextCollabName : void 0;
    const patchLink = nextSessionLink && !n.sessionLink ? nextSessionLink : void 0;
    const patchNested = nextIsNested !== void 0 && n.isNestedSession === void 0 ? nextIsNested : void 0;
    if (!patchCollabId && !patchCollabName && !patchLink && patchNested === void 0) {
      nextList.push(n);
      continue;
    }
    seq += 1;
    updatedIds.push(n.id);
    nextList.push({
      ...n,
      seq,
      ...patchCollabId ? { collaboratorId: patchCollabId } : {},
      ...patchCollabName ? { collaboratorName: patchCollabName } : {},
      ...patchLink ? { sessionLink: patchLink } : {},
      ...patchNested !== void 0 ? { isNestedSession: patchNested } : {}
    });
  }
  if (updatedIds.length === 0) return { doc, updatedIds: [] };
  return {
    doc: {
      format: NOTIFICATIONS_FORMAT,
      version: NOTIFICATIONS_VERSION,
      seq,
      notifications: nextList
    },
    updatedIds
  };
}
function latestHistoryTimestampMs(history, predicate) {
  if (!Array.isArray(history)) return Number.NaN;
  let latest = Number.NaN;
  for (const entry of history) {
    if (!entry || !predicate(entry)) continue;
    const ms = typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : Number.NaN;
    if (Number.isFinite(ms) && (!Number.isFinite(latest) || ms > latest)) {
      latest = ms;
    }
  }
  return latest;
}
function findStaleItemNotificationIds(notifications, nogginUri, items, opts) {
  const targetUriKey = normalizeNotificationUri(nogginUri);
  if (!targetUriKey || notifications.length === 0) return [];
  const byKey = /* @__PURE__ */ new Map();
  for (const item of items) {
    if (!item || item.linkTo || !item.key) continue;
    byKey.set(item.key, item);
  }
  const staleIds = [];
  for (const n of notifications) {
    if (!n.itemKey) continue;
    if (normalizeNotificationUri(n.nogginUri) !== targetUriKey) continue;
    const item = byKey.get(n.itemKey);
    if (!item) {
      staleIds.push(n.id);
      continue;
    }
    if (n.kind === "running") continue;
    const notifMs = Date.parse(n.updatedAt || n.createdAt);
    if (item.archived === true) {
      if (opts?.justArchivedKeys?.has(n.itemKey)) {
        staleIds.push(n.id);
        continue;
      }
      let archivedMs = latestHistoryTimestampMs(
        item.history,
        (h) => h.kind === "archived" && h.archived === true
      );
      if (!Number.isFinite(archivedMs) && item.lastChangedAt) {
        archivedMs = Date.parse(item.lastChangedAt);
      }
      if (Number.isFinite(archivedMs) && Number.isFinite(notifMs) && archivedMs > notifMs) {
        staleIds.push(n.id);
        continue;
      }
    }
    if (item.status === "done") {
      const isArchiveRetryOnly = Array.isArray(n.choices) && n.choices.length > 0 && n.choices.every((c) => c.action === "archive_session");
      if (isArchiveRetryOnly) continue;
      if (opts?.justClosedKeys?.has(n.itemKey)) {
        staleIds.push(n.id);
        continue;
      }
      let closedMs = latestHistoryTimestampMs(
        item.history,
        (h) => h.kind === "status" && h.to === "done"
      );
      if (!Number.isFinite(closedMs) && item.lastChangedAt) {
        closedMs = Date.parse(item.lastChangedAt);
      }
      if (Number.isFinite(closedMs) && Number.isFinite(notifMs) && closedMs > notifMs) {
        staleIds.push(n.id);
      }
    }
  }
  return staleIds;
}
async function reconcileStaleItemNotifications(store, nogginUri, items, opts) {
  const current = store.list({ nogginUri });
  const ids = new Set(findStaleItemNotificationIds(current, nogginUri, items, opts));
  if (ids.size === 0) return { dismissedIds: [] };
  const entries = current.filter((n) => ids.has(n.id)).map((n) => ({ id: n.id, seq: n.seq }));
  return store.dismiss({ entries });
}
function filterNotifications(notifications, filter) {
  if (!filter) return [...notifications];
  const uriKey = filter.nogginUri ? normalizeNotificationUri(filter.nogginUri) : void 0;
  const collab = cleanSingleLine(filter.collaboratorId) || void 0;
  const itemKey = filter.itemKey !== void 0 ? cleanSingleLine(filter.itemKey) : void 0;
  return notifications.filter((n) => {
    if (uriKey && normalizeNotificationUri(n.nogginUri) !== uriKey) return false;
    if (collab && n.collaboratorId !== collab) return false;
    if (itemKey !== void 0 && (n.itemKey ?? "") !== itemKey) return false;
    return true;
  });
}

// settings/src/questions.ts
var TAKEN_WITHIN_MS = 4e3;
var RETRY_MS = 500;
function withoutWait(n, seq) {
  const { wait: _wait, answer: _answer, ...rest } = n;
  return { ...rest, seq };
}
function release(store, isIncluded) {
  return store.mutate((doc) => {
    const seq = doc.seq + 1;
    const found = doc.notifications.filter((n) => n.wait && isIncluded(n));
    return {
      doc: found.length === 0 ? doc : replaceNotifications(doc, doc.notifications.map((n) => found.includes(n) ? withoutWait(n, seq) : n), seq),
      result: found
    };
  });
}
async function giveAnswer(store, id, answer, { takenWithinMs = TAKEN_WITHIN_MS } = {}) {
  const isGiven = await store.mutate((doc) => {
    const found = doc.notifications.find((n) => n.id === id && n.wait);
    if (!found) return { doc, result: false };
    if (found.answer) throw new Error("This has just been answered somewhere else.");
    const seq = doc.seq + 1;
    return {
      doc: replaceNotifications(doc, doc.notifications.map((n) => n === found ? { ...n, answer, seq } : n), seq),
      result: true
    };
  });
  if (!isGiven) return false;
  const isPending = () => Boolean(store.get(id)?.wait);
  if (isPending()) {
    await new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        subscription.dispose();
        resolve();
      };
      const timer = setTimeout(done, takenWithinMs);
      const subscription = store.onDidChange(() => {
        if (!isPending()) done();
      });
      if (!isPending()) done();
    });
  }
  if (!store.get(id)) return true;
  await release(store, (n) => n.id === id);
  return !store.get(id);
}
function takeAnswer(store, id) {
  return store.mutate((doc) => {
    const found = doc.notifications.find((n) => n.id === id);
    if (!found) return { doc, result: { kind: "dismissed" } };
    if (!found.answer) return { doc, result: null };
    return {
      doc: replaceNotifications(doc, doc.notifications.filter((n) => n !== found), doc.seq + 1),
      result: { kind: "answered", answer: found.answer }
    };
  });
}
function waitForAnswer(store, id, { cancelled, released } = {}) {
  return new Promise((resolve) => {
    let isSettled = false;
    let retry;
    const settle = (outcome) => {
      if (isSettled) return;
      isSettled = true;
      clearTimeout(retry);
      subscription.dispose();
      cancelled?.removeEventListener("abort", step);
      released?.removeEventListener("abort", step);
      resolve(outcome);
    };
    async function step() {
      if (isSettled) return;
      try {
        const card = store.get(id);
        const outcome = !card || card.answer ? await takeAnswer(store, id) : null;
        if (outcome) return settle(outcome);
        if (cancelled?.aborted) {
          await store.dismiss({ id });
          return settle({ kind: "cancelled" });
        }
        if (released?.aborted) {
          await release(store, (n) => n.id === id);
          return settle({ kind: "released" });
        }
      } catch {
        clearTimeout(retry);
        if (!isSettled) retry = setTimeout(step, RETRY_MS);
      }
    }
    const subscription = store.onDidChange(() => {
      void step();
    });
    cancelled?.addEventListener("abort", step);
    released?.addEventListener("abort", step);
    void step();
  });
}
async function releaseQuestions(store, conversationId) {
  await release(store, (n) => n.wait === conversationId);
}

// settings/src/requests.ts
var isPendingCollaborator = (collaboratorId) => /^agent:[^/]+\/pending-/.test(collaboratorId);
var REQUEST_MARKER_PREFIX = "nr-";
var FINISHED = "Finished without posting a result";
var SEEMS_STOPPED = "Seems to have stopped without posting a result";
var NEVER_STARTED = "No sign this chat has started";
var FAILED = "Failed";
var isRunning = (n) => n.kind === "running";
var isFor = (n, message) => {
  const request = n.run?.request;
  return Boolean(request) && (message === request || request.startsWith(REQUEST_MARKER_PREFIX) && message.includes(request));
};
var isWorkOf = (n, chat) => isWorking(n) && (n.collaboratorId === chat.collaboratorId || chat.conversationId !== void 0 && n.run?.conversationId === chat.conversationId);
var isAnswered = (n, by) => !isRunning(n) && n.id === by.run?.answers?.id && n.updatedAt === by.run.answers.updatedAt;
var isWorking = (n) => isRunning(n) && n.run?.phase !== "starting";
var runOf = (n) => n.run ?? { origin: "item" };
var isEndingOf = (n, message) => Boolean(n.ended) && isFor({ ...n, run: n.ended.run }, message);
var oneLine = (text) => text.replace(/\s+/g, " ").trim();
var identityOf = ({ provisional: _provisional, conversationId: _conversationId, ...identity2 }) => identity2;
function withRun(n, patch, seq) {
  const run = Object.fromEntries(
    Object.entries({ ...runOf(n), ...patch }).filter(([, v]) => v !== void 0 && v !== false)
  );
  return { ...n, run, seq, updatedAt: (/* @__PURE__ */ new Date()).toISOString() };
}
function withoutEndings(notifications, scope, seq) {
  return notifications.flatMap((n) => {
    if (!n.ended || !isSameNotificationScope(n, scope)) return [n];
    const { ended: _ended, automatic, ...rest } = n;
    return automatic ? [] : [{ ...rest, seq }];
  });
}
function updateRun(store, id, patch) {
  return store.mutate((doc) => {
    const found = doc.notifications.find((n) => n.id === id && isRunning(n));
    if (!found) return { doc, result: null };
    const next = withRun(found, patch, doc.seq + 1);
    return {
      doc: replaceNotifications(doc, doc.notifications.map((n) => n === found ? next : n), doc.seq + 1),
      result: next
    };
  });
}
function resolveAnswered(store, answered) {
  return store.mutate((doc) => {
    const kept = doc.notifications.filter((n) => isRunning(n) || n.id !== answered.id || n.updatedAt !== answered.updatedAt);
    return {
      doc: kept.length === doc.notifications.length ? doc : replaceNotifications(doc, kept, doc.seq + 1),
      result: void 0
    };
  });
}
function withdrawRequest(store, id) {
  return store.mutate((doc) => {
    const found = doc.notifications.find((n) => n.id === id && isRunning(n));
    if (!found || isWorking(found)) return { doc, result: false };
    return { doc: replaceNotifications(doc, doc.notifications.filter((n) => n !== found), doc.seq + 1), result: true };
  });
}
function hideRunning(store, id) {
  return store.mutate((doc) => {
    const seq = doc.seq + 1;
    const found = doc.notifications.find((n) => n.id === id && isRunning(n));
    if (!found) return { doc, result: void 0 };
    return {
      doc: replaceNotifications(doc, doc.notifications.map((n) => isRunning(n) && !n.run?.hidden && isSameNotificationScope(n, found) ? { ...n, run: { ...runOf(n), hidden: true }, seq } : n), seq),
      result: void 0
    };
  });
}
function markPosted(store, ids) {
  return store.mutate((doc) => {
    const seq = doc.seq + 1;
    let changed = false;
    const next = doc.notifications.map((n) => {
      if (!ids.includes(n.id) || !isRunning(n) || n.run?.posted) return n;
      changed = true;
      return { ...n, run: { ...runOf(n), posted: true }, seq };
    });
    return { doc: changed ? replaceNotifications(doc, next, seq) : doc, result: void 0 };
  });
}
function identifyRequests(store, chat, id) {
  return store.mutate((doc) => {
    const known = Object.fromEntries(Object.entries(chat).filter(([k, v]) => v !== void 0 && k !== "provisional" && k !== "conversationId"));
    const seq = doc.seq + 1;
    let changed = false;
    const next = doc.notifications.map((n) => {
      const isTheirs = id ? n.id === id : chat.conversationId !== void 0 && n.run?.conversationId === chat.conversationId;
      if (!isRunning(n) || !isTheirs || Object.entries(known).every(([k, v]) => n[k] === v)) return n;
      changed = true;
      return { ...n, ...known, seq };
    });
    return { doc: changed ? replaceNotifications(doc, next, seq) : doc, result: void 0 };
  });
}
function claimRequest(store, { message, chat, isNew = false }) {
  return store.mutate((doc) => {
    const seq = doc.seq + 1;
    const isAnothers = (n) => !chat.provisional && n.collaboratorId !== chat.collaboratorId && !isPendingCollaborator(n.collaboratorId) && Boolean(n.sessionLink) && Boolean(chat.sessionLink) && n.sessionLink !== chat.sessionLink;
    const candidates = doc.notifications.filter((n) => !isAnothers(n));
    const matches = candidates.filter((n) => isRunning(n) && isFor(n, message));
    const waiting = matches.find((n) => n.run?.phase === "starting");
    const gaveUp = !waiting && matches.length === 0 && isNew ? candidates.find((n) => isEndingOf(n, message)) : void 0;
    const found = waiting ?? (gaveUp && endedCard(gaveUp));
    if (!found) return { doc, result: matches.at(-1) ?? null };
    const identified = isPendingCollaborator(found.collaboratorId) && !chat.provisional ? { ...found, ...identityOf(chat) } : found;
    const next = withRun(identified, {
      phase: void 0,
      delivered: true,
      conversationId: chat.conversationId,
      pickedUpAt: (/* @__PURE__ */ new Date()).toISOString()
    }, seq);
    const kept = doc.notifications.filter((n) => n !== waiting && !isAnswered(n, found));
    return {
      doc: replaceNotifications(doc, [...withoutEndings(withoutEndings(kept, found, seq), next, seq), next], seq),
      result: next
    };
  });
}
function endedCard(n) {
  const { id, startedAt, status, run } = n.ended;
  const { nogginUri, itemKey, collaboratorId, collaboratorName, sessionLink, isNestedSession, skillName, startedForSkill } = n;
  return {
    id,
    seq: n.seq,
    kind: "running",
    nogginUri,
    ...itemKey ? { itemKey } : {},
    collaboratorId,
    ...collaboratorName ? { collaboratorName } : {},
    ...sessionLink ? { sessionLink } : {},
    ...isNestedSession !== void 0 ? { isNestedSession } : {},
    ...skillName ? { skillName } : {},
    ...startedForSkill ? { startedForSkill } : {},
    summary: status ?? "",
    run,
    allowReply: false,
    createdAt: startedAt,
    updatedAt: n.updatedAt
  };
}
function declareRunning(store, { nogginUri, itemKey, chat, summary, skillName, otherIds = [] }) {
  return store.mutate((doc) => {
    const seq = doc.seq + 1;
    const now3 = (/* @__PURE__ */ new Date()).toISOString();
    const said = {
      ...summary && oneLine(summary) ? { summary: oneLine(summary) } : {},
      ...skillName && oneLine(skillName) ? { skillName: oneLine(skillName) } : {}
    };
    const scope = { nogginUri, itemKey, collaboratorId: chat.collaboratorId };
    const others = withoutEndings(doc.notifications, scope, seq);
    const isOwed = doc.notifications.some((n) => n.ended && isSameNotificationScope(n, scope));
    const statusAt = said.summary !== void 0 ? { statusAt: now3 } : {};
    const current = doc.notifications.filter((n) => isWorking(n) && isSameNotificationScope(n, scope) && !otherIds.includes(n.id)).at(-1);
    if (current) {
      const isOtherSkill = said.skillName !== void 0 && said.skillName !== current.skillName;
      const next = {
        ...current,
        ...said,
        ...isOtherSkill ? { startedForSkill: false } : {},
        run: { ...runOf(current), ...isOwed ? { origin: "item" } : {}, ...statusAt },
        seq,
        updatedAt: now3
      };
      return { doc: replaceNotifications(doc, others.map((n) => n === current ? next : n), seq), result: next };
    }
    const card = {
      id: `ntf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      seq,
      kind: "running",
      nogginUri,
      ...itemKey ? { itemKey } : {},
      ...identityOf(chat),
      summary: "",
      ...said,
      run: { origin: isOwed ? "item" : "agent", ...statusAt },
      allowReply: false,
      createdAt: now3,
      updatedAt: now3
    };
    const kept = others.filter((n) => !(isRunning(n) && n.collaboratorId === chat.collaboratorId && runOf(n).origin === "agent" && !otherIds.includes(n.id)));
    return { doc: replaceNotifications(doc, [...kept, card], seq), result: card };
  });
}
function setBlocked(store, collaboratorId, blocked) {
  return store.mutate((doc) => {
    const seq = doc.seq + 1;
    let changed = false;
    const next = doc.notifications.map((n) => {
      if (!isWorking(n) || n.collaboratorId !== collaboratorId || n.run?.phase === "blocked" === blocked) return n;
      changed = true;
      return withRun(n, { phase: blocked ? "blocked" : void 0 }, seq);
    });
    return { doc: changed ? replaceNotifications(doc, next, seq) : doc, result: void 0 };
  });
}
function settleRequests(store, { chat, ids = [], entries = [], outcome, isInferred = false, body }) {
  return store.mutate((doc) => {
    const settled = doc.notifications.filter((n) => isRunning(n) && (ids.includes(n.id) || entries.some((e) => e.id === n.id && e.seq === n.seq) || chat && isWorkOf(n, chat)));
    if (settled.length === 0) return { doc, result: { settledIds: [] } };
    let seq = doc.seq + 1;
    const answers = settled.filter((card) => card.run?.delivered);
    const next = doc.notifications.filter((n) => !settled.includes(n) && !answers.some((card) => isAnswered(n, card)));
    for (const card of outcome === "stopped" ? [] : settled) {
      const { origin, posted } = runOf(card);
      if (origin !== "item" || posted) continue;
      const here = next.filter((n) => !isRunning(n) && isSameNotificationScope(n, card));
      const since = card.run?.pickedUpAt ?? card.createdAt;
      if (here.some((n) => !n.automatic && n.updatedAt >= since)) continue;
      const { kind: _kind, run, summary: status, ...rest } = card;
      const now3 = (/* @__PURE__ */ new Date()).toISOString();
      const summary = outcome === "failed" ? FAILED : !isWorking(card) ? NEVER_STARTED : isInferred ? SEEMS_STOPPED : FINISHED;
      const said = { summary, ...body?.trim() ? { body: body.trim() } : {} };
      const ended = { id: card.id, startedAt: card.createdAt, ...status ? { status } : {}, run: run ?? runOf(card), endedAt: now3, ...said };
      seq += 1;
      const older = here.at(-1);
      if (older && !older.automatic) {
        next[next.indexOf(older)] = { ...older, ended, seq };
        continue;
      }
      next.splice(0, next.length, ...next.filter((n) => n !== older), {
        ...rest,
        id: `${card.id}-end`,
        seq,
        ...said,
        ended,
        automatic: true,
        allowReply: true,
        createdAt: now3,
        updatedAt: now3
      });
    }
    return { doc: replaceNotifications(doc, next, seq), result: { settledIds: settled.map((n) => n.id) } };
  });
}

// settings/src/state-db.ts
import fs6 from "node:fs";
import os6 from "node:os";
import path7 from "node:path";

// settings/src/collaborators.ts
var isNewer = (at, than) => than === void 0 || Date.parse(at) > Date.parse(than);
var isSameList = (a, b) => a.length === b.length && a.every((entry, i) => ["kind", "target", "label", "role"].every((field2) => entry[field2] === b[i][field2]));
function applyCollaboratorChanges(rows, id, changes) {
  const before = rows.find((row) => row.id === id);
  if (!before && !changes.seenAt) return rows;
  const after = before ? { ...before } : { id, seenAt: changes.seenAt };
  if (changes.seenAt && isNewer(changes.seenAt, before?.seenAt)) after.seenAt = changes.seenAt;
  if (changes.reading && isNewer(changes.reading.at, before?.reading?.at)) after.reading = changes.reading;
  if ((changes.workspace || changes.attachments) && before?.host !== changes.host) {
    after.host = changes.host;
    after.workspace = after.worktree = after.branch = after.attachments = void 0;
  }
  if (changes.workspace) {
    const isSameFolder = after.workspace === changes.workspace;
    after.workspace = changes.workspace;
    after.worktree = (changes.worktree ?? (isSameFolder && after.worktree)) || void 0;
    after.branch = changes.branch || (isSameFolder ? after.branch : void 0);
  }
  if (changes.attachments && !isSameList(changes.attachments, after.attachments ?? [])) {
    after.attachments = changes.attachments.length > 0 ? changes.attachments : void 0;
  }
  const isSame = before && Object.keys(after).every((field2) => after[field2] === before[field2]);
  if (isSame) return rows;
  return before ? rows.map((row) => row === before ? after : row) : [...rows, after];
}

// settings/src/state-db.ts
var LAYOUT_VERSION = 1;
var LAYOUT = `
  CREATE TABLE cards (id TEXT PRIMARY KEY, card TEXT NOT NULL) STRICT;
  CREATE TABLE chats (
    conversation TEXT PRIMARY KEY,
    noggin_uri   TEXT,
    opened_at    INTEGER,
    host_chat    TEXT,
    host_session TEXT,
    is_main      INTEGER
  ) STRICT;
  CREATE TABLE archive_requests (id TEXT PRIMARY KEY, request TEXT NOT NULL) STRICT;
  CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL) STRICT;
  PRAGMA user_version = ${LAYOUT_VERSION};
`;
var COLLABORATORS_LAYOUT = "CREATE TABLE IF NOT EXISTS collaborators (id TEXT PRIMARY KEY, details TEXT NOT NULL) STRICT";
var BUSY_TIMEOUT_MS = 3e4;
var POLL_MS = 250;
var DENIED_GRACE_MS2 = 1e3;
var WINDOWS_PASSING_CODES2 = /* @__PURE__ */ new Set(["EPERM", "EBUSY", "EACCES"]);
var StateDbError = class extends Error {
  code;
  constructor(code, message, cause) {
    super(message, cause ? { cause } : void 0);
    this.name = "StateDbError";
    this.code = code;
  }
};
function defaultStateDbPath(env = process.env) {
  const home = env.NOGGIN_HOME?.trim() || path7.join(os6.homedir(), ".noggin");
  return path7.resolve(home, "state.db");
}
var now2 = () => performance.now();
function fileId2(file) {
  const stat = fs6.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat ? `${stat.dev}:${stat.ino}` : null;
}
function parseJson2(text) {
  try {
    return JSON.parse(String(text));
  } catch {
    return null;
  }
}
function writeJsonRows(db, { table, column }, before, after) {
  const old = new Map(before.map((row) => [row.id, JSON.stringify(row)]));
  const put = db.prepare(`INSERT INTO ${table} (id, ${column}) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET ${column} = excluded.${column}`);
  for (const row of after) {
    const text = JSON.stringify(row);
    if (old.get(row.id) !== text) put.run(row.id, text);
    old.delete(row.id);
  }
  const remove = db.prepare(`DELETE FROM ${table} WHERE id = ?`);
  for (const id of old.keys()) remove.run(id);
}
var cardsTable = {
  empty: emptyNotificationsDocument(),
  read: (db) => sanitizeNotificationsDocument({
    format: NOTIFICATIONS_FORMAT,
    version: NOTIFICATIONS_VERSION,
    seq: db.prepare("SELECT value FROM counters WHERE name = 'cards'").get()?.value,
    notifications: db.prepare("SELECT id, card FROM cards").all().map(({ id, card }) => ({ ...parseJson2(card), id }))
  }),
  write(db, before, after) {
    writeJsonRows(db, { table: "cards", column: "card" }, before.notifications, after.notifications);
    if (after.seq !== before.seq) {
      db.prepare("INSERT INTO counters (name, value) VALUES ('cards', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").run(after.seq);
    }
  },
  visible: (doc) => doc.notifications
};
function isArchiveRequest(raw) {
  const r = raw;
  return typeof r?.id === "string" && typeof r.chat === "string" && Number.isFinite(r.requestedAt) && Array.isArray(r.refusedBy);
}
var archiveRequestsTable = {
  empty: [],
  read: (db) => db.prepare("SELECT id, request FROM archive_requests ORDER BY rowid").all().map(({ id, request }) => ({ ...parseJson2(request), id })).filter(isArchiveRequest),
  write: (db, before, after) => writeJsonRows(db, { table: "archive_requests", column: "request" }, before, after),
  visible: (requests) => requests
};
function isCollaboratorDetails(raw) {
  const r = raw;
  return typeof r?.id === "string" && Number.isFinite(Date.parse(String(r.seenAt)));
}
var collaboratorsTable = {
  empty: [],
  read(db) {
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'collaborators'").get()) return [];
    return db.prepare("SELECT id, details FROM collaborators ORDER BY rowid").all().map(({ id, details }) => ({ ...parseJson2(details), id })).filter(isCollaboratorDetails);
  },
  write(db, before, after) {
    db.exec(COLLABORATORS_LAYOUT);
    writeJsonRows(db, { table: "collaborators", column: "details" }, before, after);
  },
  visible: (collaborators) => collaborators
};
var NEW_CHAT = { nogginUri: null, openedAt: null, hostChatId: null, hostSessionId: null, isMain: null };
var chatTable = (conversation) => ({
  empty: null,
  read(db) {
    const row = db.prepare("SELECT * FROM chats WHERE conversation = ?").get(conversation);
    if (!row) return null;
    return {
      nogginUri: row.noggin_uri,
      openedAt: row.opened_at,
      hostChatId: row.host_chat,
      hostSessionId: row.host_session,
      isMain: row.is_main === null ? null : row.is_main === 1
    };
  },
  write(db, before, after) {
    if (!after || JSON.stringify(before) === JSON.stringify(after)) return;
    db.prepare(`
      INSERT INTO chats (conversation, noggin_uri, opened_at, host_chat, host_session, is_main) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (conversation) DO UPDATE SET noggin_uri = excluded.noggin_uri, opened_at = excluded.opened_at,
        host_chat = excluded.host_chat, host_session = excluded.host_session, is_main = excluded.is_main
    `).run(
      conversation,
      after.nogginUri,
      after.openedAt,
      after.hostChatId,
      after.hostSessionId,
      after.isMain === null ? null : Number(after.isMain)
    );
  },
  visible: (chat) => chat
});
function openStateDb({ path: givenPath, onError = () => {
}, busyTimeoutMs = BUSY_TIMEOUT_MS } = {}) {
  const file = path7.resolve(givenPath ?? defaultStateDbPath());
  const views = /* @__PURE__ */ new Set();
  const chats = /* @__PURE__ */ new Map();
  let connection = null;
  let seenVersion = null;
  let pollTimer = null;
  let isDisposed = false;
  function disconnect() {
    if (!connection) return;
    const { db } = connection;
    connection = null;
    seenVersion = null;
    try {
      db.close();
    } catch {
    }
  }
  function connect({ create = false } = {}) {
    if (isDisposed) throw new StateDbError("closed", `noggin has closed ${file}.`);
    let id = fileId2(file);
    if (connection && connection.id === id) return connection.db;
    disconnect();
    if (id === null) {
      if (!create) return null;
      fs6.mkdirSync(path7.dirname(file), { recursive: true });
      try {
        fs6.closeSync(fs6.openSync(file, "wx", 384));
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
      }
      id = fileId2(file);
    }
    connection = { db: openDatabase(file), id };
    return connection.db;
  }
  function hasLayout(db) {
    const version = db.prepare("PRAGMA user_version").get()?.user_version;
    if (version === LAYOUT_VERSION) return true;
    if (version === 0 && db.prepare("SELECT count(*) AS n FROM sqlite_schema").get()?.n === 0) return false;
    throw startAgain(`it has a different layout (${String(version)}, and this noggin uses ${LAYOUT_VERSION})`);
  }
  function startAgain(why, cause) {
    return new StateDbError("damaged", `noggin can't use ${file}: ${why}. Close noggin everywhere (every chat and app), then delete that file. Your noggins and settings aren't in it.`, cause);
  }
  function explain(error) {
    if (error instanceof StateDbError) return error;
    if (isDamaged(error)) return startAgain("it's damaged", error);
    const reason = error instanceof Error ? error.message : String(error);
    return new StateDbError("unusable", `noggin can't use ${file}: ${reason}`, error);
  }
  const tooBusy = (ms) => new StateDbError("busy", `Other noggin processes have kept ${file} busy for ${Math.round(ms / 1e3)} seconds.`);
  function readNow(view) {
    if (connection?.db.isTransaction) return view.table.read(connection.db);
    let state = view.table.empty;
    try {
      const db = connect();
      if (db) {
        db.exec("BEGIN");
        try {
          if (hasLayout(db)) state = view.table.read(db);
        } finally {
          if (db.isTransaction) db.exec("ROLLBACK");
        }
      }
    } catch (error) {
      if (!isBusy(error)) disconnect();
      throw error;
    }
    view.last = state;
    view.reported = null;
    return state;
  }
  function read(view) {
    try {
      return readNow(view);
    } catch (error) {
      if (!isBusy(error)) reportOnce(view, explain(error));
      return view.last;
    }
  }
  function reportOnce(view, error) {
    const isNews = ![...views].some((v) => v.reported === error.message);
    view.reported = error.message;
    if (isNews && !isDisposed) onError(error);
  }
  async function readWhenFree(view, timeoutMs = busyTimeoutMs) {
    const deadline = now2() + timeoutMs;
    for (; ; ) {
      try {
        return readNow(view);
      } catch (error) {
        if (!isBusy(error)) throw explain(error);
        if (now2() >= deadline) throw tooBusy(timeoutMs);
      }
      await pause();
    }
  }
  async function whenLocked(timeoutMs, deadline, work) {
    let deniedSince = null;
    for (; ; ) {
      if (now2() >= deadline) throw tooBusy(timeoutMs);
      let locked = null;
      try {
        const db = connect({ create: true });
        db.exec("BEGIN EXCLUSIVE");
        if (fileId2(file) === connection.id) {
          if (!hasLayout(db)) db.exec(LAYOUT);
          locked = db;
        } else {
          disconnect();
        }
      } catch (error) {
        if (!isBusy(error)) {
          disconnect();
          deniedSince ??= now2();
          const mayPass = process.platform === "win32" && (isCantOpen(error) || WINDOWS_PASSING_CODES2.has(error.code ?? ""));
          if (!mayPass || now2() - deniedSince >= DENIED_GRACE_MS2) throw explain(error);
        }
      }
      if (locked && now2() < deadline) return work(locked);
      if (locked) undo(locked);
      await pause(file);
    }
  }
  function undo(db) {
    try {
      if (db.isTransaction) db.exec("ROLLBACK");
    } catch {
      disconnect();
    }
  }
  async function mutate(view, change, timeoutMs = busyTimeoutMs) {
    const deadline = now2() + timeoutMs;
    const endTurn = await takeTurn(file, deadline);
    if (!endTurn) throw tooBusy(timeoutMs);
    try {
      return await whenLocked(timeoutMs, deadline, (db) => makeChange(db, view, change));
    } finally {
      endTurn();
    }
  }
  function makeChange(db, view, change) {
    let outcome;
    let before;
    try {
      before = view.table.read(db);
    } catch (error) {
      undo(db);
      disconnect();
      throw explain(error);
    }
    try {
      outcome = change(before, db);
    } catch (error) {
      undo(db);
      throw error;
    }
    try {
      if (outcome.state !== before) view.table.write(db, before, outcome.state);
      db.exec("COMMIT");
    } catch (error) {
      undo(db);
      disconnect();
      throw explain(error);
    }
    view.last = outcome.state;
    tell(view, outcome.state);
    return outcome.result;
  }
  function tell(view, state) {
    if (view.listeners.size === 0) return;
    const json = JSON.stringify(view.table.visible(state));
    if (json === view.told) return;
    view.told = json;
    for (const listener of [...view.listeners]) {
      try {
        listener(state);
      } catch (error) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
  }
  function poll() {
    let version = null;
    try {
      version = connect()?.prepare("PRAGMA data_version").get()?.data_version ?? "no file";
      if (version === seenVersion) return;
    } catch (error) {
      if (isBusy(error)) return;
      disconnect();
    }
    let isUpToDate = version !== null;
    for (const view of views) {
      if (view.listeners.size === 0) continue;
      try {
        tell(view, readNow(view));
      } catch (error) {
        isUpToDate = false;
        if (!isBusy(error)) reportOnce(view, explain(error));
      }
    }
    if (isUpToDate) seenVersion = version;
  }
  function listen(view, listener) {
    if (view.listeners.size === 0) {
      try {
        view.told = JSON.stringify(view.table.visible(readNow(view)));
      } catch (error) {
        view.told = null;
        seenVersion = null;
        if (!isBusy(error)) reportOnce(view, explain(error));
      }
    }
    view.listeners.add(listener);
    if (!pollTimer && !isDisposed) {
      pollTimer = setInterval(poll, POLL_MS);
      pollTimer.unref();
    }
    return {
      dispose() {
        view.listeners.delete(listener);
        stopPollingIfIdle();
      }
    };
  }
  function stopPollingIfIdle() {
    if (!pollTimer || [...views].some((view) => view.listeners.size > 0)) return;
    clearInterval(pollTimer);
    pollTimer = null;
  }
  function viewOf(table) {
    const view = { table, listeners: /* @__PURE__ */ new Set(), last: table.empty, told: null, reported: null };
    views.add(view);
    return view;
  }
  const cardsView = viewOf(cardsTable);
  const mutateCards = (change) => mutate(cardsView, (before) => {
    const { doc, result } = change(before);
    if (doc === before) return { state: before, result };
    const after = sanitizeNotificationsDocument(doc);
    const alreadyThere = new Set(before.notifications.map((n) => n.nogginUri));
    for (const { nogginUri } of after.notifications) {
      if (!alreadyThere.has(nogginUri)) requireNogginUri(nogginUri);
    }
    return { state: after, result };
  });
  const cards = {
    list: (filter) => filterNotifications(read(cardsView).notifications, filter),
    get: (id) => read(cardsView).notifications.find((n) => n.id === id) ?? null,
    post: (input) => mutateCards((doc) => {
      const { doc: next, notification } = applyPostNotification(doc, input);
      return { doc: next, result: notification };
    }),
    dismiss: (input) => mutateCards((doc) => {
      const { doc: next, dismissedIds } = applyDismissNotifications(doc, input);
      return { doc: next, result: { dismissedIds } };
    }),
    patchIdentity: (input) => mutateCards((doc) => {
      const { doc: next, updatedIds } = applyPatchNotificationIdentity(doc, input);
      return { doc: next, result: { updatedIds } };
    }),
    mutate: mutateCards,
    onDidChange: (listener) => listen(cardsView, (doc) => listener([...doc.notifications])),
    async whenRead(timeoutMs) {
      await readWhenFree(cardsView, timeoutMs);
    },
    dispose() {
      cardsView.listeners.clear();
      stopPollingIfIdle();
    }
  };
  const requestsView = viewOf(archiveRequestsTable);
  const archiveRequests = {
    list: () => [...read(requestsView)],
    mutate: (change) => mutate(requestsView, (before) => {
      const { requests, result } = change(before);
      return { state: requests, result };
    }),
    onDidChange: (listener) => listen(requestsView, () => listener())
  };
  const collaboratorsView = viewOf(collaboratorsTable);
  let savesUnderway = 0;
  const collaborators = {
    list: () => [...read(collaboratorsView)],
    async save(id, changes) {
      if (changes.reading) requireNogginUri(changes.reading.nogginUri);
      const apply = (rows) => applyCollaboratorChanges(rows, id, changes);
      if (savesUnderway === 0) {
        const rows = read(collaboratorsView);
        if (apply(rows) === rows) return;
      }
      savesUnderway += 1;
      try {
        await mutate(collaboratorsView, (rows) => ({ state: apply(rows), result: void 0 }));
      } finally {
        savesUnderway -= 1;
      }
    },
    onDidChange: (listener) => listen(collaboratorsView, () => listener())
  };
  function openChat(conversation) {
    const view = viewOf(chatTable(conversation));
    const withNoggin = (chat, uri) => {
      if (chat?.nogginUri === uri) return chat;
      return { ...chat ?? NEW_CHAT, nogginUri: uri, openedAt: Date.now() };
    };
    return {
      read: () => read(view),
      whenRead: (timeoutMs) => readWhenFree(view, timeoutMs),
      async setNoggin(uri) {
        if (uri !== "") requireNogginUri(uri);
        await mutate(view, (chat) => ({ state: withNoggin(chat, uri), result: void 0 }));
      },
      async setFirstNoggin({ hostSessionId: hostSessionId2 = null, fallbackUri = null, timeoutMs }) {
        if (fallbackUri) requireNogginUri(fallbackUri);
        return mutate(view, (chat, db) => {
          if (chat && chat.nogginUri !== null) return { state: chat, result: chat.nogginUri };
          const main = db.prepare(`
            SELECT noggin_uri FROM chats
            WHERE host_session = ? AND is_main = 1 AND noggin_uri <> '' AND conversation <> ?
            ORDER BY opened_at DESC LIMIT 1
          `).get(hostSessionId2 ?? chat?.hostSessionId ?? null, conversation);
          const uri = main?.noggin_uri ?? fallbackUri;
          return { state: uri ? withNoggin(chat, uri) : chat, result: uri || null };
        }, timeoutMs);
      },
      async setHostChat({ hostChatId: hostChatId2, hostSessionId: hostSessionId2, isMain }) {
        const isSame = (chat) => chat?.hostChatId === hostChatId2 && chat.hostSessionId === hostSessionId2 && chat.isMain === isMain;
        if (isSame(read(view))) return;
        await mutate(view, (chat) => ({
          state: isSame(chat) ? chat : { ...chat ?? NEW_CHAT, hostChatId: hostChatId2, hostSessionId: hostSessionId2, isMain },
          result: void 0
        }));
      },
      onDidChange: (listener) => listen(view, listener)
    };
  }
  return {
    path: file,
    cards,
    archiveRequests,
    collaborators,
    chat(conversation) {
      let chat = chats.get(conversation);
      if (!chat) {
        chat = openChat(conversation);
        chats.set(conversation, chat);
      }
      return chat;
    },
    dispose() {
      isDisposed = true;
      for (const view of views) view.listeners.clear();
      stopPollingIfIdle();
      disconnect();
    }
  };
}
function requireNogginUri(uri) {
  if (!isNogginUri(uri)) throw new Error(`a noggin's URI is needed here, not '${uri}'`);
}

// copilot/agent-todos.mjs
var METHOD_NOT_FOUND = -32601;
function createAgentTodoFeed(read) {
  const listeners = /* @__PURE__ */ new Set();
  let latest = null;
  let requested = 0;
  let delivered = 0;
  async function refresh() {
    const seq = ++requested;
    let snapshot2;
    try {
      const result = await read();
      snapshot2 = result ? { todos: result.rows ?? [], dependencies: result.dependencies ?? [] } : { unsupported: true };
    } catch (error) {
      snapshot2 = error?.code === METHOD_NOT_FOUND ? { unsupported: true } : { error: String(error?.message ?? error) };
    }
    if (seq < delivered) return;
    delivered = seq;
    latest = snapshot2;
    for (const listener of [...listeners]) listener(snapshot2);
  }
  return {
    refresh,
    /** @param {(snapshot: AgentTodoSnapshot) => void} listener @returns {() => void} unsubscribe */
    subscribe(listener) {
      listeners.add(listener);
      if (latest) listener(latest);
      void refresh();
      return () => {
        listeners.delete(listener);
      };
    }
  };
}

// copilot/card-messages.mjs
var PROGRESS_INTERVAL_MS = 2 * 6e4;
var FIRST_STATUS_MS = 2e4;
var ACTION_DONE = {
  close_item: "the item is closed",
  archive_session: "this chat is being archived",
  close_and_archive: "the item is closed, and this chat is being archived"
};
var REPLY_START = 'Reply from the noggin to "';
var OWN_WORDS = "You: ";
var replyCardSummary = (text) => `${OWN_WORDS}${text}`;
var hasStatus = ({ summary }) => Boolean(summary) && !summary.startsWith(OWN_WORDS);
var valueText = (value) => Array.isArray(value) ? value.join(", ") : String(value);
function answerMessageText({ values = {}, text }) {
  const answered = Object.entries(values);
  const lines2 = answered.length === 1 ? valueText(answered[0][1]) : answered.map(([name, value]) => `${name}: ${valueText(value)}`).join("\n");
  return [lines2, text].filter(Boolean).join("\n\n") || "Left everything unanswered.";
}
function answerResultText({ values, text, action }) {
  if (action) return `The user clicked "${BUILT_IN_NOTIFICATION_ACTIONS[action].label}" instead of answering. That's done: ${ACTION_DONE[action]}.`;
  const answered = Object.entries(values ?? {});
  if (answered.length === 0) return text ? `User responded: ${text}` : "User accepted but provided no values.";
  const lines2 = answered.length === 1 ? valueText(answered[0][1]) : answered.map(([name, value]) => `${name}=${valueText(value)}`).join(", ");
  return `User responded: ${lines2}${text ? `

The user added: ${text}` : ""}`;
}
function cardReplyMessage({ summary, itemKey, text }) {
  return `${REPLY_START}${summary}"${itemKey ? ` (item \`${itemKey}\`)` : ""}:

${text}`;
}
var FIRST_STATUS = `one line on what you're looking into or about to do, specific to this request ("Checking which of the 6 open sub-items still need a decision", not "Starting" or "Running the plan skill")`;
var runningCall = ({ nogginUri, itemKey, skillName }) => `\`noggin_notify\` with ${[
  ...nogginUri ? [`\`noggin: "${nogginUri}"\``] : [],
  ...itemKey ? [`\`itemKey: "${itemKey}"\``] : [],
  "`running: true`",
  ...skillName ? [`\`skill: "${skillName}"\``] : []
].join(", ")}, and \`summary\`${itemKey ? "" : skillName ? " (plus `itemKey` if this is about one item)" : " (no `itemKey`)"}`;
var cardOf = ({ nogginUri, itemKey }) => ({ nogginUri, itemKey });
function progressRequest(target) {
  return `Keep the user posted on the card that shows you're working. Alongside your very first tool call, however short the work, call ${runningCall(target)}: ${FIRST_STATUS}. Update it as soon as you know what the work really involves, when you move to a new phase, and at least about every two minutes: what's done and what you're doing now. These calls are quiet, so make them alongside your other calls instead of stopping for them.`;
}
function cardReplyGuidance(prompt, notifications) {
  if (!prompt.startsWith(REPLY_START)) return "";
  const card = notifications.find((n) => n.kind === "running" && isFor(n, prompt) || isEndingOf(n, prompt));
  return card ? progressRequest(cardOf(card)) : "";
}
function createProgressReminder({ getStore, getChat, getOtherIds = () => [], now: now3 = Date.now }) {
  let reminded = { id: "", at: 0 };
  return () => {
    const time = now3();
    const chat = getChat();
    if (!chat) return "";
    const all = getStore().list();
    const otherIds = getOtherIds();
    const isAsking = (card) => all.some((n) => n.wait && isSameNotificationScope(n, card));
    const cards = all.filter((n) => isWorkOf(n, chat) && !otherIds.includes(n.id) && !n.run?.hidden && n.run?.phase !== "blocked" && !isAsking(n));
    if (cards.length === 0) return "";
    const latest = cards.reduce((a, b) => Date.parse(b.updatedAt) > Date.parse(a.updatedAt) ? b : a);
    const wasReminded = reminded.id === latest.id;
    const needsFirst = !hasStatus(latest);
    const since = Math.max(Date.parse(latest.updatedAt), wasReminded ? reminded.at : 0);
    if (time - since < (needsFirst && !wasReminded ? FIRST_STATUS_MS : PROGRESS_INTERVAL_MS)) return "";
    reminded = { id: latest.id, at: time };
    if (needsFirst) {
      return `noggin: the card showing your work doesn't say what you're doing yet. Unless you've just posted that, alongside your next tool call, call ${runningCall(cardOf(latest))}: ${FIRST_STATUS}. Skip it if you're about to finish.`;
    }
    return `noggin: the user hasn't had a progress update on this work for over two minutes. Alongside your next tool call, call ${runningCall(cardOf(latest))}, one line on what's done and what you're doing now. Skip it if you're about to finish.`;
  };
}
var needsNoReminder = (prompt) => prompt.startsWith(REPLY_START) || prompt.trimStart().startsWith("<system_notification>");
function waitingCardsReminder(prompt, notifications) {
  const waiting = notifications.filter((n) => n.kind !== "running" && !n.wait);
  if (waiting.length === 0 || needsNoReminder(String(prompt ?? ""))) return "";
  return [
    "Notifications from this chat still waiting for the user in the noggin:",
    ...waiting.map((n) => `- ${n.itemKey ? `item \`${n.itemKey}\`` : "noggin-level"}: "${n.summary}"`),
    "",
    "They stay up until they're dealt with. If this message settles one, clear it with `noggin_notify` (its `itemKey` and `dismiss: true`; add `running: true` if you're now working on that item). Leave the others."
  ].join("\n");
}

// copilot/host-state.mjs
import fs7 from "node:fs";
import path8 from "node:path";
var WAIT_MS = 2e3;
var SKIP_DIRS = /* @__PURE__ */ new Set([
  ".git",
  "node_modules",
  "dist",
  "out",
  "build",
  "release",
  ".venv",
  "venv",
  ".cache",
  ".next",
  ".vite",
  "coverage",
  "test-results"
]);
function normalizeUri(uri) {
  const trimmed3 = String(uri ?? "").trim();
  if (/^file:\/\/\/[A-Za-z]:/.test(trimmed3)) {
    return trimmed3.replace(/^file:\/\/\/([A-Za-z]):/, (_m, d) => `file:///${d.toLowerCase()}:`);
  }
  return trimmed3;
}
var stackOf = (uri) => ({
  panes: uri ? [{ uri, expanded: true, weight: 1 }] : [],
  focusedUri: uri || null
});
function openPanelState({ chat, onError = () => {
}, waitMs = WAIT_MS }) {
  const listeners = /* @__PURE__ */ new Map();
  let shown = null;
  let standIn = null;
  let unsaved = null;
  function chosen() {
    if (unsaved) return unsaved.uri;
    shown = chat.read()?.nogginUri ?? shown;
    return shown;
  }
  const current = () => chosen() ?? standIn;
  async function waitFor(saving, onFailed = onError) {
    let timer;
    await Promise.race([
      saving.catch(onFailed),
      new Promise((resolve) => {
        timer = setTimeout(resolve, waitMs);
      })
    ]);
    clearTimeout(timer);
  }
  async function choose(uri) {
    if (uri !== "" && !isNogginUri(uri)) throw new Error(`a noggin's URI is needed here, not '${uri}'`);
    const mine = { uri };
    unsaved = mine;
    shown = uri;
    for (const listener of listeners.keys()) listeners.set(listener, uri);
    await waitFor(chat.setNoggin(uri).then(() => {
      if (unsaved === mine) unsaved = null;
    }));
    return stackOf(current());
  }
  return {
    read: () => stackOf(current()),
    /** Whether this chat has ever had a noggin open, including one the user has closed. */
    hasOpened: () => chosen() !== null,
    ensureOpen: (uri) => choose(uri),
    /** Take what the panel's page shows. */
    write: (stack) => choose(stack?.focusedUri ?? stack?.panes?.[0]?.uri ?? ""),
    /** Close it if it's one of `uris`, or whatever it is with `all`. */
    async close(uris = [], { all = false } = {}) {
      const uri = current();
      if (!uri || !(all || uris.some((u) => normalizeUri(u) === normalizeUri(uri)))) return { ...stackOf(uri), closed: [] };
      return { ...await choose(""), closed: [uri] };
    },
    /**
     * When the panel opens. A chat that has never had a noggin open gets the one
     * its session's main chat has open, or else the workspace's. If the database
     * can't be used in time it shows the workspace's, and asks again next time.
     */
    async openFirst({ hostSessionId: hostSessionId2, workspaceUri }) {
      if (chosen() === null) {
        const isKnown = standIn !== null;
        await waitFor(
          chat.setFirstNoggin({ hostSessionId: hostSessionId2, fallbackUri: workspaceUri, timeoutMs: waitMs }),
          isKnown ? () => {
          } : onError
        );
        standIn = workspaceUri ?? null;
      }
      return stackOf(current());
    },
    /** Changes made somewhere else than here. */
    onDidChange(listener) {
      listeners.set(listener, current());
      const subscription = chat.onDidChange(() => {
        const uri = current();
        if (uri === listeners.get(listener)) return;
        listeners.set(listener, uri);
        listener(stackOf(uri));
      });
      return {
        dispose() {
          listeners.delete(listener);
          subscription.dispose();
        }
      };
    }
  };
}
async function inspectNogginYamlFile(filePath) {
  let noggin;
  try {
    const stat = fs7.statSync(filePath);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return null;
    noggin = await openFileNoggin(filePath, { pollIntervalMs: 0, emptyFileWaitMs: 0 });
    const title = noggin.title.trim();
    let total = 0;
    let done = 0;
    for (const item of noggin.items) {
      if ("linkTo" in item) continue;
      total += 1;
      if (item.status === "done") done += 1;
    }
    return {
      uri: noggin.location,
      ...title ? { title } : {},
      itemsDone: done,
      itemsTotal: total
    };
  } catch {
    return null;
  } finally {
    await noggin?.dispose();
  }
}
function isNogginYamlFilename(name) {
  const lower = name.toLowerCase();
  return lower === ".noggin.yaml" || lower === ".noggin.yml" || lower === "noggin.yaml" || lower === "noggin.yml" || lower.endsWith(".noggin.yaml") || lower.endsWith(".noggin.yml");
}
async function discoverWorkspaceNoggins(workspacePath, { maxDepth = 3, maxResults = 30 } = {}) {
  if (!workspacePath || typeof workspacePath !== "string") return [];
  const root = path8.resolve(workspacePath);
  if (!fs7.existsSync(root)) return [];
  const found = [];
  async function walk(dir, depth) {
    if (found.length >= maxResults) return;
    let entries;
    try {
      entries = fs7.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= maxResults) return;
      if (!entry.isFile() || !isNogginYamlFilename(entry.name)) continue;
      const full = path8.join(dir, entry.name);
      const info = await inspectNogginYamlFile(full);
      if (info) found.push({ ...info, depth, rel: path8.relative(root, full) });
    }
    if (depth >= maxDepth) return;
    for (const entry of entries) {
      if (found.length >= maxResults) return;
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
      await walk(path8.join(dir, entry.name), depth + 1);
    }
  }
  await walk(root, 0);
  found.sort((a, b) => {
    const aRoot = a.rel.toLowerCase() === ".noggin.yaml" ? 0 : 1;
    const bRoot = b.rel.toLowerCase() === ".noggin.yaml" ? 0 : 1;
    if (aRoot !== bRoot) return aRoot - bRoot;
    if (a.depth !== b.depth) return a.depth - b.depth;
    return a.rel.localeCompare(b.rel);
  });
  return found.map(({ uri, title, itemsDone, itemsTotal }) => ({
    uri,
    ...title ? { title } : {},
    itemsDone,
    itemsTotal
  }));
}

// copilot/ask-user.mjs
var string = (description) => ({ type: "string", description });
var strings = (description) => ({ type: "array", items: { type: "string" }, ...description ? { description } : {} });
var TITLE = string("Human-readable label for the field.");
var HELP = string("Help text describing the field.");
var SELECTED = "Default value selected when the form is first shown.";
var POPULATED = "Default value populated in the input when the form is first shown.";
var field = (type, properties, required, description) => ({
  type: "object",
  properties: { type, title: TITLE, description: HELP, ...properties },
  required: ["type", ...required],
  additionalProperties: false,
  description
});
var typed = (value) => ({ type: "string", const: value });
var titled = (description) => ({
  type: "array",
  items: {
    type: "object",
    properties: {
      const: string("Value submitted when this option is selected."),
      title: string("Display label for this option.")
    },
    required: ["const", "title"],
    additionalProperties: false
  },
  description
});
var multiSelect = (items, required) => field(typed("array"), {
  items: { type: "object", properties: items, required, additionalProperties: false, description: "Schema applied to each item in the array." },
  default: strings("Default values selected when the form is first shown.")
}, ["items"], "Multi-select string field without a minimum or maximum selection count. The user can also add one freeform value outside the listed options.");
var ASK_USER_DECLARATION = {
  name: "ask_user",
  title: "Asking user",
  description: "Ask the user a question and wait for their response.\nUse this tool when you need to ask the user questions during execution. This allows you to:\n1. Gather user preferences or requirements\n2. Clarify ambiguous instructions\n3. Get decisions on implementation choices as you work\n4. Collect multiple related pieces of information in a single interaction",
  parameters: {
    type: "object",
    properties: {
      message: string("A message describing what information you need from the user. Be clear and specific."),
      requestedSchema: {
        type: "object",
        properties: {
          properties: {
            type: "object",
            additionalProperties: {
              anyOf: [
                field(typed("string"), {
                  enum: strings("Suggested string values. The user can also provide a freeform answer."),
                  enumNames: strings("Optional display labels for each suggested value, in the same order as `enum`."),
                  default: string(SELECTED)
                }, ["enum"], "Single-select string field with suggested values and a freeform option."),
                field(typed("string"), {
                  oneOf: titled("Suggested options, each with a value and a display label. The user can also provide a freeform answer."),
                  default: string(SELECTED)
                }, ["oneOf"], "Single-select string field with labeled suggestions and a freeform option."),
                multiSelect({ type: typed("string"), enum: strings("Values shown in the multi-select.") }, ["type", "enum"]),
                multiSelect({ anyOf: titled("Values shown in the multi-select, each with a value and display label.") }, ["anyOf"]),
                field(typed("boolean"), { default: { type: "boolean", description: SELECTED } }, [], "Yes/no field. The user can also provide a freeform answer, so the response may be a string instead of a boolean."),
                field(typed("string"), { default: string(POPULATED) }, [], "Free-text string field without length, pattern, or format restrictions."),
                field({ type: "string", enum: ["number", "integer"], description: "Numeric-style field to present. The user may still provide freeform text." }, { default: { type: "number", description: POPULATED } }, [], "Numeric-style field without type or range enforcement on the user's response.")
              ],
              description: "Definition for a single elicitation form field."
            }
          }
        },
        required: ["properties"],
        additionalProperties: false,
        description: "A form definition. Field metadata controls presentation but does not constrain the user's response."
      }
    },
    required: ["message", "requestedSchema"]
  },
  // Only where the built-in tool is on. Older runtimes know just the first flag.
  overridesBuiltInTool: true,
  onlyOverridesBuiltInTool: true,
  skipPermission: true
};
var UNAVAILABLE = "The user is not available to respond and will review your work later. Work autonomously and make good decisions. If the request is genuinely ambiguous or unresolvable, stop and call task_complete summarizing the ambiguity rather than proceeding on an unfounded assumption.";
var isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
var failure = (message) => ({ textResultForLlm: message, resultType: "failure", error: message });
var listed = (values, names) => values.map((value, i) => ({ value, ...names?.[i] && names[i] !== value ? { label: names[i] } : {} }));
var consts = (options) => options.map((o) => ({ value: o?.const, ...o?.title && o.title !== o.const ? { label: o.title } : {} }));
function optionsOf(schema) {
  if (Array.isArray(schema?.enum)) return listed(schema.enum, schema.enumNames);
  const titledOptions = schema?.oneOf ?? schema?.anyOf;
  return Array.isArray(titledOptions) ? consts(titledOptions) : [];
}
function fieldFrom([name, property]) {
  const schema = isObject(property) ? property : {};
  const isList = schema.type === "array";
  const options = optionsOf(isList ? schema.items : schema).filter((o) => typeof o.value === "string");
  const type = options.length > 0 ? isList ? "multiselect" : "select" : { boolean: "boolean", number: "number", integer: "number" }[schema.type] ?? "text";
  return {
    name,
    type,
    ...schema.title ? { label: schema.title } : {},
    ...schema.description ? { description: schema.description } : {},
    ...options.length > 0 ? { options } : {},
    ...schema.default !== void 0 ? { default: schema.default } : {}
  };
}
function splitMessage(message) {
  const [first, ...rest] = message.trim().split(/\r?\n/);
  const summary = first.replace(/^\s*(?:#{1,6}|[-*>])\s+/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(\*\*|__|`)(.+?)\1/g, "$2").trim();
  const body = (/\]\([^)]*\)/.test(first) ? message : rest.join("\n")).trim();
  return { summary: summary || first.trim(), ...body ? { body } : {} };
}
function notificationFrom({ message, requestedSchema }) {
  const fields = Object.entries(requestedSchema.properties).map(fieldFrom);
  return {
    ...splitMessage(message),
    ...fields.length > 0 ? { fields } : { choices: [{ label: "OK", primary: true }] },
    wait: true
  };
}
function createAskUserTool({
  isEnabled,
  isAutopilot,
  getOpenNoggin,
  getWorkingItem,
  isNestedChat,
  isCanvasOpen: isCanvasOpen2,
  openCanvas,
  notify,
  openForm
}) {
  let showing = null;
  function showCanvas(noggin) {
    showing ??= (async () => await isCanvasOpen2() || await openCanvas(noggin))().finally(() => {
      showing = null;
    });
    return showing;
  }
  async function findPlace() {
    if (!isEnabled()) return null;
    if (await isAutopilot().catch(() => false)) return null;
    const open = await getOpenNoggin();
    const working = getWorkingItem();
    const noggin = isNestedChat() ? working?.nogginUri ?? open : open;
    if (!noggin) return null;
    if (!isNestedChat() && !await showCanvas(noggin)) return null;
    const isThere = working?.itemKey && normalizeUri(working.nogginUri) === normalizeUri(noggin);
    return { noggin, ...isThere ? { itemKey: working.itemKey } : {} };
  }
  async function askInForm({ message, requestedSchema }) {
    let response;
    try {
      response = await openForm({ message, requestedSchema: { type: "object", ...requestedSchema } });
    } catch (error) {
      return failure(`Couldn't show the user the question (${error?.message ?? error}). Ask it in your reply instead, and end your turn.`);
    }
    if (response?.action === "accept") return answerResultText({ values: response.content });
    return response?.action === "decline" ? UNAVAILABLE : "User cancelled the request.";
  }
  return {
    ...ASK_USER_DECLARATION,
    handler: async (args, invocation) => {
      if (typeof args?.message !== "string") return failure('Invalid input: "message": Required');
      if (!isObject(args.requestedSchema?.properties)) return failure(`Invalid input: "requestedSchema": Required, with the form's fields in "properties"`);
      const place = args.message.trim() ? await findPlace().catch(() => null) : null;
      if (!place) return askInForm(args);
      const result = await notify({ ...place, ...notificationFrom(args) }, invocation);
      return typeof result === "string" ? result : askInForm(args);
    }
  };
}
async function joinWithAskUser(join2, askUser, log) {
  try {
    return await join2([askUser]);
  } catch (error) {
    const reason = String(error?.message ?? error);
    if (!reason.includes(askUser.name)) throw error;
    log(`noggin: couldn't replace ask_user, so questions stay in the chat: ${reason}`);
    return join2([]);
  }
}

// copilot/auto-open.mjs
function createAutoOpen({ isEnabled, hasOpened, isOpen, open, onError }) {
  let decided = false;
  return {
    /** The chat added or changed an item in this noggin, or put up a card. */
    async itemTouched(nogginUri) {
      if (decided || !isEnabled()) return;
      decided = true;
      try {
        if (await hasOpened() || await isOpen()) return;
        await open(nogginUri);
      } catch (error) {
        onError(error);
      }
    }
  };
}

// copilot/canvas-server.mjs
import { spawn as spawn3 } from "node:child_process";
import crypto2 from "node:crypto";
import { EventEmitter, once } from "node:events";
import fsSync from "node:fs";
import fs9 from "node:fs/promises";
import http from "node:http";
import os7 from "node:os";
import path10 from "node:path";
import { fileURLToPath as fileURLToPath2, pathToFileURL as pathToFileURL2 } from "node:url";

// engine/providers/memory.mjs
var memoryProvider = {
  scheme: "memory",
  async open(location, opts) {
    const label = String(location || "") || "in-memory";
    const noggin = new MemoryNoggin(label, opts);
    await noggin._init();
    return noggin;
  }
};
providers.register(memoryProvider);
var MemoryNoggin = class {
  constructor(label, opts = {}) {
    this.location = `memory://${label}`;
    this.readOnly = false;
    this._label = label;
    this._initial = opts.initialDocument || null;
    this._verbCtx = opts.now || opts.newKey ? { now: opts.now, newKey: opts.newKey } : void 0;
    this._doc = { schemaVersion: SCHEMA_VERSION, items: [] };
    this._changeListeners = /* @__PURE__ */ new Set();
    this._errorListeners = /* @__PURE__ */ new Set();
    this._disposed = false;
    this._tail = Promise.resolve();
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
    const seed = this._initial ? normalizeDocument(structuredClone(this._initial)) : { schemaVersion: SCHEMA_VERSION, items: [] };
    this._doc = freezeDocument(seed);
  }
  // ── Read accessors ──────────────────────────────────────────────────
  get items() {
    return this._doc.items;
  }
  get roots() {
    return childrenOf({ items: this._doc.items }, null);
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
  findByKey(k) {
    return k ? findByKey4(this._doc.items, k) : null;
  }
  childrenOf(k) {
    return childrenOf({ items: this._doc.items }, k ?? null);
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
  // ── The only mutator ────────────────────────────────────────────────
  /**
   * Execute an atomic read-plan-apply transaction. Serialized through
   * the tail-promise so concurrent callers never interleave.
   */
  transact(plan, { signal } = {}) {
    if (this._disposed) {
      return Promise.reject(new NogginError("memory: noggin disposed", { code: "disposed", exitCode: 2 }));
    }
    if (typeof plan !== "function") {
      return Promise.reject(new NogginError("transact requires a plan function", { code: "invalid-op", exitCode: 2 }));
    }
    const run = async () => {
      signal?.throwIfAborted();
      const done = runTransactionPlan(this._doc, plan);
      this._doc = done.after;
      if (done.changes.length > 0) this._fireChange(done.changes);
      return done;
    };
    const next = this._tail.then(run);
    this._tail = next.catch(() => {
    });
    return next;
  }
  async dispose() {
    if (this._disposed) return;
    this._disposed = true;
    try {
      await this._tail;
    } catch {
    }
    this._changeListeners.clear();
    this._errorListeners.clear();
  }
  describe() {
    return this.location;
  }
  _fireChange(event) {
    for (const h of [...this._changeListeners]) {
      try {
        h(event);
      } catch (err) {
        this._fireError(err);
      }
    }
  }
  _fireError(err) {
    for (const h of [...this._errorListeners]) {
      try {
        h(err);
      } catch {
      }
    }
  }
};
function findByKey4(items, key) {
  for (const it of items) if (it.key === key) return it;
  return null;
}

// rpc/src/envelope.ts
function isRequest(msg) {
  return msg.type === "request";
}
function isCancel(msg) {
  return msg.type === "cancel";
}
function isResponse(msg) {
  return msg.type === "response";
}
function isError(msg) {
  return msg.type === "error";
}
function isNotification(msg) {
  return msg.type === "notification";
}
function isPing(msg) {
  return msg.type === "ping";
}
function isPong(msg) {
  return msg.type === "pong";
}

// rpc/src/errors.ts
var NogginRpcError = class _NogginRpcError extends Error {
  code;
  data;
  constructor(code, message, data) {
    super(message);
    this.name = "NogginRpcError";
    this.code = code;
    this.data = data;
  }
  /** Convert an `RpcErrorPayload` (wire envelope) into a thrown error. */
  static fromPayload(payload) {
    return new _NogginRpcError(payload.code, payload.message, payload.data);
  }
  /** Reverse: convert a thrown error to a transport-ready envelope. */
  toPayload() {
    return { code: this.code, message: this.message, data: this.data };
  }
};
function canceledError(method) {
  return new NogginRpcError("rpc.canceled", `request ${method} was canceled`);
}
function toErrorPayload(thrown) {
  if (thrown instanceof NogginRpcError) {
    return thrown.toPayload();
  }
  if (thrown && typeof thrown === "object" && "code" in thrown && "message" in thrown && typeof thrown.code === "string" && typeof thrown.message === "string") {
    const e = thrown;
    const data = {};
    if (typeof e.exitCode === "number") data.exitCode = e.exitCode;
    return {
      code: e.code,
      message: e.message,
      ...Object.keys(data).length ? { data } : {}
    };
  }
  if (thrown instanceof Error) {
    return { code: "rpc.handler-error", message: thrown.message };
  }
  return { code: "rpc.handler-error", message: String(thrown) };
}

// rpc/src/emitter.ts
var Emitter = class {
  listeners = /* @__PURE__ */ new Set();
  add(handler) {
    this.listeners.add(handler);
    return { dispose: () => {
      this.listeners.delete(handler);
    } };
  }
  emit(payload) {
    for (const h of [...this.listeners]) {
      try {
        h(payload);
      } catch {
      }
    }
  }
  clear() {
    this.listeners.clear();
  }
  get size() {
    return this.listeners.size;
  }
};

// rpc/src/server.ts
var RpcServer = class {
  transport;
  opts;
  handlers = /* @__PURE__ */ new Map();
  /** Requests being answered, by id. */
  running = /* @__PURE__ */ new Map();
  disconnects = new Emitter();
  subscriptions = [];
  nextId = 0;
  disposed = false;
  peerDead = false;
  heartbeatTimer = null;
  lastPingId = null;
  lastPongDeadline = null;
  constructor(transport, opts = {}) {
    this.transport = transport;
    this.opts = {
      heartbeat: {
        intervalMs: opts.heartbeat?.intervalMs ?? 0,
        timeoutMs: opts.heartbeat?.timeoutMs ?? 6e4
      },
      idGenerator: opts.idGenerator ?? (() => `s-ping-${++this.nextId}`)
    };
    this.subscriptions.push(transport.onMessage((m) => this.handleIncoming(m)));
    this.subscriptions.push(transport.onDisconnect(() => this.handleDisconnect("rpc.disconnected", "transport disconnected")));
    this.startHeartbeat();
  }
  get connected() {
    return !this.disposed && !this.peerDead;
  }
  /**
   * Register a handler. Throws if `method` already has a handler —
   * the framework doesn't support chained or layered handlers, and
   * silent overrides cause hard-to-debug routing problems.
   * Returns a `RpcDisposable` that unregisters the handler.
   */
  on(method, handler) {
    if (this.handlers.has(method)) {
      throw new Error(`RpcServer: handler for '${method}' already registered`);
    }
    this.handlers.set(method, handler);
    return { dispose: () => {
      if (this.handlers.get(method) === handler) {
        this.handlers.delete(method);
      }
    } };
  }
  /** Push a notification to the connected client. No correlation, no reply. */
  notify(method, params) {
    if (!this.connected) throw this.disposedError();
    this.transport.send({ type: "notification", method, params });
  }
  /** Register a handler for transport disconnect / dispose. */
  onDisconnect(handler) {
    return this.disconnects.add(handler);
  }
  /**
   * Dispose the server. Closes the transport, fires `onDisconnect`,
   * clears all registered handlers. Idempotent.
   */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stopHeartbeat();
    for (const dispose of this.subscriptions.splice(0)) dispose.dispose();
    this.handlers.clear();
    try {
      this.transport.close();
    } catch {
    }
    this.disconnects.emit();
    this.disconnects.clear();
  }
  async handleIncoming(msg) {
    if (this.disposed) return;
    if (isRequest(msg)) {
      const handler = this.handlers.get(msg.method);
      if (!handler) {
        this.sendError(msg.id, {
          code: "rpc.method-not-found",
          message: `no handler registered for '${msg.method}'`
        });
        return;
      }
      const controller = new AbortController();
      this.running.set(msg.id, controller);
      try {
        const result = await handler(msg.params, { signal: controller.signal });
        const response = { type: "response", id: msg.id, result };
        if (!this.disposed) this.transport.send(response);
      } catch (e) {
        this.sendError(msg.id, controller.signal.aborted ? canceledError(msg.method).toPayload() : toErrorPayload(e));
      } finally {
        this.running.delete(msg.id);
      }
      return;
    }
    if (isCancel(msg)) {
      this.running.get(msg.id)?.abort();
      return;
    }
    if (isNotification(msg)) {
      return;
    }
    if (isPing(msg)) {
      try {
        this.transport.send({ type: "pong", id: msg.id });
      } catch {
      }
      return;
    }
    if (isPong(msg)) {
      if (msg.id === this.lastPingId) {
        this.lastPingId = null;
        if (this.lastPongDeadline) {
          clearTimeout(this.lastPongDeadline);
          this.lastPongDeadline = null;
        }
      }
      return;
    }
    if (isResponse(msg) || isError(msg)) {
      return;
    }
  }
  sendError(id, payload) {
    if (this.disposed) return;
    const msg = { type: "error", id, error: payload };
    try {
      this.transport.send(msg);
    } catch {
    }
  }
  startHeartbeat() {
    const interval = this.opts.heartbeat.intervalMs;
    if (!interval || interval <= 0) return;
    this.heartbeatTimer = setInterval(() => this.sendHeartbeat(), interval);
    if (this.heartbeatTimer && typeof this.heartbeatTimer === "object" && "unref" in this.heartbeatTimer) {
      this.heartbeatTimer.unref?.();
    }
  }
  sendHeartbeat() {
    if (!this.connected) return;
    if (this.lastPingId) return;
    const id = this.opts.idGenerator();
    this.lastPingId = id;
    try {
      this.transport.send({ type: "ping", id });
    } catch {
      return;
    }
    this.lastPongDeadline = setTimeout(
      () => this.handleDisconnect("rpc.heartbeat-timeout", "peer did not respond to heartbeat ping"),
      this.opts.heartbeat.timeoutMs ?? 6e4
    );
    if (this.lastPongDeadline && typeof this.lastPongDeadline === "object" && "unref" in this.lastPongDeadline) {
      this.lastPongDeadline.unref?.();
    }
  }
  stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.lastPongDeadline) {
      clearTimeout(this.lastPongDeadline);
      this.lastPongDeadline = null;
    }
    this.lastPingId = null;
  }
  handleDisconnect(_code, _message) {
    if (this.peerDead || this.disposed) return;
    this.peerDead = true;
    this.stopHeartbeat();
    this.disconnects.emit();
  }
  disposedError() {
    if (this.disposed) return new NogginRpcError("rpc.disposed", "rpc server disposed");
    return new NogginRpcError("rpc.disconnected", "rpc server disconnected");
  }
};

// rpc/src/app-channel.ts
var APP_PREFIX = "app.";

// rpc/src/server-adapter.ts
function createNogginRpcServer(opts) {
  const { transport, providerRegistry, providerFlows, settings: settings2, identity: identity2, notifications, requests, serverOptions } = opts;
  const registry = providerRegistry ?? providers;
  const server = new RpcServer(transport, serverOptions);
  const sessions = /* @__PURE__ */ new Map();
  let nextSessionId = 0;
  let nextSubscriptionId = 0;
  let disposed = false;
  const reconcileNotificationsFor = (noggin, changes) => {
    if (!notifications) return;
    let justClosedKeys;
    let justArchivedKeys;
    if (Array.isArray(changes) && changes.length > 0) {
      const byKey = /* @__PURE__ */ new Map();
      for (const item of noggin.items) {
        if (!isLink(item)) byKey.set(item.key, item);
      }
      for (const change of changes) {
        if (change.kind !== "updated") continue;
        const item = byKey.get(change.key);
        if (!item || isLink(item)) continue;
        if (change.fields.includes("status") && item.status === "done") {
          (justClosedKeys ??= /* @__PURE__ */ new Set()).add(change.key);
        }
        if (change.fields.includes("archived") && item.archived === true) {
          (justArchivedKeys ??= /* @__PURE__ */ new Set()).add(change.key);
        }
      }
    }
    void reconcileStaleItemNotifications(
      notifications,
      noggin.location,
      noggin.items,
      {
        ...justClosedKeys ? { justClosedKeys } : {},
        ...justArchivedKeys ? { justArchivedKeys } : {}
      }
    ).catch(() => {
    });
  };
  server.on("noggin.open", async ({ location, opts: opts2 }) => {
    const mergedOpts = { watch: true, ...opts2 ?? {} };
    const noggin = await openNoggin(location, mergedOpts);
    const sessionId = `sess-${++nextSessionId}`;
    const notificationSub = notifications ? noggin.onDidChange((changes) => reconcileNotificationsFor(noggin, changes)) : void 0;
    sessions.set(sessionId, { noggin, subscriptions: /* @__PURE__ */ new Map(), notificationSub, verbQueue: createQueue() });
    reconcileNotificationsFor(noggin);
    if (!noggin.readOnly && !/^memory:/i.test(noggin.location)) void identity2?.current(noggin.location).catch(() => {
    });
    void identity2?.recognize(noggin.location, noggin.collaborators.map((c) => c.id)).catch(() => {
    });
    return {
      sessionId,
      snapshot: snapshotOf(noggin),
      location: noggin.location,
      describe: noggin.describe(),
      readOnly: noggin.readOnly,
      sourceUri: noggin.sourceUri
    };
  });
  server.on("noggin.close", async ({ sessionId }) => {
    const entry = sessions.get(sessionId);
    if (!entry) throw notFound("session", sessionId);
    entry.notificationSub?.dispose();
    for (const sub of entry.subscriptions.values()) sub.dispose();
    entry.subscriptions.clear();
    await entry.noggin.dispose();
    sessions.delete(sessionId);
    return { sessionId };
  });
  server.on("noggin.snapshot", ({ sessionId }) => {
    const entry = requireSession(sessions, sessionId);
    return { snapshot: snapshotOf(entry.noggin) };
  });
  server.on("noggin.show", async ({ sessionId, opts: opts2 }) => {
    const entry = requireSession(sessions, sessionId);
    return verbs.show(entry.noggin, opts2);
  });
  server.on("noggin.subscribe", ({ sessionId }) => {
    const entry = requireSession(sessions, sessionId);
    const subscriptionId = `sub-${++nextSubscriptionId}`;
    const changeSub = entry.noggin.onDidChange((changes) => {
      if (!server.connected) return;
      try {
        server.notify("noggin.changed", {
          subscriptionId,
          sessionId,
          changes,
          // Authoritative state AFTER the changes. The client uses this
          // to rebase any optimistic predictions; the diff alone isn't
          // enough because `updated` entries carry only field-name lists.
          snapshot: snapshotOf(entry.noggin),
          ...entry.activeClientOpId !== void 0 ? { clientOpId: entry.activeClientOpId } : {}
        });
      } catch {
      }
    });
    const errorSub = entry.noggin.onDidError((err) => {
      if (!server.connected) return;
      try {
        server.notify("noggin.errored", {
          subscriptionId,
          sessionId,
          code: err.code,
          message: err.message,
          exitCode: err.exitCode
        });
      } catch {
      }
    });
    entry.subscriptions.set(subscriptionId, {
      dispose: () => {
        changeSub.dispose();
        errorSub.dispose();
      }
    });
    return { subscriptionId };
  });
  server.on("noggin.unsubscribe", ({ subscriptionId }) => {
    for (const entry of sessions.values()) {
      const sub = entry.subscriptions.get(subscriptionId);
      if (sub) {
        sub.dispose();
        entry.subscriptions.delete(subscriptionId);
        return { subscriptionId };
      }
    }
    return { subscriptionId };
  });
  for (const verb of Object.keys(verbs)) {
    if (verb === "show" || verb === "copy") continue;
    const run = verbs[verb];
    server.on(`verb.${verb}`, ({ sessionId, opts: opts2, clientOpId, newKeys }, { signal }) => {
      const entry = requireSession(sessions, sessionId);
      return entry.verbQueue.run(async () => {
        entry.activeClientOpId = clientOpId;
        try {
          return await run(entry.noggin, opts2, { signal, ...newKeys?.length ? { newKey: repeating(newKeys) } : {} });
        } finally {
          entry.activeClientOpId = void 0;
        }
      }, signal);
    });
  }
  server.on("verb.copy", async ({ sourceSessionId, destSessionId, opts: opts2 }, { signal }) => {
    const source = requireSession(sessions, sourceSessionId);
    const dest = requireSession(sessions, destSessionId);
    return verbs.copy(source.noggin, dest.noggin, opts2, { signal });
  });
  server.on("provider.list", () => {
    const list = registry.list();
    return {
      providers: list.map((p) => ({ scheme: p.scheme }))
    };
  });
  server.on("provider.describe", async ({ scheme }) => {
    const entry = registry.get(scheme);
    if (!entry) throw new NogginRpcError("no-provider", `no provider registered for scheme '${scheme}'`);
    const extra = await providerFlows?.describe?.(scheme) ?? {};
    return { scheme, ...extra };
  });
  server.on("provider.create", async ({ scheme, hints }, context) => {
    if (!providerFlows?.create) throw notImplemented("provider.create");
    const location = await providerFlows.create(scheme, hints, context);
    return { location };
  });
  server.on("provider.open", async ({ scheme, hints }, context) => {
    if (!providerFlows?.pickToOpen) throw notImplemented("provider.open");
    const location = await providerFlows.pickToOpen(scheme, hints, context);
    return { location };
  });
  server.on("provider.listInstances", async ({ scheme }) => {
    if (!providerFlows?.listInstances) throw notImplemented("provider.listInstances");
    const instances2 = await providerFlows.listInstances(scheme);
    return { instances: instances2 };
  });
  server.on("settings.values", ({ noggin }) => {
    if (!settings2) throw notImplemented("settings.values");
    return { values: settingsSnapshot(settings2, noggin) };
  });
  server.on("settings.set", async ({ id, value, noggin }, { signal }) => {
    if (!settings2) throw notImplemented("settings.set");
    await settings2.set(id, value, noggin, { signal });
    return { id };
  });
  const settingsSub = settings2?.onDidChange((change) => {
    if (!server.connected) return;
    try {
      server.notify("settings.changed", change);
    } catch {
    }
  });
  server.on("identity.current", async ({ noggin }) => {
    if (!identity2) throw notImplemented("identity.current");
    return { person: await identity2.current(noggin) };
  });
  server.on("identity.find", async ({ noggin, source }, { signal }) => {
    if (!identity2) throw notImplemented("identity.find");
    return { people: await identity2.find(noggin, source, { signal }) };
  });
  for (const [name, handler] of Object.entries(requests ?? {})) {
    server.on(APP_PREFIX + name, handler);
  }
  const disconnectSub = server.onDisconnect(async () => {
    await dispose();
  });
  async function dispose() {
    if (disposed) return;
    disposed = true;
    disconnectSub.dispose();
    settingsSub?.dispose();
    for (const entry of sessions.values()) {
      entry.notificationSub?.dispose();
      for (const sub of entry.subscriptions.values()) sub.dispose();
      entry.subscriptions.clear();
      try {
        await entry.noggin.dispose();
      } catch {
      }
    }
    sessions.clear();
    server.dispose();
  }
  return {
    get connected() {
      return !disposed && server.connected;
    },
    sendUpdate(name, data) {
      if (!server.connected) return;
      try {
        server.notify(APP_PREFIX + name, data);
      } catch {
      }
    },
    dispose
  };
}
function snapshotOf(noggin) {
  return {
    schemaVersion: SCHEMA_VERSION,
    ...noggin.title ? { title: noggin.title } : {},
    ...noggin.instructions ? { instructions: noggin.instructions } : {},
    ...noggin.skills?.length ? { skills: noggin.skills.map((s) => ({ ...s })) } : {},
    ...noggin.collaborators?.length ? { collaborators: noggin.collaborators.map((c) => ({ ...c })) } : {},
    ...noggin.deleted?.length ? {
      deleted: noggin.deleted.map((it) => ({
        key: it.key,
        parentKey: it.parentKey,
        title: it.title,
        ...it.description !== void 0 ? { description: it.description } : {},
        status: it.status,
        ...it.paused ? { paused: true } : {},
        ...it.archived ? { archived: true } : {},
        createdAt: it.createdAt,
        ...it.createdBy !== void 0 ? { createdBy: it.createdBy } : {},
        ...it.lastChangedBy !== void 0 ? { lastChangedBy: it.lastChangedBy } : {},
        ...it.lastChangedAt !== void 0 ? { lastChangedAt: it.lastChangedAt } : {},
        history: (it.history ?? []).map(cloneHistoryEntry2),
        ...it.after?.length ? { after: [...it.after] } : {},
        ...it.attachments?.length ? { attachments: it.attachments.map((a) => ({ ...a })) } : {}
      }))
    } : {},
    // Deep-cloned items: the engine's accessor returns frozen objects
    // we don't want crossing the wire as references.
    items: noggin.items.map((it) => isLink(it) ? { key: it.key, parentKey: it.parentKey, linkTo: it.linkTo, createdAt: it.createdAt } : {
      key: it.key,
      parentKey: it.parentKey,
      title: it.title,
      ...it.description !== void 0 ? { description: it.description } : {},
      status: it.status,
      ...it.paused ? { paused: true } : {},
      ...it.archived ? { archived: true } : {},
      createdAt: it.createdAt,
      ...it.createdBy !== void 0 ? { createdBy: it.createdBy } : {},
      ...it.lastChangedBy !== void 0 ? { lastChangedBy: it.lastChangedBy } : {},
      ...it.lastChangedAt !== void 0 ? { lastChangedAt: it.lastChangedAt } : {},
      history: (it.history ?? []).map(cloneHistoryEntry2),
      ...it.after?.length ? { after: [...it.after] } : {},
      ...it.attachments?.length ? { attachments: it.attachments.map((a) => ({ ...a })) } : {}
    })
  };
}
function cloneHistoryEntry2(entry) {
  if (entry.kind === "prerequisites" || entry.kind === "attachments") {
    return {
      ...entry,
      ...entry.added ? { added: [...entry.added] } : {},
      ...entry.removed ? { removed: [...entry.removed] } : {}
    };
  }
  return { ...entry };
}
function repeating(keys) {
  let next = 0;
  return () => keys[next++ % keys.length];
}
function requireSession(sessions, sessionId) {
  const entry = sessions.get(sessionId);
  if (!entry) throw notFound("session", sessionId);
  return entry;
}
function notFound(kind, id) {
  return new NogginRpcError(`no-${kind}`, `unknown ${kind}: ${id}`);
}
function notImplemented(method) {
  return new NogginRpcError(
    "not-implemented",
    `${method} is not implemented by this server (no providerFlows or settings supplied)`
  );
}

// copilot/os-dialogs.mjs
import { spawn as spawn2 } from "node:child_process";
import fs8 from "node:fs";
import path9 from "node:path";
import { pathToFileURL } from "node:url";
function runCommand2(command, args, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn2(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      signal
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.once("error", reject);
    child.once("close", (code) => {
      const canceled = command === "zenity" && code === 1 || command === "osascript" && /\(-128\)$/.test(stderr.trim());
      if (code === 0 || canceled) resolve(stdout.trim() || null);
      else reject(new Error(stderr.trim() || `The file picker stopped before it could open (exit ${code}).`));
    });
  });
}
function psSingleQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}
async function openDialogWin32({ title = "Open noggin", defaultPath, signal }) {
  const initDir = defaultPath && fs8.existsSync(defaultPath) ? fs8.statSync(defaultPath).isDirectory() ? defaultPath : path9.dirname(defaultPath) : void 0;
  const script = [
    "Add-Type -AssemblyName System.Windows.Forms",
    "[System.Windows.Forms.Application]::EnableVisualStyles()",
    "$owner = New-Object System.Windows.Forms.Form",
    "$owner.TopMost = $true",
    "$dlg = New-Object System.Windows.Forms.OpenFileDialog",
    `$dlg.Title = ${psSingleQuote(title)}`,
    "$dlg.Filter = 'Noggin YAML (*.yaml;*.yml)|*.yaml;*.yml|All files (*.*)|*.*'",
    ...initDir ? [`$dlg.InitialDirectory = ${psSingleQuote(initDir)}`] : [],
    "if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dlg.FileName) }",
    "$owner.Dispose()"
  ].join("; ");
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return runCommand2("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", encoded], signal);
}
async function saveDialogWin32({
  title = "Create new noggin",
  defaultPath,
  defaultFilename = ".noggin.yaml",
  filter = "Noggin YAML (*.yaml)|*.yaml|All files (*.*)|*.*",
  defaultExt = "yaml",
  signal
}) {
  const initDir = defaultPath && fs8.existsSync(defaultPath) ? fs8.statSync(defaultPath).isDirectory() ? defaultPath : path9.dirname(defaultPath) : void 0;
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
    "Add-Type -AssemblyName System.Windows.Forms",
    "[System.Windows.Forms.Application]::EnableVisualStyles()",
    "$owner = New-Object System.Windows.Forms.Form",
    "$owner.TopMost = $true",
    "$dlg = New-Object System.Windows.Forms.SaveFileDialog",
    `$dlg.Title = ${psSingleQuote(title)}`,
    `$dlg.FileName = ${psSingleQuote(defaultFilename)}`,
    `$dlg.Filter = ${psSingleQuote(filter)}`,
    `$dlg.DefaultExt = ${psSingleQuote(defaultExt)}`,
    ...initDir ? [`$dlg.InitialDirectory = ${psSingleQuote(initDir)}`] : [],
    "if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dlg.FileName) }",
    "$owner.Dispose()"
  ].join("; ");
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return runCommand2("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", encoded], signal);
}
async function openDialogDarwin({ title = "Open noggin", defaultPath, signal }) {
  const defaultLoc = defaultPath && fs8.existsSync(defaultPath) ? ` default location POSIX file ${JSON.stringify(defaultPath)}` : "";
  const script = `POSIX path of (choose file with prompt ${JSON.stringify(title)} of type {"yaml", "yml"}${defaultLoc})`;
  return runCommand2("osascript", ["-e", script], signal);
}
async function saveDialogDarwin({ title = "Create new noggin", defaultPath, defaultFilename = ".noggin.yaml", signal }) {
  const defaultLoc = defaultPath && fs8.existsSync(defaultPath) ? ` default location POSIX file ${JSON.stringify(defaultPath)}` : "";
  const script = `POSIX path of (choose file name with prompt ${JSON.stringify(title)} default name ${JSON.stringify(defaultFilename)}${defaultLoc})`;
  return runCommand2("osascript", ["-e", script], signal);
}
async function openDialogLinux({ title = "Open noggin", defaultPath, signal }) {
  const args = ["--file-selection", `--title=${title}`, "--file-filter=Noggin YAML | *.yaml *.yml"];
  if (defaultPath) args.push(`--filename=${defaultPath.endsWith("/") ? defaultPath : `${defaultPath}/`}`);
  return runCommand2("zenity", args, signal);
}
async function saveDialogLinux({
  title = "Create new noggin",
  defaultPath,
  defaultFilename = ".noggin.yaml",
  linuxFilter = "Noggin YAML | *.yaml",
  signal
}) {
  const args = ["--file-selection", "--save", "--confirm-overwrite", `--title=${title}`, `--file-filter=${linuxFilter}`];
  const base = defaultPath ? path9.join(defaultPath, defaultFilename) : defaultFilename;
  args.push(`--filename=${base}`);
  return runCommand2("zenity", args, signal);
}
async function pickOpenFileNative(opts = {}) {
  let chosen = null;
  if (process.platform === "win32") chosen = await openDialogWin32(opts);
  else if (process.platform === "darwin") chosen = await openDialogDarwin(opts);
  else chosen = await openDialogLinux(opts);
  return chosen ? pathToFileURL(path9.resolve(chosen)).href : null;
}
async function pickSaveFileNative(opts = {}) {
  let chosen = null;
  if (process.platform === "win32") chosen = await saveDialogWin32(opts);
  else if (process.platform === "darwin") chosen = await saveDialogDarwin(opts);
  else chosen = await saveDialogLinux(opts);
  return chosen ? path9.resolve(chosen) : null;
}
function createNodeProviderFlows({ getWorkspacePath } = {}) {
  return {
    async describe(scheme) {
      if (scheme === "file://" || scheme === "file") {
        return { displayName: "Local file", description: "YAML file on disk. Watched for external edits." };
      }
      if (scheme === "https://" || scheme === "https" || scheme === "http://" || scheme === "http") {
        return { displayName: "Public URL (read-only)", description: "Read-only YAML document fetched over HTTP(S)." };
      }
      return {};
    },
    async pickToOpen(scheme, hints, { signal } = {}) {
      if (scheme !== "file://" && scheme !== "file") return null;
      const defaultPath = typeof hints?.defaultPath === "string" && hints.defaultPath || getWorkspacePath?.() || void 0;
      return pickOpenFileNative({ title: "Open noggin", defaultPath, signal });
    },
    async create(scheme, hints, { signal } = {}) {
      if (scheme !== "file://" && scheme !== "file") return null;
      const defaultPath = typeof hints?.defaultPath === "string" && hints.defaultPath || getWorkspacePath?.() || void 0;
      const defaultFilename = typeof hints?.defaultFilename === "string" && hints.defaultFilename.trim() || ".noggin.yaml";
      const title = typeof hints?.title === "string" && hints.title.trim() || void 0;
      const chosenPath = await pickSaveFileNative({ title: "Create new noggin", defaultPath, defaultFilename, signal });
      if (!chosenPath) return null;
      return createFileNoggin(chosenPath, { title, signal });
    }
  };
}

// copilot/canvas-server.mjs
var OS_PREFER_EXTENSIONS = /* @__PURE__ */ new Set([
  ".pdf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
  ".zip",
  ".7z",
  ".rar"
]);
var REVEAL_ONLY_EXTENSIONS = /* @__PURE__ */ new Set([
  ".exe",
  ".bat",
  ".cmd",
  ".com",
  ".msi",
  ".ps1",
  ".vbs",
  ".vbe",
  ".jse",
  ".wsf",
  ".wsh",
  ".scr",
  ".pif",
  ".cpl",
  ".sh",
  ".command",
  ".app"
]);
function findOnPath(names) {
  const dirs = (process.env.PATH || "").split(path10.delimiter).filter(Boolean);
  for (const name of names) {
    for (const dir of dirs) {
      const candidate = path10.join(dir, name);
      if (fsSync.existsSync(candidate)) return candidate;
    }
  }
  return null;
}
function findVsCodeExecutable() {
  const preferInsiders = /insiders/i.test(
    `${process.execPath} ${process.env.COPILOT_SDK_PATH ?? ""} ${process.env.VSCODE_IPC_HOOK_CLI ?? ""} ${process.env.VSCODE_GIT_ASKPASS_MAIN ?? ""} ${import.meta.url}`
  );
  if (process.platform === "win32") {
    const order = preferInsiders ? [
      { cmd: "code-insiders.cmd", exe: "Code - Insiders.exe" },
      { cmd: "code.cmd", exe: "Code.exe" }
    ] : [
      { cmd: "code.cmd", exe: "Code.exe" },
      { cmd: "code-insiders.cmd", exe: "Code - Insiders.exe" }
    ];
    for (const { cmd, exe } of order) {
      const found = findOnPath([cmd]);
      if (found) {
        const siblingExe = path10.resolve(path10.dirname(found), "..", exe);
        if (fsSync.existsSync(siblingExe)) return siblingExe;
      }
    }
    return null;
  }
  return findOnPath(preferInsiders ? ["code-insiders", "code"] : ["code", "code-insiders"]);
}
function spawnDetached(command, args) {
  return new Promise((resolve) => {
    try {
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      const child = spawn3(command, args, {
        detached: true,
        stdio: "ignore",
        shell: false,
        windowsHide: true,
        env
      });
      child.once("error", () => resolve(false));
      child.once("spawn", () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}
async function openWithOsDefault(target, { reveal = false } = {}) {
  if (process.platform === "win32") {
    if (reveal) return spawnDetached("explorer.exe", [`/select,${target}`]);
    return spawnDetached("rundll32.exe", ["url.dll,FileProtocolHandler", target]);
  }
  if (process.platform === "darwin") {
    return spawnDetached("open", reveal ? ["-R", target] : [target]);
  }
  return spawnDetached("xdg-open", [reveal ? path10.dirname(target) : target]);
}
async function defaultOpenAttachment(resolved, { openInEditor: openInEditor2, signal }) {
  if (resolved.kind === "url") {
    if (!/^https?:\/\//i.test(resolved.url)) throw new Error(`Can't open this kind of link: ${resolved.url}`);
    if (!await openWithOsDefault(resolved.url)) throw new Error(`Couldn't open ${resolved.url}`);
    return;
  }
  if (!fsSync.existsSync(resolved.path)) throw new Error(`File not found: ${resolved.path}`);
  const ext = path10.extname(resolved.path).toLowerCase();
  if (!OS_PREFER_EXTENSIONS.has(ext)) {
    if (openInEditor2 && fsSync.statSync(resolved.path).isFile()) {
      try {
        await openInEditor2(resolved.path, { signal });
        return;
      } catch {
        signal?.throwIfAborted();
      }
    }
    const codeBin = findVsCodeExecutable();
    if (codeBin && await spawnDetached(codeBin, ["--reuse-window", resolved.path])) return;
  }
  if (!await openWithOsDefault(resolved.path, { reveal: REVEAL_ONLY_EXTENSIONS.has(ext) })) {
    throw new Error(`Couldn't open ${resolved.path}`);
  }
}
var MAX_BODY_BYTES = 4 * 1024 * 1024;
var RETURN_KEYBOARD_MS = 5e3;
var HEARTBEAT_MS = 25e3;
var CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".ttf": "font/ttf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};
var CSP = [
  "default-src 'none'",
  "script-src 'self'",
  // Radix and react-arborist position overlays and rows with inline styles.
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'"
].join("; ");
async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error("request body too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}
function sendJson(res, status, value) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
}
function createSseTransport(res) {
  const messageHandlers = /* @__PURE__ */ new Set();
  const disconnectHandlers = /* @__PURE__ */ new Set();
  let closed = false;
  const transport = {
    send(message) {
      if (closed) throw new Error("canvas connection closed");
      res.write(`data: ${JSON.stringify(message)}

`);
    },
    onMessage(handler) {
      messageHandlers.add(handler);
      return { dispose: () => {
        messageHandlers.delete(handler);
      } };
    },
    onDisconnect(handler) {
      if (closed) {
        queueMicrotask(handler);
        return { dispose: () => {
        } };
      }
      disconnectHandlers.add(handler);
      return { dispose: () => {
        disconnectHandlers.delete(handler);
      } };
    },
    close() {
      if (closed) return;
      closed = true;
      res.end();
      for (const handler of [...disconnectHandlers]) {
        try {
          handler();
        } catch {
        }
      }
      disconnectHandlers.clear();
      messageHandlers.clear();
    },
    deliver(message) {
      if (closed) return;
      for (const handler of [...messageHandlers]) handler(message);
    }
  };
  return transport;
}
function resolveUserInputToUri(rawInput, workspacePath) {
  const loc = typeof rawInput === "string" ? rawInput.trim() : "";
  if (!loc) throw new Error("location is required");
  if (/^file:\/\//i.test(loc)) return pathToFileURL2(fileURLToPath2(loc)).href;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(loc)) return loc;
  if (loc === "~" || loc.startsWith("~/") || loc.startsWith("~\\")) {
    return pathToFileURL2(path10.join(os7.homedir(), loc.slice(1))).href;
  }
  const base = workspacePath || process.cwd();
  return pathToFileURL2(path10.resolve(base, loc)).href;
}
async function startCanvasServer({
  location = null,
  workspacePath: initialWorkspacePath = null,
  session: initialSession = null,
  startOnThisChat = false,
  returnKeyboard: returnKeyboard2 = null,
  hostState = null,
  onHostStateChanged = null,
  onVisibilityChanged = null,
  providerFlows: customProviderFlows = null,
  assetsDir,
  agentTodos: agentTodos2,
  settings: settings2,
  identity: identity2,
  staleness: staleness2,
  reloadExtensions,
  runSkill = null,
  startNewSession = null,
  archiveChat: archiveChat2 = null,
  openChat = null,
  renameChat = null,
  skillCapabilities: skillCapabilities2 = null,
  notifications = null,
  vscodeWait: vscodeWait2 = null,
  openInEditor: openInEditor2 = null,
  openAttachment = (resolved, { signal }) => defaultOpenAttachment(resolved, { openInEditor: openInEditor2, signal })
}) {
  const assets = new Set((await fs9.readdir(assetsDir, { withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => entry.name));
  const token = crypto2.randomBytes(16).toString("hex");
  const base = `/${token}/`;
  const connections = /* @__PURE__ */ new Map();
  const arrivals = new EventEmitter();
  let host = "";
  let reloading = null;
  let lastVisible = false;
  let currentWorkspacePath = initialWorkspacePath;
  let currentSession = initialSession;
  const returnKeyboardUntil = returnKeyboard2 ? Date.now() + RETURN_KEYBOARD_MS : 0;
  const providerFlows = customProviderFlows ?? createNodeProviderFlows({
    getWorkspacePath: () => currentWorkspacePath
  });
  function sendUpdate(name, data) {
    for (const { rpc } of connections.values()) rpc.sendUpdate(name, data);
  }
  const isClientVisible = () => [...connections.values()].some((connection) => connection.visible);
  function noteVisibility() {
    const visible = isClientVisible();
    if (visible === lastVisible) return;
    lastVisible = visible;
    onVisibilityChanged?.(visible);
  }
  const stackOf2 = ({ panes, focusedUri }) => ({ panes, focusedUri });
  const unsubscribeStaleness = staleness2?.subscribe(() => sendUpdate("stale", null));
  const unsubscribeHostState = hostState?.onDidChange?.((state) => {
    sendUpdate("stack", stackOf2(state));
    void onHostStateChanged?.(state);
  });
  const unsubscribeNotifications = notifications?.onDidChange?.((items) => sendUpdate("notifications", items));
  const unsubscribeVsCodeWait = vscodeWait2?.subscribe((wait) => sendUpdate("vscodeWait", wait));
  const heartbeat = setInterval(() => {
    for (const { res } of connections.values()) res.write(": ping\n\n");
  }, HEARTBEAT_MS);
  heartbeat.unref();
  const requestsFor = (connection) => ({
    config: () => ({
      location,
      workspacePath: currentWorkspacePath,
      session: currentSession,
      stack: hostState ? stackOf2(hostState.read()) : null,
      notifications: notifications?.list?.() ?? [],
      vscodeWait: vscodeWait2?.read() ?? null,
      stale: Boolean(staleness2?.check()),
      canReload: Boolean(reloadExtensions),
      canRunSkills: Boolean(runSkill),
      canRunInNestedSession: Boolean(skillCapabilities2?.canRunInNestedSession?.()),
      canStartNewSession: Boolean(startNewSession && skillCapabilities2?.canStartNewSession?.()),
      canRenameChats: Boolean(renameChat && skillCapabilities2?.canRenameChats?.()),
      startOnThisChat,
      returnKeyboardMs: Math.max(0, returnKeyboardUntil - Date.now())
    }),
    visibility: ({ visible }) => {
      connection.visible = visible;
      noteVisibility();
    },
    "keyboard.return": (_params, { signal }) => returnKeyboard2?.({ signal }),
    "workspace.noggins": async () => ({
      workspacePath: currentWorkspacePath,
      noggins: currentWorkspacePath ? await discoverWorkspaceNoggins(currentWorkspacePath) : []
    }),
    "stack.read": () => hostState ? stackOf2(hostState.read()) : { panes: [], focusedUri: null },
    "stack.save": async (stack) => {
      const saved = hostState ? await hostState.write(stack) : stack;
      void onHostStateChanged?.(saved);
    },
    "noggin.resolve": ({ input }) => resolveUserInputToUri(input, currentWorkspacePath),
    "noggin.create": ({ title, filename }, { signal }) => {
      if (!currentWorkspacePath) throw new Error("no workspace folder attached");
      const target = path10.join(currentWorkspacePath, path10.basename(filename.trim()) || ".noggin.yaml");
      return createFileNoggin(target, { title: title.trim() || void 0, signal });
    },
    "noggin.recreate": async ({ uri }, { signal }) => {
      if (!/^file:\/\//i.test(uri)) throw new Error("Only a noggin in a local file can be recreated.");
      await createFileNoggin(fileURLToPath2(uri), { signal });
    },
    "noggin.saveCopy": async ({ sourceUri, defaultFilename }, { signal }) => {
      const chosen = await pickSaveFileNative({
        title: "Save local copy of noggin",
        defaultPath: currentWorkspacePath ?? void 0,
        defaultFilename,
        signal
      });
      if (!chosen) return null;
      const source = await openNoggin(sourceUri, { watch: false });
      try {
        return await createFileNoggin(chosen, { from: source, replace: true, signal });
      } finally {
        await source.dispose();
      }
    },
    "markdown.save": async ({ text, sourceUri }, { signal }) => {
      if (typeof text !== "string") throw new Error("Expected Markdown text.");
      const chosen = await pickSaveFileNative({
        title: "Export to Markdown",
        defaultPath: currentWorkspacePath ?? void 0,
        defaultFilename: "noggin.md",
        defaultExt: "md",
        filter: "Markdown (*.md)|*.md",
        linuxFilter: "Markdown | *.md",
        signal
      });
      signal.throwIfAborted();
      if (!chosen) return false;
      if (path10.extname(chosen).toLowerCase() !== ".md") throw new Error("Choose a file ending in .md.");
      if (sourceUri?.startsWith("file:") && !path10.relative(fileURLToPath2(sourceUri), chosen)) {
        throw new Error("Choose a different file so the export does not replace your noggin.");
      }
      await fs9.writeFile(chosen, text, { encoding: "utf8", signal });
      return true;
    },
    "attachment.normalize": ({ target, noggin }) => normalizeAttachmentTarget(target, noggin),
    "attachment.open": async ({ target, noggin }, { signal }) => {
      await openAttachment(resolveAttachmentTarget(target, noggin ?? location), { signal });
    },
    "skill.run": async (params, { signal }) => {
      const { fallback, fallbackFrom, fallbackReason } = await runSkill(params, { signal });
      return { fallback, fallbackFrom, fallbackReason };
    },
    "session.start": async (params, { signal }) => {
      await startNewSession(params, { signal });
    },
    "chat.archive": async (params, { signal }) => {
      await archiveChat2(params, { signal });
    },
    "chat.open": async (params, { signal }) => {
      await openChat(params, { signal });
    },
    "chat.rename": async (params, { signal }) => {
      await renameChat(params, { signal });
    },
    "notification.act": (params, { signal }) => notifications.act(params, { signal }),
    "todos.watch": ({ on }) => {
      connection.stopTodos?.();
      connection.stopTodos = on ? agentTodos2?.subscribe((todos) => connection.rpc.sendUpdate("todos", todos)) : null;
    },
    reload: () => {
      reloading ??= Promise.resolve(reloadExtensions()).finally(() => {
        reloading = null;
      });
      return reloading;
    }
  });
  async function serveAsset(res, name) {
    const body = await fs9.readFile(path10.join(assetsDir, name));
    const headers = {
      "content-type": CONTENT_TYPES[path10.extname(name)] ?? "application/octet-stream",
      "cache-control": "no-store"
    };
    if (name === "index.html") headers["content-security-policy"] = CSP;
    res.writeHead(200, headers);
    res.end(body);
  }
  function openConnection(req, res) {
    const id = crypto2.randomBytes(12).toString("hex");
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    const transport = createSseTransport(res);
    const connection = { res, transport, rpc: null, visible: false, stopTodos: null };
    connection.rpc = createNogginRpcServer({
      transport,
      settings: settings2,
      identity: identity2,
      providerFlows,
      notifications: notifications?.list && notifications?.dismiss ? notifications : void 0,
      requests: requestsFor(connection)
    });
    connections.set(id, connection);
    arrivals.emit("page");
    req.on("close", () => closeConnection(id));
    res.write(`event: hello
data: ${JSON.stringify({ connection: id })}

`);
  }
  function closeConnection(id) {
    const connection = connections.get(id);
    if (!connection) return;
    connections.delete(id);
    connection.stopTodos?.();
    connection.transport.close();
    noteVisibility();
  }
  async function receive(req, res, id) {
    const connection = connections.get(id);
    if (!connection) return sendJson(res, 404, { error: "unknown connection" });
    let messages;
    try {
      messages = JSON.parse(await readBody(req));
    } catch (error) {
      return sendJson(res, 400, { error: String(error?.message ?? error) });
    }
    const valid = Array.isArray(messages) && messages.every((m) => m && typeof m === "object" && !Array.isArray(m) && typeof m.type === "string");
    if (!valid) return sendJson(res, 400, { error: "body must be an array of rpc messages" });
    for (const message of messages) connection.transport.deliver(message);
    res.writeHead(204, { "cache-control": "no-store" });
    res.end();
  }
  const server = http.createServer(async (req, res) => {
    try {
      if (req.headers.host !== host) return sendJson(res, 403, { error: "forbidden" });
      const url2 = new URL(req.url ?? "/", `http://${host}`);
      if (!url2.pathname.startsWith(base)) return sendJson(res, 404, { error: "not found" });
      const route = url2.pathname.slice(base.length);
      if (req.method === "GET") {
        if (route === "") return await serveAsset(res, "index.html");
        if (route === "rpc/events") return openConnection(req, res);
        if (assets.has(route)) return await serveAsset(res, route);
      }
      const post = /^rpc\/([0-9a-f]+)$/.exec(route);
      if (req.method === "POST" && post) return await receive(req, res, post[1]);
      return sendJson(res, 404, { error: "not found" });
    } catch (error) {
      if (!res.headersSent) sendJson(res, 500, { error: String(error?.message ?? error) });
      else res.end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  host = `127.0.0.1:${server.address().port}`;
  return {
    url: `http://${host}${base}`,
    isClientVisible,
    /** Whether a page is connected, seen or not. One that's still loading gets up to `ms` to connect. */
    hasPage: async (ms) => connections.size > 0 || once(arrivals, "page", { signal: AbortSignal.timeout(ms) }).then(() => true, () => false),
    openNoggin: (uri) => sendUpdate("openNoggin", { uri }),
    setHostState: (stack) => sendUpdate("stack", stackOf2(stack)),
    setWorkspace(nextWorkspacePath, { ensureUri = null } = {}) {
      currentWorkspacePath = nextWorkspacePath ?? null;
      sendUpdate("workspace", { workspacePath: currentWorkspacePath, ...ensureUri ? { ensureUri } : {} });
    },
    setSession(nextSession) {
      currentSession = nextSession ?? null;
      sendUpdate("session", currentSession);
    },
    setCapabilities: (capabilities) => sendUpdate("capabilities", capabilities),
    close() {
      unsubscribeStaleness?.();
      unsubscribeHostState?.dispose?.();
      unsubscribeNotifications?.dispose?.();
      unsubscribeVsCodeWait?.();
      clearInterval(heartbeat);
      for (const id of [...connections.keys()]) closeConnection(id);
      server.close();
      server.closeAllConnections?.();
    }
  };
}

// copilot/canvas-title.mjs
import path11 from "node:path";
import { fileURLToPath as fileURLToPath3 } from "node:url";
var DEFAULT_CANVAS_TITLE = "Noggin";
function normalizeFsPath(p) {
  return String(p ?? "").replace(/[\\/]+$/, "");
}
function formatCanvasTitle({ uri, title, workspacePath } = {}) {
  const cleanUri = typeof uri === "string" ? uri.trim() : "";
  if (!cleanUri) return DEFAULT_CANVAS_TITLE;
  const cleanTitle2 = typeof title === "string" ? title.trim() : "";
  if (cleanTitle2) return cleanTitle2;
  if (/^file:\/\//i.test(cleanUri)) {
    try {
      const fsPath = fileURLToPath3(cleanUri);
      const base = path11.basename(fsPath);
      if (base.toLowerCase() === ".noggin.yaml") {
        const dirName = path11.basename(path11.dirname(fsPath));
        return dirName || base;
      }
      const ws = typeof workspacePath === "string" && workspacePath.trim() ? normalizeFsPath(workspacePath.trim()) : "";
      if (ws) {
        const rel = path11.relative(ws, fsPath);
        if (rel && !rel.startsWith("..") && !path11.isAbsolute(rel)) {
          return rel.replace(/\\/g, "/");
        }
      }
      return base || DEFAULT_CANVAS_TITLE;
    } catch {
      return DEFAULT_CANVAS_TITLE;
    }
  }
  if (/^https?:\/\//i.test(cleanUri)) {
    try {
      const u = new URL(cleanUri);
      const pathname = u.pathname.replace(/\/+$/, "");
      const lastSegment = pathname.split("/").filter(Boolean).pop();
      return lastSegment || u.host || DEFAULT_CANVAS_TITLE;
    } catch {
      return DEFAULT_CANVAS_TITLE;
    }
  }
  return cleanUri;
}

// copilot/canvas-tools.mjs
import { fileURLToPath as fileURLToPath4 } from "node:url";
var MAX_RECENTS = 25;
function touchRecentUri(recents, uri, max = MAX_RECENTS) {
  const clean = String(uri ?? "").trim();
  if (!clean) return Array.isArray(recents) ? [...recents] : [];
  const key = normalizeUri(clean);
  const filtered = (Array.isArray(recents) ? recents : []).filter((entry) => typeof entry === "string" && entry.trim() && normalizeUri(entry) !== key);
  return [clean, ...filtered].slice(0, Math.max(1, max));
}
function failureResult(message) {
  return {
    textResultForLlm: message,
    resultType: "failure",
    error: message
  };
}
function formatOpenNoggins(stack, metadataByNormUri = null) {
  const activeNorm = stack.focusedUri ? normalizeUri(stack.focusedUri) : null;
  return stack.panes.map((pane) => {
    const norm = normalizeUri(pane.uri);
    const meta = metadataByNormUri?.get(norm);
    return {
      uri: pane.uri,
      ...meta?.title ? { title: meta.title } : {},
      active: Boolean(activeNorm && activeNorm === norm),
      ...typeof meta?.itemsDone === "number" ? { itemsDone: meta.itemsDone } : {},
      ...typeof meta?.itemsTotal === "number" ? { itemsTotal: meta.itemsTotal } : {}
    };
  });
}
var CANVAS_TOOL_DECLARATIONS = [
  {
    name: "noggin_list",
    description: "List this chat's currently open noggin in the Noggin canvas (plus whether the canvas panel is open, noggins discovered in the workspace, and recent noggin URIs).",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false
    }
  },
  {
    name: "noggin_open",
    description: "Open a noggin in this chat's Noggin canvas (replacing any currently open noggin in this chat). Automatically opens or reveals the Noggin canvas panel.",
    parameters: {
      type: "object",
      properties: {
        noggin: {
          type: "string",
          description: "URI or path of the noggin to open (e.g. `file:///...`, `https://...`, `~/...`, or a path relative to the workspace root)."
        }
      },
      required: ["noggin"],
      additionalProperties: false
    }
  },
  {
    name: "noggin_close",
    description: "Close this chat's currently open noggin in the Noggin canvas, leaving the canvas open on the empty launcher without deleting any files on disk.",
    parameters: {
      type: "object",
      properties: {
        noggin: {
          type: "string",
          description: "Optional URI or path of the noggin to close (closes only if it matches the currently open noggin). Omit to close whatever noggin is currently open."
        },
        noggins: {
          type: "array",
          items: { type: "string" },
          description: "Optional list of URIs or paths to close if currently open."
        },
        all: {
          type: "boolean",
          description: "Set true to close the currently open noggin (same as omitting arguments)."
        }
      },
      additionalProperties: false
    }
  }
];
function createCanvasTools({
  getHostState,
  getWorkspaceRoot,
  resolveLocation: resolveLocation2,
  openNoggin: openNoggin2,
  getSettings,
  isCanvasOpen: isCanvasOpen2,
  ensureCanvasOpen: ensureCanvasOpen2,
  broadcastHostState: broadcastHostState2,
  onNogginChanged,
  discoverWorkspaceNoggins: discoverWorkspaceNoggins2 = discoverWorkspaceNoggins,
  inspectNogginFile = inspectNogginYamlFile,
  inArrivalOrder: inArrivalOrder2 = (fn) => fn(),
  onInvocation
}) {
  const handlers = {
    async noggin_list() {
      const store = await getHostState();
      const stack = store.read();
      const workspacePath = await getWorkspaceRoot();
      const canvasOpen = Boolean(await isCanvasOpen2());
      const workspaceNoggins = workspacePath ? await discoverWorkspaceNoggins2(workspacePath) : [];
      const metadataByNormUri = /* @__PURE__ */ new Map();
      for (const entry of workspaceNoggins) {
        if (entry?.uri) metadataByNormUri.set(normalizeUri(entry.uri), entry);
      }
      for (const pane of stack.panes) {
        const norm = normalizeUri(pane.uri);
        if (metadataByNormUri.has(norm)) continue;
        if (/^file:\/\//i.test(pane.uri)) {
          try {
            const info = await inspectNogginFile(fileURLToPath4(pane.uri));
            if (info) metadataByNormUri.set(norm, info);
          } catch {
          }
        }
      }
      const settings2 = getSettings?.();
      const rawRecents = settings2?.get("recents");
      const recents = Array.isArray(rawRecents) ? rawRecents.filter((entry) => typeof entry === "string" && entry.trim()) : [];
      const openNoggins = formatOpenNoggins(stack, metadataByNormUri);
      const activeEntry = openNoggins.find((entry) => entry.active) ?? null;
      const activeNoggin = activeEntry ? {
        uri: activeEntry.uri,
        ...activeEntry.title ? { title: activeEntry.title } : {},
        ...typeof activeEntry.itemsDone === "number" ? { itemsDone: activeEntry.itemsDone } : {},
        ...typeof activeEntry.itemsTotal === "number" ? { itemsTotal: activeEntry.itemsTotal } : {}
      } : null;
      return JSON.stringify({
        canvasOpen,
        workspacePath: workspacePath ?? null,
        activeUri: stack.focusedUri,
        activeNoggin,
        openNoggins,
        workspaceNoggins,
        recents
      }, null, 2);
    },
    async noggin_open(args) {
      const rawNoggin = typeof args?.noggin === "string" ? args.noggin.trim() : "";
      if (!rawNoggin) return failureResult("noggin_open: `noggin` URI or path is required.");
      const root = await getWorkspaceRoot();
      const uri = resolveLocation2(rawNoggin, root);
      const noggin = await openNoggin2(uri, { watch: true });
      const store = await getHostState();
      const settings2 = getSettings?.();
      const stack = await store.ensureOpen(uri);
      if (settings2 && typeof settings2.set === "function") {
        const prev = settings2.get("recents");
        const next = touchRecentUri(prev, uri);
        await Promise.resolve(settings2.set("recents", next)).catch(() => {
        });
      }
      broadcastHostState2?.(stack);
      const openOutcome = ensureCanvasOpen2 ? await ensureCanvasOpen2({ reveal: true, uri }) : { opened: false };
      const canvasOpen = Boolean(openOutcome?.opened);
      await onNogginChanged?.(stack.focusedUri ?? null);
      return JSON.stringify({
        uri,
        ...noggin?.title ? { title: noggin.title } : {},
        canvasOpen,
        ...openOutcome?.error ? { canvasOpenError: openOutcome.error } : {},
        activeUri: stack.focusedUri,
        openNoggins: formatOpenNoggins(stack)
      }, null, 2);
    },
    async noggin_close(args) {
      const rawInputs = [];
      if (typeof args?.noggin === "string" && args.noggin.trim()) {
        rawInputs.push(args.noggin.trim());
      }
      if (Array.isArray(args?.noggins)) {
        for (const item of args.noggins) {
          if (typeof item === "string" && item.trim()) rawInputs.push(item.trim());
        }
      }
      const all = args?.all === true || rawInputs.length === 0;
      const root = await getWorkspaceRoot();
      const resolvedUris = rawInputs.map((entry) => resolveLocation2(entry, root));
      const store = await getHostState();
      const { panes, focusedUri, closed } = await store.close(resolvedUris, { all });
      if (closed.length > 0) {
        broadcastHostState2?.({ panes, focusedUri });
        await onNogginChanged?.(focusedUri ?? null);
      }
      return JSON.stringify({
        closed,
        activeUri: focusedUri,
        openNoggins: formatOpenNoggins({ panes, focusedUri })
      }, null, 2);
    }
  };
  return CANVAS_TOOL_DECLARATIONS.map((declaration) => ({
    ...declaration,
    handler: (args, invocation) => inArrivalOrder2(async () => {
      try {
        onInvocation?.(invocation);
        return await handlers[declaration.name](args ?? {});
      } catch (error) {
        return failureResult(`${declaration.name}: ${error?.message ?? String(error)}`);
      }
    })
  }));
}

// copilot/chat-archiver.mjs
import { randomUUID } from "node:crypto";
var HELPER_TITLE = "Noggin: archiving a chat";
var HELPER_PROMPT = "noggin started this chat to archive another one, and will delete it in a moment. There is nothing to do. Reply with just: ok";
var HELPER_MODEL = "gpt-5.4-nano";
var DEFAULT_TIMING = {
  /** How long running noggins get to take a request before a helper is started. */
  graceMs: 2e3,
  checkMs: 500,
  /** A noggin that hasn't finished by then is taken to be gone. */
  claimMs: 3e4,
  /** A helper that hasn't been used by then isn't going to be. */
  helperMs: 5 * 6e4,
  /** The user has moved on by then. */
  requestMs: 24 * 60 * 6e4
};
function takenByArchiving(chats, hostChatId2) {
  const main = chats.find((c) => c.hostChatId === hostChatId2);
  if (!main?.isMain || !main.workingDirectory || !main.projectPath) return void 0;
  const nested = chats.filter((c) => c.hostSessionId === main.hostSessionId && !c.isMain && !c.isArchived);
  return { nestedChats: new Set(nested.map((c) => c.hostChatId)).size, worktree: Boolean(main.isWorktree) };
}
function createChatArchiver({ id, getStore, vscode: vscode2, onArchived = async () => {
}, log = () => {
}, timing }) {
  const { graceMs, checkMs, claimMs, helperMs, requestMs } = { ...DEFAULT_TIMING, ...timing };
  let working = false;
  let changed = false;
  let recheckTimer;
  let subscription;
  const wait = (ms) => new Promise((resolve) => {
    setTimeout(resolve, ms).unref?.();
  });
  const isClaimed = (request) => Boolean(request.claim) && Date.now() - request.claim.at < claimMs;
  const isCurrent = (request) => Date.now() - request.requestedAt < requestMs;
  async function reportArchived({ chat, collaboratorId, nogginUri }) {
    await onArchived({ chat, collaboratorId, nogginUri }).catch((error) => {
      log(`couldn't tidy up after archiving a chat: ${error?.message ?? error}`);
    });
  }
  const update = (requestId, patch) => getStore().mutate((requests) => {
    const found = requests.find((r) => r.id === requestId);
    if (!found) return { requests, result: null };
    const next = patch(found);
    return {
      requests: requests.flatMap((r) => r !== found ? [r] : next ? [next] : []),
      result: next
    };
  });
  const finished = ({ claim: _claim, ...request }) => request.helper ? { ...request, done: true } : null;
  function jobFor(request) {
    if (isClaimed(request) || !isCurrent(request)) return null;
    if (!request.done && !request.refusedBy.includes(id)) return "archive";
    const { helper } = request;
    const isLeftover = request.done || helper && Date.now() - helper.at > helperMs;
    return helper?.link && isLeftover && !helper.refusedBy?.includes(id) ? "delete helper" : null;
  }
  const claimNext = () => getStore().mutate((requests) => {
    const request = requests.find(jobFor);
    if (!request) return { requests, result: null };
    return {
      requests: requests.filter(isCurrent).map((r) => r === request ? { ...r, claim: { by: id, at: Date.now() } } : r),
      result: { job: jobFor(request), request }
    };
  });
  async function perform({ job, request }) {
    if (job === "archive") {
      try {
        await vscode2.archiveChat(request.chat);
      } catch (error) {
        log(`couldn't archive a chat for another one: ${error?.message ?? error}`);
        await update(request.id, ({ claim: _claim, ...r }) => ({ ...r, refusedBy: [...r.refusedBy, id] }));
        return;
      }
      await reportArchived(request);
      await update(request.id, finished);
      return;
    }
    try {
      await vscode2.deleteSession(request.helper.link);
    } catch (error) {
      if (error?.code !== "own-chat") log(`couldn't delete a helper chat: ${error?.message ?? error}`);
      await update(request.id, ({ claim: _claim, ...r }) => ({
        ...r,
        helper: { ...r.helper, refusedBy: [...r.helper?.refusedBy ?? [], id] }
      }));
      return;
    }
    await update(request.id, ({ claim: _claim, helper: _helper, ...r }) => r.done ? null : r);
  }
  async function work() {
    changed = true;
    if (working) return;
    working = true;
    try {
      while (changed) {
        changed = false;
        while (getStore().list().some(jobFor)) {
          const next = await claimNext();
          if (!next) break;
          await perform(next);
        }
      }
    } catch (error) {
      log(`couldn't handle archive requests: ${error?.message ?? error}`);
    } finally {
      working = false;
    }
    clearTimeout(recheckTimer);
    if (getStore().list().some(isCurrent)) {
      recheckTimer = setTimeout(() => {
        void work();
      }, claimMs);
      recheckTimer.unref?.();
    }
  }
  async function startHelper(requestId) {
    const at = Date.now();
    let isMine = false;
    await update(requestId, (r) => {
      isMine = !r.done && !r.helper;
      return isMine ? { ...r, helper: { at } } : r;
    });
    if (!isMine) return;
    const create = (model) => vscode2.startChat({ title: HELPER_TITLE, prompt: HELPER_PROMPT, model });
    try {
      const { openLink: link } = await create(HELPER_MODEL).catch(() => create());
      if (!link) throw new Error("VS Code returned no link to it");
      await update(requestId, (r) => ({ ...r, helper: { ...r.helper, link } }));
    } catch (error) {
      log(`couldn't start a helper chat, so archiving waits for another chat: ${error?.message ?? error}`);
      await update(requestId, ({ helper: _helper, ...r }) => r.done ? null : r);
    }
  }
  async function seeThrough(requestId) {
    try {
      for (; ; ) {
        await wait(checkMs);
        const request = getStore().list().find((r) => r.id === requestId);
        if (!request || request.done || request.helper) return;
        if (Date.now() - request.requestedAt >= graceMs && !isClaimed(request)) {
          await startHelper(requestId);
          return;
        }
      }
    } catch (error) {
      log(`couldn't see an archive request through: ${error?.message ?? error}`);
    }
  }
  async function archive({ chat, collaboratorId, nogginUri }, { signal } = {}) {
    try {
      await vscode2.archiveChat(chat, { signal });
    } catch (error) {
      if (signal?.aborted) throw error;
      if (error?.code !== "own-chat") return { archived: false, reason: String(error?.message ?? error) };
      const requestId = await getStore().mutate((requests) => {
        const existing = requests.find((r) => r.chat === chat && !r.done);
        if (existing) return { requests, result: existing.id };
        const request = {
          id: randomUUID(),
          chat,
          ...collaboratorId ? { collaboratorId } : {},
          ...nogginUri ? { nogginUri } : {},
          requestedAt: Date.now(),
          requestedBy: id,
          refusedBy: [id]
        };
        return { requests: [...requests, request], result: request.id };
      });
      void seeThrough(requestId);
      return { archived: false, pending: true };
    }
    await reportArchived({ chat, collaboratorId, nogginUri });
    return { archived: true };
  }
  async function cancel(isFor2) {
    const concerns = (r) => !r.done && isFor2(r);
    if (!getStore().list().some(concerns)) return;
    await getStore().mutate((requests) => ({
      requests: requests.flatMap((r) => concerns(r) ? [finished(r)].filter(Boolean) : [r])
    }));
  }
  return {
    archive,
    cancel,
    /** Start doing what other noggins ask for. */
    start() {
      subscription ??= getStore().onDidChange(() => {
        void work();
      });
      void work();
      for (const r of getStore().list()) if (r.requestedBy === id && isCurrent(r)) void seeThrough(r.id);
    },
    stop() {
      clearTimeout(recheckTimer);
      subscription?.dispose();
      subscription = void 0;
    }
  };
}

// copilot/collaborator-icon.mjs
var MAX_MESSAGE_CHARS = 300;
var SYSTEM_PROMPT = "You choose an icon for a work session. Reply with 3 icon names from the list, best first, comma-separated, nothing else.";
function iconsInUse(collaborators, exceptId) {
  return new Set((collaborators ?? []).filter((c) => c.id !== exceptId && !c.archived && c.icon).map((c) => c.icon));
}
function describeChat({ title, firstMessage }) {
  const message = firstMessage?.replace(/\s+/g, " ").trim().slice(0, MAX_MESSAGE_CHARS);
  return [
    ...title ? [`Session: ${title}`] : [],
    ...message ? [`First message: ${message}`] : []
  ].join("\n");
}
async function rankIcons(askModel, { serverName, topic, icons }) {
  const answer = await askModel({
    serverName,
    systemPrompt: SYSTEM_PROMPT,
    prompt: `${topic}
Icons: ${icons.join(", ")}`,
    maxTokens: 40
  });
  const words = answer.toLowerCase().match(/[a-z]+/g) ?? [];
  return words.filter((word) => icons.includes(word));
}
async function pickCollaboratorIcon({ noggin, by, title, firstMessage, askModel, serverName }) {
  const topic = describeChat({ title, firstMessage });
  if (!topic) return null;
  const inUse = iconsInUse(noggin.collaborators, by);
  const free = COLLABORATOR_ICONS.filter((icon) => !inUse.has(icon));
  const ranked = await rankIcons(askModel, {
    serverName,
    topic,
    icons: free.length > 0 ? free : COLLABORATOR_ICONS
  });
  if (ranked.length === 0) return null;
  let picked = null;
  await noggin.transact((doc) => {
    picked = null;
    const self = doc.collaborators?.find((c) => c.id === by);
    if (!self || self.icon) return { ops: [] };
    const nowInUse = iconsInUse(doc.collaborators, by);
    picked = ranked.find((icon) => !nowInUse.has(icon)) ?? ranked[0];
    return { ops: [{ type: "setCollaboratorAppearance", id: by, icon: picked }] };
  });
  return picked;
}

// copilot/vscode-bridge/chats.mjs
import fs10 from "node:fs";
import os8 from "node:os";
import path12 from "node:path";
import { fileURLToPath as fileURLToPath5 } from "node:url";
function cleanTitle(value) {
  if (typeof value !== "string") return void 0;
  return value.replace(/[\r\n]+/g, " ").trim() || void 0;
}
function cleanString(value) {
  if (typeof value !== "string") return void 0;
  const trimmed3 = value.trim();
  return trimmed3 || void 0;
}
function extractFsPath(value) {
  const raw = cleanString(value);
  if (!raw) return void 0;
  if (/^file:\/\//i.test(raw)) {
    try {
      return fileURLToPath5(raw);
    } catch {
      return void 0;
    }
  }
  return raw;
}
function normalizePathKey(p) {
  return p.trim().replace(/[\\/]+$/, "").replace(/\\/g, "/").toLowerCase().replace(/^\/([a-z]:\/)/, "$1");
}
function parseStatusTokens(status) {
  if (typeof status !== "string") return [];
  return status.split(",").map((s) => s.trim()).filter(Boolean);
}
function isStatusBusy(status) {
  return parseStatusTokens(status).includes("inProgress");
}
function isStatusInputNeeded(status) {
  return parseStatusTokens(status).includes("inputNeeded");
}
function isStatusArchived(status) {
  return parseStatusTokens(status).includes("archived");
}
function normalizeHarness(value) {
  const raw = cleanString(value)?.toLowerCase();
  if (!raw) return void 0;
  if (raw === "copilotcli" || raw === "copilot-cli") return "copilot";
  return raw;
}
function extractHostSessionId(value) {
  if (typeof value !== "string") return void 0;
  const withoutQuery = value.split("?")[0].trim().replace(/\/+$/, "");
  if (!withoutQuery) return void 0;
  const slash = withoutQuery.lastIndexOf("/");
  const id = (slash >= 0 ? withoutQuery.slice(slash + 1) : withoutQuery).trim();
  return id || void 0;
}
function extractHostChatId(value, fallbackHostSessionId) {
  if (typeof value === "string") {
    const qIdx = value.indexOf("?");
    if (qIdx >= 0) {
      const query = value.slice(qIdx + 1).split("#")[0];
      try {
        const chatParam = new URLSearchParams(query).get("chat")?.trim();
        if (chatParam) return chatParam;
      } catch {
      }
    }
    const sessionId = extractHostSessionId(value);
    if (sessionId) return sessionId;
  }
  return cleanString(fallbackHostSessionId);
}
function parseHostChatEntry(rawChat, owner) {
  if (!rawChat || typeof rawChat !== "object") return null;
  const openLink = cleanString(rawChat.openLink) ?? owner.openLink;
  const hostChatId2 = extractHostChatId(openLink, owner.hostSessionId);
  if (!hostChatId2) return null;
  const isMain = rawChat.main === true || !openLink?.includes("?chat=") && hostChatId2 === owner.hostSessionId;
  const title = cleanTitle(rawChat.title) ?? (isMain ? owner.title : void 0);
  const status = cleanString(rawChat.status);
  const harness = normalizeHarness(rawChat.harness) ?? owner.harness ?? "copilot";
  return {
    hostChatId: hostChatId2,
    hostSessionId: owner.hostSessionId,
    ...openLink ? { openLink } : {},
    isMain,
    ...rawChat.current === true ? { isCurrent: true } : {},
    ...owner.isAgentHost ? { isAgentHost: true } : {},
    ...title ? { title } : {},
    ...status ? { status } : {},
    busy: isStatusBusy(status),
    isArchived: isStatusArchived(status) || isStatusArchived(owner.status),
    harness,
    ...owner.workingDirectory ? { workingDirectory: owner.workingDirectory } : {},
    ...owner.project ? { project: owner.project } : {},
    ...owner.projectPath ? { projectPath: owner.projectPath } : {},
    ...owner.isWorktree ? { isWorktree: true } : {},
    ...owner.branch ? { branch: owner.branch } : {}
  };
}
function parseSessionMetadata(metadata) {
  if (!metadata || typeof metadata !== "object") return null;
  const rawSessionRef = cleanString(metadata.session) ?? cleanString(metadata.openLink) ?? "";
  const isAgentHost2 = /^(?:ahp-session:|agent-host-session:)/i.test(rawSessionRef);
  const id = extractHostSessionId(metadata.session ?? metadata.openLink);
  const openLink = cleanString(metadata.openLink);
  const title = cleanTitle(metadata.title);
  const status = cleanString(metadata.status);
  const workingDirectory = extractFsPath(metadata.workingDirectory);
  const project = cleanString(metadata.project);
  const projectPath = extractFsPath(metadata.projectUri);
  const branch = cleanString(metadata.git?.branch);
  const modifiedAt = cleanString(metadata.modifiedAt);
  const harness = normalizeHarness(metadata.harness);
  const currentChat = cleanString(metadata.currentChat);
  const isWorktree = Boolean(
    workingDirectory && projectPath && normalizePathKey(workingDirectory) !== normalizePathKey(projectPath)
  );
  const base = {
    ...id ? { id, hostSessionId: id } : {},
    ...isAgentHost2 ? { isAgentHost: true } : {},
    ...openLink ? { openLink } : {},
    ...title ? { title } : {},
    ...status ? { status } : {},
    ...harness ? { harness } : {},
    ...workingDirectory ? { workingDirectory } : {},
    ...project ? { project } : {},
    ...projectPath ? { projectPath } : {},
    ...isWorktree ? { isWorktree: true } : {},
    ...branch ? { branch } : {},
    ...modifiedAt ? { modifiedAt } : {},
    ...currentChat ? { currentChat } : {}
  };
  if (Array.isArray(metadata.chats) && metadata.chats.length > 0 && id) {
    const chats = [];
    for (const rawChat of metadata.chats) {
      const parsed = parseHostChatEntry(rawChat, base);
      if (parsed) chats.push(parsed);
    }
    if (chats.length > 0) base.chats = chats;
  }
  return base;
}
function expandHostChats(hostSession) {
  if (!hostSession || typeof hostSession !== "object") return [];
  const hostSessionId2 = hostSession.hostSessionId ?? hostSession.id;
  if (!hostSessionId2) return [];
  if (Array.isArray(hostSession.chats) && hostSession.chats.length > 0) {
    return hostSession.chats;
  }
  return [{
    hostChatId: hostSessionId2,
    hostSessionId: hostSessionId2,
    ...hostSession.openLink ? { openLink: hostSession.openLink } : {},
    isMain: true,
    ...hostSession.isAgentHost ? { isAgentHost: true } : {},
    ...hostSession.title ? { title: hostSession.title } : {},
    ...hostSession.status ? { status: hostSession.status } : {},
    busy: isStatusBusy(hostSession.status),
    isArchived: isStatusArchived(hostSession.status),
    harness: hostSession.harness ?? "copilot",
    ...hostSession.workingDirectory ? { workingDirectory: hostSession.workingDirectory } : {},
    ...hostSession.project ? { project: hostSession.project } : {},
    ...hostSession.projectPath ? { projectPath: hostSession.projectPath } : {},
    ...hostSession.isWorktree ? { isWorktree: true } : {},
    ...hostSession.branch ? { branch: hostSession.branch } : {},
    ...hostSession.modifiedAt ? { modifiedAt: hostSession.modifiedAt } : {}
  }];
}
function parseSession(text) {
  const metadata = JSON.parse(text);
  if (!metadata || typeof metadata !== "object" || typeof metadata.title !== "string") {
    throw new Error("Chat metadata lookup returned no title");
  }
  return parseSessionMetadata(metadata);
}
function readOffloadedToolText(text) {
  const match = text.match(/Saved to:\s*(.+?)(?:\r?\n|$)/i);
  const rawPath = match?.[1]?.trim();
  if (!rawPath) return void 0;
  try {
    const resolved = path12.resolve(rawPath);
    const tmpRoot = path12.resolve(os8.tmpdir());
    const rel = path12.relative(tmpRoot, resolved);
    if (!rel || rel.startsWith("..") || path12.isAbsolute(rel)) return void 0;
    if (!fs10.existsSync(resolved)) return void 0;
    return fs10.readFileSync(resolved, "utf8");
  } catch {
    return void 0;
  }
}
function parseSessions(rawText) {
  let text = rawText.trim();
  if (!text.startsWith("{") && !text.startsWith("[")) {
    const offloaded = readOffloadedToolText(rawText);
    if (!offloaded) return [];
    text = offloaded.trim();
    if (!text.startsWith("{") && !text.startsWith("[")) return [];
  }
  const parsed = JSON.parse(text);
  const rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.sessions) ? parsed.sessions : [];
  const out = [];
  for (const item of rawList) {
    const info = parseSessionMetadata(item);
    if (info?.id) out.push(info);
  }
  return out;
}
var NO_ATTACHMENTS = "No artifacts or references recorded for this chat.";
var ATTACHMENT = /^\S+ \((\w+), (artifact|reference)\) (.*)$/;
var ATTACHMENT_TARGET = /^(?:[a-z][a-z\d+.-]+:\/\/.+|[a-z][a-z\d+.-]+:\S+|[a-z]:[\\/].+|(?:~|\.{1,2})?[\\/].+|[\da-f]{7,64})$/i;
var ATTACHMENT_KINDS = { pullRequest: "pull_request", issue: "issue", commit: "commit", website: "page", file: "file" };
function parseAttachments(rawText) {
  let text = rawText.trim();
  if (text === NO_ATTACHMENTS) return [];
  if (!ATTACHMENT.test(text.split(/\r?\n/, 1)[0])) text = readOffloadedToolText(rawText)?.trim() ?? "";
  const entries = [];
  for (const line of text.split(/\r?\n/)) {
    const [, type, role, rest] = line.match(ATTACHMENT) ?? [];
    if (type) entries.push({ type, role, rest });
    else if (entries.length > 0) entries.at(-1).rest += ` ${line}`;
    else throw new Error("VS Code's list of artifacts and references isn't in the form noggin knows");
  }
  return entries.reverse().flatMap(({ type, role, rest }) => {
    const dash = rest.lastIndexOf(" \u2014 ");
    const target = dash < 0 ? "" : rest.slice(dash + 3).trim();
    if (!ATTACHMENT_TARGET.test(target)) return [];
    const label = cleanTitle(rest.slice(0, dash));
    return [{
      kind: Object.hasOwn(ATTACHMENT_KINDS, type) ? ATTACHMENT_KINDS[type] : "other",
      target,
      ...label ? { label } : {},
      role: role === "artifact" ? "output" : "reference"
    }];
  });
}
function mergeSessions(sessions) {
  const byId = /* @__PURE__ */ new Map();
  for (const session of sessions) {
    const existing = byId.get(session.id);
    if (!existing) {
      byId.set(session.id, session);
    } else if (session.chats?.length > 0) {
      const chats = existing.chats ?? [];
      const seen = new Set(chats.map((c) => c.hostChatId));
      byId.set(session.id, { ...existing, chats: [...chats, ...session.chats.filter((c) => !seen.has(c.hostChatId))] });
    }
  }
  return [...byId.values()];
}

// copilot/collaborator-sync.mjs
var MAX_LOOKUPS = 12;
var CHAT_ID = /^agent:copilot\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
function collaboratorIdForHostChat(hostChat) {
  const id = hostChat?.hostChatId?.trim();
  return id ? `agent:${normalizeHarness(hostChat.harness) ?? "copilot"}/${id}` : null;
}
async function addCollaborator(noggin, { id, name }) {
  if (noggin.readOnly) return false;
  let added = false;
  await noggin.transact((doc) => {
    added = !doc.collaborators?.some((c) => c.id === id);
    return { ops: added ? [{ type: "recordCollaborator", id, ...name ? { name } : {} }] : [] };
  });
  return added;
}
function createCollaboratorSync({ lookUpSession: lookUpSession2, onArchived = () => {
} }) {
  const chats = /* @__PURE__ */ new Map();
  const deleted = /* @__PURE__ */ new Set();
  const lookedUp = /* @__PURE__ */ new Set();
  let looks = 0;
  const wronglyArchived = /* @__PURE__ */ new Map();
  function learn(found) {
    for (const chat of found) {
      const id = collaboratorIdForHostChat(chat);
      if (!id) continue;
      chats.set(id, chat);
      deleted.delete(id);
    }
  }
  async function look(listed2) {
    looks += 1;
    learn(listed2);
    const listedIds = new Set(listed2.map(collaboratorIdForHostChat));
    const missing = [...chats].filter(([id, chat]) => !chat.isArchived && !listedIds.has(id));
    const sessionIds = [...new Set(missing.map(([, chat]) => chat.hostSessionId))].slice(0, MAX_LOOKUPS);
    const results = await Promise.all(sessionIds.map(async (sessionId) => {
      const found = await lookUpSession2(sessionId);
      if (!found) return [];
      const foundIds = new Set(found.map(collaboratorIdForHostChat));
      for (const [id, chat] of missing) {
        if (chat.hostSessionId !== sessionId || foundIds.has(id)) continue;
        chats.delete(id);
        deleted.add(id);
      }
      learn(found);
      return found;
    }));
    return [...listed2, ...results.flat()];
  }
  async function identify(noggin) {
    const unknown = (noggin.collaborators ?? []).filter((c) => !chats.has(c.id) && !deleted.has(c.id) && !lookedUp.has(c.id) && CHAT_ID.test(c.id)).slice(0, MAX_LOOKUPS);
    await Promise.all(unknown.map(async ({ id }) => {
      lookedUp.add(id);
      learn(await lookUpSession2(CHAT_ID.exec(id)[1]) ?? []);
    }));
  }
  function changesFor(collaborators, location, titles) {
    const ops = [];
    for (const c of collaborators ?? []) {
      const chat = chats.get(c.id);
      const key = `${location}\0${c.id}`;
      const isArchived2 = c.archived === true;
      const isWronglyArchived = isArchived2 && chat?.isArchived === false;
      if (!isWronglyArchived) wronglyArchived.delete(key);
      if (!isArchived2 && (chat?.isArchived || deleted.has(c.id))) {
        ops.push({ type: "archiveCollaborator", id: c.id, archived: true });
      } else if (isWronglyArchived) {
        if (!wronglyArchived.has(key)) wronglyArchived.set(key, looks);
        else if (looks > wronglyArchived.get(key)) ops.push({ type: "archiveCollaborator", id: c.id, archived: false });
      }
      const title = titles?.get(c.id);
      if (title && title !== c.name && !isArchived2 && !chat?.isArchived) {
        ops.push({ type: "recordCollaborator", id: c.id, name: title });
      }
    }
    return ops;
  }
  async function copyTo(noggin, titles) {
    if (changesFor(noggin.collaborators, noggin.location, titles).length === 0) return;
    let archived = [];
    await noggin.transact((doc) => {
      const ops = changesFor(doc.collaborators, noggin.location, titles);
      archived = ops.filter((op) => op.archived === true).map((op) => op.id);
      return { ops };
    });
    if (archived.length > 0) onArchived(archived);
  }
  return {
    look,
    identify,
    copyTo,
    /** A deleted chat's collaborator is archived once. After that it's one without a chat. */
    forgetDeleted: () => deleted.clear(),
    chatOf: (collaboratorId) => chats.get(collaboratorId)
  };
}

// copilot/copilot-bridge/index.mjs
import { CanvasError, createCanvas, joinSession } from "@github/copilot-sdk/extension";

// copilot/copilot-bridge/bridge.mjs
import { randomUUID as randomUUID2 } from "node:crypto";
var CANCEL_GRACE_MS = 2e3;
var FIND_CALL_EVERY_MS = 100;
var NO_SESSIONS = [
  /method not found/i,
  /session management.*(?:disabled|unavailable|not enabled|not supported)/i,
  /creation handler|no.*create handler|sessionCreationHandler/i,
  /session\.management\.create.*(?:not available|unavailable|disabled|not supported)/i
];
var delay = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms);
});
var trimmed = (value) => typeof value === "string" && value.trim() ? value.trim() : null;
function unavailable(message, cause) {
  return Object.assign(new Error(message, { cause }), { code: "unavailable" });
}
async function cancelable(work, { signal, stop: stop2 = () => {
}, graceMs = CANCEL_GRACE_MS } = {}) {
  if (!signal) return work();
  signal.throwIfAborted();
  let onAbort;
  let timer;
  const givenUp = new Promise((_, reject) => {
    onAbort = () => {
      Promise.resolve().then(stop2).catch(() => {
      });
      timer = setTimeout(() => reject(signal.reason), graceMs);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([work(), givenUp]);
  } catch (error) {
    throw signal.aborted ? signal.reason : error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}
function readToolResult(name, result) {
  if (typeof result === "string") return result;
  const text = result?.textResultForLlm;
  if (result?.resultType && result.resultType !== "success") {
    throw Object.assign(new Error(String(result.error || text || `${name} failed`)), { toolText: text });
  }
  return text ?? "";
}
function isToolMissing(name, error) {
  return error?.code === -32601 || new RegExp(`unknown tool.*${name}|tool.*${name}.*(?:not found|does not exist)|${name}.*(?:not available|unavailable|not supported)`, "i").test(String(error?.message ?? error));
}
function createCopilotBridge({ joinSession: joinSession2, createCanvas: createCanvas2, CanvasError: CanvasError2, graceMs }) {
  let onJoined;
  const joined = new Promise((resolve) => {
    onJoined = resolve;
  });
  return {
    /**
     * Become part of the chat. Everything else here waits for this.
     *
     * @param {{ panel?: object, tools?: object[], hooks?: object, commands?: object[] }} [parts]
     */
    async join({ panel, tools: tools2 = [], hooks, commands = [] } = {}) {
      onJoined(await joinSession2({
        canvases: panel ? [createCanvas2(panel)] : [],
        tools: tools2,
        hooks,
        interaction: { commands }
      }));
    },
    conversationId: async () => (await joined).sessionId,
    /** Hear of one kind of event, or of every event without a `type`. */
    on(...typeAndListener) {
      void joined.then((session) => session.on(...typeAndListener));
    },
    /** Say something in the chat. */
    async log(message, options) {
      await (await joined).log(message, options);
    },
    async readWorkspace() {
      const found = await (await joined).rpc.workspaces.getWorkspace().catch(() => void 0);
      return { cwd: trimmed(found?.workspace?.cwd), branch: trimmed(found?.workspace?.branch) };
    },
    /** The agent's own todos, or null where Copilot doesn't keep any. */
    async readTodos() {
      const { plan } = (await joined).rpc;
      return typeof plan?.readSqlTodosWithDependencies === "function" ? plan.readSqlTodosWithDependencies() : null;
    },
    /** Messages the agent hasn't got to yet. */
    readPendingMessages: async () => (await joined).rpc.queue.pendingItems(),
    isAutopilot: async () => await (await joined).rpc.mode.get() === "autopilot",
    /** Whether tools run without the user being asked. */
    async allowsAllTools() {
      try {
        return (await (await joined).rpc.permissions.getMode())?.mode === "allow-all";
      } catch {
        return false;
      }
    },
    async switchOffMcpServer(serverName) {
      await (await joined).rpc.mcp.disable({ serverName });
    },
    /** Restart this extension. */
    async reload() {
      const session = await joined;
      try {
        await session.rpc.extensions.reload();
      } catch (error) {
        const message = String(error?.message ?? error);
        if (error?.code !== -32097 && !/connection (?:got )?disposed|connection is closed/i.test(message)) throw error;
      }
    },
    // ── Asking the user ────────────────────────────────────────────────
    async openForm(request) {
      const session = await joined;
      if (!session.capabilities?.ui?.elicitation) throw unavailable("forms are not available here");
      return session.rpc.ui.elicitation(request);
    },
    /** @returns {Promise<string | null | undefined>} The option picked, null for none, or undefined where this can't be asked. */
    async pickOne(question, options) {
      const session = await joined;
      if (!session.capabilities?.ui?.elicitation) return void 0;
      return await session.ui.select(question, options) || null;
    },
    // ── Panels ─────────────────────────────────────────────────────────
    /** The error a panel's `open` throws, for the agent to read. */
    panelError: (code, message) => new CanvasError2(code, message),
    /** The open panels of one kind. Empty where Copilot can't say. */
    async listPanels(canvasId) {
      try {
        const { openCanvases } = await (await joined).rpc.canvas.listOpen();
        return (openCanvases ?? []).filter((panel) => panel.canvasId === canvasId);
      } catch {
        return [];
      }
    },
    /** Open a panel, or refresh the one with this `instanceId`. */
    async openPanel({ canvasId, instanceId, extensionId, input }) {
      await (await joined).rpc.canvas.open({ canvasId, ...extensionId ? { extensionId } : {}, instanceId, input: input ?? {} });
    },
    async closePanel(instanceId) {
      try {
        await (await joined).rpc.canvas.close({ instanceId });
      } catch {
      }
    },
    // ── Work that can be canceled ──────────────────────────────────────
    /** Send this chat a message, as the user. Canceling takes it back unless the agent has answered it. */
    send({ prompt, displayPrompt }, { signal } = {}) {
      return cancelable(async () => {
        const session = await joined;
        const messageId = await session.send({ prompt, displayPrompt });
        if (!signal?.aborted) return;
        const { removed } = await session.rpc.queue.withdrawMessage({ messageId, expectedPrompt: prompt });
        if (removed) throw signal.reason;
      }, { signal, graceMs });
    },
    /** Ask the model something the chat never sees. */
    askModel({ serverName, systemPrompt, prompt, maxTokens }, { signal } = {}) {
      const requestId = randomUUID2();
      return cancelable(async () => {
        const { action, result, error } = await (await joined).rpc.mcp.executeSampling({
          requestId,
          serverName,
          mcpRequestId: 1,
          request: { systemPrompt, messages: [{ role: "user", content: { type: "text", text: prompt } }], maxTokens }
        });
        if (action !== "success") throw new Error(error ?? `sampling ${action}`);
        return String(result?.content?.text ?? "");
      }, {
        signal,
        graceMs,
        stop: async () => (await joined).rpc.mcp.cancelSamplingExecution({ requestId })
      });
    },
    /** Whether `startSession` works here. */
    async canStartSessions() {
      try {
        const { management } = (await joined).rpc;
        if (typeof management?.configure !== "function" || typeof management?.create !== "function") return false;
        const policy = await management.configure({});
        return Boolean(policy?.enabled && policy?.create);
      } catch {
        return false;
      }
    },
    /** Start a session without VS Code. Copilot has no cancel for this, so canceling only stops waiting. */
    startSession({ prompt, name, cwd }, { signal } = {}) {
      return cancelable(async () => {
        try {
          const created = await (await joined).rpc.management.create({ prompt, name, ...cwd ? { cwd } : {} });
          return created?.sessionId ? { sessionId: created.sessionId } : {};
        } catch (error) {
          const message = String(error?.message ?? error);
          throw error?.code === -32601 || NO_SESSIONS.some((re) => re.test(message)) ? unavailable(message, error) : error;
        }
      }, { signal, graceMs });
    },
    /** Whether this chat has a tool. Undefined until its tools have loaded, or where Copilot can't say. */
    async hasTool(name) {
      try {
        const { tools: tools2 } = await (await joined).rpc.tools.getCurrentMetadata();
        return tools2?.some((tool) => tool.name === name);
      } catch {
        return void 0;
      }
    },
    /**
     * Run one of the tools the app around Copilot offers, for whoever knows
     * that app. Canceling ends the call, and tells the tool.
     *
     * @returns {Promise<string>} The tool's answer.
     */
    callTool(name, args, { signal } = {}) {
      const toolCallId = signal && `direct-${randomUUID2()}`;
      let isOver = false;
      return cancelable(async () => {
        const { tools: tools2 } = (await joined).rpc;
        if (typeof tools2?.execute !== "function") throw unavailable(`${name} isn't available here.`);
        try {
          return readToolResult(name, await tools2.execute({ name, arguments: args, ...toolCallId ? { toolCallId } : {} }));
        } catch (error) {
          throw isToolMissing(name, error) ? unavailable(error.message, error) : error;
        } finally {
          isOver = true;
        }
      }, {
        signal,
        graceMs,
        stop: async () => {
          const { tools: tools2 } = (await joined).rpc;
          for (let waited = 0; !isOver && waited < CANCEL_GRACE_MS; waited += FIND_CALL_EVERY_MS) {
            const call = (await tools2.listPendingRequests()).items.find((item) => item.toolCallId === toolCallId);
            if (call) {
              await tools2.handlePendingToolCall({ requestId: call.requestId, error: "Canceled" });
              return;
            }
            await delay(FIND_CALL_EVERY_MS);
          }
        }
      });
    }
  };
}

// copilot/copilot-bridge/index.mjs
var copilot = createCopilotBridge({ CanvasError, createCanvas, joinSession });

// copilot/declarations.mjs
var WORKSPACE_NOGGIN_FILE = ".noggin.yaml";
var CANVAS = {
  id: "noggin-workspace",
  displayName: "Noggin",
  description: "Shows this chat's open noggin live (one open noggin per chat, with the noggin's title on the tab) plus the agent's own read-only todo list for this chat.",
  inputSchema: {
    type: "object",
    properties: {
      noggin: {
        type: "string",
        description: "Optional URI of a noggin to open in this chat's canvas (replacing any currently open noggin; e.g. `file:///...`, `https://...`; bare paths resolve against the workspace root or `~`). Omit to show or focus the canvas with its current noggin."
      },
      thisChat: {
        type: "boolean",
        description: `Set true to have the canvas start on "This chat" (only the items this chat has worked on) instead of "Everything". Only matters when the canvas isn't already open.`
      }
    },
    additionalProperties: false
  }
};
var NOGGIN_PARAM_DESCRIPTION = "Canonical URI of the noggin to operate on (e.g. `file:///...`, `https://...`; bare paths resolve against the workspace root or `~`). Required on every tool call.";
function withNogginDescription(schema) {
  const properties = schema.properties ?? {};
  if (!("noggin" in properties)) return schema;
  return {
    ...schema,
    properties: { ...properties, noggin: { ...properties.noggin, description: NOGGIN_PARAM_DESCRIPTION } }
  };
}
var TOOL_DECLARATIONS = TOOLS.map((tool) => ({
  name: tool.name,
  description: tool.description,
  parameters: withNogginDescription(tool.inputSchema)
}));

// copilot/hooks.mjs
import { fileURLToPath as fileURLToPath6 } from "node:url";

// copilot/summary.mjs
var EM_SPACE = "\u2003";
var STATE_COLORS = {
  archived: "gray",
  done: "seagreen",
  in_progress: "dodgerblue",
  paused: "darkgoldenrod",
  draft: "lightseagreen",
  waiting: "mediumpurple",
  ready: "gray"
};
var RANK = { deleted: 6, added: 5, state: 4, moved: 3, renamed: 2, description: 2, prerequisites: 2, attachments: 2, note: 1 };
function stateOf(entry, waiting) {
  if (entry.archived) return "archived";
  if (entry.status === "done") return "done";
  if (entry.paused) return "paused";
  if (entry.status === "in_progress") return "in_progress";
  if (entry.status === "draft") return "draft";
  return waiting ? "waiting" : "ready";
}
function snapshot(noggin) {
  const byKey = new Map(noggin.items.map((e) => [e.key, e]));
  const entries = /* @__PURE__ */ new Map();
  for (const e of noggin.items) {
    const path17 = pathOf(noggin, e) ?? "";
    const position = path17 ? path17.slice(path17.lastIndexOf(".") + 1) : "";
    if (isLink(e)) {
      entries.set(e.key, {
        key: e.key,
        link: true,
        linkTo: e.linkTo,
        parentKey: e.parentKey ?? null,
        path: path17,
        position,
        title: byKey.get(e.linkTo)?.title ?? ""
      });
      continue;
    }
    const after = e.after ?? [];
    const attachments = (e.attachments ?? []).map((a) => `${a.target}\0${a.label ?? ""}`).join("\n");
    const waiting = after.some((k) => {
      const p = byKey.get(k);
      return !!p && p.status !== "done";
    });
    entries.set(e.key, {
      key: e.key,
      link: false,
      parentKey: e.parentKey ?? null,
      path: path17,
      position,
      title: e.title ?? "",
      description: e.description ?? "",
      status: e.status,
      paused: e.paused === true,
      archived: e.archived === true,
      after: after.join(" "),
      attachments,
      notes: Array.isArray(e.history) ? e.history.filter((h) => h.kind === "note").length : e.notes?.length ?? 0,
      state: stateOf(e, waiting)
    });
  }
  return { location: noggin.location, entries };
}
function captureTransaction(location) {
  let before;
  let after;
  return {
    onTransaction: (tx) => {
      before = snapshot({ location, items: tx.before.items });
      after = snapshot({ location, items: tx.after.items });
    },
    get before() {
      return before;
    },
    get after() {
      return after;
    }
  };
}
var changeOf = (location, entry, kind, extra = {}) => ({
  id: `${location} ${entry.key}`,
  location,
  key: entry.key,
  link: entry.link,
  path: entry.path ?? "",
  position: entry.position ?? "",
  title: entry.title,
  kind,
  ...extra
});
function changeBetween(b, a, movedKey) {
  if (!a.link) {
    if (a.status !== b.status || a.paused !== b.paused || a.archived !== b.archived || a.after !== b.after && a.state !== b.state) {
      return ["state", { state: a.state }];
    }
  }
  if (a.parentKey !== b.parentKey || a.key === movedKey) return ["moved"];
  if (a.link) return null;
  if (a.title !== b.title) return ["renamed"];
  if (a.description !== b.description) return ["description"];
  if (a.after !== b.after) return ["prerequisites"];
  if (a.attachments !== b.attachments) return ["attachments"];
  if (a.notes > b.notes) return ["note"];
  return null;
}
function changesBetween(before, after, { movedKey } = {}) {
  const changes = [];
  for (const [key, a] of after.entries) {
    const b = before.entries.get(key);
    if (!b) {
      changes.push(changeOf(after.location, a, "added"));
      continue;
    }
    const found = changeBetween(b, a, movedKey);
    if (found) changes.push(changeOf(after.location, a, found[0], found[1]));
  }
  for (const [key, b] of before.entries) {
    if (after.entries.has(key)) continue;
    if (b.link && !after.entries.has(b.linkTo)) continue;
    changes.push(changeOf(before.location, b, "deleted"));
  }
  return changes;
}
var copies = 0;
function toolChanges(toolName, { input = {}, data, before, after } = {}) {
  if (toolName === "noggin_title") {
    const title = typeof data?.title === "string" ? data.title : "";
    return [{ id: `title ${input.noggin}`, kind: "nogginTitle", title }];
  }
  if (toolName === "noggin_instructions") {
    const scope = input.layer === "user" ? "user" : "noggin";
    return [{ id: scope === "user" ? "\xA7 user" : `\xA7 ${input.noggin}`, kind: "instructions", scope }];
  }
  if (toolName === "noggin_skill") {
    const scope = input.layer === "user" ? "user" : "noggin";
    if (data?.saved) {
      return [{ id: `skill ${scope} ${data.saved.name}`, kind: "skillSaved", title: data.saved.name, scope }];
    }
    if (data?.deleted) {
      return [{ id: `skill ${scope} ${data.deleted}`, kind: "skillDeleted", title: data.deleted, scope }];
    }
    return [];
  }
  if (toolName === "noggin_copy") {
    const count = Number(data?.copied ?? 0);
    return count > 0 ? [{ id: `copy ${++copies}`, kind: "copied", count }] : [];
  }
  if (!before || !after) return [];
  return changesBetween(before, after, { movedKey: toolName === "noggin_move" ? data?.targetKey : void 0 });
}
function mergeChanges(map, changes) {
  for (const c of changes) {
    const prev = map.get(c.id);
    if (!prev || (RANK[c.kind] ?? 0) >= (RANK[prev.kind] ?? 0)) map.set(c.id, c);
    else {
      map.set(c.id, {
        ...prev,
        ...c.title !== void 0 ? { title: c.title } : {},
        ...c.path !== void 0 ? { path: c.path } : {},
        ...c.position !== void 0 ? { position: c.position } : {}
      });
    }
  }
  return map;
}
function codeSpan(text) {
  const runs = text.match(/`+/g);
  if (!runs) return `\`${text}\``;
  const fence = "`".repeat(Math.max(...runs.map((r) => r.length)) + 1);
  return `${fence} ${text} ${fence}`;
}
var stateMark = (state) => `$\\color{${STATE_COLORS[state]}}{\\text{${STATE_MARKS[state]}}}$`;
function normalizeTitlePrefix(value) {
  return value === "none" || value === "position" || value === "path" || value === "key" ? value : "none";
}
function itemLabel(c, prefixMode) {
  const title = c.title || "";
  let prefix = "";
  if (prefixMode === "path") prefix = c.path || "";
  else if (prefixMode === "position") prefix = c.position || "";
  else if (prefixMode === "key") prefix = c.key || "";
  if (prefix && title) return `${prefix} ${title}`;
  return title || prefix || c.key || "";
}
function entryText(c, resolvePrefix) {
  const prefixMode = normalizeTitlePrefix(resolvePrefix(c.location));
  const title = codeSpan(itemLabel(c, prefixMode));
  switch (c.kind) {
    case "added":
      return `${c.link ? "linked" : "+"} ${title}`;
    case "deleted":
      return `${c.link ? "unlinked" : "\xD7"} ${title}`;
    case "state":
      return `${stateMark(c.state)} ${title}`;
    case "moved":
      return `\u2192 ${title}`;
    case "note":
      return `\u2261 ${title}`;
    case "nogginTitle":
      return c.title ? `titled ${codeSpan(c.title)}` : "cleared noggin title";
    case "instructions":
      return `\xA7 ${c.scope === "user" ? "all my noggins" : "this noggin"}`;
    case "skillSaved":
      return `\u2726 saved ${title} (${c.scope === "user" ? "all my noggins" : "this noggin"})`;
    case "skillDeleted":
      return `\u2726 deleted ${title} (${c.scope === "user" ? "all my noggins" : "this noggin"})`;
    case "copied":
      return `copied ${c.count} item${c.count === 1 ? "" : "s"}`;
    default:
      return `${c.kind} ${title}`;
  }
}
function formatSummaryLine(changes, { prefix, prefixFor } = {}) {
  const resolvePrefix = typeof prefixFor === "function" ? (loc) => loc ? prefixFor(loc) : "none" : () => prefix ?? "none";
  const line = [...changes].map((c) => entryText(c, resolvePrefix)).join(EM_SPACE.repeat(2));
  return line.startsWith("+") ? `\\${line}` : line;
}

// copilot/hooks.mjs
var PROTOCOL_START = /<!--\s*noggin:protocol\b[\s\S]*?-->/;
var PROTOCOL_END = /<!--\s*\/noggin:protocol\s*-->/;
var SWITCH_BLOCK = /<!--\s*switch:([\w.-]+)\s*-->([\s\S]*?)<!--\s*\/switch:\1\s*-->/g;
var WORK_TOOLS = /* @__PURE__ */ new Set(["edit", "create", "apply_patch"]);
var MID_TURN_NUDGE = "noggin: your todo list just changed. If the shape of the work changed (something started, finished, found, blocked, or dropped), update the noggin to match.";
var WORK_NUDGE = "noggin: this turn edited files without updating the noggin yet. Do it now, not at the end: unless this work already has an item in progress, check the tree (noggin_show) and start or add one. Before your final reply, note or close what you finished. Leave the noggin alone if nothing meets the item bar.";
var FIRST_ITEM_REMINDER = "noggin: this chat's work isn't in the noggin yet. As soon as you know what the work is, and always before you change files, check the tree (noggin_show), then start its item or add one. Leave the noggin alone if nothing meets the item bar.";
var STOP_REASON = "Before you stop: this turn did work but changed nothing in the noggin. Reconcile it (start, add, note, or close the items this work touched), or say briefly why nothing needs to change.";
var NEXT_PROMPT_REMINDER = "noggin: your previous turn did work but changed nothing in the noggin. Reconcile it before starting this request.";
function protocolSection(skillMd, isOn) {
  const text = skillMd.replace(/\r\n/g, "\n");
  const start = PROTOCOL_START.exec(text);
  if (!start) return "";
  const rest = text.slice(start.index + start[0].length);
  const end = PROTOCOL_END.exec(rest);
  const section = end ? rest.slice(0, end.index) : rest;
  return section.replace(SWITCH_BLOCK, (_match, id, body) => isOn(id) ? body : "").replace(/\n{3,}/g, "\n\n").trim();
}
function displayLocation(location) {
  if (!/^file:\/\//i.test(location)) return location;
  try {
    return fileURLToPath6(location);
  } catch {
    return location;
  }
}
function fullContext({
  location,
  protocol,
  userInstructions,
  nogginInstructions,
  skills = [],
  isActiveCanvasNoggin = false
}) {
  const user = userInstructions.trim();
  const noggin = nogginInstructions.trim();
  const intro = isActiveCanvasNoggin ? `The open noggin in this chat's canvas is ${location} (${displayLocation(location)}). Pass its URI as \`noggin\` on every \`noggin_*\` tool call.` : `This workspace's noggin is ${location} (${displayLocation(location)}). Pass its URI as \`noggin\` on every \`noggin_*\` tool call.`;
  const parts = ["# noggin", intro];
  parts.push(
    `To open or show the noggin panel, call \`open_canvas\` directly with \`canvasId: "${CANVAS.id}"\` and \`input: {}\` (or \`{ noggin: "<uri>" }\` to open a specific noggin; it has no actions) \u2014 don't call \`list_canvas_capabilities\` or load the \`noggin\` skill first. Use \`noggin_list\`, \`noggin_open\`, and \`noggin_close\` to check, open/switch, or close this chat's open noggin.`
  );
  if (protocol) parts.push(protocol);
  if (user) parts.push(`## The user's instructions (for all their noggins)

${user}`);
  if (noggin) parts.push(`## This noggin's instructions

${noggin}`);
  if (user || noggin) parts.push("Where these conflict, this noggin's instructions win over the user's, and both win over the protocol's defaults.");
  const catalog = formatSkillCatalog(skills);
  if (catalog) parts.push(catalog);
  return parts.join("\n\n");
}
function touchedBy(entry, bySet) {
  return bySet.has(entry.lastChangedBy) || bySet.has(entry.createdBy) || Array.isArray(entry.history) && entry.history.some((h) => bySet.has(h.by));
}
var idSet = (by) => {
  const ids = new Set(typeof by === "string" ? [by] : by ?? []);
  ids.delete("");
  return ids;
};
function sessionItemsText(noggin, by) {
  const bySet = idSet(by);
  if (bySet.size === 0) return "";
  const items = noggin.items.filter((e) => !isLink(e) && e.status !== "done" && !e.archived && touchedBy(e, bySet));
  if (items.length === 0) return "";
  const rows = formatTree(items.map((item) => ({
    key: item.key,
    path: noggin.pathOf(item),
    title: item.title,
    status: item.status,
    paused: item.paused,
    archived: item.archived,
    waiting: (item.after ?? []).some((key) => noggin.findByKey(key)?.status !== "done")
  })));
  return `Open noggin items this chat has worked on:
${rows.trimEnd()}`;
}
var newTurn = () => ({ didWork: false, workNudged: false, nogginChanged: false, reconcileRequested: false, changes: /* @__PURE__ */ new Map() });
function createNogginHooks({
  setting,
  workspaceNoggin: workspaceNoggin2,
  activeCanvasState,
  readSkill,
  log,
  byIds,
  onActivity,
  onUserPrompt,
  hasEarlierPrompt,
  waitingCards,
  progressReminder
}) {
  let sent = null;
  let compacted = false;
  let todosChanged = false;
  let hasPrompted = false;
  let hasTouchedItem = false;
  let turn = newTurn();
  const emitActivity = (busy) => {
    if (typeof onActivity !== "function") return;
    try {
      onActivity({ busy, at: (/* @__PURE__ */ new Date()).toISOString() });
    } catch {
    }
  };
  const on = (id) => {
    try {
      return setting(id) === true;
    } catch {
      return false;
    }
  };
  const byOf = async (invocation) => typeof byIds === "function" ? await byIds(invocation) : [`agent:copilot/${invocation?.sessionId ?? "unknown"}`];
  const userInstructions = () => String(setting("agent.instructions") ?? "");
  const userSkills = () => {
    try {
      const raw = setting("agent.skills");
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  };
  const skillsFor = (noggin) => resolveSkills({
    nogginSkills: Array.isArray(noggin?.skills) ? noggin.skills : [],
    userSkills: userSkills()
  });
  const readCanvasState = async () => {
    if (typeof activeCanvasState !== "function") return null;
    try {
      return await activeCanvasState() ?? null;
    } catch {
      return null;
    }
  };
  function contextFor(noggin, canvasState = null) {
    let protocol = "";
    try {
      protocol = protocolSection(readSkill(), on);
    } catch (error) {
      log(`noggin: couldn't read the protocol from SKILL.md: ${error?.message ?? error}`);
    }
    const isActiveCanvasNoggin = Boolean(canvasState?.activeUri && canvasState.activeUri === noggin.location);
    return fullContext({
      location: noggin.location,
      protocol,
      userInstructions: userInstructions(),
      nogginInstructions: noggin.instructions,
      skills: skillsFor(noggin),
      isActiveCanvasNoggin
    });
  }
  function sendContext(noggin, canvasState = null) {
    sent = {
      location: noggin.location,
      user: userInstructions(),
      noggin: noggin.instructions,
      skills: skillCatalogSignature(skillsFor(noggin))
    };
    compacted = false;
    return contextFor(noggin, canvasState);
  }
  const needsContext = (noggin) => sent === null || compacted || sent.location !== noggin.location || sent.user !== userInstructions() || sent.noggin !== noggin.instructions || sent.skills !== skillCatalogSignature(skillsFor(noggin));
  const needsReconcile = (t) => t.didWork && !t.nogginChanged && !t.reconcileRequested;
  const guarded = (name, fn) => async (input, invocation) => {
    try {
      return await fn(input ?? {}, invocation);
    } catch (error) {
      log(`noggin: ${name} hook failed: ${error?.message ?? error}`);
      return void 0;
    }
  };
  const hooks = {
    onSessionStart: guarded("onSessionStart", async () => {
      if (!on("agent.sessionStartContext")) return void 0;
      const noggin = await workspaceNoggin2();
      if (!noggin) return void 0;
      const canvasState = await readCanvasState();
      return { additionalContext: sendContext(noggin, canvasState) };
    }),
    onUserPromptSubmitted: guarded("onUserPromptSubmitted", async (input, invocation) => {
      if (input.agentId) return void 0;
      const isFirstPrompt = !hasPrompted && hasEarlierPrompt?.(invocation?.sessionId) !== true;
      hasPrompted = true;
      if (typeof onUserPrompt === "function" && typeof input.prompt === "string" && input.prompt.trim()) {
        try {
          onUserPrompt(input.prompt, invocation);
        } catch {
        }
      }
      emitActivity(true);
      const previous = turn;
      turn = newTurn();
      const parts = [];
      if (typeof waitingCards === "function") parts.push(waitingCards(String(input.prompt ?? "")));
      const noggin = await workspaceNoggin2();
      const remindToReconcile = Boolean(noggin) && on("agent.nextPromptReminder") && needsReconcile(previous);
      if (noggin && on("agent.promptContext")) {
        if (needsContext(noggin)) {
          const canvasState = await readCanvasState();
          parts.push(sendContext(noggin, canvasState));
        }
        const by = await byOf(invocation);
        parts.push(sessionItemsText(noggin, by));
        if (!isFirstPrompt && !remindToReconcile && !noggin.readOnly) {
          hasTouchedItem ||= noggin.items.some((entry) => touchedBy(entry, idSet(by)));
          if (!hasTouchedItem) parts.push(FIRST_ITEM_REMINDER);
        }
      }
      if (remindToReconcile) parts.push(NEXT_PROMPT_REMINDER);
      const additionalContext = parts.filter(Boolean).join("\n\n");
      return additionalContext ? { additionalContext } : void 0;
    }),
    onPostToolUse: guarded("onPostToolUse", async (input) => {
      if (input.agentId) return void 0;
      if (input.toolCallId?.startsWith("direct-")) return void 0;
      emitActivity(true);
      const didWorkNow = WORK_TOOLS.has(input.toolName);
      if (didWorkNow) turn.didWork = true;
      const todoNudge = todosChanged;
      if (todoNudge) todosChanged = false;
      const parts = [];
      const workNudge = didWorkNow && !turn.nogginChanged && !turn.workNudged;
      const progress = typeof progressReminder === "function" && on("agent.progressReminder") ? progressReminder() : "";
      if ((todoNudge || workNudge) && on("agent.midTurnNudge")) {
        if (workNudge) turn.workNudged = true;
        if (await workspaceNoggin2()) {
          if (todoNudge) parts.push(MID_TURN_NUDGE);
          if (workNudge) parts.push(WORK_NUDGE);
        }
      }
      if (progress) parts.push(progress);
      return parts.length > 0 ? { additionalContext: parts.join("\n\n") } : void 0;
    }),
    // Subagent stops (they have an agentId) aren't the end of the turn.
    onAgentStop: guarded("onAgentStop", async (input) => {
      if (input.agentId) return void 0;
      if (input.stopHookActive || !on("agent.stopCheck") || !needsReconcile(turn) || !await workspaceNoggin2()) {
        emitActivity(false);
        return void 0;
      }
      turn.reconcileRequested = true;
      emitActivity(true);
      return { decision: "block", reason: STOP_REASON };
    }),
    onSubagentStart: guarded("onSubagentStart", async (_input, invocation) => {
      if (!on("agent.subagentContext")) return void 0;
      const noggin = await workspaceNoggin2();
      if (!noggin) return void 0;
      const canvasState = await readCanvasState();
      const additionalContext = [contextFor(noggin, canvasState), sessionItemsText(noggin, await byOf(invocation))].filter(Boolean).join("\n\n");
      return { additionalContext };
    })
  };
  return {
    hooks,
    /** A compaction may have summarized the injected context away. */
    noteCompaction: () => {
      compacted = true;
    },
    /** The agent's session todo list changed. */
    noteTodosChanged: () => {
      todosChanged = true;
    },
    /** One of the extension's tools changed the noggin. */
    noteNogginChanged: () => {
      turn.nogginChanged = true;
    },
    /** This chat added or changed an item, or put up a card. */
    noteItemTouched: () => {
      hasTouchedItem = true;
    },
    /**
     * Add a tool call's changes (summary.mjs's toolChanges) to this turn's,
     * and return the turn's summary line so far: '' when the summary rule
     * is off or nothing changed.
     */
    recordChanges: (changes) => {
      mergeChanges(turn.changes, changes);
      return on("agent.changeSummary") ? formatSummaryLine(turn.changes.values(), {
        prefixFor: (location) => setting("item.titlePrefix", location)
      }) : "";
    }
  };
}

// copilot/host-readiness.mjs
var FIRST_RETRY_MS = 500;
var MAX_RETRY_MS = 3e3;
var PATIENCE_MS = 3e4;
function createHostReadiness({ retry, now: now3 = Date.now }) {
  let answered = false;
  let firstFailureAt;
  let delay2 = FIRST_RETRY_MS;
  let timer;
  return {
    answered() {
      answered = true;
      clearTimeout(timer);
      timer = void 0;
    },
    /** @returns {boolean} Whether to report the failure. If not, another lookup is on its way. */
    failed() {
      if (answered) return true;
      firstFailureAt ??= now3();
      if (now3() - firstFailureAt >= PATIENCE_MS) return true;
      if (!timer) {
        timer = setTimeout(() => {
          timer = void 0;
          retry();
        }, delay2);
        timer.unref?.();
        delay2 = Math.min(delay2 * 2, MAX_RETRY_MS);
      }
      return false;
    }
  };
}

// copilot/notification-actions.mjs
var MAX_RECENT_NOTIFICATIONS = 32;
function isNestedChatLink(link) {
  return typeof link === "string" && /[?&]chat=[^&#]+/i.test(link);
}
function createNotificationActions({
  getStore,
  copilot: copilot2,
  vscode: vscode2,
  getSelf,
  openNoggin: openNoggin2,
  getPerson,
  archiveChat: archiveChat2,
  findChatLink: findChatLink2 = () => null,
  isReplyRefused = () => false,
  sending: sending2 = /* @__PURE__ */ new Set(),
  onRunning = () => {
  }
}) {
  const recent = /* @__PURE__ */ new Map();
  function remember(notifications) {
    for (const n of notifications) {
      if (!n?.id) continue;
      recent.delete(n.id);
      recent.set(n.id, n);
      while (recent.size > MAX_RECENT_NOTIFICATIONS) recent.delete(recent.keys().next().value);
    }
  }
  async function act({ id, seq, action, replyText, answer: rawAnswer, answering, allowRecentlyDismissed = false }, { signal } = {}) {
    const store = getStore();
    let notification = store.get(id);
    if (notification) {
      remember([notification]);
    } else if (action === "reply" || allowRecentlyDismissed && action === "archive_session") {
      notification = recent.get(id) ?? null;
    }
    if (!notification) {
      throw new Error(`Unknown notification '${id}'`);
    }
    const expectedSeq = typeof seq === "number" && Number.isInteger(seq) && seq >= 0 ? seq : notification.seq;
    if (action === "dismiss" && notification.kind === "running") {
      await hideRunning(store, id);
      return { ok: true, id, action, dismissed: true };
    }
    if (action === "dismiss") {
      await store.dismiss({ id, expectedSeq });
      return { ok: true, id, action, dismissed: true };
    }
    const answer = cleanNotificationAnswer({ ...rawAnswer, ...typeof replyText === "string" ? { text: replyText } : {} });
    if (action === "reply" && answer && await giveAnswer(store, id, answer)) {
      return { ok: true, id, action, dismissed: true };
    }
    const takeDown = async () => {
      if (store.get(id)?.wait) {
        if (!await giveAnswer(store, id, { action })) await store.dismiss({ id });
      } else {
        await store.dismiss({ id, expectedSeq });
      }
    };
    const self = getSelf();
    const targetLink = notification.sessionLink ?? findChatLink2(notification.collaboratorId);
    const isSelfSession = Boolean(
      self.collaboratorId && notification.collaboratorId === self.collaboratorId || targetLink && self.sessionLink && targetLink === self.sessionLink
    );
    if (action === "reply") {
      const text = answer ? answerMessageText(answer) : "";
      if (!text) {
        throw new Error("replyText or answer is required for reply action");
      }
      if (!isSelfSession && !targetLink) {
        throw new Error("Could not reach the chat to deliver this reply.");
      }
      if (!isSelfSession && isReplyRefused(targetLink)) {
        const err = new Error("A bug in VS Code keeps this answer from getting there. Answer in the chat that asked.");
        err.code = "reply-refused";
        throw err;
      }
      const summary = typeof answering === "string" && answering.trim() ? answering.trim() : notification.summary;
      const answers = notification.summary === summary ? { id, updatedAt: notification.updatedAt } : void 0;
      const message = cardReplyMessage({ summary, itemKey: notification.itemKey, text });
      const running = await store.post({
        kind: "running",
        nogginUri: notification.nogginUri,
        ...notification.itemKey ? { itemKey: notification.itemKey } : {},
        collaboratorId: notification.collaboratorId,
        ...notification.collaboratorName ? { collaboratorName: notification.collaboratorName } : {},
        ...targetLink ? { sessionLink: targetLink } : {},
        ...typeof notification.isNestedSession === "boolean" ? { isNestedSession: notification.isNestedSession } : {},
        ...notification.skillName ? { skillName: notification.skillName } : {},
        ...notification.startedForSkill ? { startedForSkill: true } : {},
        summary: replyCardSummary(text),
        run: { origin: "item", phase: "starting", request: message, ...answers ? { answers } : {} }
      });
      onRunning();
      sending2.add(running.id);
      try {
        if (isSelfSession) {
          await copilot2.send({ prompt: message, displayPrompt: message }, { signal });
        } else {
          await vscode2.sendMessage(targetLink, message, { signal });
        }
      } catch (error) {
        if (await withdrawRequest(store, running.id).catch(() => true)) throw error;
      } finally {
        sending2.delete(running.id);
      }
      await updateRun(store, running.id, { delivered: true }).catch(() => {
      });
      if (answers) await resolveAnswered(store, answers).catch(() => {
      });
      return { ok: true, id, action, dismissed: true };
    }
    const closeTargetItem = async () => {
      if (!notification.itemKey) return;
      const noggin = await openNoggin2(notification.nogginUri);
      if (!noggin || noggin.readOnly) {
        throw new Error("This noggin is read-only and cannot be modified.");
      }
      const person = await getPerson(noggin.location);
      await verbs.done(noggin, { key: notification.itemKey, by: person.id, byName: person.name });
    };
    const archiveTarget = async () => {
      if (!targetLink || notification.isNestedSession !== isNestedChatLink(targetLink)) {
        return { archived: false, reason: "noggin doesn't know which chat this came from." };
      }
      return archiveChat2({
        chat: targetLink,
        collaboratorId: notification.collaboratorId,
        nogginUri: notification.nogginUri
      }, { signal });
    };
    const postArchiveRetryCard = async (reason) => {
      const latest = store.get(id);
      if (latest && latest.updatedAt !== notification.updatedAt) return null;
      return store.post({
        nogginUri: notification.nogginUri,
        ...notification.itemKey ? { itemKey: notification.itemKey } : {},
        collaboratorId: notification.collaboratorId,
        ...notification.collaboratorName ? { collaboratorName: notification.collaboratorName } : {},
        ...targetLink ? { sessionLink: targetLink } : {},
        ...typeof notification.isNestedSession === "boolean" ? { isNestedSession: notification.isNestedSession } : {},
        summary: `Item closed \u2014 archive ${notification.isNestedSession ? "chat" : "session"}`,
        body: reason,
        choices: [{ id: "retry-archive", action: "archive_session", primary: true }],
        allowReply: false
      });
    };
    if (action === "close_item") {
      if (!notification.itemKey) {
        throw new Error("This notification is not linked to a noggin item.");
      }
      await closeTargetItem();
      await takeDown();
      return { ok: true, id, action, dismissed: true };
    }
    if (action === "archive_session") {
      const outcome = await archiveTarget();
      if (!outcome.archived && !outcome.pending) {
        const reason = outcome.reason || "Could not archive the chat.";
        if (allowRecentlyDismissed) {
          const retryNotification = await postArchiveRetryCard(reason);
          return {
            ok: true,
            id: retryNotification?.id ?? id,
            action,
            dismissed: false,
            ...retryNotification ? { notification: retryNotification } : {},
            warning: `Item closed. ${reason}`
          };
        }
        throw new Error(reason);
      }
      await takeDown();
      return { ok: true, id, action, dismissed: true };
    }
    if (action === "close_and_archive") {
      await closeTargetItem();
      const outcome = await archiveTarget();
      if (outcome.archived || outcome.pending) {
        await takeDown();
        return { ok: true, id, action, dismissed: true };
      }
      const reason = outcome.reason || "Could not archive the chat.";
      const retryNotification = await postArchiveRetryCard(reason);
      return {
        ok: true,
        id: retryNotification?.id ?? id,
        action,
        dismissed: false,
        ...retryNotification ? { notification: retryNotification } : {},
        warning: `Item closed. ${reason}`
      };
    }
    throw new Error(`Unknown notification action '${action}'`);
  }
  return { act, remember };
}

// copilot/refused-replies.mjs
import fs11 from "node:fs";
import os9 from "node:os";
import path13 from "node:path";
function defaultSessionRoots() {
  const home = os9.homedir();
  const appData = process.platform === "win32" ? process.env.APPDATA ?? path13.join(home, "AppData", "Roaming") : process.platform === "darwin" ? path13.join(home, "Library", "Application Support") : process.env.XDG_CONFIG_HOME ?? path13.join(home, ".config");
  return [
    path13.join(appData, "Code - Insiders"),
    path13.join(appData, "Code"),
    path13.join(home, ".vscode-server-insiders", "data"),
    path13.join(home, ".vscode-server", "data")
  ].map((dir) => path13.join(dir, "agentSessionData"));
}
function readIsTied(root, hostSessionId2) {
  let db;
  try {
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    db = new DatabaseSync(path13.join(root, hostSessionId2, "session.db"), { readOnly: true });
    return db.prepare("SELECT 1 FROM session_metadata WHERE key = 'vscode.credentialPrincipal'").get() !== void 0;
  } catch {
    return void 0;
  } finally {
    db?.close();
  }
}
function createRefusedReplies({ getHostSessionId, findChatLink: findChatLink2 = () => null, sessionRoots = defaultSessionRoots() }) {
  function snapshot2() {
    const own = getHostSessionId();
    const root = own && sessionRoots.find((dir) => fs11.existsSync(path13.join(dir, own, "session.db")));
    const tied = /* @__PURE__ */ new Map();
    const isTied = (id) => {
      if (!tied.has(id)) tied.set(id, readIsTied(root, id));
      return tied.get(id);
    };
    return (chatLink) => {
      const target = extractHostSessionId(chatLink);
      if (!root || !target || target === own) return false;
      return isTied(own) === false && isTied(target) === true;
    };
  }
  function mark(cards) {
    const isRefused = snapshot2();
    return cards.map((card) => card.kind !== "running" && !card.wait && isRefused(card.sessionLink ?? findChatLink2(card.collaboratorId)) ? { ...card, replyRefused: true } : card);
  }
  function markCards(source) {
    const listeners = /* @__PURE__ */ new Set();
    const refusedIn = (cards) => cards.filter((card) => card.replyRefused).map((card) => card.id).join();
    let toldRefused = "";
    const markToTell = (cards) => {
      const marked = mark(cards);
      toldRefused = refusedIn(marked);
      return marked;
    };
    return {
      ...source,
      list: () => mark(source.list()),
      onDidChange: (listener) => {
        listeners.add(listener);
        const stop2 = source.onDidChange((cards) => listener(markToTell(cards)));
        return () => {
          listeners.delete(listener);
          stop2();
        };
      },
      /** A session can be tied, or this one become known, while its cards stay the same. */
      recheck: () => {
        if (listeners.size === 0) return;
        const before = toldRefused;
        const cards = markToTell(source.list());
        if (toldRefused !== before) for (const listener of listeners) listener(cards);
      }
    };
  }
  return {
    /** Whether VS Code would refuse a message sent from this chat to that one. */
    isRefused: (chatLink) => snapshot2()(chatLink),
    markCards
  };
}

// copilot/notification-reconciler.mjs
var AGENT_HOST_LINK_RE = /^(?:agent-host-session:|ahp-session:)/i;
var DEFAULT_MISSING_GRACE_MS = 3e4;
var DEFAULT_PROBE_TTL_MS = 45e3;
var MAX_PROBES_PER_CYCLE = 8;
var SETTLE_AFTER_IDLE_MS = 1e4;
var SETTLE_UNSTARTED_AFTER_IDLE_MS = 12e4;
var MAX_LOOK_GAP_MS = 15e3;
var ABANDONED_MS = 6e5;
function isAgentHostSessionLink(link) {
  return typeof link === "string" && AGENT_HOST_LINK_RE.test(link.trim());
}
function matchChatForNotification(notification, { byCollabId, byOpenLink, byChatId }) {
  if (notification.collaboratorId && byCollabId.has(notification.collaboratorId)) {
    return byCollabId.get(notification.collaboratorId);
  }
  if (notification.sessionLink) {
    if (byOpenLink.has(notification.sessionLink)) {
      return byOpenLink.get(notification.sessionLink);
    }
    const chatId = extractHostChatId(notification.sessionLink);
    if (chatId && byChatId.has(chatId)) {
      return byChatId.get(chatId);
    }
  }
  return void 0;
}
function indexHostChats(chats) {
  const byCollabId = /* @__PURE__ */ new Map();
  const byOpenLink = /* @__PURE__ */ new Map();
  const byChatId = /* @__PURE__ */ new Map();
  for (const chat of chats ?? []) {
    if (!chat) continue;
    const cid = collaboratorIdForHostChat(chat);
    if (cid && !byCollabId.has(cid)) byCollabId.set(cid, chat);
    if (chat.openLink && !byOpenLink.has(chat.openLink)) byOpenLink.set(chat.openLink, chat);
    if (chat.hostChatId && !byChatId.has(chat.hostChatId)) byChatId.set(chat.hostChatId, chat);
  }
  return { byCollabId, byOpenLink, byChatId };
}
function createNotificationReconciler({
  getStore,
  lookUpSession: lookUpSession2,
  graceMs = DEFAULT_MISSING_GRACE_MS,
  probeTtlMs = DEFAULT_PROBE_TTL_MS,
  isSending = () => false,
  readRequest: readRequest2 = () => ({}),
  now: now3 = () => Date.now()
}) {
  const sawIdle = /* @__PURE__ */ new Map();
  const probedAt = /* @__PURE__ */ new Map();
  async function reconcileWithHostChats(allChats, { polledAt = now3() } = {}) {
    const store = getStore();
    const cards = store.list();
    const cardIds = new Set(cards.map((n) => n.id));
    for (const id of sawIdle.keys()) if (!cardIds.has(id)) sawIdle.delete(id);
    if (cards.length === 0) return { dismissedIds: [], settledIds: [] };
    const index = indexHostChats(allChats);
    const nowMs = now3();
    const staleEntries = /* @__PURE__ */ new Map();
    const settle = { ended: [], abandoned: [], stopped: [] };
    const toProbe = /* @__PURE__ */ new Map();
    const blocked = /* @__PURE__ */ new Map();
    const reconcileWithChat = (n, chat, maxGapMs = MAX_LOOK_GAP_MS) => {
      if (n.kind !== "running") {
        if (chat.isArchived) staleEntries.set(n.id, n.seq);
        return;
      }
      const inputNeeded = isStatusInputNeeded(chat.status);
      if (chat.isArchived) {
        settle.stopped.push(n);
      } else if (chat.busy || inputNeeded) {
        sawIdle.delete(n.id);
        blocked.set(n.collaboratorId, inputNeeded);
      } else if (Date.parse(n.updatedAt) < polledAt) {
        const seen = sawIdle.get(n.id);
        const isSameIdle = seen && seen.seq === n.seq && polledAt - seen.last <= maxGapMs;
        const since = isSameIdle ? seen.since : polledAt;
        sawIdle.set(n.id, { seq: n.seq, since, last: polledAt });
        const needed = n.run?.phase === "starting" ? SETTLE_UNSTARTED_AFTER_IDLE_MS : SETTLE_AFTER_IDLE_MS;
        if (polledAt - since >= needed) settle.ended.push(n);
      }
    };
    for (const n of cards) {
      const isUndelivered = n.kind === "running" && n.run?.request && !n.run.delivered;
      if (isUndelivered || isPendingCollaborator(n.collaboratorId) && !n.sessionLink) {
        if (!isSending(n.id) && nowMs - Date.parse(n.updatedAt) >= ABANDONED_MS) (isUndelivered ? settle.abandoned : settle.ended).push(n);
        continue;
      }
      const chat = matchChatForNotification(n, index);
      if (chat) {
        reconcileWithChat(n, chat);
        continue;
      }
      if (!isAgentHostSessionLink(n.sessionLink) || typeof lookUpSession2 !== "function") {
        continue;
      }
      const hsId = extractHostSessionId(n.sessionLink);
      if (!hsId) continue;
      const lastProbe = probedAt.get(hsId);
      if (lastProbe !== void 0 && nowMs - lastProbe < probeTtlMs) continue;
      let list = toProbe.get(hsId);
      if (!list) {
        if (toProbe.size >= MAX_PROBES_PER_CYCLE) continue;
        list = [];
        toProbe.set(hsId, list);
      }
      list.push(n);
    }
    if (toProbe.size > 0) {
      const entries = [...toProbe.entries()];
      for (const [hsId] of entries) probedAt.set(hsId, nowMs);
      const probeResults = await Promise.all(
        entries.map(async ([hsId, list]) => {
          const chats = await lookUpSession2(hsId).catch(() => null);
          return { list, chats };
        })
      );
      for (const { list, chats } of probeResults) {
        if (!Array.isArray(chats)) continue;
        const probeIndex = indexHostChats(chats);
        for (const n of list) {
          const chat = matchChatForNotification(n, probeIndex);
          if (chat) {
            reconcileWithChat(n, chat, probeTtlMs * 2);
            continue;
          }
          const stampMs = Date.parse(n.updatedAt || n.createdAt);
          if (Number.isFinite(stampMs) && nowMs - stampMs >= graceMs) {
            if (n.kind === "running") settle.ended.push(n);
            else staleEntries.set(n.id, n.seq);
          }
        }
      }
    }
    for (const [collaboratorId, isBlocked] of blocked) await setBlocked(store, collaboratorId, isBlocked);
    const settledIds = [];
    const settleCard = async (n, outcome, body) => {
      settledIds.push(...(await settleRequests(store, { entries: [{ id: n.id, seq: n.seq }], outcome, isInferred: true, body })).settledIds);
    };
    for (const n of settle.stopped) await settleCard(n, "stopped");
    for (const n of settle.abandoned) await settleCard(n, "failed", "It never reached its chat.");
    for (const n of settle.ended) {
      const said = n.run?.conversationId ? readRequest2(n.run.conversationId, (prompt) => isFor(n, prompt)).reply : void 0;
      await settleCard(n, "ended", said);
    }
    const { dismissedIds } = staleEntries.size === 0 ? { dismissedIds: [] } : await store.dismiss({
      entries: [...staleEntries.entries()].map(([id, seq]) => ({ id, seq }))
    });
    return { dismissedIds, settledIds };
  }
  return { reconcileWithHostChats };
}

// copilot/own-chat.mjs
var ASK_TIMEOUT_MS = 1e4;
var FIRST_RETRY_MS2 = 3e4;
var MAX_RETRY_MS2 = 10 * 6e4;
function likeliestFirst(chats) {
  const rank = (chat) => chat.isArchived ? 2 : chat.busy ? 0 : 1;
  return [...chats].sort((a, b) => rank(a) - rank(b));
}
function createOwnChatFinder({
  copilot: copilot2,
  vscode: vscode2,
  remembered = () => null,
  onFound,
  onError = () => {
  },
  now: now3 = Date.now,
  askTimeoutMs = ASK_TIMEOUT_MS
}) {
  const others = /* @__PURE__ */ new Set();
  const retries = /* @__PURE__ */ new Map();
  let search = null;
  async function find(chats) {
    const candidates = likeliestFirst(chats).filter((chat) => chat.openLink && !others.has(chat.hostChatId) && !(retries.get(chat.hostChatId)?.at > now3()));
    if (candidates.length === 0) return null;
    for (const chat of candidates) {
      if (!await copilot2.allowsAllTools()) return null;
      const isOwn = await vscode2.isOwnChat(chat.openLink, { signal: AbortSignal.timeout(askTimeoutMs) });
      if (isOwn) return chat;
      if (isOwn === false) {
        others.add(chat.hostChatId);
        continue;
      }
      const delay2 = Math.min((retries.get(chat.hostChatId)?.delay ?? FIRST_RETRY_MS2 / 2) * 2, MAX_RETRY_MS2);
      retries.set(chat.hostChatId, { at: now3() + delay2, delay: delay2 });
    }
    return null;
  }
  return {
    /**
     * This chat, if that can be told without asking; otherwise null.
     *
     * @param {object} hostSession  From $vscode-bridge's `readSession`.
     * @param {string} [currentId]  What it was last known to be.
     */
    known(hostSession, currentId) {
      const chats = expandHostChats(hostSession);
      if (chats.length <= 1) return chats[0] ?? null;
      const marked = chats.find((c) => c.isCurrent);
      if (marked) return marked;
      const { currentChat } = hostSession;
      const markedId = currentChat && extractHostChatId(currentChat, hostSession.hostSessionId);
      const byId = (id) => id ? chats.find((c) => c.hostChatId === id) : void 0;
      return byId(markedId) ?? byId(currentId) ?? byId(remembered()) ?? null;
    },
    /** Start asking, unless it's already under way. Nobody has to wait for it. */
    search(chats) {
      search ??= (async () => {
        const chat = await find(chats);
        if (chat) await onFound(chat);
      })().catch(onError).finally(() => {
        search = null;
      });
    },
    /** Wait for a search that's under way, but no longer than `ms`. */
    async wait(ms) {
      if (!search) return;
      let timer;
      await Promise.race([search, new Promise((resolve) => {
        timer = setTimeout(resolve, ms);
      })]);
      clearTimeout(timer);
    }
  };
}

// copilot/own-details.mjs
import path14 from "node:path";
var folderKey = (folder) => path14.normalize(folder).replace(/[\\/]+$/, "").toLowerCase();
function createOwnFolder() {
  let known = {};
  let isFromChat = false;
  const isKnown = (folder) => Boolean(known.path && folderKey(known.path) === folderKey(folder));
  return {
    get: () => known,
    /** @param {string | null | undefined} folder  Null when the chat no longer says. */
    chatIsIn(folder, branch) {
      isFromChat = Boolean(folder);
      if (!folder) return;
      if (!isKnown(folder)) known = { path: folder };
      if (branch) known = { ...known, branch };
    },
    /** Where the chat started. Only fills in what nothing else has said. */
    chatStartedIn(folder, branch) {
      if (folder && !known.path) known = { path: folder };
      if (folder && branch && !known.branch && isKnown(folder)) known = { ...known, branch };
    },
    hostSays({ workingDirectory, projectPath, project, isWorktree, branch }) {
      if (!workingDirectory || isFromChat && !isKnown(workingDirectory)) return;
      if (!isKnown(workingDirectory)) known = { path: workingDirectory };
      known = {
        ...known,
        isWorktree: Boolean(isWorktree),
        ...projectPath ? { projectPath } : {},
        ...project ? { projectName: project } : {},
        ...branch ? { branch } : {}
      };
    }
  };
}
function createOwnAttachments({ read, log = console.error }) {
  let known;
  let lastError;
  return {
    /** Undefined until it's been read. */
    get: () => known,
    /** Never throws. */
    async refresh() {
      try {
        known = await read();
        lastError = void 0;
      } catch (error) {
        if (error.message !== lastError) log(`noggin: couldn't read this chat's artifacts and references: ${error.message}`);
        lastError = error.message;
      }
    }
  };
}
function createOwnDetails({ getStore, getChat, log = console.error }) {
  let lastError;
  async function save(id, changes) {
    try {
      await getStore().save(id, changes);
      lastError = void 0;
    } catch (error) {
      if (error.message !== lastError) log(`noggin: couldn't save what this chat is doing: ${error.message}`);
      lastError = error.message;
    }
  }
  const fromHost = ({ host, workspace, worktree, branch, attachments }) => host && (workspace || attachments) ? {
    host,
    ...workspace ? { workspace, ...worktree === void 0 ? {} : { worktree }, ...branch ? { branch } : {} } : {},
    ...attachments ? { attachments } : {}
  } : null;
  return {
    /** @param {CollaboratorChanges} activity  What a tool call did. */
    used(activity) {
      const chat = getChat();
      if (chat.id) void save(chat.id, { ...activity, ...fromHost(chat) });
    },
    /** Call whenever the folder, branch, or attachments may have changed. Doesn't count as activity. */
    mayHaveChanged() {
      const chat = getChat();
      const changes = fromHost(chat);
      if (chat.id && changes) void save(chat.id, changes);
    }
  };
}

// copilot/question-waiter.mjs
async function heldMessages(getPendingItems) {
  try {
    const { items = [], steeringMessages = [], inFlightSteeringCount = 0 } = await getPendingItems();
    return {
      queued: items.filter((item) => item.kind === "message").map((item) => item.id),
      steering: steeringMessages.length - inFlightSteeringCount
    };
  } catch {
    return null;
  }
}
function createQuestionWaiter({ getStore, getPendingItems }) {
  const watching = /* @__PURE__ */ new Set();
  function messagesChanged() {
    for (const look of [...watching]) void look();
  }
  async function prepare(invocation) {
    let before = await heldMessages(getPendingItems);
    return async function wait(id) {
      const sent = new AbortController();
      const look = async () => {
        const now3 = await heldMessages(getPendingItems);
        if (!now3 || !before || now3.steering > before.steering || now3.queued.some((q) => !before.queued.includes(q))) sent.abort();
        else before = now3;
      };
      if (!invocation?.agentId) {
        watching.add(look);
        if (before) void look();
      }
      void invocation?.reportProgress?.("Waiting for your answer in the noggin").catch(() => {
      });
      try {
        const outcome = await waitForAnswer(getStore(), id, { cancelled: invocation?.signal, released: sent.signal });
        switch (outcome.kind) {
          case "answered":
            return answerResultText(outcome.answer);
          case "released":
            return "The user sent a message in the chat instead of answering. It comes next. The question is still up in the noggin, and an answer there will arrive as a message.";
          default:
            return "User cancelled the request.";
        }
      } finally {
        watching.delete(look);
      }
    };
  }
  return { prepare, messagesChanged };
}

// copilot/skill-command.mjs
var SKILL_COMMAND_NAME = "noggin-skill";
var SKILL_COMMAND_DESCRIPTION = "Run a noggin skill (e.g. /noggin-skill status) or list available skills";
function parseSkillCommandArgs(rawArgs) {
  const trimmed3 = typeof rawArgs === "string" ? rawArgs.trim() : "";
  if (!trimmed3) return { action: "pick" };
  const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(trimmed3);
  const first = match ? match[1] : trimmed3;
  const rest = match?.[2]?.trim() ?? "";
  const lower = first.toLowerCase();
  if ((lower === "list" || lower === "help" || lower === "?") && !rest) {
    return { action: "list" };
  }
  return { action: "run", skillName: first, args: rest };
}
function formatSkillListText(skills) {
  if (!Array.isArray(skills) || skills.length === 0) {
    return "No noggin skills are available.";
  }
  const lines2 = [
    "Available noggin skills (invoke with `/noggin-skill <name> [args]`):",
    ...skills.map((s) => `\u2022 ${s.name} (${s.layer}, ${formatSkillReach(s)}) \u2014 ${s.description}`)
  ];
  return lines2.join("\n");
}
function buildNewItemSessionPrompt({ nogginUri, itemKey, itemLabel: itemLabel2 }) {
  const cleanKey = typeof itemKey === "string" ? itemKey.trim() : "";
  const cleanLabel = typeof itemLabel2 === "string" ? itemLabel2.trim() : "";
  const targetDesc = cleanLabel ? `${cleanLabel}${cleanKey ? ` (\`${cleanKey}\`)` : ""}` : cleanKey ? `\`${cleanKey}\`` : "this item";
  const showArgs = cleanKey ? ` (pass \`key: "${cleanKey}"\`, \`withDescendants: true\`, and \`withNotes: true\`)` : "";
  const lines2 = [
    `Inspect noggin item ${targetDesc} using \`noggin_show\`${showArgs}, briefly summarize where it stands, and wait for my direction.`,
    "Do not edit files or change noggin state yet."
  ];
  if (nogginUri) {
    lines2.push(`Target noggin URI: ${nogginUri} (pass this exact URI as \`noggin\` on every \`noggin_*\` tool call).`);
  }
  return lines2.join("\n");
}
function buildSkillRunPrompt({
  skill,
  nogginUri,
  itemKey,
  itemLabel: itemLabel2,
  args = "",
  source = "command",
  mode = "chat",
  isNestedSession,
  requestId
}) {
  const effectiveMode = mode === "nested" ? "nested" : "chat";
  const targetIsNested = effectiveMode === "nested" || effectiveMode === "chat" && isNestedSession === true;
  const trimmedArgs = typeof args === "string" ? args.trim() : "";
  const targetSuffix = itemLabel2 ? ` on ${itemLabel2}` : itemKey ? ` on ${itemKey}` : "";
  const displayPrompt = source === "canvas" ? `Run noggin skill \`${skill.name}\`${targetSuffix}${trimmedArgs ? `: ${trimmedArgs}` : ""}` : `/${SKILL_COMMAND_NAME} ${skill.name}${trimmedArgs ? ` ${trimmedArgs}` : ""}`;
  const lines2 = [
    `Execute the noggin skill \`${skill.name}\` (${skill.layer}, scope: ${formatSkillScope(skill.scope)}).`
  ];
  if (nogginUri) {
    lines2.push(`Target noggin URI: ${nogginUri} (pass this exact URI as \`noggin\` on every \`noggin_*\` tool call).`);
  } else {
    lines2.push("No active workspace noggin was detected. If the target noggin isn't clear from the request or conversation, ask the user which noggin to use.");
  }
  if (itemKey) {
    lines2.push(`Target item key: \`${itemKey}\`${itemLabel2 ? ` (${itemLabel2})` : ""}. Scope the skill to this item and its subtree.`);
  }
  if (trimmedArgs) {
    lines2.push(`User arguments: ${trimmedArgs}`);
  }
  const scopeHint = itemKey ? `Pass \`itemKey: "${itemKey}"\` so the notification attaches directly under the target item.` : "Omit `itemKey` so the notification attaches at the noggin level (or pass a specific `itemKey` if your finding targets one item).";
  const wrapUpActions = targetIsNested ? "Valid wrap-up actions for this nested chat: `close_and_archive` (mark item done + archive this nested chat \u2014 use `primary: true` when leaving an open item for user verification), `archive_session` (archive this nested chat when the item is already closed or the skill is read-only / noggin-level), `close_item`, and `reply`." : "Valid actions for this main chat: `close_item` (mark an open item done \u2014 use `primary: true` when leaving an open item for user verification) and `reply`. `archive_session` and `close_and_archive` archive the whole session with its nested chats, so offer them only when the session was started just for this item.";
  lines2.push(
    "",
    `<noggin_execution mode="${effectiveMode}"${requestId ? ` request="${requestId}"` : ""}>`,
    "Post a concise `noggin_notify` card whenever this skill finishes, reaches a verification/review checkpoint, or hits a decision fork that needs human input, then end your turn cleanly.",
    `- ${scopeHint}`,
    "- Put a crisp 1-line headline in `summary` and concise Markdown outcomes, findings, or questions in `body`.",
    "- Offer 1\u20136 concrete `choices` (mark at most one clear recommendation `primary: true`). For questions/decisions, use `reply` buttons, each with a `description` of what you'll do if its short label doesn't fully say it.",
    `- ${wrapUpActions}`,
    // Runs sent from the noggin already have a card; the first status of one typed in chat puts it up.
    `- ${progressRequest({ itemKey, ...source === "command" ? { skillName: skill.name } : {} })}`,
    "</noggin_execution>",
    "",
    `<noggin_skill name="${skill.name}" layer="${skill.layer}" scope="${skill.scope}">`,
    skill.body,
    "</noggin_skill>"
  );
  return { displayPrompt, prompt: lines2.join("\n") };
}
function createSkillCommandHandler({
  getSkills,
  getActiveNogginUri,
  selectSkill,
  sendPrompt,
  log,
  isCurrentSessionNested
}) {
  return async (context) => {
    const skills = await getSkills();
    const parsed = parseSkillCommandArgs(context?.args);
    if (parsed.action === "list") {
      await log(formatSkillListText(skills), { level: "info" });
      return;
    }
    let skillName;
    let extraArgs = "";
    if (parsed.action === "pick") {
      if (!skills.length) {
        await log(formatSkillListText(skills), { level: "info" });
        return;
      }
      if (typeof selectSkill === "function") {
        const picked = await selectSkill(skills);
        if (picked === null) return;
        if (picked !== void 0) {
          skillName = picked;
        }
      }
      if (!skillName) {
        await log(formatSkillListText(skills), { level: "info" });
        return;
      }
    } else {
      skillName = parsed.skillName;
      extraArgs = parsed.args;
    }
    const skill = findSkill(skillName, skills);
    if (!skill) {
      await log(`Unknown noggin skill '${skillName}'.
${formatSkillListText(skills)}`, { level: "warning" });
      return;
    }
    const nogginUri = await getActiveNogginUri();
    const isNestedSession = typeof isCurrentSessionNested === "function" ? Boolean(await Promise.resolve(isCurrentSessionNested()).catch(() => false)) : false;
    await sendPrompt(buildSkillRunPrompt({
      skill,
      nogginUri,
      args: extraArgs,
      source: "command",
      isNestedSession
    }));
  };
}

// copilot/staleness.mjs
import crypto3 from "node:crypto";
import fs12 from "node:fs";
var DEFAULT_POLL_INTERVAL_MS2 = 1e4;
function hashFile(filePath) {
  return crypto3.createHash("sha256").update(fs12.readFileSync(filePath)).digest("hex");
}
function snapshotFile(filePath) {
  try {
    const stat = fs12.statSync(filePath);
    if (!stat.isFile()) return null;
    return { path: filePath, size: stat.size, mtimeMs: stat.mtimeMs, hash: hashFile(filePath) };
  } catch {
    return null;
  }
}
function createStalenessMonitor({ files, pollIntervalMs = DEFAULT_POLL_INTERVAL_MS2 }) {
  const entries = files.map(snapshotFile).filter(Boolean);
  const listeners = /* @__PURE__ */ new Set();
  let stale = false;
  let timer = null;
  function stopTimer() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }
  function startTimer() {
    if (timer || stale || entries.length === 0 || pollIntervalMs <= 0) return;
    timer = setInterval(() => {
      check();
    }, pollIntervalMs);
    timer.unref?.();
  }
  function markStale() {
    if (stale) return;
    stale = true;
    stopTimer();
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
      }
    }
  }
  function check() {
    if (stale) return true;
    for (const entry of entries) {
      let stat;
      try {
        stat = fs12.statSync(entry.path);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;
      if (stat.size === entry.size && stat.mtimeMs === entry.mtimeMs) continue;
      let nextHash;
      try {
        nextHash = hashFile(entry.path);
      } catch {
        continue;
      }
      if (nextHash !== entry.hash) {
        markStale();
        return true;
      }
      entry.size = stat.size;
      entry.mtimeMs = stat.mtimeMs;
    }
    return false;
  }
  return {
    isStale: () => stale,
    check,
    subscribe(listener) {
      if (stale) {
        queueMicrotask(() => {
          try {
            listener();
          } catch {
          }
        });
        return () => {
        };
      }
      listeners.add(listener);
      startTimer();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) stopTimer();
      };
    },
    dispose() {
      stopTimer();
      listeners.clear();
    }
  };
}

// copilot/request-tracker.mjs
function createRequestTracker({
  getStore,
  getChat,
  logWarning: logWarning2 = () => {
  }
}) {
  let requests = [];
  let current = null;
  let isWaiting2 = true;
  const startedBy = /* @__PURE__ */ new Map();
  let resumed = null;
  let tail = Promise.resolve();
  const enqueue = (what, run) => {
    tail = tail.then(run).catch((error) => {
      logWarning2(`noggin: couldn't ${what} running card: ${error?.message ?? error}`);
    });
    return tail;
  };
  const claim = (request, message, isNew) => enqueue("claim", async () => {
    const chat = getChat();
    const card = chat && message ? await claimRequest(getStore(), { message, chat, isNew }) : null;
    if (card) request.cardIds.add(card.id);
  });
  function begin(message, { isNew = true } = {}) {
    const request = { cardIds: /* @__PURE__ */ new Set(), lastMessage: "", lastError: "" };
    requests.push(request);
    current = request;
    isWaiting2 = false;
    return claim(request, message, isNew);
  }
  const idsExcept = (request) => requests.filter((r) => r !== request).flatMap((r) => [...r.cardIds]);
  function end({ aborted = false } = {}) {
    const ended = requests;
    const stopped = aborted ? current : null;
    requests = [];
    current = null;
    isWaiting2 = true;
    resumed = null;
    startedBy.clear();
    return enqueue("settle", async () => {
      for (const request of ended) {
        const { cardIds, lastMessage, lastError } = request;
        if (cardIds.size === 0) continue;
        const outcome = request === stopped ? "stopped" : lastError ? "failed" : "ended";
        await settleRequests(getStore(), { ids: [...cardIds], outcome, body: lastError || lastMessage });
      }
      await settleRequests(getStore(), { chat: getChat(), outcome: "ended" });
    });
  }
  function resume({ prompt, reply }) {
    if (!prompt) return tail;
    const done = begin(prompt, { isNew: false });
    current.lastMessage = reply ?? "";
    resumed = { request: current, prompt };
    return done;
  }
  function handle(event) {
    if (!event) return tail;
    const data = event.data ?? {};
    if (event.type === "subagent.started") {
      if (event.agentId && current) startedBy.set(event.agentId, current);
      return tail;
    }
    if (event.agentId) return tail;
    switch (event.type) {
      case "user.message":
        if (data.delivery === "steering") return tail;
        if (resumed && resumed.prompt === data.content) {
          const { request, prompt } = resumed;
          resumed = null;
          return claim(request, prompt, true);
        }
        return begin(String(data.content ?? ""));
      case "session.idle":
        return end({ aborted: data.aborted === true });
      case "assistant.idle":
        isWaiting2 = true;
        return tail;
      case "assistant.turn_start":
        isWaiting2 = false;
        return tail;
      case "tool.execution_complete": {
        const shellId = data.result?.structuredContent?.shellId;
        if (shellId && current && !startedBy.has(shellId)) startedBy.set(shellId, current);
        return tail;
      }
      case "system.notification":
        if (isWaiting2) current = startedBy.get(data.kind?.shellId ?? data.kind?.agentId) ?? current;
        return tail;
      case "assistant.message":
        if (current && typeof data.content === "string" && data.content.trim()) {
          current.lastMessage = data.content;
          current.lastError = "";
        }
        return tail;
      case "session.error":
        if (current && data.errorType !== "notification") current.lastError = String(data.message ?? "Unknown error");
        return tail;
      default:
        return tail;
    }
  }
  function identified() {
    return enqueue("identify", async () => {
      const chat = getChat();
      if (chat && !chat.provisional) await identifyRequests(getStore(), chat);
    });
  }
  function posted({ nogginUri, itemKey, within = [] }) {
    const request = current;
    return enqueue("update", async () => {
      if (!request) return;
      const ids = getStore().list().filter((n) => request.cardIds.has(n.id) && n.nogginUri === nogginUri).filter((n) => !n.itemKey || n.itemKey === itemKey || within.includes(n.itemKey)).map((n) => n.id);
      if (ids.length > 0) await markPosted(getStore(), ids);
    });
  }
  function declare(input) {
    const request = current;
    const done = tail.then(async () => {
      const card = await declareRunning(getStore(), { ...input, otherIds: idsExcept(request) });
      request?.cardIds.add(card.id);
      return card;
    });
    tail = done.catch(() => {
    });
    return done;
  }
  const otherCardIds = () => idsExcept(current);
  return { handle, identified, posted, declare, otherCardIds, resume };
}

// copilot/running-card.mjs
var launches = 0;
async function launchWithRunningCard({
  getStore,
  nogginUri,
  itemKey,
  skillName,
  chat = {},
  request,
  launch,
  identify,
  sending: sending2 = /* @__PURE__ */ new Set(),
  onShown = () => {
  },
  logWarning: logWarning2 = () => {
  }
}) {
  launches += 1;
  const provisionalId = `agent:copilot/pending-${skillName}-${Date.now()}-${launches}`;
  const guard = async (what, run) => {
    try {
      return await run();
    } catch (error) {
      logWarning2(`noggin: couldn't ${what} running indicator: ${error?.message ?? error}`);
      return null;
    }
  };
  let isOver = false;
  const posted = guard("post", async () => {
    const card2 = await getStore().post({
      kind: "running",
      nogginUri,
      ...itemKey ? { itemKey } : {},
      collaboratorId: provisionalId,
      ...chat,
      skillName,
      run: { origin: "item", phase: "starting", request }
    });
    onShown();
    return card2;
  });
  let result;
  void posted.then((card2) => {
    if (card2 && !isOver) sending2.add(card2.id);
  });
  try {
    result = await launch({
      setRequest: async (next) => {
        const card2 = await posted;
        if (card2) await guard("update", () => updateRun(getStore(), card2.id, { request: next }));
      }
    });
  } catch (error) {
    const card2 = await posted;
    if (card2) {
      await guard("clear", () => withdrawRequest(getStore(), card2.id));
      sending2.delete(card2.id);
    }
    throw error;
  } finally {
    isOver = true;
  }
  const card = await posted;
  if (card) {
    await guard("link", async () => {
      await identifyRequests(getStore(), await identify(result), card.id);
      await updateRun(getStore(), card.id, { delivered: true });
    });
    sending2.delete(card.id);
  }
  return result;
}

// copilot/session-log.mjs
import fs13 from "node:fs";
import os10 from "node:os";
import path15 from "node:path";
var CHUNK_BYTES = 1 << 20;
var MAX_BYTES = 64 << 20;
var FIRST_PROMPT_BYTES = 4 << 20;
var NEWLINE = 10;
function* linesFromEnd(fd, size, { chunkBytes, maxBytes }) {
  let position = size;
  let rest = Buffer.alloc(0);
  while (position > 0 && size - position < maxBytes) {
    const length = Math.min(chunkBytes, position);
    position -= length;
    const chunk = Buffer.allocUnsafe(length + rest.length);
    fs13.readSync(fd, chunk, 0, length, position);
    rest.copy(chunk, length);
    let end = chunk.length;
    for (let i = chunk.lastIndexOf(NEWLINE); i >= 0; i = i > 0 ? chunk.lastIndexOf(NEWLINE, i - 1) : -1) {
      if (end > i + 1) yield chunk.subarray(i + 1, end);
      end = i;
    }
    rest = Buffer.from(chunk.subarray(0, end));
  }
  if (position === 0 && rest.length > 0) yield rest;
}
var defaultCopilotHome = () => process.env.COPILOT_HOME || path15.join(os10.homedir(), ".copilot");
var logPath = (copilotHome, conversationId) => path15.join(copilotHome, "session-state", conversationId, "events.jsonl");
function readTitle(conversationId, {
  copilotHome = defaultCopilotHome(),
  chunkBytes = CHUNK_BYTES,
  maxBytes = MAX_BYTES
} = {}) {
  if (!conversationId) return void 0;
  let fd;
  try {
    fd = fs13.openSync(logPath(copilotHome, conversationId), "r");
    for (const line of linesFromEnd(fd, fs13.fstatSync(fd).size, { chunkBytes, maxBytes })) {
      if (!line.includes("session.title_changed") && !line.includes("rename_chat")) continue;
      let event;
      try {
        event = JSON.parse(line.toString("utf8"));
      } catch {
        continue;
      }
      const title = event.type === "session.title_changed" ? event.data?.title : event.type === "tool.execution_start" && event.data?.toolName === "rename_chat" ? event.data.arguments?.title : void 0;
      if (typeof title === "string" && title.trim()) return title;
    }
    return void 0;
  } catch {
    return void 0;
  } finally {
    if (fd !== void 0) fs13.closeSync(fd);
  }
}
function readFirstPrompt(conversationId, { copilotHome = defaultCopilotHome(), maxBytes = FIRST_PROMPT_BYTES } = {}) {
  if (!conversationId) return void 0;
  let fd;
  try {
    fd = fs13.openSync(logPath(copilotHome, conversationId), "r");
    const start = Buffer.allocUnsafe(Math.min(maxBytes, fs13.fstatSync(fd).size));
    const length = fs13.readSync(fd, start, 0, start.length, 0);
    for (const line of start.toString("utf8", 0, length).split("\n")) {
      if (!line.includes('"user.message"')) continue;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      const content = event.data?.content;
      if (event.type === "user.message" && !event.agentId && typeof content === "string" && content.trim()) return content;
    }
    return void 0;
  } catch {
    return void 0;
  } finally {
    if (fd !== void 0) fs13.closeSync(fd);
  }
}
function readRequest(conversationId, isMatch = () => true, {
  copilotHome = defaultCopilotHome(),
  chunkBytes = CHUNK_BYTES,
  maxBytes = MAX_BYTES
} = {}) {
  if (!conversationId) return {};
  let fd;
  try {
    fd = fs13.openSync(logPath(copilotHome, conversationId), "r");
    let reply;
    for (const line of linesFromEnd(fd, fs13.fstatSync(fd).size, { chunkBytes, maxBytes })) {
      const isPrompt = line.includes('"user.message"');
      if (!isPrompt && (reply !== void 0 || !line.includes('"assistant.message"'))) continue;
      let event;
      try {
        event = JSON.parse(line.toString("utf8"));
      } catch {
        continue;
      }
      const content = event.data?.content;
      if (event.agentId || typeof content !== "string" || !content.trim()) continue;
      if (event.type === "assistant.message") reply ??= content;
      else if (event.type === "user.message" && event.data.delivery !== "steering") {
        if (isMatch(content)) return { prompt: content, ...reply !== void 0 ? { reply } : {} };
        reply = void 0;
      }
    }
    return {};
  } catch {
    return {};
  } finally {
    if (fd !== void 0) fs13.closeSync(fd);
  }
}

// copilot/skill-runner.mjs
function stripOutlinePathPrefix(label) {
  if (typeof label !== "string") return "";
  return label.replace(/^\s*\d+(?:\.\d+)*\.?\s+/, "").replace(/\s+/g, " ").trim();
}
function buildNewSessionTitle({ skillName, itemTitle }) {
  const cleanSkill = typeof skillName === "string" && skillName.trim() ? skillName.trim() : "noggin-skill";
  const rawTitle = typeof itemTitle === "string" ? itemTitle.replace(/\s+/g, " ").trim() : "";
  return rawTitle ? `[${cleanSkill}] ${rawTitle}` : `[${cleanSkill}]`;
}
function buildItemSessionTitle({ itemTitle }) {
  const rawTitle = typeof itemTitle === "string" ? itemTitle.replace(/\s+/g, " ").trim() : "";
  return rawTitle || "New noggin session";
}
function createSkillRunner({
  copilot: copilot2,
  vscode: vscode2,
  openNoggin: openNoggin2,
  getWorkspacePath,
  getProjectPath,
  isCurrentSessionNested,
  logWarning: logWarning2 = () => {
  }
}) {
  let sdkManagementCreateAvailable = null;
  let hostCreateSessionAvailable = false;
  function setHostCreateSessionAvailable(available) {
    hostCreateSessionAvailable = Boolean(available);
  }
  function canRunInNestedSession() {
    return hostCreateSessionAvailable === true;
  }
  function canStartNewSession() {
    return hostCreateSessionAvailable === true || sdkManagementCreateAvailable === true;
  }
  async function probeNewSessionCapability() {
    sdkManagementCreateAvailable = await copilot2.canStartSessions();
    return canStartNewSession();
  }
  async function resolveTargetItemTitle(nogginUri, itemKey, itemLabel2) {
    let resolvedItemTitle = stripOutlinePathPrefix(itemLabel2);
    if (nogginUri && itemKey && openNoggin2) {
      try {
        const noggin = await openNoggin2(nogginUri, { watch: true });
        const found = noggin?.findByKey?.(itemKey);
        if (found && "title" in found && typeof found.title === "string" && found.title.trim()) {
          resolvedItemTitle = found.title.trim();
        }
      } catch {
      }
    }
    return resolvedItemTitle;
  }
  async function resolveWorkspaceForNewSession() {
    if (typeof getProjectPath === "function") {
      const project = await Promise.resolve(getProjectPath()).catch(() => null);
      if (typeof project === "string" && project.trim()) return project.trim();
    }
    if (typeof getWorkspacePath === "function") {
      const ws = await Promise.resolve(getWorkspacePath()).catch(() => null);
      if (typeof ws === "string" && ws.trim()) return ws.trim();
    }
    return null;
  }
  async function runSkill({
    skill,
    nogginUri,
    itemKey,
    itemLabel: itemLabel2,
    extraInstructions = "",
    mode,
    requestId,
    onSend = async () => {
    }
  }, { signal } = {}) {
    const effectiveMode = mode === "nested" || mode === "chat" ? mode : canRunInNestedSession() ? "nested" : "chat";
    const promptForMode = (targetMode, isNestedSession) => buildSkillRunPrompt({
      skill,
      nogginUri,
      itemKey,
      itemLabel: itemLabel2,
      args: extraInstructions,
      source: "canvas",
      mode: targetMode,
      requestId,
      ...typeof isNestedSession === "boolean" ? { isNestedSession } : {}
    });
    const runInCurrentSession = async ({ fallback = false, fallbackFrom, fallbackReason } = {}) => {
      const nested = typeof isCurrentSessionNested === "function" ? Boolean(await Promise.resolve(isCurrentSessionNested()).catch(() => false)) : false;
      const { displayPrompt, prompt } = promptForMode("chat", nested);
      await onSend(displayPrompt);
      await copilot2.send({ prompt, displayPrompt }, { signal });
      return {
        skillName: skill.name,
        mode: "chat",
        ...fallback ? { fallback: true, ...fallbackFrom ? { fallbackFrom } : {}, fallbackReason } : {}
      };
    };
    if (effectiveMode === "chat") {
      return runInCurrentSession();
    }
    const resolvedTitle = itemKey ? await resolveTargetItemTitle(nogginUri, itemKey, itemLabel2) : "";
    const sessionTitle = buildNewSessionTitle({ skillName: skill.name, itemTitle: resolvedTitle });
    if (hostCreateSessionAvailable) {
      try {
        const { prompt } = promptForMode("nested");
        const created = await vscode2.startChat({ title: sessionTitle, prompt, nested: true }, { signal });
        return { skillName: skill.name, mode: "nested", backend: "vscode", sessionTitle, ...created };
      } catch (error) {
        if (error?.code !== "unavailable") throw error;
        hostCreateSessionAvailable = false;
        logWarning2(`noggin: VS Code can't start chats: ${error.message}`);
      }
    }
    return runInCurrentSession({
      fallback: true,
      fallbackFrom: "nested",
      fallbackReason: "Can't start a nested chat here, so this is running in the current chat."
    });
  }
  async function startItemSession({
    nogginUri,
    itemKey,
    itemLabel: itemLabel2
  }, { signal } = {}) {
    const resolvedTitle = await resolveTargetItemTitle(nogginUri, itemKey, itemLabel2);
    const sessionTitle = buildItemSessionTitle({ itemTitle: resolvedTitle });
    const prompt = buildNewItemSessionPrompt({
      nogginUri,
      itemKey,
      itemLabel: itemLabel2 || resolvedTitle || void 0
    });
    if (hostCreateSessionAvailable) {
      try {
        const workspace = await resolveWorkspaceForNewSession();
        const created = await vscode2.startChat({ title: sessionTitle, prompt, workspace }, { signal });
        return { backend: "vscode", sessionTitle, ...created };
      } catch (error) {
        if (error?.code !== "unavailable") throw error;
        hostCreateSessionAvailable = false;
        logWarning2(`noggin: VS Code can't start sessions: ${error.message}`);
      }
    }
    if (sdkManagementCreateAvailable === null) await probeNewSessionCapability();
    if (sdkManagementCreateAvailable) {
      try {
        const cwd = await resolveWorkspaceForNewSession();
        const created = await copilot2.startSession({ prompt, name: sessionTitle, cwd }, { signal });
        return { backend: "sdk", sessionTitle, ...created };
      } catch (error) {
        if (error?.code !== "unavailable") throw error;
        sdkManagementCreateAvailable = false;
        logWarning2(`noggin: Copilot can't start sessions: ${error.message}`);
      }
    }
    throw unavailable("This app can't start a new session.");
  }
  return {
    canRunInNestedSession,
    canStartNewSession,
    setHostCreateSessionAvailable,
    probeNewSessionCapability,
    runSkill,
    startItemSession
  };
}

// copilot/visible-refresh.mjs
function createVisibleRefresh({ refresh, intervalMs }) {
  const visiblePanels = /* @__PURE__ */ new Set();
  let timer;
  return {
    isVisible: () => visiblePanels.size > 0,
    /** @param {string} panelId @param {boolean} visible */
    setVisible(panelId, visible) {
      if (visible) visiblePanels.add(panelId);
      else visiblePanels.delete(panelId);
      if (visiblePanels.size === 0) {
        clearInterval(timer);
        timer = void 0;
      } else if (!timer) {
        refresh();
        timer = setInterval(refresh, intervalMs);
        timer.unref?.();
      }
    }
  };
}

// copilot/vscode-wait.mjs
var QUIET_MS2 = 1e3;
var GAP_MS = 15e3;
function createVsCodeWait({ now: now3 = Date.now } = {}) {
  const listeners = /* @__PURE__ */ new Set();
  let waitingSince = null;
  let answeredAt = null;
  let failedAt = null;
  let isAsking = false;
  let isShown = false;
  let timer;
  const hasStoppedAsking = () => !isAsking && failedAt !== null && now3() - failedAt > GAP_MS;
  const read = () => isShown && !hasStoppedAsking() ? { waitingMs: now3() - waitingSince, ageMs: answeredAt === null ? null : now3() - answeredAt } : null;
  function show(next) {
    clearTimeout(timer);
    if (next === isShown) return;
    isShown = next;
    for (const listener of [...listeners]) listener(read());
  }
  function stopWaiting() {
    waitingSince = null;
    show(false);
  }
  return {
    /** @returns {import('./canvas/panel-requests.ts').VsCodeWait | null} */
    read,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    asked() {
      if (hasStoppedAsking()) stopWaiting();
      isAsking = true;
      if (waitingSince !== null) return;
      waitingSince = now3();
      timer = setTimeout(() => show(true), QUIET_MS2);
      timer.unref?.();
    },
    answered() {
      isAsking = false;
      answeredAt = now3();
      stopWaiting();
    },
    /** Does nothing when it was already answered. */
    failed(error) {
      if (!isAsking) return;
      isAsking = false;
      failedAt = now3();
      if (error?.code === "unavailable" && answeredAt === null) stopWaiting();
    }
  };
}

// copilot/vscode-bridge/bridge.mjs
import { randomUUID as randomUUID3 } from "node:crypto";
var MAX_TITLE_CHARS = 200;
var OWN_CHAT_REFUSAL = /refusing to (?:archive|delete|send a message to the current chat)/i;
var UNLOADED = /must target a known chat|cannot persist .* for unknown session/i;
var RENAMED = /^Renamed chat to "(.+)"\.$/s;
var CHAT_LINK = /agent-host-session:\/\/[^\s)"'\]>]*[^\s)"'\]>.]/i;
var trimmed2 = (value) => typeof value === "string" && value.trim() ? value.trim() : void 0;
function readStartedChat(text) {
  try {
    const { sessionId, session, openLink } = JSON.parse(text);
    const link = trimmed2(openLink);
    const id = trimmed2(sessionId) ?? trimmed2(session) ?? link;
    return { ...id ? { sessionId: id } : {}, ...link ? { openLink: link } : {} };
  } catch {
    const link = CHAT_LINK.exec(text)?.[0];
    return link ? { sessionId: link, openLink: link } : {};
  }
}
function createVsCodeBridge({ callTool, hasTool, importHost, graceMs }) {
  async function callOnChat(name, args, options) {
    try {
      return await callTool(name, args, options);
    } catch (error) {
      const isOwnChat = OWN_CHAT_REFUSAL.test(`${error?.message ?? error} ${error?.toolText ?? ""}`);
      throw isOwnChat ? Object.assign(new Error(error?.message ?? String(error)), { code: "own-chat" }) : error;
    }
  }
  const runCommand3 = (cannot, command, args, { signal } = {}) => cancelable(async () => {
    const { getHost } = await importHost().catch((error) => {
      throw unavailable(cannot, error);
    });
    await getHost().commands.execute(command, ...args);
  }, { signal, graceMs });
  const listSessions = async (args, options) => parseSessions(await callTool("list_sessions", args, options));
  return {
    /** The session this chat is in, with its chats. */
    readSession: async (options) => parseSession(await callTool("get_current_session", {}, options)),
    /**
     * What this chat made or looked at, such as pull requests and files, newest
     * first. VS Code gives a chat only its own list. Fails when VS Code can't
     * say, rather than saying there are none.
     */
    readOwnAttachments: async (options) => parseAttachments(await callTool("list_artifacts_and_references", {}, options)),
    /**
     * Every chat that isn't archived, in any workspace, plus the archived ones
     * of `workspace` unless `includeArchived` is false. Fails when VS Code
     * can't say which chats there are, rather than saying there are none.
     */
    async readChats({ workspace, includeArchived = true } = {}, options) {
      const folder = trimmed2(workspace);
      const [active, all] = await Promise.all([
        listSessions({}, options),
        folder && includeArchived ? listSessions({ workspace: folder, includeArchived: true }, options).catch(() => []) : []
      ]);
      const byId = /* @__PURE__ */ new Map();
      for (const chat of mergeSessions([...all, ...active]).flatMap(expandHostChats)) {
        if (!byId.has(chat.hostChatId)) byId.set(chat.hostChatId, chat);
      }
      return [...byId.values()];
    },
    /** One session's chats, archived or not. Empty when it was deleted, and null when VS Code couldn't say. */
    async lookUpSession(hostSessionId2, options) {
      const id = trimmed2(hostSessionId2);
      if (!id) return null;
      try {
        return (await listSessions({ session: `ahp-session:/${id}` }, options)).flatMap(expandHostChats);
      } catch {
        return null;
      }
    },
    /**
     * Whether a chat is the one asking. VS Code doesn't say, but it refuses to
     * message that one, so this cancels a message that doesn't exist. Nothing
     * is sent or canceled, and no chat is woken.
     *
     * @returns {Promise<boolean | undefined>} Undefined when the answer didn't settle it.
     */
    async isOwnChat(chatLink, options) {
      try {
        const answer = JSON.parse(await callOnChat("send_message", {
          session: chatLink,
          operation: "cancel",
          messageId: randomUUID3(),
          expectedRevision: 1
        }, options));
        return answer?.action === "rejected" && answer.reason === "messageNotFound" ? false : void 0;
      } catch (error) {
        return error?.code === "own-chat" ? true : void 0;
      }
    },
    /**
     * Start a chat, in this session when `nested`.
     *
     * @returns {Promise<{ sessionId?: string, openLink?: string }>}
     */
    async startChat({ title, prompt, nested = false, workspace, model }, options) {
      return readStartedChat(await callTool("create_session", {
        title: title.length > MAX_TITLE_CHARS ? `${title.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}\u2026` : title,
        prompt,
        relationship: nested ? "currentSession" : "independent",
        // Without `worktree: false`, VS Code can put the session in a new git worktree.
        ...workspace ? { workspace, worktree: false } : {},
        ...model ? { model } : {}
      }, options));
    },
    /**
     * Send another chat a message. Canceling takes it back unless that chat has
     * started on it. That needs the message's id, so the sending itself is
     * never cut short: a message could stay behind that nobody can take back.
     */
    sendMessage(chatLink, message, { signal } = {}) {
      return cancelable(async () => {
        const text = await callOnChat("send_message", { session: chatLink, message, delivery: "queue" });
        if (!signal?.aborted) return;
        const { messageId, revision } = JSON.parse(text);
        const answer = JSON.parse(await callTool("send_message", {
          session: chatLink,
          operation: "cancel",
          messageId,
          expectedRevision: revision
        }));
        if (answer.action === "cancelled") throw signal.reason;
      }, { signal, graceMs });
    },
    /** Archive a chat, or its whole session when it's the main one. */
    async archiveChat(chatLink, options) {
      await callOnChat("archive_chat", { chat: chatLink }, options);
    },
    /** Whether `renameChat` works here. Undefined when that isn't known yet. */
    canRenameChats: () => hasTool("rename_chat"),
    /**
     * Rename a chat, and its session too when it's the main one. VS Code can't
     * rename a chat it has unloaded, so this wakes that one first by reading it.
     * That adds nothing to the chat, but starts its session's extensions.
     *
     * @returns {Promise<string>} The chat's name now. VS Code may tidy the one it's given.
     */
    async renameChat(chatLink, title, options) {
      const rename = async () => {
        const answer = await callTool("rename_chat", { chat: chatLink, title: title.slice(0, MAX_TITLE_CHARS) }, options);
        return RENAMED.exec(answer.trim())?.[1] ?? title;
      };
      try {
        return await rename();
      } catch (error) {
        if (!UNLOADED.test(`${error?.message ?? error} ${error?.toolText ?? ""}`)) throw error;
      }
      await callTool("get_session_context", { session: chatLink, detail: "summary", transcriptLimit: 1 }, options);
      return rename();
    },
    async deleteSession(sessionLink, options) {
      await callOnChat("delete_session", { session: sessionLink }, options);
    },
    /**
     * Show a chat or a file in this chat's window. The `code` command line also
     * opens files, but took over 20 seconds in the Agents window.
     */
    open: (link, options) => runCommand3("VS Code can't be asked to open things from here.", "_workbench.open", [link], options),
    /** Put the keyboard in the message box of the chat the user was last in. */
    focusMessageBox: (options) => runCommand3("VS Code can't be asked to move the keyboard from here.", "workbench.action.chat.focusInput", [], options)
  };
}

// copilot/vscode-bridge/index.mjs
var vscode = createVsCodeBridge({
  callTool: copilot.callTool,
  hasTool: copilot.hasTool,
  importHost: () => import("@vscode/agent-host")
});

// copilot/extension.mjs
var EXTENSION_FILE = fileURLToPath7(import.meta.url);
var ASSETS_DIR = fileURLToPath7(new URL("./canvas/", import.meta.url));
var SKILL_FILE = fileURLToPath7(new URL("../../skills/noggin/SKILL.md", import.meta.url));
var MCP_SERVER_NAME = "noggin";
process.on("unhandledRejection", (error) => {
  console.error(`noggin: something in the background failed: ${error?.stack ?? error}`);
});
var staleness = createStalenessMonitor({
  files: [
    EXTENSION_FILE,
    path16.join(ASSETS_DIR, "canvas.js"),
    path16.join(ASSETS_DIR, "canvas.css")
  ]
});
var harnessConversationId;
var hostSessionId;
var hostChatId;
var hostChatHarness = "copilot";
var isMainHostChat = false;
var isAgentHost = false;
var currentHostChatTitle;
var currentHostChatOpenLink;
var hostKnown = false;
var isWithoutHost = false;
var hostRefresh;
var hostLookupError;
var lastBroadcastSessionJson = "";
var lastBroadcastCapabilitiesJson = "";
var firstObservedPrompt;
var loggedTitle = null;
var peerLastBusyAt = /* @__PURE__ */ new Map();
var runningPollTimer;
var ownFolder = createOwnFolder();
var hostChatMeta = {
  projectPath: null,
  busy: false,
  hasHookActivity: false,
  lastActivityAt: null
};
var hostChats = [];
function newerIsoTimestamp(a, b) {
  if (!b) return a ?? null;
  if (!a) return b;
  const ams = Date.parse(a);
  const bms = Date.parse(b);
  if (!Number.isFinite(bms)) return a;
  if (!Number.isFinite(ams)) return b;
  return bms > ams ? b : a;
}
function titleFromLog(conversationId) {
  if (loggedTitle === null) loggedTitle = cleanTitle(readTitle(conversationId));
  return loggedTitle;
}
function activeCollaboratorId(fallbackHarnessConversationId) {
  if (hostChatId) return `agent:${hostChatHarness || "copilot"}/${hostChatId}`;
  const fallback = fallbackHarnessConversationId ?? harnessConversationId ?? "unknown";
  return fallback && fallback !== "unknown" ? `agent:copilot/${fallback}` : null;
}
function hostName() {
  if (isAgentHost) return "vscode";
  return hostKnown || isWithoutHost ? "copilot-cli" : void 0;
}
var ownAttachments = createOwnAttachments({
  read: () => vscode.readOwnAttachments(lookupLimit()),
  log: logWarning
});
var ownDetails = createOwnDetails({
  getStore: () => stateDb().collaborators,
  getChat: () => {
    const { path: workspace, isWorktree: worktree, branch } = ownFolder.get();
    return {
      id: activeCollaboratorId(),
      host: hostName(),
      workspace,
      worktree,
      branch,
      // Without the Host Chat, `id` isn't the one its card goes by.
      attachments: hostChatId ? ownAttachments.get() : void 0
    };
  }
});
function buildSessionSnapshot(fallbackHarnessConversationId) {
  const collaboratorId = activeCollaboratorId(fallbackHarnessConversationId);
  const folder = ownFolder.get();
  const sessions = hostChats.filter((chat) => !chat.isArchived).map((chat) => {
    const cid = collaboratorIdForHostChat(chat);
    const isSelf = Boolean(cid && cid === collaboratorId);
    const busy = isSelf && hostChatMeta.hasHookActivity ? hostChatMeta.busy : Boolean(chat.busy);
    const peerSeen = peerLastBusyAt.get(chat.hostChatId) ?? null;
    const lastActivityAt = isSelf ? newerIsoTimestamp(chat.modifiedAt ?? null, hostChatMeta.lastActivityAt) : newerIsoTimestamp(chat.modifiedAt ?? null, peerSeen);
    return {
      collaboratorId: cid,
      title: chat.title ?? null,
      workspacePath: chat.workingDirectory ?? null,
      projectPath: chat.projectPath ?? null,
      projectName: chat.project ?? null,
      isWorktree: Boolean(chat.isWorktree),
      isMain: Boolean(chat.isMain),
      archiveTakes: takenByArchiving(hostChats, chat.hostChatId),
      branch: chat.branch ?? null,
      busy,
      lastActivityAt
    };
  }).filter((s) => Boolean(s.collaboratorId));
  for (const id of archivedWithChat) sessions.push({ collaboratorId: id, isArchived: true });
  return {
    collaboratorId,
    title: currentHostChatTitle ?? null,
    workspacePath: folder.path ?? null,
    projectPath: folder.projectPath ?? null,
    projectName: folder.projectName ?? null,
    isWorktree: Boolean(folder.isWorktree),
    ...isAgentHost && hostChatId ? { isMain: isMainHostChat } : {},
    archiveTakes: takenByArchiving(hostChats, hostChatId),
    branch: folder.branch ?? null,
    busy: hostChatMeta.busy,
    lastActivityAt: hostChatMeta.lastActivityAt,
    ...sessions.length > 0 ? { sessions } : {},
    host: hostName(),
    saved: savedDetails()
  };
}
var hearsDetails = false;
function savedDetails() {
  const { collaborators } = stateDb();
  if (!hearsDetails) {
    hearsDetails = true;
    collaborators.onDidChange(() => {
      if (instances.size > 0) broadcastSession();
    });
  }
  return collaborators.list();
}
function broadcastSession(force = false) {
  const snapshot2 = buildSessionSnapshot();
  const serialized = JSON.stringify(snapshot2);
  if (!force && serialized === lastBroadcastSessionJson) return;
  lastBroadcastSessionJson = serialized;
  for (const entry of instances.values()) {
    entry.ready.then(({ server }) => server.setSession(snapshot2), () => {
    });
  }
}
var canRenameChats = false;
async function checkCanRenameChats() {
  canRenameChats = await vscode.canRenameChats() ?? canRenameChats;
  broadcastCapabilities();
}
function broadcastCapabilities(force = false) {
  const caps = {
    canRunInNestedSession: skillRunner.canRunInNestedSession(),
    canStartNewSession: skillRunner.canStartNewSession(),
    canRenameChats
  };
  const serialized = JSON.stringify(caps);
  if (!force && serialized === lastBroadcastCapabilitiesJson) return;
  lastBroadcastCapabilitiesJson = serialized;
  for (const entry of instances.values()) {
    entry.ready.then(({ server }) => server.setCapabilities?.(caps), () => {
    });
  }
}
var vscodeWait = createVsCodeWait();
var VSCODE_LOOKUP_LIMIT_MS = 3e4;
var lookupLimit = () => ({ signal: AbortSignal.timeout(VSCODE_LOOKUP_LIMIT_MS) });
var lookUpSession = (id) => vscode.lookUpSession(id, lookupLimit());
var collaboratorSync = createCollaboratorSync({
  lookUpSession,
  onArchived: (ids) => {
    for (const collaboratorId of ids) void notificationsStore().dismiss({ collaboratorId }).catch(() => {
    });
  }
});
var lastArchivedScanAt = 0;
var archivedWithChat = [];
async function syncCollaborators(titles) {
  try {
    const noggin = await activeOrWorkspaceNoggin();
    if (!noggin || noggin.readOnly) return;
    await collaboratorSync.identify(noggin);
    await collaboratorSync.copyTo(noggin, titles);
    collaboratorSync.forgetDeleted();
    archivedWithChat = (noggin.collaborators ?? []).filter((c) => c.archived && collaboratorSync.chatOf(c.id)?.isArchived).map((c) => c.id);
  } catch (error) {
    logWarning(`noggin: couldn't sync collaborator metadata: ${error?.message ?? error}`);
  }
}
function ensureRunningPoll() {
  if (runningPollTimer) return;
  runningPollTimer = setInterval(() => {
    const hasRunning = notificationsStore().list().some((n) => n.kind === "running");
    if (!hasRunning) {
      clearInterval(runningPollTimer);
      runningPollTimer = void 0;
      return;
    }
    if (visibleRefresh.isVisible()) void resolveHostChat(harnessConversationId);
  }, 2e3);
  runningPollTimer.unref?.();
}
var SESSION_WAIT_MS = 5e3;
var TOOL_CHAT_WAIT_MS = 1e4;
var HOOK_CHAT_WAIT_MS = 2e3;
var hostReadiness = createHostReadiness({
  retry: () => {
    void runHostRefresh(harnessConversationId);
  }
});
var hostSessionRead;
function readOwnHostSession() {
  hostSessionRead ??= (async () => {
    const hostSession = await vscode.readSession(lookupLimit());
    hostKnown = true;
    hostReadiness.answered();
    if (hostSession.hostSessionId) hostSessionId = hostSession.hostSessionId;
    if (hostSession.isAgentHost) {
      isAgentHost = true;
      skillRunner.setHostCreateSessionAvailable(true);
      broadcastCapabilities();
      if (!canRenameChats) void checkCanRenameChats();
    }
    if (hostSession.projectPath) hostChatMeta.projectPath = hostSession.projectPath;
    ownFolder.hostSays(hostSession);
    return hostSession;
  })().finally(() => {
    hostSessionRead = void 0;
  });
  return hostSessionRead;
}
var ownChatSave = null;
var ownChatSaveError;
function saveOwnChat(convId) {
  ownChatSave ??= stateDb().chat(convId).setHostChat({ hostChatId, hostSessionId, isMain: isMainHostChat }).then(
    () => {
      ownChatSaveError = void 0;
    },
    (error) => {
      if (error.message !== ownChatSaveError) console.error(`noggin: couldn't save which chat this is: ${error.message}`);
      ownChatSaveError = error.message;
    }
  ).finally(() => {
    ownChatSave = null;
  });
}
function applyOwnChat(chat, convId) {
  hostChatId = chat.hostChatId;
  isMainHostChat = Boolean(chat.isMain);
  hostChatHarness = chat.harness || "copilot";
  if (chat.openLink) currentHostChatOpenLink = chat.openLink;
  if (convId && hostSessionId) saveOwnChat(convId);
  if (chat.modifiedAt) {
    hostChatMeta.lastActivityAt = newerIsoTimestamp(hostChatMeta.lastActivityAt, chat.modifiedAt);
  }
  if (!hostChatMeta.hasHookActivity) {
    hostChatMeta.busy = Boolean(chat.busy);
  }
  const title = chat.title ?? titleFromLog(convId);
  if (title) currentHostChatTitle = title;
  const collaboratorId = collaboratorIdForHostChat(chat);
  if (collaboratorId && typeof notificationsStore().patchIdentity === "function") {
    void notificationsStore().patchIdentity({
      matchCollaboratorIds: [.../* @__PURE__ */ new Set([...convId ? [`agent:copilot/${convId}`] : [], collaboratorId])],
      collaboratorId,
      ...title ? { collaboratorName: title } : {},
      ...currentHostChatOpenLink ? { sessionLink: currentHostChatOpenLink } : {},
      isNestedSession: !isMainHostChat
    }).catch(() => {
    });
  }
  return { collaboratorId, title };
}
var ownChatFinder = createOwnChatFinder({
  copilot,
  vscode,
  remembered: () => harnessConversationId ? stateDb().chat(harnessConversationId).read()?.hostChatId : null,
  onFound: async (chat) => {
    applyOwnChat(chat, harnessConversationId);
    await requestTracker.identified();
    broadcastSession();
    void Promise.resolve(hostRefresh).then(() => runHostRefresh(harnessConversationId));
  },
  onError: (error) => console.error(`noggin: couldn't look up which chat this is: ${error?.message ?? error}`)
});
function describeOwnChat(convId) {
  return {
    hostSessionId,
    hostChatId,
    isMainHostChat,
    collaboratorId: activeCollaboratorId(convId) ?? "agent:copilot/unknown",
    title: currentHostChatTitle
  };
}
async function runHostRefresh(fallbackHarnessConversationId) {
  if (!hostRefresh) {
    hostRefresh = (async () => {
      const convId = fallbackHarnessConversationId ?? harnessConversationId;
      vscodeWait.asked();
      try {
        const hostSession = await readOwnHostSession();
        if (isAgentHost) void ownAttachments.refresh().then(() => ownDetails.mayHaveChanged());
        if (!hostChatId && convId) await stateDb().chat(convId).whenRead(STATE_WAIT_MS).catch(() => {
        });
        const titleUpdates = /* @__PURE__ */ new Map();
        const ownChat2 = ownChatFinder.known(hostSession, hostChatId);
        if (ownChat2) {
          const { collaboratorId, title } = applyOwnChat(ownChat2, convId);
          if (collaboratorId && title) titleUpdates.set(collaboratorId, title);
        } else {
          currentHostChatTitle ??= titleFromLog(convId);
          ownChatFinder.search(expandHostChats(hostSession));
        }
        const scopeWs = hostSession.projectPath ?? hostSession.workingDirectory ?? lastWorkspacePath ?? void 0;
        const nowMs = Date.now();
        const shouldScanArchived = nowMs - lastArchivedScanAt >= 6e4;
        const polledAt = Date.now();
        let allChats = await vscode.readChats({ workspace: scopeWs, includeArchived: shouldScanArchived }, lookupLimit()).catch((error) => {
          vscodeWait.failed(error);
          return null;
        });
        if (Array.isArray(allChats) && shouldScanArchived) {
          lastArchivedScanAt = nowMs;
        }
        if (Array.isArray(allChats)) {
          allChats = await collaboratorSync.look(allChats);
          vscodeWait.answered();
          const nowIso2 = (/* @__PURE__ */ new Date()).toISOString();
          hostChats = allChats;
          for (const chat of allChats) {
            const cid = collaboratorIdForHostChat(chat);
            if (chat.isArchived) {
              peerLastBusyAt.delete(chat.hostChatId);
              continue;
            }
            if (chat.busy) peerLastBusyAt.set(chat.hostChatId, nowIso2);
            if (cid && chat.title) titleUpdates.set(cid, chat.title);
          }
          await notificationReconciler.reconcileWithHostChats(allChats, { polledAt });
        }
        await syncCollaborators(titleUpdates);
        hostLookupError = void 0;
      } catch (error) {
        vscodeWait.failed(error);
        if (hostReadiness.failed()) {
          isWithoutHost = error?.code === "unavailable";
          const message = `noggin: couldn't refresh Host Chat metadata: ${error?.message ?? error}`;
          if (message !== hostLookupError) logWarning(message);
          hostLookupError = message;
        }
        currentHostChatTitle ??= titleFromLog(convId);
      }
      await requestTracker.identified();
      broadcastSession();
      ownDetails.mayHaveChanged();
      return describeOwnChat(convId);
    })().finally(() => {
      hostRefresh = void 0;
    });
  }
  return hostRefresh;
}
async function resolveHostChat(fallbackHarnessConversationId, { waitMs = 0 } = {}) {
  const result = await runHostRefresh(fallbackHarnessConversationId);
  if (result.hostChatId || waitMs === 0) return result;
  await ownChatFinder.wait(waitMs);
  return describeOwnChat(fallbackHarnessConversationId);
}
async function updateChatTitle(title, collaboratorId = activeCollaboratorId()) {
  const cleaned = cleanTitle(title);
  if (!cleaned) return;
  const changed = currentHostChatTitle !== cleaned;
  currentHostChatTitle = cleaned;
  if (changed) broadcastSession();
  if (!collaboratorId) return;
  await syncCollaborators(/* @__PURE__ */ new Map([[collaboratorId, cleaned]]));
}
var agentTodos = createAgentTodoFeed(copilot.readTodos);
async function workspaceRoot() {
  const { cwd, branch } = await copilot.readWorkspace();
  ownFolder.chatStartedIn(cwd, branch);
  return cwd;
}
function workspaceNogginLocation(root) {
  return pathToFileURL3(path16.join(root, WORKSPACE_NOGGIN_FILE)).href;
}
function resolveLocation(location, root) {
  const loc = typeof location === "string" ? location.trim() : "";
  if (!loc) throw new Error("noggin URI is required");
  if (/^file:\/\//i.test(loc)) return pathToFileURL3(fileURLToPath7(loc)).href;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(loc)) return loc;
  if (loc === "~" || loc.startsWith("~/") || loc.startsWith("~\\")) {
    return pathToFileURL3(path16.join(os11.homedir(), loc.slice(1))).href;
  }
  return pathToFileURL3(path16.resolve(root ?? process.cwd(), loc)).href;
}
function logWarning(message) {
  void copilot.log(message, { level: "warning" }).catch(() => {
  });
}
async function workspaceNoggin() {
  const root = await workspaceRoot();
  if (!root) return null;
  const location = workspaceNogginLocation(root);
  if (!fs14.existsSync(fileURLToPath7(location))) return null;
  return openNogginByLocation(location, { watch: true });
}
var STATE_WAIT_MS = 2e3;
var ownPanel;
async function panelState() {
  const conversation = harnessConversationId ?? await copilot.conversationId();
  const chat = stateDb().chat(conversation);
  await chat.whenRead(STATE_WAIT_MS).catch(() => {
  });
  if (ownPanel?.conversation !== conversation) {
    const onError = (error) => logWarning(`noggin: couldn't save which noggin this chat has open: ${error.message}`);
    ownPanel = { conversation, state: openPanelState({ chat, onError }) };
  }
  return ownPanel.state;
}
async function openFirstNoggin(panel, root) {
  if (panel.hasOpened()) return panel.read();
  if (!hostSessionId) {
    let timer;
    await Promise.race([
      readOwnHostSession().catch(() => {
      }),
      new Promise((resolve) => {
        timer = setTimeout(resolve, SESSION_WAIT_MS);
      })
    ]);
    clearTimeout(timer);
  }
  return panel.openFirst({ hostSessionId, workspaceUri: existingWorkspaceNogginUri(root) });
}
async function activeOrWorkspaceNoggin() {
  try {
    const stack = (await panelState()).read();
    if (stack.focusedUri) {
      return await openNogginByLocation(stack.focusedUri, { watch: true });
    }
  } catch {
  }
  return workspaceNoggin();
}
async function readActiveCanvasState() {
  try {
    const stack = (await panelState()).read();
    if (stack.panes.length === 0) return null;
    return {
      activeUri: stack.focusedUri ?? null,
      openUris: stack.panes.map((p) => p.uri)
    };
  } catch {
    return null;
  }
}
var nogginHooks = createNogginHooks({
  setting: (id, location) => settingsStore().get(id, location),
  workspaceNoggin: activeOrWorkspaceNoggin,
  activeCanvasState: readActiveCanvasState,
  readSkill: () => fs14.readFileSync(SKILL_FILE, "utf8"),
  log: logWarning,
  hasEarlierPrompt: (conversationId) => readRequest(conversationId).prompt !== void 0,
  onUserPrompt: (prompt, invocation) => {
    if (invocation?.sessionId) harnessConversationId = invocation.sessionId;
    if (typeof prompt === "string" && prompt.trim()) firstObservedPrompt ??= prompt;
    if (!hostChatId) void resolveHostChat(invocation?.sessionId);
  },
  onActivity: ({ busy, at }) => {
    hostChatMeta.hasHookActivity = true;
    hostChatMeta.busy = Boolean(busy);
    hostChatMeta.lastActivityAt = newerIsoTimestamp(hostChatMeta.lastActivityAt, at);
    if (!hostChatId) {
      void resolveHostChat(harnessConversationId);
    }
    if (!busy) void Promise.resolve(hostRefresh).then(() => runHostRefresh(harnessConversationId));
    broadcastSession();
  },
  waitingCards: (prompt) => {
    const collaboratorId = activeCollaboratorId();
    if (!collaboratorId) return "";
    const cards = notificationsStore().list({ collaboratorId });
    return waitingCardsReminder(prompt, cards) || cardReplyGuidance(prompt, cards);
  },
  progressReminder: createProgressReminder({ getStore: notificationsStore, getChat: () => ownChat(), getOtherIds: () => requestTracker.otherCardIds() }),
  byIds: async (invocation) => {
    const convId = invocation?.sessionId;
    if (convId) harnessConversationId = convId;
    const host = await resolveHostChat(convId, { waitMs: HOOK_CHAT_WAIT_MS });
    if (host?.hostChatId && host?.collaboratorId) {
      return [host.collaboratorId];
    }
    const ids = /* @__PURE__ */ new Set();
    if (host?.collaboratorId) ids.add(host.collaboratorId);
    if (convId) ids.add(`agent:copilot/${convId}`);
    return [...ids];
  }
});
var READ_ONLY_TOOLS = /* @__PURE__ */ new Set(["noggin_show", "noggin_where", "noggin_providers", "noggin_notify"]);
var isSkillMutation = (input) => input?.delete === true || input?.body !== void 0 || input?.description !== void 0 || input?.scope !== void 0 || input?.appliesTo !== void 0 || input?.renameFrom !== void 0;
var changesNoggin = (name, input) => !READ_ONLY_TOOLS.has(name) && (name !== "noggin_instructions" || input.replace !== void 0 || input.append !== void 0) && (name !== "noggin_title" || input.set !== void 0) && (name !== "noggin_skill" || isSkillMutation(input));
var ITEM_TOOLS = /* @__PURE__ */ new Set(["noggin_add", "noggin_edit", "noggin_done", "noggin_note", "noggin_move", "noggin_link"]);
var touchesItem = (name, input) => ITEM_TOOLS.has(name) || name === "noggin_notify" && (input.running === true || input.dismiss !== true);
var lastCall = Promise.resolve();
function inArrivalOrder(run) {
  const result = lastCall.then(run);
  lastCall = result.catch(() => {
  });
  return result;
}
var skillRunner = createSkillRunner({
  copilot,
  vscode,
  openNoggin: openNogginByLocation,
  getWorkspacePath: workspaceRoot,
  getProjectPath: () => hostChatMeta.projectPath,
  isCurrentSessionNested: () => Boolean(isAgentHost && hostChatId && !isMainHostChat),
  logWarning
});
var isIdentityProvisional = () => !hostKnown || isAgentHost && !hostChatId;
function ownChat() {
  const collaboratorId = activeCollaboratorId();
  return collaboratorId ? {
    collaboratorId,
    provisional: isIdentityProvisional(),
    conversationId: harnessConversationId,
    ...currentHostChatTitle ? { collaboratorName: currentHostChatTitle } : {},
    ...currentHostChatOpenLink ? { sessionLink: currentHostChatOpenLink } : {},
    ...isAgentHost && hostChatId ? { isNestedSession: !isMainHostChat } : {}
  } : null;
}
var requestTracker = createRequestTracker({
  getStore: notificationsStore,
  getChat: ownChat,
  logWarning
});
var declareOwnRunning = async (input) => {
  const card = await requestTracker.declare(input);
  ensureRunningPoll();
  return card;
};
var isCollaborator = (noggin, id) => Boolean(noggin.collaborators?.some((c) => c.id === id));
async function giveChatIcon(noggin, by, title, readFirstMessage = () => void 0) {
  try {
    await pickCollaboratorIcon({
      noggin,
      by,
      title,
      firstMessage: readFirstMessage(),
      askModel: copilot.askModel,
      serverName: MCP_SERVER_NAME
    });
  } catch (error) {
    console.error(`noggin: couldn't pick a collaborator icon: ${error?.message ?? error}`);
  }
}
async function saveStartedChat(nogginUri, { collaboratorId, collaboratorName }) {
  try {
    const noggin = await openNogginByLocation(nogginUri, { watch: true });
    if (await addCollaborator(noggin, { id: collaboratorId, name: collaboratorName })) {
      await giveChatIcon(noggin, collaboratorId, collaboratorName);
    }
  } catch (error) {
    console.error(`noggin: couldn't save a new chat as a collaborator: ${error?.message ?? error}`);
  }
}
var WAIT_AS = process.env.SESSION_ID || `pid-${process.pid}`;
var questionWaiter = createQuestionWaiter({
  getStore: notificationsStore,
  getPendingItems: copilot.readPendingMessages
});
var ITEM_LIFECYCLE_TOOLS = /* @__PURE__ */ new Set(["noggin_done", "noggin_edit", "noggin_delete"]);
var tools = TOOL_DECLARATIONS.map((declaration) => {
  const tool = TOOLS.find((t) => t.name === declaration.name);
  return {
    ...declaration,
    handler: async (args, invocation) => {
      const { result, waitForAnswer: waitForAnswer2 } = await run(args, invocation);
      return waitForAnswer2 ? waitForAnswer2() : result;
    }
  };
  function run(args, invocation) {
    let waitForAnswer2;
    return inArrivalOrder(async () => {
      const input = { ...args ?? {} };
      const convId = invocation?.sessionId;
      if (convId) harnessConversationId = convId;
      const host = await resolveHostChat(convId, { waitMs: TOOL_CHAT_WAIT_MS });
      const by = host.collaboratorId;
      const byName = host.title;
      const changing = changesNoggin(tool.name, input);
      try {
        const root = await workspaceRoot();
        const byMeta = {
          ...currentHostChatOpenLink ? { sessionLink: currentHostChatOpenLink } : {},
          ...isAgentHost && hostChatId ? { isNestedSession: !isMainHostChat } : {}
        };
        let data;
        let noggin;
        let before;
        let after;
        const notifStore = notificationsStore();
        if (tool.skipNoggin) {
          for (const key of ["from", "to"]) {
            if (typeof input[key] === "string" && input[key].trim()) input[key] = resolveLocation(input[key], root);
          }
          data = await tool.handler(input, void 0, by, settingsStore(), byName, { notifications: notifStore, declareRunning: declareOwnRunning, onPosted: requestTracker.posted }, byMeta);
        } else {
          input.noggin = resolveLocation(input.noggin, root);
          noggin = await openNogginByLocation(input.noggin, { watch: true });
          const trackLifecycle = ITEM_LIFECYCLE_TOOLS.has(tool.name);
          const beforeStates = trackLifecycle ? new Map(noggin.items.filter((it) => !it.linkTo).map((it) => [it.key, { status: it.status, archived: Boolean(it.archived) }])) : null;
          const tx = changing ? captureTransaction(noggin.location) : null;
          const canJoin = (!isAgentHost || Boolean(hostChatId)) && !isCollaborator(noggin, by);
          const wait = tool.name === "noggin_notify" && input.wait === true ? await questionWaiter.prepare(invocation) : null;
          data = await tool.handler(
            input,
            noggin,
            by,
            settingsStore(),
            byName,
            { ...tx ? { onTransaction: tx.onTransaction } : {}, ...wait ? { waitAs: WAIT_AS } : {}, notifications: notifStore, declareRunning: declareOwnRunning, onPosted: requestTracker.posted },
            byMeta
          );
          if (data?.waiting) waitForAnswer2 = () => wait(data.notification.id);
          before = tx?.before;
          after = tx?.after;
          if (!noggin.readOnly) await collaboratorSync.copyTo(noggin);
          if (canJoin && isCollaborator(noggin, by)) {
            void giveChatIcon(noggin, by, byName, () => readFirstPrompt(convId) ?? firstObservedPrompt);
          }
          if (beforeStates) {
            const justClosedKeys = /* @__PURE__ */ new Set();
            const justArchivedKeys = /* @__PURE__ */ new Set();
            for (const it of noggin.items) {
              if (it.linkTo) continue;
              const prev = beforeStates.get(it.key);
              if (!prev) continue;
              if (prev.status !== "done" && it.status === "done") justClosedKeys.add(it.key);
              if (!prev.archived && it.archived === true) justArchivedKeys.add(it.key);
            }
            await reconcileStaleItemNotifications(notifStore, noggin.location, noggin.items, {
              ...justClosedKeys.size > 0 ? { justClosedKeys } : {},
              ...justArchivedKeys.size > 0 ? { justArchivedKeys } : {}
            }).catch(() => {
            });
          }
        }
        ownDetails.used(activityOf(tool, input, noggin));
        const text = toolResultText(tool, data, input);
        if (noggin && touchesItem(tool.name, input)) {
          nogginHooks.noteItemTouched();
          void autoOpen.itemTouched(noggin.location);
        }
        if (!changing) return text;
        nogginHooks.noteNogginChanged();
        const line = nogginHooks.recordChanges(toolChanges(tool.name, { input, data, before, after }));
        return line ? `${text.trimEnd()}

Summary line: ${line}` : text;
      } catch (error) {
        const text = toolErrorText(tool.name, error);
        return { textResultForLlm: text, resultType: "failure", error: text };
      }
    }).then((result) => ({ result, waitForAnswer: waitForAnswer2 }));
  }
});
var instances = /* @__PURE__ */ new Map();
var lastWorkspacePath;
var watchedTitleUri = null;
var watchedTitleSub = null;
var watchedTitleNoggin = null;
var titleSyncTail = Promise.resolve();
function disposeTitleWatcher() {
  watchedTitleSub?.dispose?.();
  watchedTitleSub = null;
  watchedTitleUri = null;
  watchedTitleNoggin = null;
}
async function resolveTitleForUri(uri, root = lastWorkspacePath) {
  const rawUri = typeof uri === "string" && uri.trim() ? uri.trim() : null;
  if (!rawUri) {
    disposeTitleWatcher();
    return formatCanvasTitle({ uri: null, workspacePath: root });
  }
  let cleanUri = rawUri;
  try {
    cleanUri = resolveLocation(rawUri, root);
  } catch {
  }
  if (watchedTitleUri !== cleanUri || !watchedTitleNoggin) {
    disposeTitleWatcher();
    watchedTitleUri = cleanUri;
    try {
      const noggin = await openNogginByLocation(cleanUri, { watch: true });
      if (watchedTitleUri !== cleanUri) {
        return formatCanvasTitle({ uri: cleanUri, title: noggin?.title, workspacePath: root });
      }
      watchedTitleNoggin = noggin;
      watchedTitleSub = noggin.onDidChange(() => {
        void syncCanvasTitle(cleanUri);
      });
    } catch {
      return formatCanvasTitle({ uri: cleanUri, workspacePath: root });
    }
  }
  return formatCanvasTitle({
    uri: cleanUri,
    title: watchedTitleNoggin?.title ?? null,
    workspacePath: root
  });
}
function syncCanvasTitle(uri) {
  const task = titleSyncTail.then(async () => {
    const nextTitle = await resolveTitleForUri(uri, lastWorkspacePath);
    if (instances.size === 0) return nextTitle;
    for (const [instanceId, entry] of [...instances.entries()]) {
      if (entry.lastTitle === nextTitle) continue;
      entry.lastTitle = nextTitle;
      try {
        await copilot.openPanel({ canvasId: CANVAS.id, instanceId, extensionId: entry.extensionId, input: panelInput(entry.startOnThisChat) });
      } catch (error) {
        logWarning(`noggin: couldn't update canvas title for ${instanceId}: ${error?.message ?? error}`);
      }
    }
    return nextTitle;
  });
  titleSyncTail = task.catch(() => {
  });
  return task;
}
async function closeOtherCanvasInstances(keepInstanceId) {
  const open = await copilot.listPanels(CANVAS.id);
  for (const id of /* @__PURE__ */ new Set([...instances.keys(), ...open.map((panel) => panel.instanceId)])) {
    if (id !== keepInstanceId) await copilot.closePanel(id);
  }
}
var settings;
function settingsStore() {
  settings ??= openFileSettingsStore({
    onError: (error) => logWarning(`noggin settings: ${error.message}`)
  });
  return settings;
}
var identity;
function identityOf2() {
  identity ??= createIdentity({
    choices: settingsStore(),
    onError: (error) => logWarning(`noggin identity: ${error.message}`)
  });
  return identity;
}
var machineState;
function stateDb() {
  machineState ??= openStateDb({ onError: (error) => logWarning(`noggin: ${error.message}`) });
  return machineState;
}
var hearsCards = false;
function notificationsStore() {
  const { cards } = stateDb();
  if (!hearsCards) {
    hearsCards = true;
    notificationActions.remember(cards.list());
    cards.onDidChange(notificationActions.remember);
  }
  return cards;
}
var sending = /* @__PURE__ */ new Set();
var notificationReconciler = createNotificationReconciler({
  getStore: notificationsStore,
  lookUpSession,
  isSending: (id) => sending.has(id),
  readRequest: (conversationId, isMatch) => readRequest(conversationId, isMatch)
});
var findChatLink = (collaboratorId) => collaboratorSync.chatOf(collaboratorId)?.openLink ?? null;
var chatArchiver = createChatArchiver({
  id: process.env.SESSION_ID,
  getStore: () => stateDb().archiveRequests,
  vscode,
  onArchived: async ({ chat, collaboratorId, nogginUri }) => {
    const chatId = extractHostChatId(chat);
    if (chatId) peerLastBusyAt.delete(chatId);
    void resolveHostChat(harnessConversationId);
    if (!collaboratorId) return;
    await notificationsStore().dismiss({ collaboratorId });
    const noggin = nogginUri ? await openNogginByLocation(nogginUri, { watch: true }) : null;
    if (!noggin || noggin.readOnly) return;
    await verbs.archiveCollaborator(noggin, { id: collaboratorId, archived: true });
  },
  // Other chats' business, so it doesn't belong in this one.
  log: (message) => console.error(`noggin: ${message}`)
});
async function archiveChat(target, options) {
  const isSession = !/[?&]chat=/.test(target.chat);
  if (isSession && hostChats.some((c) => c.busy && !c.isMain && !c.isArchived && c.hostSessionId === extractHostSessionId(target.chat))) {
    return { archived: false, reason: "Another chat in that session is still working. Try again when it stops." };
  }
  return chatArchiver.archive(target, options);
}
function requireChatLink(collaboratorId) {
  const own = collaboratorId === activeCollaboratorId() ? currentHostChatOpenLink : null;
  const link = own ?? findChatLink(collaboratorId);
  if (!link) throw new Error("Couldn't find that chat in VS Code.");
  return link;
}
async function archiveCollaboratorChat({ collaboratorId, nogginUri }, options) {
  const chat = requireChatLink(collaboratorId);
  const outcome = await archiveChat({ chat, collaboratorId, nogginUri }, options);
  if (!outcome.archived && !outcome.pending) throw new Error(outcome.reason);
  return outcome;
}
async function renameCollaboratorChat({ collaboratorId, name }, options) {
  const title = await vscode.renameChat(requireChatLink(collaboratorId), name, options);
  await hostRefresh;
  hostChats = hostChats.map((chat) => collaboratorIdForHostChat(chat) === collaboratorId ? { ...chat, title } : chat);
  if (collaboratorId === activeCollaboratorId()) currentHostChatTitle = title;
  broadcastSession();
  await Promise.all([
    syncCollaborators(/* @__PURE__ */ new Map([[collaboratorId, title]])),
    notificationsStore().patchIdentity({ matchCollaboratorIds: [collaboratorId], collaboratorName: title }).catch(() => {
    })
  ]);
}
async function openCollaboratorChat({ collaboratorId }, options) {
  const link = findChatLink(collaboratorId) ?? notificationsStore().list().find((n) => n.collaboratorId === collaboratorId && n.sessionLink)?.sessionLink;
  if (!link) throw new Error("Couldn't find that chat in VS Code.");
  try {
    await vscode.open(link, options);
  } catch (error) {
    throw error?.code === "unavailable" ? new Error("noggin can't open chats here. Open it from VS Code's Sessions list.") : error;
  }
}
var openInEditor = (filePath, options) => vscode.open(pathToFileURL3(filePath).href, options);
function cancelOwnArchiving() {
  const own = activeCollaboratorId();
  return chatArchiver.cancel((request) => request.requestedBy === process.env.SESSION_ID || own && request.collaboratorId === own || hostSessionId && !/[?&]chat=/.test(request.chat) && extractHostSessionId(request.chat) === hostSessionId);
}
var refusedReplies = createRefusedReplies({ getHostSessionId: () => hostSessionId, findChatLink });
var notificationActions = createNotificationActions({
  getStore: notificationsStore,
  copilot,
  vscode,
  getSelf: () => ({ collaboratorId: activeCollaboratorId(), sessionLink: currentHostChatOpenLink }),
  openNoggin: (uri) => openNogginByLocation(uri, { watch: true }),
  getPerson: (location) => identityOf2().current(location),
  archiveChat,
  findChatLink,
  isReplyRefused: refusedReplies.isRefused,
  // vscode#351856
  sending,
  onRunning: ensureRunningPoll
});
var notificationsAdapter = refusedReplies.markCards({
  // vscode#351856
  list: () => notificationsStore().list(),
  dismiss: (input) => notificationsStore().dismiss(input),
  onDidChange: (listener) => notificationsStore().onDidChange(listener),
  act: notificationActions.act
});
function existingWorkspaceNogginUri(root) {
  if (!root) return null;
  const candidate = workspaceNogginLocation(root);
  return fs14.existsSync(fileURLToPath7(candidate)) ? candidate : null;
}
var skillCapabilities = {
  canRunInNestedSession: () => skillRunner.canRunInNestedSession(),
  canStartNewSession: () => skillRunner.canStartNewSession(),
  canRenameChats: () => canRenameChats
};
var visibleRefresh = createVisibleRefresh({
  refresh: () => {
    void resolveHostChat(harnessConversationId);
    notificationsAdapter.recheck();
  },
  intervalMs: 5e3
});
var isOpeningItself = false;
async function returnKeyboard(options) {
  try {
    await vscode.focusMessageBox(options);
  } catch (error) {
    console.error(`noggin: couldn't give the keyboard back to the chat: ${error?.message ?? error}`);
    throw error;
  }
}
async function openInstance(instanceId, workspacePath, panel, startOnThisChat) {
  const server = await startCanvasServer({
    workspacePath,
    startOnThisChat,
    returnKeyboard: isOpeningItself ? returnKeyboard : null,
    session: buildSessionSnapshot(),
    hostState: panel,
    onHostStateChanged: (state) => {
      void syncCanvasTitle(state?.focusedUri ?? null);
    },
    onVisibilityChanged: (visible) => visibleRefresh.setVisible(instanceId, visible),
    assetsDir: ASSETS_DIR,
    agentTodos,
    settings: settingsStore(),
    identity: identityOf2(),
    staleness,
    runSkill: runCanvasSkill,
    startNewSession: startCanvasItemSession,
    archiveChat: archiveCollaboratorChat,
    openChat: openCollaboratorChat,
    renameChat: renameCollaboratorChat,
    openInEditor,
    skillCapabilities,
    notifications: notificationsAdapter,
    vscodeWait,
    reloadExtensions: copilot.reload
  });
  return { server };
}
var panelDeclaration = {
  ...CANVAS,
  open: async ({ instanceId, extensionId, input }) => {
    const startOnThisChat = input?.thisChat === true;
    const root = await workspaceRoot();
    lastWorkspacePath = root;
    const panel = await panelState();
    const prevUri = panel.read().focusedUri;
    let targetUri = null;
    if (typeof input?.noggin === "string" && input.noggin.trim()) {
      targetUri = resolveLocation(input.noggin, root);
      try {
        await openNogginByLocation(targetUri, { watch: true });
      } catch (error) {
        throw copilot.panelError("noggin-open-failed", `Couldn't open the noggin at ${targetUri}: ${error?.message ?? error}`);
      }
      await panel.ensureOpen(targetUri);
    } else {
      targetUri = (await openFirstNoggin(panel, root)).focusedUri;
    }
    const activeUri = panel.read().focusedUri;
    const title = await resolveTitleForUri(activeUri, root);
    let entry = instances.get(instanceId);
    const alreadyOpen = Boolean(entry);
    if (!entry) {
      entry = { ready: openInstance(instanceId, root, panel, startOnThisChat), extensionId, lastTitle: title, startOnThisChat };
      instances.set(instanceId, entry);
      entry.ready.catch(() => {
        if (instances.get(instanceId) === entry) instances.delete(instanceId);
      });
    } else {
      if (extensionId) entry.extensionId = extensionId;
      entry.lastTitle = title;
    }
    const { server } = await entry.ready;
    if (alreadyOpen && targetUri && targetUri !== prevUri) {
      server.openNoggin(targetUri);
    }
    void closeOtherCanvasInstances(instanceId);
    void resolveHostChat(harnessConversationId);
    return { url: server.url, title };
  },
  onClose: async ({ instanceId }) => {
    const entry = instances.get(instanceId);
    instances.delete(instanceId);
    if (instances.size === 0) {
      disposeTitleWatcher();
    }
    entry?.ready.then(({ server }) => server.close(), () => {
    });
  }
};
async function activeNogginUri() {
  try {
    const { focusedUri } = (await panelState()).read();
    if (focusedUri) return focusedUri;
  } catch {
  }
  return existingWorkspaceNogginUri(await workspaceRoot());
}
async function skillsForUri(uri) {
  let nogginSkills = [];
  if (uri) {
    try {
      const n = await openNogginByLocation(uri, { watch: true });
      if (Array.isArray(n?.skills)) nogginSkills = n.skills;
    } catch {
    }
  }
  let userSkills = [];
  try {
    const raw = settingsStore().get("agent.skills");
    if (Array.isArray(raw)) userSkills = raw;
  } catch {
  }
  return resolveSkills({ nogginSkills, userSkills });
}
async function activeSkills() {
  return skillsForUri(await activeNogginUri());
}
async function startCanvasItemSession({ nogginUri, itemKey, itemLabel: itemLabel2 }, options) {
  const targetUri = typeof nogginUri === "string" && nogginUri.trim() ? resolveLocation(nogginUri, await workspaceRoot()) : await activeNogginUri();
  return skillRunner.startItemSession({ nogginUri: targetUri, itemKey, itemLabel: itemLabel2 }, options);
}
async function skillRunIdentity(result, skillName) {
  if (result?.mode === "chat") {
    const host = hostChatId ? { collaboratorId: activeCollaboratorId(), title: currentHostChatTitle } : await resolveHostChat(harnessConversationId);
    return {
      collaboratorId: host.collaboratorId,
      collaboratorName: host.title ?? skillName,
      sessionLink: currentHostChatOpenLink,
      isNestedSession: Boolean(isAgentHost && hostChatId && !isMainHostChat),
      startedForSkill: false
    };
  }
  const chatId = extractHostChatId(result?.openLink ?? result?.sessionId);
  return {
    ...chatId ? { collaboratorId: `agent:copilot/${chatId}` } : {},
    collaboratorName: result?.sessionTitle || skillName,
    sessionLink: result?.openLink,
    isNestedSession: result?.mode === "nested",
    startedForSkill: result?.mode === "nested"
  };
}
async function runCanvasSkill({ nogginUri, skillName, itemKey, itemLabel: itemLabel2, itemTitle, mode, extraInstructions = "" }, options) {
  const given = typeof nogginUri === "string" ? nogginUri.trim() : "";
  const targetUri = given ? resolveLocation(given, /^[a-z][a-z0-9+.-]*:\/\//i.test(given) ? null : await workspaceRoot()) : await activeNogginUri();
  const requestId = `${REQUEST_MARKER_PREFIX}${randomUUID4()}`;
  const launch = async ({ setRequest } = {}) => {
    const skills = await skillsForUri(targetUri);
    const skill = findSkill(skillName, skills);
    if (!skill) {
      const available = skills.map((s) => s.name).join(", ") || "(none)";
      throw new Error(`Unknown noggin skill '${skillName}'; available skills: ${available}`);
    }
    return skillRunner.runSkill({
      skill,
      nogginUri: targetUri,
      itemKey,
      itemLabel: itemLabel2,
      extraInstructions,
      mode,
      requestId,
      onSend: setRequest
    }, options);
  };
  const startsChat = mode ? mode === "nested" : skillRunner.canRunInNestedSession();
  const result = targetUri ? await launchWithRunningCard({
    getStore: notificationsStore,
    nogginUri: targetUri,
    itemKey,
    skillName,
    chat: startsChat ? { collaboratorName: buildNewSessionTitle({ skillName, itemTitle }), startedForSkill: true } : { collaboratorName: currentHostChatTitle ?? void 0 },
    request: requestId,
    launch,
    identify: async (launched) => {
      const chat = await skillRunIdentity(launched, skillName);
      if (chat.startedForSkill && chat.collaboratorId) void saveStartedChat(targetUri, chat);
      return chat;
    },
    sending,
    onShown: ensureRunningPoll,
    logWarning
  }) : await launch();
  if (result?.fallback) broadcastCapabilities();
  return result;
}
var skillCommand = {
  name: SKILL_COMMAND_NAME,
  description: SKILL_COMMAND_DESCRIPTION,
  handler: createSkillCommandHandler({
    getSkills: activeSkills,
    getActiveNogginUri: activeNogginUri,
    isCurrentSessionNested: () => Boolean(isAgentHost && hostChatId && !isMainHostChat),
    selectSkill: async (skills) => {
      const options = skills.map((sk) => `${sk.name} \u2014 ${sk.description}`);
      const picked = await copilot.pickOne("Choose a noggin skill to run:", options);
      if (!picked) return picked;
      const idx = options.indexOf(picked);
      return idx >= 0 ? skills[idx].name : picked.split(" \u2014 ")[0].trim();
    },
    sendPrompt: ({ displayPrompt, prompt }) => {
      setTimeout(() => {
        void copilot.send({ prompt, displayPrompt }).catch((error) => {
          logWarning(`noggin: couldn't run skill: ${error?.message ?? error}`);
        });
      }, 0);
    },
    log: copilot.log
  })
};
var DEFAULT_CANVAS_INSTANCE_ID = "noggin-workspace";
function panelInput(startOnThisChat) {
  return startOnThisChat ? { thisChat: true } : {};
}
function broadcastHostState(stack) {
  for (const entry of instances.values()) {
    entry.ready.then(({ server }) => server.setHostState?.(stack), () => {
    });
  }
}
async function isCanvasOpen() {
  return instances.size > 0 || (await copilot.listPanels(CANVAS.id)).length > 0;
}
var PANEL_LOAD_MS = 3e3;
async function isPanelLoaded() {
  const [entry] = instances.values();
  if (!entry) return false;
  return entry.ready.then(({ server }) => server.hasPage(PANEL_LOAD_MS), () => false);
}
var autoOpen = createAutoOpen({
  isEnabled: () => settingsStore().get("noggin.openInNewChats") === true,
  hasOpened: async () => (await panelState()).hasOpened(),
  isOpen: isCanvasOpen,
  open: async (nogginUri) => {
    await (await panelState()).ensureOpen(nogginUri);
    isOpeningItself = true;
    try {
      await copilot.openPanel({ canvasId: CANVAS.id, instanceId: DEFAULT_CANVAS_INSTANCE_ID, input: panelInput(true) });
    } finally {
      isOpeningItself = false;
    }
  },
  // Not in the chat: some apps have no panels, and nobody asked for this one.
  onError: (error) => console.error(`noggin: couldn't open the panel by itself: ${error?.message ?? error}`)
});
async function ensureCanvasOpen({ reveal = false, uri = null } = {}) {
  try {
    if (instances.size > 0) {
      const [instanceId, entry] = instances.entries().next().value;
      const { server } = await entry.ready;
      const visible = server.isClientVisible?.() === true;
      if (reveal && !visible) {
        await copilot.closePanel(instanceId);
        await copilot.openPanel({ canvasId: CANVAS.id, instanceId, extensionId: entry.extensionId, input: panelInput(entry.startOnThisChat) });
      } else {
        await syncCanvasTitle(uri);
      }
      return { opened: true };
    }
    const [existing] = await copilot.listPanels(CANVAS.id);
    if (existing && reveal) await copilot.closePanel(existing.instanceId);
    await copilot.openPanel({
      canvasId: CANVAS.id,
      instanceId: existing?.instanceId ?? DEFAULT_CANVAS_INSTANCE_ID,
      extensionId: existing?.extensionId,
      input: panelInput(existing?.input?.thisChat === true)
    });
    return { opened: true };
  } catch (error) {
    const message = error?.message ?? String(error);
    logWarning(`noggin: couldn't auto-open canvas: ${message}`);
    return { opened: false, error: message };
  }
}
var canvasTools = createCanvasTools({
  getHostState: panelState,
  getWorkspaceRoot: workspaceRoot,
  resolveLocation,
  openNoggin: openNogginByLocation,
  getSettings: settingsStore,
  isCanvasOpen,
  ensureCanvasOpen,
  broadcastHostState,
  onNogginChanged: (uri) => syncCanvasTitle(uri),
  inArrivalOrder,
  onInvocation: (invocation) => {
    if (invocation?.sessionId) harnessConversationId = invocation.sessionId;
  }
});
var askUserTool = createAskUserTool({
  isEnabled: () => settingsStore().get("agent.replaceAskUser") === true,
  isAutopilot: copilot.isAutopilot,
  // Asking opens the panel, so a chat that has never had it open gets its first noggin now.
  getOpenNoggin: async () => (await openFirstNoggin(await panelState(), await workspaceRoot())).focusedUri,
  getWorkingItem: () => {
    const collaboratorId = activeCollaboratorId();
    if (!collaboratorId) return null;
    const cards = notificationsStore().list({ collaboratorId }).filter((n) => n.kind === "running" && n.run?.phase !== "starting");
    return cards.sort((a, b) => a.seq - b.seq).at(-1) ?? null;
  },
  isNestedChat: () => Boolean(isAgentHost && hostChatId && !isMainHostChat),
  isCanvasOpen: isPanelLoaded,
  openCanvas: async (uri) => (await ensureCanvasOpen({ reveal: true, uri })).opened,
  notify: tools.find((t) => t.name === "noggin_notify").handler,
  openForm: copilot.openForm
});
var join = (extraTools) => copilot.join({
  panel: panelDeclaration,
  tools: [...tools, ...canvasTools, ...extraTools],
  hooks: nogginHooks.hooks,
  commands: [skillCommand]
});
void releaseQuestions(notificationsStore(), WAIT_AS).catch((error) => logWarning(`noggin: couldn't release earlier questions: ${error?.message ?? error}`));
await (settingsStore().get("agent.replaceAskUser") === true ? joinWithAskUser(join, askUserTool, (message) => console.error(message)) : join([]));
harnessConversationId = await copilot.conversationId();
void resolveHostChat(harnessConversationId);
void skillRunner.probeNewSessionCapability().then(() => broadcastCapabilities());
copilot.on("session.tools_updated", () => {
  void checkCanRenameChats();
});
copilot.on("session.todos_changed", () => {
  void agentTodos.refresh();
  nogginHooks.noteTodosChanged();
});
copilot.on((event) => {
  void requestTracker.handle(event);
});
copilot.on("pending_messages.modified", questionWaiter.messagesChanged);
copilot.on("user.message", () => {
  void cancelOwnArchiving().catch((error) => console.error(`noggin: couldn't take back an archive request: ${error?.message ?? error}`));
});
chatArchiver.start();
void requestTracker.resume(readRequest(harnessConversationId));
copilot.on("session.compaction_complete", () => nogginHooks.noteCompaction());
copilot.on("session.title_changed", (ev) => {
  loggedTitle = cleanTitle(ev?.data?.title) ?? loggedTitle;
  const op = isAgentHost || hostSessionId ? resolveHostChat(harnessConversationId) : updateChatTitle(ev?.data?.title);
  void op.catch((error) => {
    logWarning(`noggin: couldn't handle session.title_changed: ${error?.message ?? error}`);
  });
});
copilot.on("session.context_changed", (ev) => {
  const nextRoot = typeof ev?.data?.cwd === "string" && ev.data.cwd.trim() ? ev.data.cwd.trim() : null;
  const nextBranch = typeof ev?.data?.branch === "string" && ev.data.branch.trim() ? ev.data.branch.trim() : null;
  ownFolder.chatIsIn(nextRoot, nextBranch);
  if (nextRoot === lastWorkspacePath) {
    if (nextBranch) {
      broadcastSession();
      ownDetails.mayHaveChanged();
    }
    return;
  }
  lastWorkspacePath = nextRoot;
  broadcastSession();
  void (async () => {
    const ensureUri = existingWorkspaceNogginUri(nextRoot);
    if (ensureUri) {
      await (await panelState()).ensureOpen(ensureUri);
      void syncCanvasTitle(ensureUri);
    }
    for (const entry of instances.values()) {
      entry.ready.then(({ server }) => server.setWorkspace(nextRoot, { ensureUri }), () => {
      });
    }
    void resolveHostChat(harnessConversationId);
  })().catch((error) => {
    logWarning(`noggin: couldn't update canvas workspace: ${error?.message ?? error}`);
  });
});
try {
  await copilot.switchOffMcpServer(MCP_SERVER_NAME);
} catch (error) {
  logWarning(`noggin: couldn't switch off the ${MCP_SERVER_NAME} MCP server: ${error?.message ?? error}`);
}
var [openPanel, ...extraPanels] = await copilot.listPanels(CANVAS.id);
for (const { instanceId } of extraPanels) void copilot.closePanel(instanceId);
if (openPanel && !instances.has(openPanel.instanceId)) {
  void copilot.openPanel(openPanel).catch((error) => {
    logWarning(`noggin: couldn't reopen canvas ${openPanel.instanceId}: ${error?.message ?? error}`);
  });
}
