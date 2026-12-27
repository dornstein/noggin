import { cn } from '../cn';

/**
 * A skill's name, marked the same way everywhere: ✦ and plain text. It never
 * gets a bubble or a color, which belong to collaborators.
 */
export function SkillName({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn('noggin-skill-name', className)}>
      <span className="noggin-skill-mark" aria-hidden="true">✦</span>
      <span className="noggin-skill-name-text">{name}</span>
    </span>
  );
}
