export type GlowVariant = 'border' | 'progress' | 'sweep' | 'breath';
export type GlowTone = 'normal' | 'error';

export interface GlowLineProps {
  variant?: GlowVariant;
  tone?: GlowTone;
  /** progress 变体的完成度 0–1 */
  progress?: number;
  label?: string;
}

/** 亮线：边框 / 进度 / 扫掠 / 呼吸（PRD 2.1 的唯一动效主角） */
export function GlowLine({ variant = 'sweep', tone = 'normal', progress = 0, label }: GlowLineProps) {
  const classes = ['glow-line', `glow-line--${variant}`];
  if (tone === 'error') classes.push('glow-line--error');

  return (
    <div className={classes.join(' ')} role="presentation" aria-label={label} data-variant={variant}>
      <div
        className="glow-line__core"
        style={variant === 'progress' ? { width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%` } : undefined}
      />
    </div>
  );
}
