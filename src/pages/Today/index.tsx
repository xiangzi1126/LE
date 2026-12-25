import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAtom, useAtomValue } from 'jotai'
import { CHAPTER_LENGTH } from '@/constants'
import { dictionaries, idDictionaryMap } from '@/resources/dictionary'
import { currentChapterAtom, currentDictIdAtom, currentDictInfoAtom } from '@/store'
import {
  addDaysStr,
  advanceReview,
  backfillRecordReviews,
  calcStreak,
  collapseWordItems,
  dailyRecordsAtom,
  effectiveNodes,
  quizHistoryAtom,
  REVIEW_INTERVALS,
  reviewItemsAtom,
  todayStr,
  uid,
  type DailyRecord,
  type QuizSummary,
  type RecordCategory,
  type ReviewItem,
} from '@/store/review'
import ReviewQuizModal from './ReviewQuizModal'

const CATEGORIES: RecordCategory[] = ['单词', '听力', '口语', '技术日记', '测验', '其他']
const STAGE_LABEL = ['新词', '第1轮', '第2轮', '第3轮', '第4轮', '第5轮']
const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日']

export default function TodayPage() {
  const today = todayStr()
  const navigate = useNavigate()
  const currentDictInfo = useAtomValue(currentDictInfoAtom)
  const [currentDictId, setCurrentDictId] = useAtom(currentDictIdAtom)
  const [currentChapter, setCurrentChapter] = useAtom(currentChapterAtom)
  const [reviewItems, setReviewItems] = useAtom(reviewItemsAtom)
  const [dailyRecords, setDailyRecords] = useAtom(dailyRecordsAtom)

  const [catInput, setCatInput] = useState<RecordCategory>('单词')
  const [contentInput, setContentInput] = useState('')
  const [countInput, setCountInput] = useState('20')
  /* 学习记录类别=单词时的辞书/章节关联（默认跟随当前辞书章节） */
  const [recDictId, setRecDictId] = useState(currentDictId)
  const [recChapter, setRecChapter] = useState(currentChapter)
  const [showAllReviews, setShowAllReviews] = useState(false)
  const [showQueueList, setShowQueueList] = useState(false)
  /* 复习小测弹窗目标 */
  const [quizTarget, setQuizTarget] = useState<ReviewItem | null>(null)
  const quizHistory = useAtomValue(quizHistoryAtom)
  /* 备份提醒：记录最近一次导出时间 */
  const [lastBackupAt, setLastBackupAt] = useState<number>(() => Number(localStorage.getItem('wbLastBackupAt') ?? 0))
  const backupDays = lastBackupAt ? Math.floor((Date.now() - lastBackupAt) / 86400000) : null
  const needBackup = (backupDays !== null && backupDays >= 7) || (backupDays === null && (dailyRecords.length > 0 || reviewItems.length > 0))

  /* 日历状态：calMonth 为当前显示月份（0 起始月），selectedDate 为选中日期 */
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date()
    return { y: d.getFullYear(), m: d.getMonth() }
  })
  const [selectedDate, setSelectedDate] = useState(today)
  const fileRef = useRef<HTMLInputElement>(null)

  /* 学习记录 → 复习项自动同步：手动添加的学习记录自动生成一条聚合复习项（幂等，含历史记录补齐） */
  useEffect(() => {
    setReviewItems((items) => {
      const { next, added } = backfillRecordReviews(dailyRecords, items)
      return added > 0 ? next : items
    })
  }, [dailyRecords, setReviewItems])

  /* 一次性迁移：把旧的逐词复习项合并成聚合复习项（幂等） */
  useEffect(() => {
    setReviewItems((items) => {
      const { next, changed } = collapseWordItems(items)
      return changed > 0 ? next : items
    })
  }, [setReviewItems])

  /* 批次命名：默认 part+月日（如 12-24 → part1224），随所选日期/章节变化自动预填，可手动改 */
  const mmdd = (d: string) => `${d.slice(5, 7)}${d.slice(8, 10)}`
  const namePrefill = `part${mmdd(selectedDate)}`
  const [batchName, setBatchName] = useState(namePrefill)
  useEffect(() => {
    setBatchName(namePrefill)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, currentChapter])

  /* 到期复习项 */
  const dueItems = useMemo(() => reviewItems.filter((i) => i.nextDate <= today), [reviewItems, today])
  const futureItems = useMemo(() => reviewItems.filter((i) => i.nextDate > today), [reviewItems, today])
  const streak = useMemo(() => calcStreak(new Set(dailyRecords.map((r) => r.date))), [dailyRecords])
  const todayLearnedWords = useMemo(
    () => dailyRecords.filter((r) => r.date === today && (r.category === '单词' || r.category === '测验')).reduce((acc, r) => acc + r.count, 0),
    [dailyRecords, today],
  )

  /* 日历：每日的复习数（按有效节点日期——每个待复习的日子都算，逾期自动顺延）/ 记录数 */
  const reviewCountByDate = useMemo(() => {
    const map: Record<string, number> = {}
    reviewItems.forEach((item) => {
      effectiveNodes(item, today).forEach((d, i) => {
        if (i < item.stage) return // 已完成的节点不再显示
        map[d] = (map[d] ?? 0) + 1
      })
    })
    return map
  }, [reviewItems, today])
  const recordCountByDate = useMemo(() => {
    const map: Record<string, number> = {}
    dailyRecords.forEach((r) => {
      map[r.date] = (map[r.date] ?? 0) + 1
    })
    return map
  }, [dailyRecords])

  /* 选中日期的明细：该日期有待复习节点的项 */
  const selectedReviewItems = useMemo(
    () =>
      reviewItems.filter((item) => {
        const nodes = effectiveNodes(item, today)
        return nodes.some((d, i) => i >= item.stage && d === selectedDate)
      }),
    [reviewItems, today, selectedDate],
  )
  const selectedRecords = useMemo(() => dailyRecords.filter((r) => r.date === selectedDate), [dailyRecords, selectedDate])

  /* 日历网格数据 */
  const calendarCells = useMemo(() => {
    const firstOffset = (new Date(calMonth.y, calMonth.m, 1).getDay() + 6) % 7 // 周一为第一列
    const daysInMonth = new Date(calMonth.y, calMonth.m + 1, 0).getDate()
    const cells: (string | null)[] = Array(firstOffset).fill(null)
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push(`${calMonth.y}-${String(calMonth.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
    }
    while (cells.length % 7 !== 0) cells.push(null)
    return cells
  }, [calMonth])

  const shiftMonth = (delta: number) => {
    setCalMonth(({ y, m }) => {
      const nm = m + delta
      return { y: y + Math.floor(nm / 12), m: ((nm % 12) + 12) % 12 }
    })
  }

  const handleDictChange = (id: string) => {
    setCurrentDictId(id)
    setCurrentChapter(0)
  }

  const markReview = (id: string, remembered: boolean) => {
    setReviewItems((items) =>
      items.flatMap((i) => {
        if (i.id !== id) return [i]
        const next = advanceReview(i, remembered)
        return next ? [next] : []
      }),
    )
  }

  const deleteReview = (id: string) => setReviewItems((items) => items.filter((i) => i.id !== id))

  /* 小测结果：全部答对 → 晋级；有错 → 回第 1 轮 */
  const handleQuizResult = (passed: boolean) => {
    if (!quizTarget) return
    markReview(quizTarget.id, passed)
    setQuizTarget(null)
  }

  /* 从复习项一键进入对应辞书章节的测验（Quiz 页默认词池=当前章节） */
  const quizReviewItem = (item: ReviewItem, chapter: number) => {
    if (!item.dictId) return
    setCurrentDictId(item.dictId)
    setCurrentChapter(chapter)
    navigate('/quiz')
  }

  const addThisChapterToReview = () => {
    void (async () => {
      try {
        // 批次名：手动输入优先，重名直接提示（同一批次只入队一次）
        const group = batchName.trim() || namePrefill
        if (reviewItems.some((i) => i.group === group)) {
          window.alert(`批次「${group}」已经在复习队列里了，不用重复添加`)
          return
        }

        const res = await fetch(currentDictInfo.url)
        const words: { name: string; trans: string[] }[] = await res.json()
        const start = currentChapter * CHAPTER_LENGTH
        const chapterWords = words.slice(start, start + CHAPTER_LENGTH)

        // 一条批次 = 一条聚合复习项（不逐词展开，展开可看单词列表）
        const newItem: ReviewItem = {
          id: uid(),
          content: `${group}（${currentDictInfo.name} 第${currentChapter + 1}章 · ${chapterWords.length} 词）`,
          trans: `词库复习 · ${chapterWords.length} 词`,
          dictId: currentDictId,
          chapter: currentChapter,
          group,
          kind: 'record',
          words: chapterWords.map((w) => w.name),
          stage: 0,
          nextDate: addDaysStr(selectedDate, REVIEW_INTERVALS[0]),
          studyDate: selectedDate,
          planDates: REVIEW_INTERVALS.map((n) => addDaysStr(selectedDate, n)),
          history: [],
          createdAt: Date.now(),
        }
        setReviewItems((items) => [...items, newItem])

        // 自动写一条学习记录（按所选日期，标记 auto）
        const recContent = `${group}（${currentDictInfo.name} 第${currentChapter + 1}章）`
        setDailyRecords((rs) =>
          rs.some((r) => r.date === selectedDate && r.content === recContent)
            ? rs
            : [...rs, { id: uid(), date: selectedDate, category: '单词' as RecordCategory, content: recContent, count: chapterWords.length, createdAt: Date.now(), source: 'auto' as const }],
        )
        window.alert(
          `已把本章 ${chapterWords.length} 个词以「${group}」加入复习队列（1 条复习项）\n学习日期：${selectedDate}\n复习节点 +1/+2/+4/+7/+15/+30 全部显示在日历上`,
        )
      } catch (e) {
        console.error(e)
      }
    })()
  }

  const addRecord = () => {
    const content = contentInput.trim()
    if (!content) return
    const rec: DailyRecord = {
      id: uid(),
      date: selectedDate,
      category: catInput,
      content,
      count: Math.max(1, parseInt(countInput, 10) || 1),
      createdAt: Date.now(),
      source: 'manual',
    }
    // 类别=单词时关联辞书章节（生成的复习项可一键测验该章）
    if (catInput === '单词' && recDictId) {
      rec.dictId = recDictId
      rec.chapter = recChapter
    }
    setDailyRecords((r) => [...r, rec])
    setContentInput('')
  }

  const deleteRecord = (id: string) => {
    setDailyRecords((r) => r.filter((x) => x.id !== id))
    // 同步删除该记录生成的聚合复习项
    setReviewItems((items) => items.filter((i) => i.sourceRecordId !== id))
  }

  /* 备份导出/导入 */
  const exportBackup = () => {
    const data = { version: 1, exportedAt: new Date().toISOString(), reviewItems, dailyRecords }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `study-backup-${today}.json`
    a.click()
    URL.revokeObjectURL(url)
    const now = Date.now()
    localStorage.setItem('wbLastBackupAt', String(now))
    setLastBackupAt(now)
  }

  const importBackup = (file: File) => {
    void file.text().then((txt) => {
      try {
        const data = JSON.parse(txt)
        if (!Array.isArray(data.reviewItems) || !Array.isArray(data.dailyRecords)) throw new Error('文件里缺少 reviewItems / dailyRecords 字段')
        setReviewItems(data.reviewItems)
        setDailyRecords(data.dailyRecords)
        window.alert(`导入成功：${data.dailyRecords.length} 条学习记录、${data.reviewItems.length} 条复习项`)
      } catch (e) {
        window.alert('导入失败：' + (e as Error).message)
      }
    })
  }

  const chapterCount = currentDictInfo.chapterCount ?? 1
  const monthLabel = `${calMonth.y} 年 ${calMonth.m + 1} 月`

  return (
    <div className="mx-auto mt-10 w-[min(94vw,860px)] pb-24">
      {/* 顶部导航 */}
      <div className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold text-indigo-500">今日计划</h1>
          <span className="rounded bg-indigo-50 px-2 py-0.5 text-sm text-indigo-400 dark:bg-indigo-900/40">{today}</span>
        </div>
        <div className="flex items-center gap-2">
          <button className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-500 hover:border-indigo-400 dark:border-gray-600" onClick={exportBackup} title="下载全部数据（JSON）">
            ⬇ 导出备份
          </button>
          <button className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-500 hover:border-indigo-400 dark:border-gray-600" onClick={() => fileRef.current?.click()} title="从备份 JSON 恢复">
            ⬆ 导入
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) importBackup(f)
              e.target.value = ''
            }}
          />
          <Link to="/typing" className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:border-indigo-400 dark:border-gray-600">
            ✏️ 打字练习
          </Link>
          <Link to="/quiz" className="rounded-lg bg-indigo-500 px-3 py-1.5 text-sm text-white hover:bg-indigo-600">
            开始测验 →
          </Link>
        </div>
      </div>

      {/* 统计条 */}
      <div className="mb-6 grid grid-cols-4 gap-3">
        <StatCard label="连续学习" value={`${streak} 天`} />
        <StatCard label="今日已学" value={`${todayLearnedWords} 词`} />
        <StatCard label="今日待复习" value={`${dueItems.length} 项`} highlight={dueItems.length > 0} />
        <StatCard label="复习队列" value={`${reviewItems.length} 项`} onClick={() => setShowQueueList((v) => !v)} active={showQueueList} />
      </div>

      {/* 备份提醒 */}
      {needBackup && (
        <button
          className="mb-6 flex w-full items-center justify-between rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-left text-sm text-amber-700 transition hover:border-amber-400 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
          onClick={exportBackup}
        >
          <span>💾 {backupDays === null ? '还没有导出过备份' : `已经 ${backupDays} 天没有备份了`}——学习数据只存在浏览器里，清缓存会丢，建议立即导出</span>
          <span className="shrink-0 font-medium">⬇ 立即备份</span>
        </button>
      )}

      {/* 复习队列全量列表（点统计卡展开/收起） */}
      {showQueueList && (
        <Card title={`🗂 复习队列 · 全部 ${reviewItems.length} 项（按下次复习日期排序）`}>
          {reviewItems.length === 0 && <div className="py-4 text-center text-sm text-gray-400">队列是空的——把学过的章节或记录加进来吧</div>}
          {[...reviewItems]
            .sort((a, b) => (a.nextDate < b.nextDate ? -1 : a.nextDate > b.nextDate ? 1 : 0))
            .map((item) => (
              <ReviewRow key={item.id} item={item} actionable={item.nextDate <= today} onMark={markReview} onDelete={deleteReview} onQuiz={quizReviewItem} onMiniQuiz={setQuizTarget} />
            ))}
          {reviewItems.length > 0 && <div className="mt-2 text-xs text-gray-400">到期项可直接点「记住了 / 忘了」；未来的项点击行可展开详情提前查看，到期后才能标记</div>}
        </Card>
      )}

      {/* 新词任务 */}
      <Card title="📕 今日新词 · 20 个">
        <div className="mb-4 grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-sm text-gray-400">辞书</span>
            <select
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700"
              value={currentDictId}
              onChange={(e) => handleDictChange(e.target.value)}
            >
              {dictionaries.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-gray-400">章节</span>
            <select
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700"
              value={currentChapter}
              onChange={(e) => setCurrentChapter(Number(e.target.value))}
            >
              {Array.from({ length: chapterCount }, (_, i) => (
                <option key={i} value={i}>
                  第 {i + 1} 章
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mb-4 text-sm text-gray-500 dark:text-gray-400">
          当前：<b className="text-indigo-500">{currentDictInfo.name}</b> · 第 {currentChapter + 1} 章（{CHAPTER_LENGTH} 词）——在打字页练完本章，然后测验检验
        </div>
        <label className="mb-4 block">
          <span className="mb-1 block text-sm text-gray-400">批次命名（按学习日期自动预填，可改；加入队列时同时写入学习记录）</span>
          <input
            className="w-48 rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700"
            value={batchName}
            onChange={(e) => setBatchName(e.target.value)}
          />
        </label>
        <div className="flex gap-3">
          <Link
            to="/typing"
            className="flex-1 rounded-lg border-2 border-indigo-500 py-2.5 text-center font-medium text-indigo-500 transition hover:bg-indigo-50 dark:hover:bg-indigo-900/30"
          >
            去打字练习本章
          </Link>
          <button
            className="flex-1 rounded-lg bg-indigo-500 py-2.5 font-medium text-white transition hover:bg-indigo-600"
            onClick={addThisChapterToReview}
          >
            本章词加入复习队列
          </button>
        </div>
      </Card>

      {/* 今日到期复习 */}
      <Card title={`🧠 今日复习 · ${dueItems.length} 项到期`}>
        {dueItems.length === 0 && <div className="py-4 text-center text-sm text-gray-400">今天没有到期的复习项 ✅</div>}
        {dueItems.slice(0, showAllReviews ? undefined : 10).map((item) => (
          <ReviewRow key={item.id} item={item} actionable={item.nextDate <= today} onMark={markReview} onDelete={deleteReview} onQuiz={quizReviewItem} onMiniQuiz={setQuizTarget} />
        ))}
        {dueItems.length > 10 && (
          <button className="mt-2 text-sm text-indigo-500 hover:underline" onClick={() => setShowAllReviews((v) => !v)}>
            {showAllReviews ? '收起' : `展开其余 ${dueItems.length - 10} 项`}
          </button>
        )}
        {futureItems.length > 0 && <div className="mt-3 text-xs text-gray-400">队列中还有 {futureItems.length} 项未到期，点下方日历可按日期查看</div>}
      </Card>

      {/* 复习日历 */}
      <Card title={`📅 复习日历 · ${monthLabel}`}>
        <div className="mb-2 flex items-center justify-between">
          <button className="rounded-lg border border-gray-300 px-3 py-1 text-sm hover:border-indigo-400 dark:border-gray-600" onClick={() => shiftMonth(-1)}>
            ‹ 上月
          </button>
          <div className="flex gap-2">
            <button
              className="rounded-lg px-3 py-1 text-sm text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-900/30"
              onClick={() => {
                const d = new Date()
                setCalMonth({ y: d.getFullYear(), m: d.getMonth() })
                setSelectedDate(today)
              }}
            >
              回到今天
            </button>
          </div>
          <button className="rounded-lg border border-gray-300 px-3 py-1 text-sm hover:border-indigo-400 dark:border-gray-600" onClick={() => shiftMonth(1)}>
            下月 ›
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1">
          {WEEK_LABELS.map((w) => (
            <div key={w} className="py-1 text-center text-xs text-gray-400">
              {w}
            </div>
          ))}
          {calendarCells.map((date, idx) => {
            if (!date) return <div key={`empty-${idx}`} />
            const isToday = date === today
            const isSelected = date === selectedDate
            const rc = reviewCountByDate[date] ?? 0
            const nc = recordCountByDate[date] ?? 0
            return (
              <button
                key={date}
                onClick={() => setSelectedDate(date)}
                className={`rounded-lg border p-1 text-center transition ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/40'
                    : isToday
                      ? 'border-orange-400'
                      : 'border-gray-100 hover:border-indigo-300 dark:border-gray-700'
                }`}
              >
                <div className={`text-sm ${isToday ? 'font-bold text-orange-500' : ''}`}>{Number(date.slice(8))}</div>
                {rc > 0 && <div className="text-[10px] leading-4 text-purple-500">🔁{rc}</div>}
                {nc > 0 && <div className="text-[10px] leading-4 text-sky-500">📝{nc}</div>}
              </button>
            )
          })}
        </div>
        <div className="mt-2 text-xs text-gray-400">
          🔁 = 该日待复习数　📝 = 该日学习记录数　当前选中：<b className="text-indigo-500">{selectedDate}</b>
        </div>

        {/* 选中日期的复习项 */}
        <div className="mt-4">
          <div className="mb-2 text-sm font-medium text-gray-500 dark:text-gray-400">
            {selectedDate} 安排的复习项（{selectedReviewItems.length}）
          </div>
          {selectedReviewItems.length === 0 && <div className="py-1 text-sm text-gray-400">这一天没有安排复习</div>}
          {selectedReviewItems.map((item) => {
            const nodes = effectiveNodes(item, today)
            const actionable = item.nextDate <= today && nodes[item.stage] === selectedDate
            return <ReviewRow key={item.id} item={item} actionable={actionable} onMark={markReview} onDelete={deleteReview} onQuiz={quizReviewItem} onMiniQuiz={setQuizTarget} />
          })}
        </div>
      </Card>

      {/* 每周复盘 */}
      <WeeklyReview quizHistory={quizHistory} dailyRecords={dailyRecords} reviewItems={reviewItems} />

      {/* 学习记录 */}
      <Card title="✏️ 学习记录">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="text-sm text-gray-400">日期</span>
          <input
            type="date"
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
          />
          <span className="text-xs text-gray-400">（与上方日历联动，记录会添加到所选日期）</span>
        </div>
        <div className="mb-4 flex flex-wrap gap-2">
          <select
            className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-700"
            value={catInput}
            onChange={(e) => setCatInput(e.target.value as RecordCategory)}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          {catInput === '单词' && (
            <>
              <select
                className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-700"
                value={recDictId}
                onChange={(e) => {
                  setRecDictId(e.target.value)
                  setRecChapter(0)
                }}
                title="关联辞书"
              >
                {dictionaries.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <select
                className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-700"
                value={recChapter}
                onChange={(e) => setRecChapter(Number(e.target.value))}
                title="关联章节"
              >
                {Array.from({ length: idDictionaryMap[recDictId]?.chapterCount ?? 1 }, (_, i) => (
                  <option key={i} value={i}>
                    第 {i + 1} 章
                  </option>
                ))}
              </select>
            </>
          )}
          <textarea
            className="min-w-[240px] flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700"
            rows={4}
            placeholder={'学了什么？支持多行段落，换行会保留\n例如：\n今天学了 fuse 词族\nprobe packets / connection attempt\n口语：all ears, spot on'}
            value={contentInput}
            onChange={(e) => setContentInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                addRecord()
              }
            }}
          />
          <div className="flex flex-col justify-end gap-1">
            <input
              className="w-20 rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700"
              value={countInput}
              onChange={(e) => setCountInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addRecord()}
            />
            <button className="rounded-lg bg-indigo-500 px-4 py-2 text-sm text-white hover:bg-indigo-600" onClick={addRecord} title="快捷键 Ctrl+Enter">
              添加
            </button>
          </div>
        </div>
        {selectedRecords.length === 0 && (
          <div className="py-2 text-sm text-gray-400">{selectedDate} 还没有记录{selectedDate === today ? '，测验完成会自动记一条' : ''}</div>
        )}
        {selectedRecords.map((r) => (
          <div key={r.id} className="mb-2 flex items-start gap-3 rounded-lg bg-gray-50 px-3 py-2 text-sm dark:bg-gray-700/50">
            <span className="mt-0.5 shrink-0 rounded bg-indigo-100 px-2 py-0.5 text-xs text-indigo-500 dark:bg-indigo-900">{r.category}</span>
            {r.dictId && (
              <span className="mt-0.5 shrink-0 rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-600 dark:bg-emerald-900/50">
                {idDictionaryMap[r.dictId]?.name ?? r.dictId} 第{(r.chapter ?? 0) + 1}章
              </span>
            )}
            <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{r.content}</span>
            <span className="mt-0.5 shrink-0 text-gray-400">{r.count}</span>
            <button className="mt-0.5 shrink-0 text-gray-300 hover:text-red-400" onClick={() => deleteRecord(r.id)}>
              ✕
            </button>
          </div>
        ))}
      </Card>

      {/* 复习小测弹窗 */}
      {quizTarget && <ReviewQuizModal item={quizTarget} onClose={() => setQuizTarget(null)} onResult={handleQuizResult} />}
    </div>
  )
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-800">
      <div className="mb-3 text-lg font-medium">{title}</div>
      {children}
    </div>
  )
}

function StatCard({
  label,
  value,
  highlight,
  onClick,
  active,
}: {
  label: string
  value: string
  highlight?: boolean
  onClick?: () => void
  active?: boolean
}) {
  const cls = `rounded-xl border p-3 text-center ${highlight ? 'border-orange-300 bg-orange-50 dark:border-orange-700 dark:bg-orange-900/20' : 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800'} ${onClick ? 'cursor-pointer transition hover:border-indigo-400 hover:shadow-sm' : ''} ${active ? 'border-indigo-400 ring-1 ring-indigo-300' : ''}`
  return (
    <div className={cls} onClick={onClick} title={onClick ? '点击查看全部详情' : undefined}>
      <div className={`text-xl font-bold ${highlight ? 'text-orange-500' : 'text-indigo-500'}`}>{value}</div>
      <div className="text-xs text-gray-400">{label}</div>
    </div>
  )
}

/** 单条复习项：整行可点击展开详情；辞书章节项可在详情里一键测验本章 */
function ReviewRow({
  item,
  actionable,
  onMark,
  onDelete,
  onQuiz,
  onMiniQuiz,
}: {
  item: ReviewItem
  /** 是否可以点记住了/忘了（到期且当前查看的就是它的应复习日） */
  actionable: boolean
  onMark: (id: string, ok: boolean) => void
  onDelete: (id: string) => void
  onQuiz: (item: ReviewItem, chapter: number) => void
  onMiniQuiz: (item: ReviewItem) => void
}) {
  const [open, setOpen] = useState(false)
  const nodes = effectiveNodes(item, todayStr())
  const history: { date: string; ok: boolean }[] = item.history ?? []
  /* 章节号：新数据存 item.chapter；旧数据从 content 里的「第N章」解析 */
  const parsedChapter = item.chapter ?? (item.dictId ? Number((item.content.match(/第(\d+)章/) ?? [])[1] ?? NaN) : NaN)
  const canQuiz = Boolean(item.dictId) && Number.isFinite(parsedChapter)

  return (
    <div className="mb-2 rounded-lg border border-gray-200 px-3 py-2 transition hover:border-indigo-300 dark:border-gray-700">
      <div className="flex cursor-pointer items-center gap-3" onClick={() => setOpen((v) => !v)} title="点击展开/收起详情">
        <span className={`shrink-0 text-xs text-gray-300 transition ${open ? 'rotate-90' : ''}`}>▶</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{item.content}</span>
            {item.group && <span className="shrink-0 rounded bg-purple-100 px-1.5 py-0.5 text-[10px] text-purple-500 dark:bg-purple-900/50">{item.group}</span>}
            {canQuiz && <span className="shrink-0 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] text-indigo-400 dark:bg-indigo-900/50">章节测验</span>}
            {item.nextDate > todayStr() && <span className="shrink-0 text-[10px] text-gray-300">未到期</span>}
          </div>
          <div className="truncate text-xs text-gray-400">
            {item.trans} · {STAGE_LABEL[Math.min(item.stage, 5)]}复习 · 学习 {item.studyDate ?? '—'} · 下次 {item.nextDate}
          </div>
        </div>
        {actionable && item.dictId && (
          <button
            className="shrink-0 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-600"
            title="抽词小测，全部答对才算复习通过"
            onClick={(e) => {
              e.stopPropagation()
              onMiniQuiz(item)
            }}
          >
            🧪 小测复习
          </button>
        )}
        {actionable && !item.dictId && (
          <button
            className="shrink-0 rounded-lg bg-green-500 px-3 py-1.5 text-xs text-white hover:bg-green-600"
            onClick={(e) => {
              e.stopPropagation()
              onMark(item.id, true)
            }}
          >
            ✓ 记住了
          </button>
        )}
        {actionable && (
          <button
            className="shrink-0 rounded-lg bg-orange-500 px-3 py-1.5 text-xs text-white hover:bg-orange-600"
            onClick={(e) => {
              e.stopPropagation()
              onMark(item.id, false)
            }}
          >
            ↺ 忘了
          </button>
        )}
        <button
          className="shrink-0 text-gray-300 hover:text-red-400"
          title="删除"
          onClick={(e) => {
            e.stopPropagation()
            onDelete(item.id)
          }}
        >
          ✕
        </button>
      </div>
      {open && (
        <div className="mt-2 border-t border-gray-100 pt-2 text-xs leading-5 text-gray-500 dark:border-gray-700 dark:text-gray-400">
          {item.kind === 'record' && item.sourceRecordId && (
            <div className="mb-3 rounded-lg border border-indigo-100 bg-indigo-50/60 p-3 dark:border-indigo-900 dark:bg-indigo-900/20">
              <div className="mb-1 font-medium text-indigo-500">学习详情</div>
              <div className="whitespace-pre-wrap break-words text-sm leading-6 text-gray-700 dark:text-gray-200">{item.content}</div>
            </div>
          )}
          {canQuiz && (
            <div className="mb-2">
              <button
                className="rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-600"
                onClick={() => onQuiz(item, parsedChapter)}
              >
                🎯 直接测验：{item.dictId ? '' : ''}第 {parsedChapter + 1} 章（4 题型 × 该章词）
              </button>
            </div>
          )}
          <div>
            <b>复习节点</b>（+1/+2/+4/+7/+15/+30，逾期自动顺延）：
            {nodes.map((d, i) => (
              <span key={d + i} className={`ml-1 ${i < item.stage ? 'font-medium text-green-500' : d === item.nextDate ? 'font-bold text-indigo-500' : ''}`}>
                {d}
                {i < item.stage ? '✓' : d === item.nextDate ? '←下次' : ''}
                {i < nodes.length - 1 ? ' →' : ''}
              </span>
            ))}
          </div>
          <div>
            <b>实际复习记录</b>：{history.length === 0 ? '还没复习过' : history.map((h, i) => <span key={i} className="ml-1">{h.date}{h.ok ? ' ✓' : ' ↺'}</span>)}
          </div>
          {item.words && item.words.length > 0 && (
            <div className="mt-1">
              <b>包含单词（{item.words.length}）</b>：<span className="font-mono">{item.words.join('、')}</span>
            </div>
          )}
          <div>
            <b>毕业条件</b>：6 轮全部「记住了」后自动移出队列；中途「忘了」会回到第 1 轮并从当天重算节点
          </div>
        </div>
      )}
    </div>
  )
}

/** 每周复盘卡：本周（周一起）学习量柱状图、测验题型正确率、毕业错词、复习完成情况 */
function WeeklyReview({ quizHistory, dailyRecords, reviewItems }: { quizHistory: QuizSummary[]; dailyRecords: DailyRecord[]; reviewItems: ReviewItem[] }) {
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
