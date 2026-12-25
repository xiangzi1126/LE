import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { todayStr } from '@/store/review'

/** 页面顶栏：返回主页 + 标题 + 今天日期 + 右侧操作区 */
export default function PageHeader({ title, back, right }: { title: string; back?: boolean; right?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        {back && (
          <Link to="/" className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-500 hover:border-indigo-400 dark:border-gray-600">
            ← 主页
          </Link>
        )}
        <h1 className="text-2xl font-bold text-indigo-500">{title}</h1>
        <span className="rounded bg-indigo-50 px-2 py-0.5 text-sm text-indigo-400 dark:bg-indigo-900/40">{todayStr()}</span>
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  )
}
