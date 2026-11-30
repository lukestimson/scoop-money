import type { ReactNode } from 'react'

export function Panel({
  title,
  meta,
  action,
  className = '',
  children
}: {
  title: string
  meta?: ReactNode
  action?: ReactNode
  className?: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <section className={`flex min-w-0 flex-col rounded-2xl border border-zinc-200/80 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/40 ${className}`}>
      <header className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{title}</h2>
          {meta ? <span className="text-xs text-zinc-500 dark:text-zinc-400">{meta}</span> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}

export function PanelLink({ onClick, children }: { onClick: () => void; children: ReactNode }): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full px-2 py-1 text-xs font-medium text-zinc-500 transition-colors duration-150 ease-out hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-sky-500 active:scale-[0.97] dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
    >
      {children}
    </button>
  )
}

export function EmptyNote({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="flex flex-1 items-center justify-center rounded-xl bg-zinc-50 px-4 py-8 text-center text-xs text-zinc-500 dark:bg-zinc-900/60 dark:text-zinc-400">
      {children}
    </div>
  )
}
