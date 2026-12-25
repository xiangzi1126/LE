import { useMemo, useState, type ReactNode } from 'react'
import { addDaysStr } from '@/store/review'

export type CalendarMode = 'week' | 'month'

export interface CalendarBadge {
  text: string
  cls: string
}

/** 统一角标配色：复习页与新学页共用 */
export const BADGE_CLS = {
  pending: 'bg-purple-100 text-purple-600 dark:bg-purple-900/50 dark:text-purple-300',
  done: 'bg-green-100 text-green-600 dark:bg-green-900/50 dark:text-green-300',
  record: 'bg-sky-100 text-sky-600 dark:bg-sky-900/50 dark:text-sky-300',
  words: 'bg-indigo-100 text-indigo-500 dark:bg-indigo-900/50 dark:text-indigo-300',
} as const

const WEEK_ONE = ['一', '二', '三', '四', '五', '六', '日']

/** 所在周的周一 */
function startOfWeek(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const dow = (new Date(y, m - 1, d).getDay() + 6) % 7
  return addDaysStr(date, -dow)
}

function shortDate(date: string): string {
  return `${Number(date.slice(5, 7))} 月 ${Number(date.slice(8))} 日`
}

interface Props {
  mode: CalendarMode
  onModeChange: (mode: CalendarMode) => void
  selected: string
  onSelect: (date: string) => void
  today: string
  /** 每个日期的角标（按周视图显示在格子里，按月视图显示为小字） */
  getBadges?: (date: string) => CalendarBadge[]
  /** 仅按周视图：格子里的摘要行（最多 4 行） */
  getSummary?: (date: string) => string[]
  legend?: ReactNode
}

/** 学习日历：支持按周 / 按月切换，点击日期查看当天的任务与记录 */
export default function StudyCalendar({ mode, onModeChange, selected, onSelect, today, getBadges, getSummary, legend }: Props) {
  const [anchor, setAnchor] = useState(() => {
    const d = new Date()
    return { y: d.getFullYear(), m: d.getMonth() }
  })

  const weekDates = useMemo(() => {
    const monday = startOfWeek(selected)
    return Array.from({ length: 7 }, (_, i) => addDaysStr(monday, i))
  }, [selected])

  const monthCells = useMemo(() => {
    const firstOffset = (new Date(anchor.y, anchor.m, 1).getDay() + 6) % 7 // 周一为第一列
    const daysInMonth = new Date(anchor.y, anchor.m + 1, 0).getDate()
    const cells: (string | null)[] = Array(firstOffset).fill(null)
    for (let d = 1; d <= daysInMonth; d++) cells.push(`${anchor.y}-${String(anchor.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
    while (cells.length % 7 !== 0) cells.push(null)
    return cells
  }, [anchor])

  const shift = (delta: number) => {
    if (mode === 'week') {
      onSelect(addDaysStr(selected, delta * 7))
      return
    }
    setAnchor(({ y, m }) => {
      const nm = m + delta
      return { y: y + Math.floor(nm / 12), m: ((nm % 12) + 12) % 12 }
    })
  }

  const backToToday = () => {
    onSelect(today)
    const d = new Date()
    setAnchor({ y: d.getFullYear(), m: d.getMonth() })
  }

  const cellCls = (date: string) =>
    date === selected
      ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/40'
      : date === today
        ? 'border-orange-400'
        : 'border-gray-100 hover:border-indigo-300 dark:border-gray-700'

  const navBtn = 'rounded-lg border border-gray-300 px-3 py-1 text-sm text-gray-500 hover:border-indigo-400 dark:border-gray-600'
  const label = mode === 'week' ? `${shortDate(weekDates[0])} ~ ${shortDate(weekDates[6])}` : `${anchor.y} 年 ${anchor.m + 1} 月`

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button className={navBtn} onClick={() => shift(-1)}>
            {mode === 'week' ? '‹ 上周' : '‹ 上月'}
          </button>
          <button className="rounded-lg px-3 py-1 text-sm text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-900/30" onClick={backToToday}>
            回到今天
          </button>
          <button className={navBtn} onClick={() => shift(1)}>
            {mode === 'week' ? '下周 ›' : '下月 ›'}
          </button>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-gray-500 dark:text-gray-400">{label}</span>
          <div className="flex overflow-hidden rounded-lg border border-gray-300 dark:border-gray-600">
            {(['week', 'month'] as CalendarMode[]).map((m) => (
              <button
                key={m}
                className={`px-3 py-1 text-sm transition ${mode === m ? 'bg-indigo-500 text-white' : 'bg-white text-gray-500 hover:bg-indigo-50 dark:bg-gray-700 dark:text-gray-300'}`}
                onClick={() => onModeChange(m)}
              >
                {m === 'week' ? '按周' : '按月'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {mode === 'week' && (
        <div className="grid grid-cols-7 gap-1.5">
          {weekDates.map((date, i) => {
            const badges = getBadges?.(date) ?? []
            const summary = getSummary?.(date) ?? []
            return (
              <button key={date} onClick={() => onSelect(date)} className={`flex min-h-[150px] flex-col rounded-lg border p-1.5 text-left align-top transition ${cellCls(date)}`}>
                <div className="flex items-baseline justify-between">
                  <span className={`text-base ${date === today ? 'font-bold text-orange-500' : 'text-gray-700 dark:text-gray-200'}`}>{Number(date.slice(8))}</span>
                  <span className="text-[11px] text-gray-400">周{WEEK_ONE[i]}</span>
                </div>
                {badges.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {badges.map((b) => (
                      <span key={b.text} className={`rounded px-1 text-[11px] leading-4 ${b.cls}`}>
                        {b.text}
                      </span>
                    ))}
                  </div>
                )}
                {summary.length > 0 && (
                  <div className="mt-1 w-full space-y-0.5">
                    {summary.slice(0, 4).map((s, k) => (
                      <div key={k} className="w-full truncate text-[11px] leading-4 text-gray-500 dark:text-gray-400" title={s}>
                        {s}
                      </div>
                    ))}
                  </div>
                )}
              </button>
            )
          })}
        </div>
      )}

      {mode === 'month' && (
        <div className="grid grid-cols-7 gap-1">
          {WEEK_ONE.map((w) => (
            <div key={w} className="py-1 text-center text-xs text-gray-400">
              {w}
            </div>
          ))}
          {monthCells.map((date, idx) => {
            if (!date) return <div key={`empty-${idx}`} />
            const badges = getBadges?.(date) ?? []
            return (
              <button key={date} onClick={() => onSelect(date)} className={`min-h-[52px] rounded-lg border p-1 text-center transition ${cellCls(date)}`}>
                <div className={`text-sm ${date === today ? 'font-bold text-orange-500' : 'text-gray-700 dark:text-gray-200'}`}>{Number(date.slice(8))}</div>
                <div className="flex flex-wrap justify-center gap-x-1">
                  {badges.map((b) => (
                    <span key={b.text} className={`rounded px-1 text-[10px] leading-4 ${b.cls}`}>
                      {b.text}
                    </span>
                  ))}
                </div>
              </button>
            )
          })}
        </div>
      )}

      {legend && <div className="mt-2 text-xs text-gray-400">{legend}</div>}
    </div>
  )
}
