import { useMemo } from 'react'
import { addDaysStr, todayStr, type DailyRecord, type QuizSummary, type ReviewItem } from '@/store/review'
import Card from './Card'

/** 每周复盘卡：本周（周一起）学习量柱状图、测验题型正确率、毕业错词、复习完成情况 */
export default function WeeklyReview({ quizHistory, dailyRecords, reviewItems }: { quizHistory: QuizSummary[]; dailyRecords: DailyRecord[]; reviewItems: ReviewItem[] }) {
  const today = todayStr()
  const weekDates = useMemo(() => {
    const dow = (new Date().getDay() + 6) % 7 // 周一=0
    const monday = addDaysStr(today, -dow)
    return Array.from({ length: 7 }, (_, i) => addDaysStr(monday, i))
  }, [today])
  const weekSet = useMemo(() => new Set(weekDates), [weekDates])

  const weekQuizzes = quizHistory.filter((q) => weekSet.has(q.date))
  const weekRecords = dailyRecords.filter((r) => weekSet.has(r.date))
  const graduatedCount = weekQuizzes.reduce((n, q) => n + q.graduated.length, 0)
  const reviewLogs = reviewItems.flatMap((i) => i.history ?? []).filter((h) => weekSet.has(h.date))
  const reviewOk = reviewLogs.filter((h) => h.ok).length

  const TYPE_NAMES: Record<string, string> = { A: '看词选义', B: '听音选义', C: '看义选词', D: '听音拼词' }
  const typeAgg = (['A', 'B', 'C', 'D'] as const).map((t) => {
    const attempts = weekQuizzes.reduce((n, q) => n + (q.stats?.[t]?.attempts ?? 0), 0)
    const firstCorrect = weekQuizzes.reduce((n, q) => n + (q.stats?.[t]?.firstCorrect ?? 0), 0)
    return { t, attempts, firstCorrect }
  })

  const perDay = weekDates.map((d) => ({ date: d, words: weekRecords.filter((r) => r.date === d).reduce((n, r) => n + (r.count || 0), 0) }))
  const maxWords = Math.max(1, ...perDay.map((p) => p.words))
  const totalWords = perDay.reduce((n, p) => n + p.words, 0)

  return (
    <Card title={`📊 本周复盘 · ${weekDates[0].slice(5)} ~ ${weekDates[6].slice(5)}`}>
      <div className="mb-4 grid grid-cols-4 gap-3 text-center text-sm">
        <div>
          <div className="text-lg font-bold text-indigo-500">{totalWords}</div>
          <div className="text-xs text-gray-400">本周学习量（词/次）</div>
        </div>
        <div>
          <div className="text-lg font-bold text-indigo-500">{weekQuizzes.length}</div>
          <div className="text-xs text-gray-400">测验次数</div>
        </div>
        <div>
          <div className="text-lg font-bold text-green-500">{graduatedCount}</div>
          <div className="text-xs text-gray-400">毕业错词</div>
        </div>
        <div>
          <div className="text-lg font-bold text-indigo-500">{reviewLogs.length ? `${Math.round((reviewOk / reviewLogs.length) * 100)}%` : '—'}</div>
          <div className="text-xs text-gray-400">复习通过率（{reviewLogs.length} 次）</div>
        </div>
      </div>

      {/* 每日学习量柱状图 */}
      <div className="mb-4 flex h-24 items-end gap-2">
        {perDay.map((p, i) => (
          <div key={p.date} className="flex flex-1 flex-col items-center gap-1">
            <div className="text-[10px] text-gray-400">{p.words || ''}</div>
            <div
              className={`w-full max-w-[36px] rounded-t ${p.date === today ? 'bg-orange-400' : 'bg-indigo-300 dark:bg-indigo-600'}`}
              style={{ height: `${Math.max(p.words > 0 ? 6 : 2, (p.words / maxWords) * 64)}px` }}
              title={`${p.date}：${p.words}`}
            />
            <div className={`text-[10px] ${p.date === today ? 'font-bold text-orange-500' : 'text-gray-400'}`}>{['一', '二', '三', '四', '五', '六', '日'][i]}</div>
          </div>
        ))}
      </div>

      {/* 各题型首次正确率 */}
      <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {typeAgg.map(({ t, attempts, firstCorrect }) => {
          const rate = attempts ? Math.round((firstCorrect / attempts) * 100) : null
          return (
            <div key={t} className="rounded-lg bg-gray-50 px-3 py-2 dark:bg-gray-700/50">
              <div className="text-xs text-gray-400">{TYPE_NAMES[t]}</div>
              <div className={`font-bold ${rate === null ? 'text-gray-300' : rate >= 80 ? 'text-green-500' : 'text-orange-500'}`}>{rate === null ? '本周未测' : `${rate}%`}</div>
              <div className="text-[10px] text-gray-400">{attempts ? `${firstCorrect}/${attempts} 首答正确` : ''}</div>
            </div>
          )
        })}
      </div>
      <div className="mt-3 text-xs text-gray-400">低于 80% 的题型是本周薄弱象限，建议下周对应章节重测；毕业错词 = 错题本测验中四题型全对移出的词</div>
    </Card>
  )
}
