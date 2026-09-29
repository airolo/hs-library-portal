import { useId } from 'react'
import type { PropsWithChildren } from 'react'
import clsx from 'clsx'

interface CardProps extends PropsWithChildren {
  title?: string
  className?: string
  actions?: React.ReactNode
  /** Heading level for the card title, so the document outline stays in order. */
  headingLevel?: 2 | 3 | 4
}

export const Card = ({
  title,
  className,
  actions,
  children,
  headingLevel = 3,
}: CardProps) => {
  const titleId = useId()
  const Heading = `h${headingLevel}` as const

  return (
    <section
      className={clsx('card', className)}
      {...(title ? { 'aria-labelledby': titleId } : {})}
    >
      {(title || actions) && (
        <header className="card-header">
          <div>
            {title && <Heading id={titleId}>{title}</Heading>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  )
}
