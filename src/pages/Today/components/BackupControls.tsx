import { useRef } from 'react'
import type { ILearnedWord, IQuizRecord } from '@/utils/db/record'
import { db } from '@/utils/db'
import type { DailyRecord, ReviewItem } from '@/store/review'

export interface BackupData {
  reviewItems: ReviewItem[]
  dailyRecords: DailyRecord[]
  /** 学会的单词本（本地数据库，可选：旧备份文件里没有） */
  learnedWords?: ILearnedWord[]
  /** 每次测验记录（本地数据库，可选） */
  quizRecords?: IQuizRecord[]
}

/** 从浏览器本地数据库读取单词本与测验记录，随备份一起导出 */
async function downloadBackup(reviewItems: ReviewItem[], dailyRecords: DailyRecord[], onDone: () => void) {
  let learnedWords: ILearnedWord[] = []
  let quizRecords: IQuizRecord[] = []
  try {
    ;[learnedWords, quizRecords] = await Promise.all([db.learnedWords.toArray(), db.quizRecords.toArray()])
  } catch (e) {
    console.error('读取本地单词本失败:', e)
  }
  const data = { version: 2, exportedAt: new Date().toISOString(), reviewItems, dailyRecords, learnedWords, quizRecords }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const d = new Date()
  a.href = url
  a.download = `study-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`
  a.click()
  URL.revokeObjectURL(url)
  const now = Date.now()
  localStorage.setItem('wbLastBackupAt', String(now))
  onDone()
}

function readBackup(file: File, onImport: (data: BackupData) => void) {
  void file.text().then((txt) => {
    try {
      const data = JSON.parse(txt)
      if (!Array.isArray(data.reviewItems) || !Array.isArray(data.dailyRecords)) throw new Error('文件里缺少 reviewItems / dailyRecords 字段')
      onImport(data)
    } catch (e) {
      window.alert('导入失败：' + (e as Error).message)
    }
  })
}

/** 导入时把单词本与测验记录写回本地数据库（先清空再写入；旧备份没有这两项则保持现状） */
export async function restoreWordBooks(learnedWords: ILearnedWord[], quizRecords: IQuizRecord[]): Promise<{ learned: number; quizzes: number }> {
  await db.transaction('rw', db.learnedWords, db.quizRecords, async () => {
    await db.learnedWords.clear()
    await db.quizRecords.clear()
    if (learnedWords.length > 0) await db.learnedWords.bulkAdd(learnedWords.map((w) => ({ ...w, word: w.word.trim().toLowerCase() })))
    if (quizRecords.length > 0) await db.quizRecords.bulkAdd(quizRecords.map(({ id: _id, ...rest }) => rest))
  })
  return { learned: learnedWords.length, quizzes: quizRecords.length }
}

/** 导出 / 导入两个按钮（放在页头顶栏） */
export function BackupButtons({ reviewItems, dailyRecords, onImport, onExported }: { reviewItems: ReviewItem[]; dailyRecords: DailyRecord[]; onImport: (data: BackupData) => void; onExported: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null)
  return (
    <div className="flex items-center gap-2">
      <button className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-500 hover:border-indigo-400 dark:border-gray-600" onClick={() => void downloadBackup(reviewItems, dailyRecords, onExported)} title="下载全部数据（学习记录、复习队列、单词本、测验记录）">
        ⬇ 导出备份
      </button>
      <button className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-500 hover:border-indigo-400 dark:border-gray-600" onClick={() => fileRef.current?.click()} title="从备份 JSON 恢复">
        ⬆ 导入
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) readBackup(f, onImport)
          e.target.value = ''
        }}
      />
    </div>
  )
}

/** 超过 7 天（或从未）备份时的提醒条，点击即导出 */
export function BackupReminder({ reviewItems, dailyRecords, lastBackupAt, onExport }: { reviewItems: ReviewItem[]; dailyRecords: DailyRecord[]; lastBackupAt: number; onExport: () => void }) {
  const backupDays = lastBackupAt ? Math.floor((Date.now() - lastBackupAt) / 86400000) : null
  const needBackup = (backupDays !== null && backupDays >= 7) || (backupDays === null && (dailyRecords.length > 0 || reviewItems.length > 0))
  if (!needBackup) return null
  return (
    <button
      className="mb-6 flex w-full items-center justify-between rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-left text-sm text-amber-700 transition hover:border-amber-400 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
      onClick={() => void downloadBackup(reviewItems, dailyRecords, onExport)}
    >
      <span>💾 {backupDays === null ? '还没有导出过备份' : `已经 ${backupDays} 天没有备份了`}——学习数据只存在浏览器里，清缓存会丢，建议立即导出</span>
      <span className="shrink-0 font-medium">⬇ 立即备份</span>
    </button>
  )
}
