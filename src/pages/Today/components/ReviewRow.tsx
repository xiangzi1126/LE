import { useState } from 'react'
import { effectiveNodes, todayStr, type ReviewItem } from '@/store/review'

export const STAGE_LABEL = ['新词', '第1轮', '第2轮', '第3轮', '第4轮', '第5轮']

/** 单条复习项：整行可点击展开详情；辞书章节项用小测复习，其余项直接标记记住了/忘了 */
export default function ReviewRow({
  item,
  actionable,
  status,
  onMark,
  onDelete,
  onQuiz,
  onMiniQuiz,
}: {
  item: ReviewItem
  /** 是否可以复习（到期且当前查看的就是它的应复习日） */
  actionable: boolean
  /** 指定日期的复习结果：通过 / 未通过；不传表示尚未复习 */
  status?: 'ok' | 'again'
  onMark: (id: string, ok: boolean) => void
  onDelete: (id: string) => void
  onQuiz: (item: ReviewItem, chapter: number) => void
  onMiniQuiz: (item: ReviewItem) => void
}) {
  const [open, setOpen] = useState(false)
  const today = todayStr()
  const nodes = effectiveNodes(item, today)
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
            {canQuiz && <span className="shrink-0 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] text-indigo-400 dark:bg-indigo-900/50">可小测</span>}
            {status === 'ok' && <span className="shrink-0 rounded bg-green-100 px-1.5 py-0.5 text-[10px] text-green-600 dark:bg-green-900/50 dark:text-green-300">✓ 已复习</span>}
            {status === 'again' && <span className="shrink-0 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] text-orange-600 dark:bg-orange-900/50 dark:text-orange-300">↺ 未通过，待重测</span>}
            {!status && item.nextDate > today && <span className="shrink-0 text-[10px] text-gray-300">未到期</span>}
          </div>
          <div className="truncate text-xs text-gray-400">
            {item.trans} · {STAGE_LABEL[Math.min(item.stage, 5)]}复习 · 学习 {item.studyDate ?? '—'} · 下次 {item.nextDate}
          </div>
        </div>
        {!status && actionable && item.dictId && (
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
        {!status && actionable && !item.dictId && (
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
        {!status && actionable && (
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
              <button className="rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-600" onClick={() => onQuiz(item, parsedChapter)}>
                🎯 直接测验：第 {parsedChapter + 1} 章（4 题型 × 该章词）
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
