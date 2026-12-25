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
const QUIZ_SIZE = 10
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

function makeQueue(words: Word[]): QItem[] {
  return shuffle(words.map((word) => ({ word, type: TYPES[Math.floor(Math.random() * TYPES.length)] })))
}

/**
 * 复习小测弹窗：覆盖复习项中的全部单词，每批最多 10 词，每词随机一种题型。
 * 当前批全部首答正确才进入下一批；答错可立即重测。当天最终未全部通过则回到第 1 轮。
 */
export default function ReviewQuizModal({ item, onClose, onResult }: { item: ReviewItem; onClose: () => void; onResult: (passed: boolean) => void }) {
  const [batches, setBatches] = useState<Word[][]>([])
  const [batchIdx, setBatchIdx] = useState(0)
  const [attempt, setAttempt] = useState(1)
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
  const hadFailureRef = useRef(false)

  const totalWords = batches.reduce((sum, batch) => sum + batch.length, 0)
  const current: QItem | undefined = queue[idx]
  const passed = wrongCount === 0
  const allPassed = finished && passed && batchIdx === batches.length - 1

  /* 加载复习项对应的全部单词：优先按章节切片，否则按 words 名单过滤 */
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
        const shuffled = shuffle(valid)
        const chunks: Word[][] = []
        for (let i = 0; i < shuffled.length; i += QUIZ_SIZE) chunks.push(shuffled.slice(i, i + QUIZ_SIZE))
        setBatches(chunks)
        setQueue(makeQueue(chunks[0]))
      } catch (e) {
        console.error(e)
        setLoadError('词库加载失败，请重试')
      }
    })()
  }, [item])

  const startBatch = (nextBatchIdx: number, nextAttempt: number) => {
    setBatchIdx(nextBatchIdx)
    setAttempt(nextAttempt)
    setQueue(makeQueue(batches[nextBatchIdx]))
    setIdx(0)
    setAnswered(null)
    setSelectedName(null)
    setInputValue('')
    setWrongCount(0)
    setWrongNames([])
    setStats(EMPTY_STATS)
    setFinished(false)
    savedRef.current = false
    startRef.current = Date.now()
  }

  const handleResult = (correct: boolean) => {
    if (!current || answered !== null) return
    setAnswered(correct)
    setStats((s) => ({ ...s, [current.type]: { attempts: s[current.type].attempts + 1, firstCorrect: s[current.type].firstCorrect + (correct ? 1 : 0) } }))
    if (!correct) {
      hadFailureRef.current = true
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
    // 每一批的每次作答都单独保存，weekly 复盘能看到重测后的进步。
    setQuizHistory((h) => [
      ...h,
      {
        id: uid(),
        date: todayStr(),
        dictId: item.dictId ?? '',
        dictName: item.dictId ? idDictionaryMap[item.dictId]?.name ?? item.dictId : '',
        source: `复习小测 · ${item.group ?? item.content.slice(0, 12)} · 第${batchIdx + 1}/${batches.length}批 · 第${attempt}次`,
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

  const handleClose = () => {
    if (allPassed) {
      onResult(true)
      return
    }
    // 有失败记录且今天尚未全部通过，退出时才重置复习轮次。
    if (hadFailureRef.current) onResult(false)
    else onClose()
  }

  /* Enter 下一题 */
  useEffect(() => {
    if (answered === null || finished) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.defaultPrevented) {
        e.preventDefault()
        next()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={handleClose}>
      <div className="max-h-[92vh] w-[min(94vw,680px)] overflow-y-auto rounded-2xl bg-white p-6 shadow-xl dark:bg-gray-800" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <div className="text-lg font-bold text-indigo-500">🧪 复习小测</div>
            <div className="max-w-[420px] truncate text-xs text-gray-400">{item.content}</div>
          </div>
          <button className="text-gray-300 hover:text-gray-500" onClick={handleClose} aria-label="关闭复习小测">
            ✕
          </button>
        </div>
        <div className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-600 dark:bg-amber-900/20">
          规则：共 {totalWords || '…'} 词，分 {batches.length || '…'} 批，每批最多 {QUIZ_SIZE} 词；当前批<b>全部一次答对</b>才进入下一批。答错可立即重测，今天最终未全部通过则回到第 1 轮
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
                第 {batchIdx + 1} / {batches.length} 批 · 第 {attempt} 次 · 第 {idx + 1} / {queue.length} 题 · 已答错 {wrongCount} 题
              </span>
              <span className="text-xs text-gray-300">1~4 选择 · Enter 下一题</span>
            </div>
            <QuizQuestion
              key={`${batchIdx}-${attempt}-${idx}`}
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
                <div className={answered ? 'text-green-600' : 'text-red-500'}>{answered ? '✓ 正确' : `✗ 答错了，正确答案：${current.word.name}（${current.word.trans.join('；')}）——本批结束后可立即重测`}</div>
                <button className="mt-3 w-full rounded-lg bg-indigo-500 py-2 text-white hover:bg-indigo-600" onClick={next}>
                  {idx + 1 >= queue.length ? '查看本批结果 →' : '下一题 →'}
                </button>
              </div>
            )}
          </div>
        )}

        {finished && (
          <div className="py-6 text-center">
            <div className={`text-2xl font-bold ${passed ? 'text-green-500' : 'text-red-500'}`}>
              {passed ? (allPassed ? '🎉 全部批次通过，复习完成！' : `第 ${batchIdx + 1} 批全部答对！`) : '本批未通过，再测一次'}
            </div>
            <div className="mt-3 text-sm text-gray-500">
              本批 {queue.length} 题 · 答错 {wrongCount} 题{!passed && wrongNames.length > 0 && `（${wrongNames.join('、')} 已记入错题本）`}
            </div>
            <div className="mt-2 text-sm text-gray-400">
              {allPassed
                ? `共 ${totalWords} 词、${batches.length} 批全部通过，本批次晋级下一轮复习`
                : passed
                  ? `还剩 ${batches.length - batchIdx - 1} 批，每批最多 ${QUIZ_SIZE} 词`
                  : '不用等到明天，现在即可重测本批；若今天最终未全部通过，则回到第 1 轮'}
            </div>
            {allPassed ? (
              <button className="mt-6 w-full rounded-lg bg-indigo-500 py-3 font-medium text-white hover:bg-indigo-600" onClick={() => onResult(true)}>
                完成复习 ✓
              </button>
            ) : passed ? (
              <button className="mt-6 w-full rounded-lg bg-indigo-500 py-3 font-medium text-white hover:bg-indigo-600" onClick={() => startBatch(batchIdx + 1, 1)}>
                开始第 {batchIdx + 2} 批 →
              </button>
            ) : (
              <div className="mt-6 space-y-2">
                <button className="w-full rounded-lg bg-indigo-500 py-3 font-medium text-white hover:bg-indigo-600" onClick={() => startBatch(batchIdx, attempt + 1)}>
                  立即重测第 {batchIdx + 1} 批（第 {attempt + 1} 次）
                </button>
                <button className="w-full rounded-lg border border-gray-200 py-2 text-sm text-gray-400 hover:text-gray-600 dark:border-gray-600" onClick={() => onResult(false)}>
                  今天先到这，回到第 1 轮
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
