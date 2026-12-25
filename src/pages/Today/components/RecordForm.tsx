import { useState } from 'react'
import { idDictionaryMap } from '@/resources/dictionary'
import type { DailyRecord, RecordCategory } from '@/store/review'

export const CATEGORIES: RecordCategory[] = ['单词', '听力', '口语', '技术日记', '测验', '其他']

export interface RecordValues {
  date: string
  category: RecordCategory
  content: string
  count: number
  dictId?: string
  chapter?: number
}

const inputCls = 'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700'
const selectCls = 'rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-700'

/** 学习记录表单：新增与编辑共用。日期、类别、内容、数量；类别为「单词」时可关联辞书章节 */
export default function RecordForm({
  initial,
  defaultDate,
  defaultDictId,
  defaultChapter,
  submitText,
  onSubmit,
  onCancel,
}: {
  initial?: DailyRecord
  defaultDate: string
  defaultDictId: string
  defaultChapter: number
  submitText: string
  onSubmit: (values: RecordValues) => void
  onCancel?: () => void
}) {
  const [date, setDate] = useState(initial?.date ?? defaultDate)
  const [category, setCategory] = useState<RecordCategory>(initial?.category ?? '单词')
  const [content, setContent] = useState(initial?.content ?? '')
  const [count, setCount] = useState(String(initial?.count ?? 20))
  const [dictId, setDictId] = useState(initial?.dictId ?? defaultDictId)
  const [chapter, setChapter] = useState(initial?.chapter ?? defaultChapter)

  const chapterCount = idDictionaryMap[dictId]?.chapterCount ?? 1

  const submit = () => {
    if (!content.trim()) return
    const values: RecordValues = {
      date,
      category,
      content: content.trim(),
      count: Math.max(1, parseInt(count, 10) || 1),
    }
    if (category === '单词') {
      values.dictId = dictId
      values.chapter = Math.min(chapter, chapterCount - 1)
    }
    onSubmit(values)
    if (!initial) {
      setContent('')
      setCount('20')
    }
  }

  return (
    <div className="mb-4 rounded-lg border border-indigo-100 bg-indigo-50/40 p-3 dark:border-indigo-900 dark:bg-indigo-900/20">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-sm text-gray-500 dark:text-gray-400">
          日期
          <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <select className={selectCls} value={category} onChange={(e) => setCategory(e.target.value as RecordCategory)} title="类别">
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {category === '单词' && (
          <>
            <select className={selectCls} value={dictId} onChange={(e) => setDictId(e.target.value)} title="关联辞书">
              {Object.values(idDictionaryMap).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select className={selectCls} value={Math.min(chapter, chapterCount - 1)} onChange={(e) => setChapter(Number(e.target.value))} title="关联章节">
              {Array.from({ length: chapterCount }, (_, i) => (
                <option key={i} value={i}>
                  第 {i + 1} 章
                </option>
              ))}
            </select>
          </>
        )}
        <label className="ml-auto flex items-center gap-1 text-sm text-gray-500 dark:text-gray-400">
          数量
          <input className={`${inputCls} w-20`} value={count} onChange={(e) => setCount(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
        </label>
      </div>
      <textarea
        className={`${inputCls} w-full`}
        rows={3}
        placeholder={'学了什么？支持多行段落，换行会保留\n例如：\n今天学了 fuse 词族\nprobe packets / connection attempt\n口语：all ears, spot on'}
        value={content}
        onChange={(e) => setContent(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            submit()
          }
        }}
      />
      <div className="mt-2 flex items-center gap-2">
        <button className="rounded-lg bg-indigo-500 px-4 py-2 text-sm text-white hover:bg-indigo-600 disabled:opacity-40" disabled={!content.trim()} onClick={submit} title="快捷键 Ctrl+Enter">
          {submitText}
        </button>
        {onCancel && (
          <button className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-500 hover:border-indigo-400 dark:border-gray-600" onClick={onCancel}>
            取消
          </button>
        )}
        <span className="text-xs text-gray-400">Ctrl + Enter 快速提交</span>
      </div>
    </div>
  )
}
