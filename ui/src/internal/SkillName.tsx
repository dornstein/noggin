import { cn } from '../cn';

/**
 * A skill's name, shown the same way everywhere: in small caps. Use it wherever a
 * name is displayed on its own, so the look can change in one place. It never
 * gets a bubble or a color, which belong to collaborators.
 */
export function SkillName({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn('noggin-skill-name', className)}>
      <span className="noggin-skill-name-text">{name}</span>
    </span>
  );
}
