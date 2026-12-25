import { db } from '@/utils/db'
import { markWrongWord, saveQuizResult } from '@/utils/db/wordbook'
import { currentChapterAtom, currentDictIdAtom, currentDictInfoAtom } from '@/store'
import { dailyRecordsAtom, enqueueWords, quizHistoryAtom, reviewItemsAtom, todayStr, uid } from '@/store/review'
import { useWordList } from '@/pages/Typing/hooks/useWordList'
import { wordListFetcher } from '@/utils/wordListFetcher'
import usePronunciationSound from '@/hooks/usePronunciation'
import type { Word } from '@/typings'
import IconSpeaker from '~icons/heroicons/speaker-wave-solid'
import IconCheck from '~icons/heroicons/check-circle-20-solid'
import IconX from '~icons/heroicons/x-circle-20-solid'
import useSWR from 'swr'
import { useNavigate } from 'react-router-dom'
import { useAtom, useAtomValue } from 'jotai'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

export type QuizType = 'A' | 'B' | 'C' | 'D'
type PoolMode = 'chapter' | 'book' | 'error'
type Phase = 'setup' | 'running' | 'summary'

export interface QItem {
  word: Word
  type: QuizType
}
interface TypeStat {
  attempts: number
  firstCorrect: number
}
const TYPE_LABEL: Record<QuizType, string> = {
  A: '看词选义',
  B: '听音选义',
  C: '看义选词',
  D: '听音拼词',
}
const ALL_TYPES: QuizType[] = ['A', 'B', 'C', 'D']
const QUIZ_WORD_COUNT = 20

/** 错词详情：每个词各题型错了几次 */
interface WrongEntry {
  word: Word
  counts: Record<QuizType, number>
  total: number
}

