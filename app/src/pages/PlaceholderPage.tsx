export interface PlaceholderPageProps {
  title: string;
  stage: string;
}

/** 尚未实现的分区占位，后续阶段逐个替换 */
export function PlaceholderPage({ title, stage }: PlaceholderPageProps) {
  return (
    <div className="app-main__column placeholder-page">
      <h1 className="placeholder-page__title">{title}</h1>
      <p>该页面按开发计划在 {stage} 实现。</p>
    </div>
  );
}
