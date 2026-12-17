import type { ReactNode } from "react"

interface PanelProps {
  id: string
  eyebrow?: string
  title: string
  description?: string
  stats?: ReactNode
  actions?: ReactNode
  children: ReactNode
}

export function Panel({ id, eyebrow, title, description, stats, actions, children }: PanelProps) {
  return (
    <section className="feature-panel" id={id}>
      <div className="feature-heading">
        <div>
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <h2>{title}</h2>
          {description ? <p>{description}</p> : null}
          {stats ? (
            <div className="inline-stats" aria-label={`${title}摘要`}>
              {stats}
            </div>
          ) : null}
        </div>
        {actions ? <div className="feature-heading-tools">{actions}</div> : null}
      </div>
      {children}
    </section>
  )
}
