// AUTO-SYNCED FROM engine/skills.d.mts — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

/** Where a noggin skill can be invoked: whole noggin, a specific item/branch, or both. */
export type SkillScope = 'noggin' | 'item' | 'both';

/** Origin layer of a resolved skill, in precedence order: noggin > user > builtin. */
export type SkillLayer = 'builtin' | 'user' | 'noggin';

/**
 * Which items a skill is offered on. A condition left out doesn't matter;
 * every condition given must match. It decides where a skill shows, not
 * whether it may run.
 */
export interface SkillAppliesTo {
  /** The item has one of these statuses. */
  readonly status?: readonly ('draft' | 'pending' | 'in_progress' | 'done')[];
  /** Whether the item has a prerequisite that isn't done, whatever its status. */
  readonly waiting?: boolean;
  /** Whether the item is paused. */
  readonly paused?: boolean;
  /** Whether the item is archived. */
  readonly archived?: boolean;
}

/** Structured noggin skill record (1:1 isomorphic to SKILL.md frontmatter + body). */
export interface NogginSkill {
  readonly name: string;
  readonly description: string;
  readonly scope: SkillScope;
  /** Limits which items the skill is offered on. Omitted: every item. Needs scope `item` or `both`. */
  readonly appliesTo?: SkillAppliesTo;
  readonly body: string;
}

/** A skill annotated with the layer it was resolved from. */
export interface ResolvedNogginSkill extends NogginSkill {
  readonly layer: SkillLayer;
}

export interface SkillSources {
  readonly nogginSkills?: readonly NogginSkill[];
  readonly userSkills?: readonly NogginSkill[];
}

export declare const SKILL_SCOPES: readonly SkillScope[];

export declare const SKILL_NAME_PATTERN: RegExp;

export declare const MAX_SKILL_NAME_LENGTH: number;

export declare const BUILTIN_SKILLS: readonly ResolvedNogginSkill[];

export declare function isValidSkillName(name: unknown): boolean;

export declare function isBuiltinSkillName(name: unknown): boolean;

export declare function normalizeSkill(raw: unknown, opts?: { defaultScope?: SkillScope }): NogginSkill;

export declare function normalizeSkillAppliesTo(raw: unknown): SkillAppliesTo | undefined;

export declare function skillAppliesTo(
  skill: Pick<NogginSkill, 'appliesTo'>,
  item: { readonly status: string; readonly waiting?: boolean; readonly paused?: boolean; readonly archived?: boolean },
): boolean;

export declare function formatSkillAppliesTo(appliesTo: SkillAppliesTo | undefined): string;

export declare function formatSkillReach(skill: Pick<NogginSkill, 'scope' | 'appliesTo'>): string;

export declare function skillsEqual(a: readonly NogginSkill[] | undefined, b: readonly NogginSkill[] | undefined): boolean;

export declare function cloneSkills(list: readonly NogginSkill[] | undefined): NogginSkill[];

export declare function resolveSkills(sources?: SkillSources): ResolvedNogginSkill[];

export declare function findSkill(
  name: string,
  skillsOrSources?: readonly ResolvedNogginSkill[] | SkillSources,
): ResolvedNogginSkill | undefined;

export declare function formatSkillScope(scope: SkillScope): string;

export declare function formatSkillCatalog(skills: readonly ResolvedNogginSkill[]): string;

export declare function formatSkillMarkdown(skill: ResolvedNogginSkill): string;

export declare function skillCatalogSignature(skills: readonly ResolvedNogginSkill[]): string;
