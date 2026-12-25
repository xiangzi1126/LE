import type { ReactNode } from 'react'

export default function Card({ title, extra, children }: { title?: ReactNode; extra?: ReactNode; children: ReactNode }) {
  return (
    <div className="mb-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-800">
      {(title || extra) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-lg font-medium">{title}</div>
          {extra}
        </div>
      )}
      {children}
    </div>
  )
}
