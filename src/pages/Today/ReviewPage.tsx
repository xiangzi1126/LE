import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSetAtom } from 'jotai'
import { currentChapterAtom, currentDictIdAtom } from '@/store'
import { advanceReview, effectiveNodes, todayStr, type ReviewItem } from '@/store/review'
import ReviewQuizModal from './ReviewQuizModal'
import Card from './components/Card'
import PageHeader from './components/PageHeader'
import ReviewRow from './components/ReviewRow'
import StudyCalendar, { BADGE_CLS, type CalendarBadge, type CalendarMode } from './components/StudyCalendar'
import { isPendingOn, reviewResultOn, useStudySync } from './shared'

const byDate = (a: ReviewItem, b: ReviewItem) => (a.nextDate < b.nextDate ? -1 : a.nextDate > b.nextDate ? 1 : 0)

export default function ReviewPage() {
  const today = todayStr()
  const navigate = useNavigate()
  const setCurrentDictId = useSetAtom(currentDictIdAtom)
  const setCurrentChapter = useSetAtom(currentChapterAtom)
  const { reviewItems, setReviewItems } = useStudySync()

  const [tab, setTab] = useState<'pending' | 'done'>('pending')
  const [selected, setSelected] = useState(today)
  const [mode, setMode] = useState<CalendarMode>('month')
  const [showAll, setShowAll] = useState(false)
  /* 单条小测目标 */
  const [quizTarget, setQuizTarget] = useState<ReviewItem | null>(null)
  /* 依次复习：剩余待小测的复习项 id；null 表示不在依次复习中 */
  const [queueIds, setQueueIds] = useState<string[] | null>(null)

  /* 今日：到期未复习 / 已复习（含当天复习过但未通过的） */
  const pendingToday = useMemo(() => reviewItems.filter((i) => i.nextDate <= today).sort(byDate), [reviewItems, today])
  const doneToday = useMemo(
    () =>
      reviewItems
        .filter((i) => reviewResultOn(i, today) !== null)
        .map((item) => ({ item, ok: reviewResultOn(item, today)?.ok ?? false }))
        .sort((a, b) => (a.ok === b.ok ? 0 : a.ok ? -1 : 1)),
    [reviewItems, today],
  )
  const quizableCount = pendingToday.filter((i) => i.dictId).length

  /* 日历：每天待复习数（按有效节点，逾期已顺延）/ 当天实际复习次数 */
  const marks = useMemo(() => {
    const pending: Record<string, number> = {}
    const done: Record<string, number> = {}
    reviewItems.forEach((item) => {
      effectiveNodes(item, today).forEach((d, i) => {
        if (i >= item.stage) pending[d] = (pending[d] ?? 0) + 1
      })
      ;(item.history ?? []).forEach((h) => {
        done[h.date] = (done[h.date] ?? 0) + 1
      })
    })
    return { pending, done }
  }, [reviewItems, today])

  const getBadges = (date: string): CalendarBadge[] => {
    const list: CalendarBadge[] = []
    if (marks.pending[date]) list.push({ text: `待复习 ${marks.pending[date]}`, cls: BADGE_CLS.pending })
    if (marks.done[date]) list.push({ text: `已复习 ${marks.done[date]}`, cls: BADGE_CLS.done })
    return list
  }
  const getSummary = (date: string): string[] => {
    const pend = reviewItems.filter((i) => isPendingOn(i, date, today)).map((i) => `· ${i.content}`)
    const done = reviewItems
      .filter((i) => reviewResultOn(i, date) !== null)
      .map((i) => `${reviewResultOn(i, date)?.ok ? '✓' : '↺'} ${i.content}`)
    return [...pend, ...done].slice(0, 4)
  }

  /* 选中日期：当天安排的待复习任务 / 当天实际复习过的 */
  const selectedPending = useMemo(() => reviewItems.filter((i) => isPendingOn(i, selected, today)).sort(byDate), [reviewItems, selected, today])
  const selectedDone = useMemo(() => reviewItems.filter((i) => reviewResultOn(i, selected) !== null), [reviewItems, selected])

  const markReview = (id: string, remembered: boolean) =>
    setReviewItems((items) =>
      items.flatMap((i) => {
        if (i.id !== id) return [i]
        const next = advanceReview(i, remembered)
        return next ? [next] : []
      }),
    )

  const deleteReview = (id: string) => setReviewItems((items) => items.filter((i) => i.id !== id))

  /* 从复习项一键进入对应辞书章节的测验 */
  const quizReviewItem = (item: ReviewItem, chapter: number) => {
    if (!item.dictId) return
    setCurrentDictId(item.dictId)
    setCurrentChapter(chapter)
    navigate('/quiz')
  }

  /* 依次复习：处理完一条后自动打开下一条 */
  const startSequential = () => {
    const ids = pendingToday.filter((i) => i.dictId).map((i) => i.id)
    if (ids.length === 0) {
      window.alert('今天没有可小测的复习项')
      return
    }
    setQueueIds(ids)
    setQuizTarget(pendingToday.find((i) => i.id === ids[0]) ?? null)
  }
  const stopSequential = () => {
    setQueueIds(null)
    setQuizTarget(null)
  }
  const advanceQueue = () => {
    setQuizTarget(null)
    if (!queueIds) return
    const rest = queueIds.slice(1)
    const nextId = rest.find((id) => reviewItems.some((i) => i.id === id))
    if (!nextId) {
      setQueueIds(null)
      return
    }
    setQueueIds(rest.slice(rest.indexOf(nextId)))
    setQuizTarget(reviewItems.find((i) => i.id === nextId) ?? null)
  }

  const handleQuizResult = (passed: boolean) => {
    if (quizTarget) markReview(quizTarget.id, passed)
    if (queueIds) advanceQueue()
    else setQuizTarget(null)
  }
  const handleQuizClose = () => {
    if (queueIds) advanceQueue()
    else setQuizTarget(null)
  }

  const tabCls = (active: boolean) =>
    `rounded-lg px-4 py-1.5 text-sm transition ${active ? 'bg-indigo-500 text-white' : 'bg-gray-100 text-gray-500 hover:bg-indigo-50 dark:bg-gray-700 dark:text-gray-300'}`

  return (
    <div className="mx-auto mt-10 w-[min(94vw,960px)] pb-24">
      <PageHeader title="复习" back />

      {/* 今日复习：未复习 / 已复习 */}
      <Card title="🧠 今日复习" extra={<span className="text-sm text-gray-400">未复习 {pendingToday.length} · 已复习 {doneToday.length}</span>}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <button className="rounded-lg bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-600 disabled:opacity-40" disabled={quizableCount === 0} onClick={startSequential}>
            ▶ 依次复习（{quizableCount} 项可小测）
          </button>
          {queueIds ? (
            <button className="text-sm text-gray-400 hover:underline" onClick={stopSequential}>
              结束依次复习
            </button>
          ) : (
            quizableCount < pendingToday.length && <span className="text-xs text-gray-400">另有 {pendingToday.length - quizableCount} 项没有关联辞书，请在列表里手动标记</span>
          )}
        </div>
        <div className="mb-3 flex gap-2">
          <button className={tabCls(tab === 'pending')} onClick={() => setTab('pending')}>
            未复习 {pendingToday.length}
          </button>
          <button className={tabCls(tab === 'done')} onClick={() => setTab('done')}>
            已复习 {doneToday.length}
          </button>
        </div>
        {tab === 'pending' &&
          (pendingToday.length === 0 ? (
            <div className="py-4 text-center text-sm text-gray-400">今天没有到期的复习项 ✅</div>
          ) : (
            pendingToday.map((item) => <ReviewRow key={item.id} item={item} actionable onMark={markReview} onDelete={deleteReview} onQuiz={quizReviewItem} onMiniQuiz={setQuizTarget} />)
          ))}
        {tab === 'done' &&
          (doneToday.length === 0 ? (
            <div className="py-4 text-center text-sm text-gray-400">今天还没有复习记录</div>
          ) : (
            doneToday.map(({ item, ok }) => (
              <ReviewRow key={item.id} item={item} actionable={false} status={ok ? 'ok' : 'again'} onMark={markReview} onDelete={deleteReview} onQuiz={quizReviewItem} onMiniQuiz={setQuizTarget} />
            ))
          ))}
      </Card>

      {/* 复习日历 */}
      <Card title="📅 复习日历">
        <StudyCalendar
          mode={mode}
          onModeChange={setMode}
          selected={selected}
          onSelect={setSelected}
          today={today}
          getBadges={getBadges}
          getSummary={getSummary}
          legend={
            <>
              紫色 = 当天待复习数，绿色 = 当天已复习数；逾期未复习的任务自动顺延到今天。点击日期查看当天的复习任务，当前选中：<b className="text-indigo-500">{selected}</b>
            </>
          }
        />
      </Card>

      {/* 选中日期的复习任务 */}
      <Card title={`${selected} 的复习任务`}>
        <div className="mb-1 text-sm font-medium text-gray-500 dark:text-gray-400">待复习（{selectedPending.length}）</div>
        {selectedPending.length === 0 && <div className="text-sm text-gray-400">这一天没有待复习的任务</div>}
        {selectedPending.map((item) => (
          <ReviewRow
            key={item.id}
            item={item}
            actionable={selected === today && item.nextDate <= today}
            onMark={markReview}
            onDelete={deleteReview}
            onQuiz={quizReviewItem}
            onMiniQuiz={setQuizTarget}
          />
        ))}
        <div className="mb-1 mt-3 text-sm font-medium text-gray-500 dark:text-gray-400">已复习（{selectedDone.length}）</div>
        {selectedDone.length === 0 && <div className="text-sm text-gray-400">这一天还没有复习记录</div>}
        {selectedDone.map((item) => (
          <ReviewRow
            key={item.id}
            item={item}
            actionable={false}
            status={reviewResultOn(item, selected)?.ok ? 'ok' : 'again'}
            onMark={markReview}
            onDelete={deleteReview}
            onQuiz={quizReviewItem}
            onMiniQuiz={setQuizTarget}
          />
        ))}
      </Card>

      {/* 全部复习项 */}
      <Card
        title={`🗂 复习队列 · 全部 ${reviewItems.length} 项`}
        extra={
          <button className="text-sm text-indigo-500 hover:underline" onClick={() => setShowAll((v) => !v)}>
            {showAll ? '收起' : '展开全部'}
          </button>
        }
      >
        {!showAll && <div className="text-sm text-gray-400">按下次复习日期排序；未到期的项可以展开详情提前查看</div>}
        {showAll &&
          (reviewItems.length === 0 ? (
            <div className="text-sm text-gray-400">队列是空的——把学过的章节或记录加进来吧</div>
          ) : (
            [...reviewItems]
              .sort(byDate)
              .map((item) => (
                <ReviewRow key={item.id} item={item} actionable={item.nextDate <= today} onMark={markReview} onDelete={deleteReview} onQuiz={quizReviewItem} onMiniQuiz={setQuizTarget} />
              ))
          ))}
      </Card>

      {quizTarget && <ReviewQuizModal item={quizTarget} onClose={handleQuizClose} onResult={handleQuizResult} />}
    </div>
  )
}
