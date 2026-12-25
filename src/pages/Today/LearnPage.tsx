import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAtom, useAtomValue } from 'jotai'
import { CHAPTER_LENGTH } from '@/constants'
import { dictionaries, idDictionaryMap } from '@/resources/dictionary'
import { currentChapterAtom, currentDictIdAtom, currentDictInfoAtom } from '@/store'
import { addDaysStr, quizHistoryAtom, REVIEW_INTERVALS, todayStr, uid, type DailyRecord, type ReviewItem } from '@/store/review'
import { useLearnedWords } from '@/utils/db/wordbook'
import Card from './components/Card'
import PageHeader from './components/PageHeader'
import RecordForm, { type RecordValues } from './components/RecordForm'
import StudyCalendar, { BADGE_CLS, type CalendarBadge, type CalendarMode } from './components/StudyCalendar'
import WeeklyReview from './components/WeeklyReview'
import WordBooks from './components/WordBooks'
import { useStudySync } from './shared'

export default function LearnPage() {
  const today = todayStr()
  const navigate = useNavigate()
  const currentDictInfo = useAtomValue(currentDictInfoAtom)
  const [currentDictId, setCurrentDictId] = useAtom(currentDictIdAtom)
  const [currentChapter, setCurrentChapter] = useAtom(currentChapterAtom)
  const quizHistory = useAtomValue(quizHistoryAtom)
  const { reviewItems, setReviewItems, dailyRecords, setDailyRecords } = useStudySync()

  const [selected, setSelected] = useState(today)
  const [mode, setMode] = useState<CalendarMode>('month')
  const [editingId, setEditingId] = useState<string | null>(null)
  const chapterCount = currentDictInfo.chapterCount ?? 1

  /* 批次命名：默认 part+月日（如 12-24 → part1224），随所选日期/章节变化自动预填，可手动改 */
  const mmdd = (d: string) => `${d.slice(5, 7)}${d.slice(8, 10)}`
  const namePrefill = `part${mmdd(selected)}`
  const [batchName, setBatchName] = useState(namePrefill)
  useEffect(() => {
    setBatchName(namePrefill)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, currentChapter])

  /* 日历：每天的学习记录数 / 当天学会的单词数（与主页口径一致：来自「学会的单词本」） */
  const learnedWords = useLearnedWords()
  const marks = useMemo(() => {
    const records: Record<string, number> = {}
    const words: Record<string, number> = {}
    dailyRecords.forEach((r) => {
      records[r.date] = (records[r.date] ?? 0) + 1
    })
    learnedWords?.forEach((w) => {
      words[w.learnedDate] = (words[w.learnedDate] ?? 0) + 1
    })
    return { records, words }
  }, [dailyRecords, learnedWords])

  const getBadges = (date: string): CalendarBadge[] => {
    const list: CalendarBadge[] = []
    if (marks.records[date]) list.push({ text: `${marks.records[date]} 条记录`, cls: BADGE_CLS.record })
    if (marks.words[date]) list.push({ text: `${marks.words[date]} 词`, cls: BADGE_CLS.words })
    return list
  }
  const getSummary = (date: string): string[] =>
    dailyRecords
      .filter((r) => r.date === date)
      .map((r) => `${r.category} · ${r.content}`)
      .slice(0, 4)

  const selectedRecords = useMemo(() => dailyRecords.filter((r) => r.date === selected).sort((a, b) => b.createdAt - a.createdAt), [dailyRecords, selected])

  const handleDictChange = (id: string) => {
    setCurrentDictId(id)
    setCurrentChapter(0)
  }

  /* 添加学习记录：手动记录会自动生成一条复习项（由数据同步完成） */
  const addRecord = (values: RecordValues) => {
    setDailyRecords((rs) => [...rs, { id: uid(), createdAt: Date.now(), source: 'manual', ...values }])
  }

  /* 修改学习记录：同步更新它生成的那条复习项；尚未开始复习时，复习节点按新日期重算 */
  const updateRecord = (id: string, values: RecordValues) => {
    setDailyRecords((rs) => rs.map((r) => (r.id === id ? { ...r, ...values } : r)))
    setReviewItems((items) =>
      items.map((i) => {
        if (i.sourceRecordId !== id) return i
        const notStarted = (i.history?.length ?? 0) === 0
        return {
          ...i,
          content: values.content,
          trans: `学习记录 · ${values.category}${values.count ? ` · ${values.count}` : ''}`,
          dictId: values.dictId,
          chapter: values.chapter,
          ...(notStarted ? { studyDate: values.date, nextDate: addDaysStr(values.date, REVIEW_INTERVALS[0]), planDates: REVIEW_INTERVALS.map((n) => addDaysStr(values.date, n)) } : {}),
        }
      }),
    )
  }

  const deleteRecord = (id: string) => {
    if (!window.confirm('删除这条学习记录？它生成的复习项也会一起删除。')) return
    setDailyRecords((r) => r.filter((x) => x.id !== id))
    setReviewItems((items) => items.filter((i) => i.sourceRecordId !== id))
    setEditingId((cur) => (cur === id ? null : cur))
  }

  /* 把当前辞书章节的单词作为一个批次加入复习队列，并写入一条学习记录（按所选日期） */
  const addThisChapterToReview = () => {
    void (async () => {
      try {
        const group = batchName.trim() || namePrefill
        if (reviewItems.some((i) => i.group === group)) {
          window.alert(`批次「${group}」已经在复习队列里了，不用重复添加`)
          return
        }

        const res = await fetch(currentDictInfo.url)
        const words: { name: string; trans: string[] }[] = await res.json()
        const start = currentChapter * CHAPTER_LENGTH
        const chapterWords = words.slice(start, start + CHAPTER_LENGTH)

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
          nextDate: addDaysStr(selected, REVIEW_INTERVALS[0]),
          studyDate: selected,
          planDates: REVIEW_INTERVALS.map((n) => addDaysStr(selected, n)),
          history: [],
          createdAt: Date.now(),
        }
        setReviewItems((items) => [...items, newItem])

        const recContent = `${group}（${currentDictInfo.name} 第${currentChapter + 1}章）`
        setDailyRecords((rs) =>
          rs.some((r) => r.date === selected && r.content === recContent)
            ? rs
            : [...rs, { id: uid(), date: selected, category: '单词' as const, content: recContent, count: chapterWords.length, createdAt: Date.now(), source: 'auto' as const, dictId: currentDictId, chapter: currentChapter }],
        )
        window.alert(`已把本章 ${chapterWords.length} 个词以「${group}」加入复习队列\n学习日期：${selected}\n复习节点 +1/+2/+4/+7/+15/+30 全部显示在日历上`)
      } catch (e) {
        console.error(e)
        window.alert('词库加载失败，请重试')
      }
    })()
  }

  const selectCls = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700'

  return (
    <div className="mx-auto mt-10 w-[min(94vw,960px)] pb-24">
      <PageHeader title="新学" back />

      {/* 辞书与章节 */}
      <Card title="📕 选择辞书">
        <div className="mb-3 grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-sm text-gray-400">辞书</span>
            <select className={selectCls} value={currentDictId} onChange={(e) => handleDictChange(e.target.value)}>
              {dictionaries.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-gray-400">章节</span>
            <select className={selectCls} value={Math.min(currentChapter, chapterCount - 1)} onChange={(e) => setCurrentChapter(Number(e.target.value))}>
              {Array.from({ length: chapterCount }, (_, i) => (
                <option key={i} value={i}>
                  第 {i + 1} 章
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mb-3 text-sm text-gray-500 dark:text-gray-400">
          当前：<b className="text-indigo-500">{currentDictInfo.name}</b> · 第 {currentChapter + 1} 章（每章 {CHAPTER_LENGTH} 词）——先在打字页练本章，再用测验检验
        </div>
        <label className="mb-3 block">
          <span className="mb-1 block text-sm text-gray-400">批次命名（按学习日期自动预填，可改；加入复习队列时同时写入学习记录）</span>
          <input className={`${selectCls} w-48`} value={batchName} onChange={(e) => setBatchName(e.target.value)} />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <Link to="/typing" className="rounded-lg border-2 border-indigo-500 py-2.5 text-center font-medium text-indigo-500 transition hover:bg-indigo-50 dark:hover:bg-indigo-900/30">
            ✏️ 去打字练习本章
          </Link>
          <button className="rounded-lg bg-indigo-500 py-2.5 font-medium text-white transition hover:bg-indigo-600" onClick={addThisChapterToReview}>
            本章词加入复习队列
          </button>
          <button className="rounded-lg border border-gray-300 py-2.5 font-medium text-gray-600 transition hover:border-indigo-400 dark:border-gray-600 dark:text-gray-300" onClick={() => navigate('/quiz')}>
            🎯 测验本章 →
          </button>
        </div>
      </Card>

      {/* 学习日历 */}
      <Card title="📅 学习日历">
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
              蓝色 = 当天学习记录数，靛色 = 当天学会的单词数（来自学会的单词本）。点击日期查看当天学了什么，当前选中：<b className="text-indigo-500">{selected}</b>
            </>
          }
        />
      </Card>

      {/* 学习记录：添加 / 修改 / 删除 */}
      <Card title={`✏️ 学习记录 · ${selected}`} extra={<span className="text-sm text-gray-400">{selectedRecords.length} 条</span>}>
        <RecordForm key={`add-${selected}`} defaultDate={selected} defaultDictId={currentDictId} defaultChapter={currentChapter} submitText="添加记录" onSubmit={addRecord} />
        {selectedRecords.length === 0 && <div className="py-2 text-sm text-gray-400">{selected} 还没有记录{selected === today ? '，测验完成后会自动记一条' : ''}</div>}
        {selectedRecords.map((r) =>
          editingId === r.id ? (
            <RecordForm
              key={`edit-${r.id}`}
              initial={r}
              defaultDate={selected}
              defaultDictId={currentDictId}
              defaultChapter={currentChapter}
              submitText="保存修改"
              onSubmit={(values) => {
                updateRecord(r.id, values)
                setEditingId(null)
              }}
              onCancel={() => setEditingId(null)}
            />
          ) : (
            <div key={r.id} className="mb-2 flex items-start gap-3 rounded-lg bg-gray-50 px-3 py-2 text-sm dark:bg-gray-700/50">
              <span className="mt-0.5 shrink-0 rounded bg-indigo-100 px-2 py-0.5 text-xs text-indigo-500 dark:bg-indigo-900">{r.category}</span>
              {r.dictId && (
                <span className="mt-0.5 shrink-0 rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-600 dark:bg-emerald-900/50">
                  {idDictionaryMap[r.dictId]?.name ?? r.dictId} 第{(r.chapter ?? 0) + 1}章
                </span>
              )}
              <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{r.content}</span>
              <span className="mt-0.5 shrink-0 text-gray-400">{r.count}</span>
              <button className="mt-0.5 shrink-0 text-gray-400 hover:text-indigo-500" onClick={() => setEditingId(r.id)}>
                编辑
              </button>
              <button className="mt-0.5 shrink-0 text-gray-300 hover:text-red-400" title="删除" onClick={() => deleteRecord(r.id)}>
                ✕
              </button>
            </div>
          ),
        )}
      </Card>

      {/* 单词本与测验记录 */}
      <WordBooks />

      {/* 每周复盘 */}
      <WeeklyReview quizHistory={quizHistory} dailyRecords={dailyRecords} reviewItems={reviewItems} />
    </div>
  )
}