function shuffleArr<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
const fmtTime = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export default function QuizPage() {
  const navigate = useNavigate()
  const currentDictInfo = useAtomValue(currentDictInfoAtom)
  const currentChapter = useAtomValue(currentChapterAtom)
  const currentDictId = useAtomValue(currentDictIdAtom)

  const { words: chapterWords, isLoading: chapterLoading } = useWordList()
  const { data: bookWords } = useSWR(currentDictInfo.url, wordListFetcher)

  const [phase, setPhase] = useState<Phase>('setup')
  const [poolMode, setPoolMode] = useState<PoolMode>('chapter')
  const [errorWords, setErrorWords] = useState<Set<string>>(new Set())
  const [queue, setQueue] = useState<QItem[]>([])
  const [qIndex, setQIndex] = useState(0)
  const [selectedName, setSelectedName] = useState<string | null>(null)
  const [inputValue, setInputValue] = useState('')
  const [answered, setAnswered] = useState<null | boolean>(null)
  const [startTime, setStartTime] = useState(0)
  const [endTime, setEndTime] = useState(0)
  const [wrongDetail, setWrongDetail] = useState<Record<string, WrongEntry>>({})
  const [graduatedWords, setGraduatedWords] = useState<string[]>([])
  const lastWrongWords = useMemo(() => Object.values(wrongDetail).map((e) => e.word), [wrongDetail])
  const [, setReviewItems] = useAtom(reviewItemsAtom)
  const [, setDailyRecords] = useAtom(dailyRecordsAtom)
  const [, setQuizHistory] = useAtom(quizHistoryAtom)
  const [stats, setStats] = useState<Record<QuizType, TypeStat>>({
    A: { attempts: 0, firstCorrect: 0 },
    B: { attempts: 0, firstCorrect: 0 },
    C: { attempts: 0, firstCorrect: 0 },
    D: { attempts: 0, firstCorrect: 0 },
  })
  const askedRef = useRef<Set<string>>(new Set())
  /** 每个词的首答记录：考过哪些题型、首答错了几次——用于「四种题型全对 → 移出错题本」判定 */
  const gradRef = useRef<Map<string, { types: Set<QuizType>; wrongs: number }>>(new Map())

  // 仅错题模式：加载本词库的错词
  useEffect(() => {
    if (poolMode !== 'error') return
    db.wordRecords
      .where('wrongCount')
      .above(0)
      .and((r) => r.dict === currentDictId)
      .toArray()
      .then((records) => setErrorWords(new Set(records.map((r) => r.word))))
      .catch(() => setErrorWords(new Set()))
  }, [currentDictId, poolMode])

  const pool: Word[] = useMemo(() => {
    if (poolMode === 'chapter') return chapterWords
    const book = bookWords ?? []
    if (poolMode === 'book') return book
    return book.filter((w) => errorWords.has(w.name))
  }, [poolMode, chapterWords, bookWords, errorWords])

  /** 干扰项词池：优先用整本词库（避免反复刷同一章记住选项），不足时回退到当前词池 */
  const optionsPool: Word[] = useMemo(() => (bookWords && bookWords.length >= 4 ? bookWords : pool), [bookWords, pool])

  const resetRound = useCallback(() => {
    askedRef.current = new Set()
    gradRef.current = new Map()
    setQIndex(0)
    setStats({ A: { attempts: 0, firstCorrect: 0 }, B: { attempts: 0, firstCorrect: 0 }, C: { attempts: 0, firstCorrect: 0 }, D: { attempts: 0, firstCorrect: 0 } })
    setStartTime(Date.now())
    setEndTime(0)
    setSelectedName(null)
    setInputValue('')
    setAnswered(null)
    setWrongDetail({})
    setGraduatedWords([])
  }, [])

  const buildQuiz = useCallback((basePool: Word[], preferWords: Word[] = []): QItem[] => {
    const valid = basePool.filter((w) => w.name && Array.isArray(w.trans) && w.trans.length > 0)
    if (valid.length < 4) return []
    const preferred = preferWords.filter((w) => valid.some((v) => v.name === w.name))
    const rest = shuffleArr(valid.filter((w) => !preferred.some((p) => p.name === w.name)))
    // 取词（错词优先，不足从词池补齐），每个词 × 四种题型各出一题
    const picked = [...preferred, ...rest].slice(0, QUIZ_WORD_COUNT)
    if (picked.length < 4) return []
    const items: QItem[] = []
    for (const word of picked) {
      for (const type of ALL_TYPES) items.push({ word, type })
    }
    // 全部乱序
    return shuffleArr(items)
  }, [])

  const startQuiz = useCallback(() => {
    const items = buildQuiz(pool, lastWrongWords)
    if (items.length === 0) {
      window.alert('当前词池可用单词不足（至少需要 4 个带释义的单词）')
      return
    }
    resetRound()
    setQueue(items)
    setPhase('running')
  }, [pool, buildQuiz, lastWrongWords, resetRound])

  const replay = useCallback(() => {
    const items = buildQuiz(pool, lastWrongWords)
    if (items.length === 0) return
    resetRound()
    setQueue(items)
    setPhase('running')
  }, [buildQuiz, pool, lastWrongWords, resetRound])

  const current: QItem | undefined = queue[qIndex]

  /** 答错的词写入错题本（同一词只存一行、错误次数累加），并从「学会的单词本」移除 */
  const saveWrongRecord = useCallback(
    (word: Word) => {
      markWrongWord(word.name, currentDictId, currentChapter).catch((e) => console.error('写入错题本失败:', e))
    },
    [currentDictId, currentChapter],
  )

  /** 记一次作答：返回是否首次作答 */
  const markAttempt = useCallback((q: QItem) => {
    const key = q.word.name + '#' + q.type
    const first = !askedRef.current.has(key)
    if (first) askedRef.current.add(key)
    return first
  }, [])

  const handleResult = useCallback(
    (q: QItem, correct: boolean) => {
      const first = markAttempt(q)
      setStats((s) => ({ ...s, [q.type]: { attempts: s[q.type].attempts + 1, firstCorrect: s[q.type].firstCorrect + (first && correct ? 1 : 0) } }))
      // 记录首答结果（毕业判定用：错题词池中四题型全对 → 移出错题本）
      const g = gradRef.current.get(q.word.name) ?? { types: new Set<QuizType>(), wrongs: 0 }
      if (first) g.types.add(q.type)
      if (!correct && first) g.wrongs++
      gradRef.current.set(q.word.name, g)
      if (!correct) {
        saveWrongRecord(q.word)
        setWrongDetail((m) => {
          const entry = m[q.word.name] ?? { word: q.word, counts: { A: 0, B: 0, C: 0, D: 0 }, total: 0 }
          return { ...m, [q.word.name]: { ...entry, counts: { ...entry.counts, [q.type]: entry.counts[q.type] + 1 }, total: entry.total + 1 } }
        })
        // 答错的题重新排回队尾，本轮必须再做对一遍
        setQueue((qs) => [...qs, { word: q.word, type: q.type }])
      }
      setAnswered(correct)
    },
    [markAttempt, saveWrongRecord],
  )

  const submitChoice = useCallback(
    (q: QItem, chosen: Word) => {
      setSelectedName(chosen.name)
      handleResult(q, chosen.name === q.word.name)
    },
    [handleResult],
  )

  const submitInput = useCallback(
    (q: QItem) => {
      handleResult(q, inputValue.trim().toLowerCase() === q.word.name.trim().toLowerCase())
    },
    [handleResult, inputValue],
  )

  const totalAttempts = ALL_TYPES.reduce((acc, t) => acc + stats[t].attempts, 0)
  const totalFirstCorrect = ALL_TYPES.reduce((acc, t) => acc + stats[t].firstCorrect, 0)

  const nextQuestion = useCallback(() => {
    if (qIndex + 1 >= queue.length) {
      // 四种题型全部一次答对的词 → 加入「学会的单词本」并移出错题本；其余答错过的词留在错题本
      const passedNames = new Set(Array.from(gradRef.current.entries()).filter(([, g]) => g.types.size === ALL_TYPES.length && g.wrongs === 0).map(([name]) => name))
      const graduated = Array.from(passedNames)
      const wrongs = Object.values(wrongDetail).map((e) => e.word)
      const passedWords = Array.from(new Map(queue.filter((q) => passedNames.has(q.word.name)).map((q) => [q.word.name, q.word])).values())
      setGraduatedWords(graduated)
      if (graduated.length > 0) setErrorWords((prev) => new Set(Array.from(prev).filter((w) => !passedNames.has(w))))
      const source = poolMode === 'chapter' ? `第${currentChapter + 1}章` : poolMode === 'book' ? '整本词库' : '仅错题'
      const durationMs = Date.now() - startTime
      // 本地保存：学会的单词本、错题本、每次测验记录
      saveQuizResult({ dictId: currentDictId, dictName: currentDictInfo.name, source, passed: passedWords, wrong: wrongs, attempts: totalAttempts, durationMs }).catch((e) => console.error('保存测验结果失败:', e))
      // 测验结束：错词自动进入记忆曲线复习队列 + 自动记一条每日记录
      if (wrongs.length > 0) setReviewItems((items) => enqueueWords(items, wrongs, currentDictId).next)
      setDailyRecords((rs) => [
        ...rs,
        {
          id: uid(),
          date: todayStr(),
          category: '测验',
          content: `${currentDictInfo.name} · ${source}`,
          count: totalAttempts,
          wordNames: Array.from(new Set(queue.map((q) => q.word.name))),
          createdAt: Date.now(),
          source: 'auto' as const,
        },
      ])
      // 成绩快照持久化（每周复盘/长期趋势用）
      setQuizHistory((h) => [
        ...h,
        {
          id: uid(),
          date: todayStr(),
          dictId: currentDictId,
          dictName: currentDictInfo.name,
          source,
          stats,
          graduated,
          wrongWords: wrongs.map((w) => w.name),
          durationMs,
          createdAt: Date.now(),
        },
      ])
      setEndTime(Date.now())
      setPhase('summary')
      return
    }
    setQIndex((i) => i + 1)
    setSelectedName(null)
    setInputValue('')
    setAnswered(null)
  }, [qIndex, queue.length, wrongDetail, totalAttempts, currentDictId, currentDictInfo.name, poolMode, currentChapter, stats, startTime, setReviewItems, setDailyRecords, setQuizHistory])

  /* 键盘快捷键：作答后 Enter 进入下一题 */
  useEffect(() => {
    if (phase !== 'running' || answered === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.defaultPrevented) {
        e.preventDefault()
        nextQuestion()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phase, answered, nextQuestion])

  return (
    <div className="mx-auto mt-14 w-[min(92vw,720px)] pb-20">
      <div className="mb-6 flex items-center justify-between">
        <button className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:border-indigo-400" onClick={() => navigate('/')}>
          ← 返回练习
        </button>
        <h1 className="text-2xl font-bold text-indigo-500">单词测验</h1>
        <div className="max-w-[140px] truncate text-sm text-gray-400">{currentDictInfo.name}</div>
      </div>

      {phase === 'setup' && (
        <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-gray-800">
          <div className="mb-4 text-lg font-medium">选择词池</div>
          {(
            [
              ['chapter', '当前章节', chapterLoading ? '加载中…' : `${chapterWords.length} 词`],
              ['book', '整本词库', bookWords ? `${bookWords.length} 词` : '加载中…'],
              ['error', '仅错题（本词库）', poolMode === 'error' ? `${errorWords.size} 词` : '选择后自动加载'],
            ] as [PoolMode, string, string][]
          ).map(([mode, label, hint]) => (
            <label key={mode} className="mb-3 flex cursor-pointer items-center gap-3 rounded-lg border border-gray-200 p-3 hover:border-indigo-400 dark:border-gray-700">
              <input type="radio" checked={poolMode === mode} onChange={() => setPoolMode(mode)} />
              <span className="font-medium">{label}</span>
              <span className="ml-auto text-sm text-gray-400">{hint}</span>
            </label>
          ))}
          <div className="mt-4 text-sm leading-6 text-gray-500">
            规则：取 {QUIZ_WORD_COUNT} 个词（错词优先），每个词四种题型各考一遍，共 {QUIZ_WORD_COUNT * 4} 题乱序出题（看词选义 / 听音选义 / 看义选词 / 听音拼词）；干扰项优先取同首字母单词；答错的题会重新排回队列，本轮内必须再做对一遍。<b>四种题型全部一次答对</b>的词加入「学会的单词本」，答错过的词记入错题本；每次测验都会保存到本地测验记录。
          </div>
          <button className="mt-5 w-full rounded-lg bg-indigo-500 py-3 font-medium text-white transition hover:bg-indigo-600" onClick={startQuiz}>
            开始测验
          </button>
        </div>
      )}

      {phase === 'running' && current && (
        <div>
          <div className="mb-3 flex items-center justify-between text-sm text-gray-400">
            <span>
              第 {qIndex + 1} / {queue.length} 题（累计作答 {totalAttempts} 次）
            </span>
            <span className="rounded bg-indigo-100 px-2 py-0.5 text-indigo-500 dark:bg-indigo-900">{TYPE_LABEL[current.type]}</span>
            <span className="hidden text-xs text-gray-300 sm:inline">快捷键：1~4 选择 · 作答后 Enter 下一题</span>
          </div>
          <div className="mb-6 h-1.5 w-full rounded bg-gray-200 dark:bg-gray-700">
            <div className="h-full rounded bg-indigo-500 transition-all" style={{ width: `${(qIndex / queue.length) * 100}%` }} />
          </div>
          <QuizQuestion
            key={qIndex}
            q={current}
            pool={optionsPool}
            selectedName={selectedName}
            answered={answered}
            inputValue={inputValue}
            onInput={setInputValue}
            onChoice={(w) => submitChoice(current, w)}
            onSubmitInput={() => submitInput(current)}
          />
          {answered !== null && (
            <div className={`mt-6 rounded-xl border p-4 ${answered ? 'border-green-300 bg-green-50 dark:bg-green-900/20' : 'border-red-300 bg-red-50 dark:bg-red-900/20'}`}>
              {answered ? (
                <div className="flex items-center gap-2 font-medium text-green-600">
                  <IconCheck className="h-5 w-5" /> 回答正确！
                </div>
              ) : (
                <div>
                  <div className="mb-2 flex items-center gap-2 font-medium text-red-500">
                    <IconX className="h-5 w-5" /> 答错了，正确答案是：
                  </div>
                  <div className="text-xl font-bold">{current.word.name}</div>
                  {current.word.usphone && <div className="text-sm text-gray-500">/ {current.word.usphone} /</div>}
                  <div className="mt-1 text-gray-700 dark:text-gray-300">{current.word.trans.join('；')}</div>
                  <div className="mt-3 text-xs text-gray-400">这道题已重新排回队列，稍后会再考你一次（已记入错题本）</div>
                </div>
              )}
              <button className="mt-4 w-full rounded-lg bg-indigo-500 py-2.5 text-white hover:bg-indigo-600" onClick={nextQuestion}>
                {qIndex + 1 >= queue.length ? '查看结算 →' : '下一题 →'}
              </button>
            </div>
          )}
        </div>
      )}

      {phase === 'summary' && (
        <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-gray-800">
          <div className="mb-1 text-center text-lg font-bold">测验完成</div>
          <div className="mb-6 text-center text-sm text-gray-400">
            用时 {fmtTime(endTime - startTime)} · 累计作答 {totalAttempts} 次 · 本轮错词 {lastWrongWords.length} 个
          </div>
          <table className="mb-6 w-full border-collapse text-sm">
            <thead>
              <tr className="text-left text-gray-400">
                <th className="border-b border-gray-200 pb-2 dark:border-gray-700">题型</th>
                <th className="border-b border-gray-200 pb-2 dark:border-gray-700">作答次数</th>
                <th className="border-b border-gray-200 pb-2 dark:border-gray-700">首次答对</th>
                <th className="border-b border-gray-200 pb-2 dark:border-gray-700">首次正确率</th>
              </tr>
            </thead>
            <tbody>
              {ALL_TYPES.map((t) => {
                const s = stats[t]
                const rate = s.attempts === 0 ? null : Math.round((s.firstCorrect / s.attempts) * 100)
                return (
                  <tr key={t}>
                    <td className="border-b border-gray-100 py-2 dark:border-gray-700">
                      {TYPE_LABEL[t]}（{t}）
                    </td>
                    <td className="border-b border-gray-100 py-2 dark:border-gray-700">{s.attempts}</td>
                    <td className="border-b border-gray-100 py-2 dark:border-gray-700">{s.firstCorrect}</td>
                    <td className={`border-b border-gray-100 py-2 dark:border-gray-700 ${rate === null ? 'text-gray-300' : rate >= 80 ? 'text-green-600' : 'text-orange-500'}`}>{rate === null ? '—' : `${rate}%`}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="mb-6 text-center text-sm text-gray-500">
            总体首次正确率：
            <b className={totalAttempts && totalFirstCorrect / totalAttempts >= 0.8 ? 'text-green-600' : 'text-orange-500'}>{totalAttempts ? `${Math.round((totalFirstCorrect / totalAttempts) * 100)}%` : '—'}</b>
          </div>
          <div className="mb-6 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-500 dark:border-gray-700 dark:bg-gray-700/40 dark:text-gray-300">
          本次结果已保存到本地：<b className="text-green-600">{graduatedWords.length} 词</b>加入学会的单词本，<b className="text-red-500">{lastWrongWords.length} 词</b>留在错题本。可在「新学 → 单词本与测验记录」里查看。
        </div>
        {graduatedWords.length > 0 && (
            <div className="mb-6 rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-700 dark:border-green-700 dark:bg-green-900/20 dark:text-green-300">
              🎉 <b>已加入学会的单词本</b>（四种题型全部一次答对，共 {graduatedWords.length} 词，已同时移出错题本）：
              <span className="font-mono">{graduatedWords.join('、')}</span>
            </div>
          )}
          {Object.keys(wrongDetail).length > 0 && (
            <div className="mb-6">
              <div className="mb-2 font-medium text-red-500">❌ 错词详情（共 {Object.keys(wrongDetail).length} 词 · 已自动加入记忆曲线复习队列，明天开始复习）</div>
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="text-left text-gray-400">
                    <th className="border-b border-gray-200 pb-2 dark:border-gray-700">单词</th>
                    <th className="border-b border-gray-200 pb-2 dark:border-gray-700">释义</th>
                    <th className="border-b border-gray-200 pb-2 text-center dark:border-gray-700">看词选义</th>
                    <th className="border-b border-gray-200 pb-2 text-center dark:border-gray-700">听音选义</th>
                    <th className="border-b border-gray-200 pb-2 text-center dark:border-gray-700">看义选词</th>
                    <th className="border-b border-gray-200 pb-2 text-center dark:border-gray-700">听音拼词</th>
                    <th className="border-b border-gray-200 pb-2 text-center dark:border-gray-700">合计</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.values(wrongDetail)
                    .sort((a, b) => b.total - a.total)
                    .map((e) => (
                      <tr key={e.word.name}>
                        <td className="border-b border-gray-100 py-2 font-mono font-medium dark:border-gray-700">{e.word.name}</td>
                        <td className="max-w-[220px] truncate border-b border-gray-100 py-2 text-gray-500 dark:border-gray-700">{Array.isArray(e.word.trans) ? e.word.trans.join('；') : ''}</td>
                        {ALL_TYPES.map((t) => (
                          <td key={t} className={`border-b border-gray-100 py-2 text-center dark:border-gray-700 ${e.counts[t] > 0 ? 'font-medium text-red-500' : 'text-gray-300'}`}>
                            {e.counts[t] || '·'}
                          </td>
                        ))}
                        <td className="border-b border-gray-100 py-2 text-center font-bold text-red-500 dark:border-gray-700">{e.total}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex gap-3">
            <button className="flex-1 rounded-lg bg-indigo-500 py-3 font-medium text-white hover:bg-indigo-600" onClick={replay}>
              再来一轮{lastWrongWords.length ? '（错词优先）' : ''}
            </button>
            <button className="flex-1 rounded-lg border border-gray-300 py-3 hover:border-indigo-400" onClick={() => setPhase('setup')}>
              调整词池
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/* ====== 单道题渲染（导出供复习小测复用） ====== */
export function QuizQuestion({
  q,
  pool,
  selectedName,
  answered,
  inputValue,
  onInput,
  onChoice,
  onSubmitInput,
}: {
  q: QItem
  pool: Word[]
  selectedName: string | null
  answered: null | boolean
  inputValue: string
  onInput: (v: string) => void
  onChoice: (w: Word) => void
  onSubmitInput: () => void
}) {
  const { play } = usePronunciationSound(q.word.name)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (q.type === 'B' || q.type === 'D') {
      const timer = setTimeout(() => play(), 300)
      return () => clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  useEffect(() => {
    if (q.type === 'D' && answered === null) inputRef.current?.focus()
  }, [q, answered])

  const meaningText = (w: Word) => (Array.isArray(w.trans) ? w.trans.slice(0, 2).join('；') : String(w.trans ?? ''))
  const options = useMemo(() => buildOptions(q, pool), [q, pool])

  /* 键盘快捷键：1~4 直接选择选项（选择题、未作答时） */
  useEffect(() => {
    if (q.type === 'D' || answered !== null) return
    const onKey = (e: KeyboardEvent) => {
      const idx = ['1', '2', '3', '4'].indexOf(e.key)
      if (idx >= 0 && options[idx]) {
        e.preventDefault()
        onChoice(options[idx])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [q.type, answered, options, onChoice])

  const optionCls = (w: Word) => {
    const isAnswer = w.name === q.word.name
    const chosen = selectedName === w.name
    let cls = 'border-gray-200 dark:border-gray-600 hover:border-indigo-400'
    if (answered !== null) {
      if (isAnswer) cls = 'border-green-400 bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300'
      else if (chosen) cls = 'border-red-400 bg-red-50 text-red-600 line-through dark:bg-red-900/30'
      else cls = 'border-gray-100 opacity-50 dark:border-gray-700'
    }
    return cls
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-gray-800">
      {q.type === 'A' && (
        <div className="mb-6 text-center">
          <div className="text-4xl font-bold tracking-wide">{q.word.name}</div>
          <button className="mx-auto mt-3 flex items-center gap-1 text-sm text-indigo-500 hover:underline" onClick={() => play()}>
            <IconSpeaker className="h-4 w-4" /> 再听一遍
          </button>
          <div className="mt-2 text-xs text-gray-400">选出正确的中文释义</div>
        </div>
      )}
      {q.type === 'B' && (
        <div className="mb-6 text-center">
          <button className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-indigo-500 text-white shadow hover:bg-indigo-600" onClick={() => play()} title="重听">
            <IconSpeaker className="h-7 w-7" />
          </button>
          {answered !== null && <div className="mt-3 text-xl font-bold">{q.word.name}</div>}
          <div className="mt-2 text-xs text-gray-400">听发音，选出正确的中文释义（不显示拼写）</div>
        </div>
      )}
      {q.type === 'C' && (
        <div className="mb-6 text-center">
          <div className="text-xl font-medium">{meaningText(q.word)}</div>
          <div className="mt-2 text-xs text-gray-400">选出对应的英文单词</div>
        </div>
      )}
      {q.type === 'D' && (
        <div className="mb-6 text-center">
          <button className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-indigo-500 text-white shadow hover:bg-indigo-600" onClick={() => play()} title="重听">
            <IconSpeaker className="h-7 w-7" />
          </button>
          <div className="mt-3 text-lg text-gray-600 dark:text-gray-300">{meaningText(q.word)}</div>
          {answered === false && <div className="mt-2 text-xl font-bold text-green-600">正确拼写：{q.word.name}</div>}
          <div className="mt-2 text-xs text-gray-400">听发音，拼写出这个单词</div>
        </div>
      )}

      {q.type !== 'D' && (
        <div className="grid grid-cols-2 gap-3">
          {options.map((w, idx) => (
            <button key={w.name + '#' + idx} disabled={answered !== null} onClick={() => onChoice(w)} className={`rounded-lg border-2 px-4 py-3 text-left transition ${optionCls(w)}`}>
              <span className="mr-2 text-gray-400">{['A', 'B', 'C', 'D'][idx]}.</span>
              {q.type === 'C' ? <span className="font-mono text-lg">{w.name}</span> : <span>{meaningText(w)}</span>}
            </button>
          ))}
        </div>
      )}

      {q.type === 'D' && (
        <div>
          <input
            ref={inputRef}
            type="text"
            value={inputValue}
            disabled={answered !== null}
            onChange={(e) => onInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && inputValue.trim()) {
                // 同一次回车只提交答案，不能再触发页面级的“下一题”。
                e.preventDefault()
                e.stopPropagation()
                onSubmitInput()
              }
            }}
            placeholder="输入单词后按回车"
            className={`w-full rounded-lg border-2 px-4 py-3 text-center text-2xl outline-none ${
              answered === null ? 'border-gray-200 focus:border-indigo-400 dark:border-gray-600' : answered ? 'border-green-400 bg-green-50' : 'border-red-400 bg-red-50'
            }`}
          />
          {answered === null && (
            <button className="mt-4 w-full rounded-lg bg-indigo-500 py-2.5 text-white hover:bg-indigo-600 disabled:opacity-40" disabled={!inputValue.trim()} onClick={onSubmitInput}>
              提交（Enter）
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/* 干扰项：同首字母优先 */
function buildOptions(q: QItem, pool: Word[]): Word[] {
  const others = pool.filter((w) => w.name !== q.word.name)
  if (others.length < 3) return [q.word]
  if (q.type === 'C') {
    const sameFirst = shuffleArr(others.filter((w) => (w.name[0] || '').toLowerCase() === (q.word.name[0] || '').toLowerCase()))
    const rest = shuffleArr(others.filter((w) => !sameFirst.includes(w)))
    return shuffleArr([q.word, ...[...sameFirst, ...rest].slice(0, 3)])
  }
  const answerTrans = Array.isArray(q.word.trans) ? (q.word.trans[0] ?? '') : ''
  const distinct = others.filter((w) => Array.isArray(w.trans) && w.trans.length > 0 && (w.trans[0] ?? '') !== answerTrans)
  const fallback = distinct.length >= 3 ? distinct : shuffleArr(others)
  const sameFirst = shuffleArr(fallback.filter((w) => (w.name[0] || '').toLowerCase() === (q.word.name[0] || '').toLowerCase()))
  const rest = shuffleArr(fallback.filter((w) => !sameFirst.includes(w)))
  const distractors = [...sameFirst, ...rest].slice(0, 3)
  return shuffleArr([q.word, ...distractors])
}
