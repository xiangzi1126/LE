import { useEffect, useRef, useState } from 'react'
import { useAtom } from 'jotai'
import { CHAPTER_LENGTH } from '@/constants'
import { idDictionaryMap } from '@/resources/dictionary'
import { db } from '@/utils/db'
import { WordRecord } from '@/utils/db/record'
import { wordListFetcher } from '@/utils/wordListFetcher'
import type { Word } from '@/typings'
import { QuizQuestion, type QItem, type QuizType } from '@/pages/Quiz'
import { quizHistoryAtom, todayStr, uid, type ReviewItem } from '@/store/review'

const TYPES: QuizType[] = ['A', 'B', 'C', 'D']
const QUIZ_LEN = 8
const EMPTY_STATS: Record<QuizType, { attempts: number; firstCorrect: number }> = {
  A: { attempts: 0, firstCorrect: 0 },
  B: { attempts: 0, firstCorrect: 0 },
  C: { attempts: 0, firstCorrect: 0 },
  D: { attempts: 0, firstCorrect: 0 },
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/**
 * 复习小测弹窗：从复习项关联的辞书章节抽最多 8 词，每词随机一种题型。
 * 规则：全部首答正确才算复习通过（晋级下一轮）；任何一题答错 → 复习失败，回到第 1 轮。
 */
export default function ReviewQuizModal({ item, onClose, onResult }: { item: ReviewItem; onClose: () => void; onResult: (passed: boolean) => void }) {
  const [queue, setQueue] = useState<QItem[]>([])
  const [optionsPool, setOptionsPool] = useState<Word[]>([])
  const [loadError, setLoadError] = useState('')
  const [idx, setIdx] = useState(0)
  const [answered, setAnswered] = useState<null | boolean>(null)
  const [selectedName, setSelectedName] = useState<string | null>(null)
  const [inputValue, setInputValue] = useState('')
  const [wrongCount, setWrongCount] = useState(0)
  const [wrongNames, setWrongNames] = useState<string[]>([])
  const [stats, setStats] = useState(EMPTY_STATS)
  const [finished, setFinished] = useState(false)
  const [, setQuizHistory] = useAtom(quizHistoryAtom)
  const startRef = useRef(Date.now())
  const savedRef = useRef(false)

  /* 加载复习项对应的单词：优先按章节切片，否则按 words 名单过滤 */
  useEffect(() => {
    void (async () => {
      try {
        const dict = item.dictId ? idDictionaryMap[item.dictId] : undefined
        if (!dict) {
          setLoadError('这条复习项没有关联辞书，无法小测（可手动点记住了/忘了）')
          return
        }
        const book: Word[] = await wordListFetcher(dict.url)
        setOptionsPool(book)
        let candidates: Word[]
        if (item.chapter != null) {
          candidates = book.slice(item.chapter * CHAPTER_LENGTH, (item.chapter + 1) * CHAPTER_LENGTH)
        } else if (item.words && item.words.length > 0) {
          const names = new Set(item.words)
          candidates = book.filter((w) => names.has(w.name))
        } else {
          candidates = book
        }
        const valid = candidates.filter((w) => w.name && Array.isArray(w.trans) && w.trans.length > 0)
        if (valid.length === 0) {
          setLoadError('没有可测验的单词')
          return
        }
        const picked = shuffle(valid).slice(0, QUIZ_LEN)
        setQueue(shuffle(picked.map((word) => ({ word, type: TYPES[Math.floor(Math.random() * TYPES.length)] }))))
      } catch (e) {
        console.error(e)
        setLoadError('词库加载失败，请重试')
      }
    })()
  }, [item])

  const current: QItem | undefined = queue[idx]
  const passed = wrongCount === 0

  const handleResult = (correct: boolean) => {
    if (!current) return
    setAnswered(correct)
    setStats((s) => ({ ...s, [current.type]: { attempts: s[current.type].attempts + 1, firstCorrect: s[current.type].firstCorrect + (correct ? 1 : 0) } }))
    if (!correct) {
      setWrongCount((c) => c + 1)
      setWrongNames((n) => (n.includes(current.word.name) ? n : [...n, current.word.name]))
      try {
        void db.wordRecords.add(new WordRecord(current.word.name, item.dictId ?? '', item.chapter ?? 0, [], 1, {}))
      } catch (e) {
        console.error(e)
      }
    }
  }

  const finish = () => {
    setFinished(true)
    if (savedRef.current) return
    savedRef.current = true
    // 成绩快照（每周复盘）
    setQuizHistory((h) => [
      ...h,
      {
        id: uid(),
        date: todayStr(),
        dictId: item.dictId ?? '',
        dictName: item.dictId ? idDictionaryMap[item.dictId]?.name ?? item.dictId : '',
        source: `复习小测 · ${item.group ?? item.content.slice(0, 12)}`,
        stats,
        graduated: [],
        wrongWords: wrongNames,
        durationMs: Date.now() - startRef.current,
        createdAt: Date.now(),
      },
    ])
  }

  const next = () => {
    if (idx + 1 >= queue.length) {
      finish()
      return
    }
    setIdx((i) => i + 1)
    setAnswered(null)
    setSelectedName(null)
    setInputValue('')
  }

  /* Enter 下一题 */
  useEffect(() => {
    if (answered === null || finished) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        next()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="max-h-[92vh] w-[min(94vw,680px)] overflow-y-auto rounded-2xl bg-white p-6 shadow-xl dark:bg-gray-800" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <div className="text-lg font-bold text-indigo-500">🧪 复习小测</div>
            <div className="max-w-[420px] truncate text-xs text-gray-400">{item.content}</div>
          </div>
          <button className="text-gray-300 hover:text-gray-500" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-600 dark:bg-amber-900/20">
          规则：随机抽 {Math.min(QUIZ_LEN, queue.length) || QUIZ_LEN} 词，四种题型随机；<b>全部一次答对</b>才算复习通过晋级下一轮，答错任何一题 → 回到第 1 轮重新复习
        </div>

        {loadError && (
          <div className="py-8 text-center text-sm text-gray-400">
            {loadError}
            <div className="mt-4">
              <button className="rounded-lg bg-indigo-500 px-4 py-2 text-sm text-white" onClick={onClose}>
                关闭
              </button>
            </div>
          </div>
        )}

        {!loadError && !finished && queue.length === 0 && <div className="py-8 text-center text-sm text-gray-400">题目准备中…</div>}

        {!loadError && !finished && current && (
          <div>
            <div className="mb-3 flex items-center justify-between text-sm text-gray-400">
              <span>
                第 {idx + 1} / {queue.length} 题 · 已答错 {wrongCount} 题
              </span>
              <span className="text-xs text-gray-300">1~4 选择 · Enter 下一题</span>
            </div>
            <QuizQuestion
              key={idx}
              q={current}
              pool={optionsPool}
              selectedName={selectedName}
              answered={answered}
              inputValue={inputValue}
              onInput={setInputValue}
              onChoice={(w) => {
                setSelectedName(w.name)
                handleResult(w.name === current.word.name)
              }}
              onSubmitInput={() => handleResult(inputValue.trim().toLowerCase() === current.word.name.trim().toLowerCase())}
            />
            {answered !== null && (
              <div className={`mt-4 rounded-xl border p-4 ${answered ? 'border-green-300 bg-green-50 dark:bg-green-900/20' : 'border-red-300 bg-red-50 dark:bg-red-900/20'}`}>
                <div className={answered ? 'text-green-600' : 'text-red-500'}>{answered ? '✓ 正确' : `✗ 答错了，正确答案：${current.word.name}（${current.word.trans.join('；')}）——本题已判复习不通过`}</div>
                <button className="mt-3 w-full rounded-lg bg-indigo-500 py-2 text-white hover:bg-indigo-600" onClick={next}>
                  {idx + 1 >= queue.length ? '查看结果 →' : '下一题 →'}
                </button>
              </div>
            )}
          </div>
        )}

        {finished && (
          <div className="py-6 text-center">
            <div className={`text-2xl font-bold ${passed ? 'text-green-500' : 'text-red-500'}`}>{passed ? '🎉 全部答对，复习通过！' : '未通过：有答错的题'}</div>
            <div className="mt-3 text-sm text-gray-500">
              共 {queue.length} 题 · 答错 {wrongCount} 题{!passed && wrongNames.length > 0 && `（${wrongNames.join('、')} 已记入错题本）`}
            </div>
            <div className="mt-2 text-sm text-gray-400">{passed ? '本批次晋级下一轮复习，节点已按记忆曲线更新' : '本批次回到第 1 轮，明天重新复习'}</div>
            <button className="mt-6 w-full rounded-lg bg-indigo-500 py-3 font-medium text-white hover:bg-indigo-600" onClick={() => onResult(passed)}>
              {passed ? '完成复习 ✓' : '知道了，明天再来'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
