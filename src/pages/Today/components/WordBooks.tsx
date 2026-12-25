import { useMemo, useState } from 'react'
import { idDictionaryMap } from '@/resources/dictionary'
import { useLearnedWords, useQuizRecords, useWrongWordRecords } from '@/utils/db/wordbook'
import Card from './Card'

type Tab = 'learned' | 'wrong' | 'quiz'

const fmtTime = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** 单词本与测验记录：学会的单词 / 错题本 / 每次测验，数据保存在浏览器本地数据库 */
export default function WordBooks() {
  const [tab, setTab] = useState<Tab>('learned')
  const learned = useLearnedWords()
  const wrongRecords = useWrongWordRecords()
  const quizRecords = useQuizRecords()

  /* 错题本按单词去重（不同词库、多次记录合并为一条，错误次数相加） */
  const wrongWords = useMemo(() => {
    const map = new Map<string, { name: string; dictId: string; count: number }>()
    for (const r of wrongRecords ?? []) {
      const key = r.word.trim().toLowerCase()
      const prev = map.get(key)
      map.set(key, { name: r.word, dictId: r.dict, count: (prev?.count ?? 0) + (r.wrongCount || 0) })
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count)
  }, [wrongRecords])

  const learnedByDate = useMemo(() => {
    const sorted = [...(learned ?? [])]
    return sorted.sort((a, b) => (b.learnedAt || 0) - (a.learnedAt || 0))
  }, [learned])

  const TABS: [Tab, string, number][] = [
    ['learned', '✅ 学会的单词', learned?.length ?? 0],
    ['wrong', '❌ 错题本', wrongWords.length],
    ['quiz', '🧾 测验记录', quizRecords?.length ?? 0],
  ]

  return (
    <Card
      title="📚 单词本与测验记录"
      extra={
        <div className="flex gap-1">
          {TABS.map(([key, label, n]) => (
            <button
              key={key}
              className={`rounded-lg px-3 py-1 text-sm transition ${tab === key ? 'bg-indigo-500 text-white' : 'text-gray-500 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700'}`}
              onClick={() => setTab(key)}
            >
              {label}（{n}）
            </button>
          ))}
        </div>
      }
    >
      {tab === 'learned' && (
        <div>
          <div className="mb-3 text-xs leading-5 text-gray-400">测验中四种题型（看词选义、听音选义、看义选词、听音拼词）全部一次答对的词会进入这里，同一个词只保留一条；之后再答错会移回错题本。</div>
          {learned === undefined ? (
            <div className="text-sm text-gray-400">读取中…</div>
          ) : learnedByDate.length === 0 ? (
            <div className="text-sm text-gray-400">还没有学会的单词，完成一次测验后，四种题型全对的词会自动加入。</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {learnedByDate.map((w) => (
                <span key={w.word + w.dictId} className="rounded-lg border border-green-200 bg-green-50 px-2.5 py-1 text-sm dark:border-green-800 dark:bg-green-900/20" title={`${idDictionaryMap[w.dictId]?.name ?? ''} · ${w.learnedDate} 学会`}>
                  <span className="font-mono font-medium text-green-700 dark:text-green-300">{w.word}</span>
                  {w.trans && <span className="ml-1.5 text-xs text-gray-500 dark:text-gray-400">{w.trans}</span>}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'wrong' && (
        <div>
          <div className="mb-3 text-xs leading-5 text-gray-400">答错过的词会进入错题本，同一个词只保留一条并累计错误次数；在测验里四种题型全部一次答对后移出。</div>
          {wrongRecords === undefined ? (
            <div className="text-sm text-gray-400">读取中…</div>
          ) : wrongWords.length === 0 ? (
            <div className="text-sm text-gray-400">错题本是空的。</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {wrongWords.map((w) => (
                <span key={w.name.toLowerCase()} className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-sm dark:border-red-800 dark:bg-red-900/20" title={idDictionaryMap[w.dictId]?.name ?? ''}>
                  <span className="font-mono font-medium text-red-600 dark:text-red-300">{w.name}</span>
                  <span className="ml-1.5 text-xs text-gray-500 dark:text-gray-400">错 {w.count} 次</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'quiz' && (
        <div>
          <div className="mb-3 text-xs leading-5 text-gray-400">每次测验完成后自动保存一条，记录当次通过和答错的单词。</div>
          {quizRecords === undefined ? (
            <div className="text-sm text-gray-400">读取中…</div>
          ) : quizRecords.length === 0 ? (
            <div className="text-sm text-gray-400">还没有测验记录。</div>
          ) : (
            <div className="space-y-2">
              {quizRecords.slice(0, 30).map((q) => (
                <div key={q.id} className="rounded-lg bg-gray-50 px-3 py-2 text-sm dark:bg-gray-700/50">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-gray-400">{q.date}</span>
                    <span className="rounded bg-indigo-100 px-2 py-0.5 text-xs text-indigo-500 dark:bg-indigo-900">
                      {q.dictName} · {q.source}
                    </span>
                    <span className="text-green-600">通过 {q.passed.length} 词</span>
                    <span className="text-red-500">答错 {q.wrong.length} 词</span>
                    <span className="ml-auto text-xs text-gray-400">
                      作答 {q.attempts} 次 · 用时 {fmtTime(q.durationMs)}
                    </span>
                  </div>
                  {(q.passed.length > 0 || q.wrong.length > 0) && (
                    <div className="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">
                      {q.passed.length > 0 && <span className="mr-3 font-mono text-green-600">{q.passed.join('、')}</span>}
                      {q.wrong.length > 0 && <span className="font-mono text-red-500 line-through decoration-red-300">{q.wrong.join('、')}</span>}
                    </div>
                  )}
                </div>
              ))}
              {quizRecords.length > 30 && <div className="text-xs text-gray-400">仅显示最近 30 次，共 {quizRecords.length} 次。</div>}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
