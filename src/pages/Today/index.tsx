import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAtomValue } from 'jotai'
import { currentChapterAtom, currentDictInfoAtom } from '@/store'
import { calcStreak, todayStr } from '@/store/review'
import { BackupButtons, BackupReminder, type BackupData } from './components/BackupControls'
import PageHeader from './components/PageHeader'
import { useLearnedWords } from '@/utils/db/wordbook'
import { restoreWordBooks } from './components/BackupControls'
import { useStudySync } from './shared'

export default function TodayPage() {
  const today = todayStr()
  const currentDictInfo = useAtomValue(currentDictInfoAtom)
  const currentChapter = useAtomValue(currentChapterAtom)
  const { reviewItems, setReviewItems, dailyRecords, setDailyRecords } = useStudySync()

  /* 累计：有学习记录的天数、连续天数；共学习单词 = 「学会的单词本」里的单词数（本地数据库，按单词去重） */
  const learnedWords = useLearnedWords()
  const { totalDays, streak, totalWords, todayWords } = useMemo(() => {
    const dates = new Set(dailyRecords.map((r) => r.date))
    return {
      totalDays: dates.size,
      streak: calcStreak(dates),
      totalWords: learnedWords?.length ?? 0,
      todayWords: learnedWords?.filter((w) => w.learnedDate === today).length ?? 0,
    }
  }, [dailyRecords, learnedWords, today])

  /* 今日复习：到期未复习 / 已复习（含未通过） */
  const { dueCount, doneCount, queuedCount } = useMemo(() => {
    const done = new Set<string>()
    reviewItems.forEach((i) => (i.history ?? []).forEach((h) => h.date === today && done.add(i.id)))
    return {
      dueCount: reviewItems.filter((i) => i.nextDate <= today).length,
      doneCount: done.size,
      queuedCount: reviewItems.length,
    }
  }, [reviewItems, today])

  const importBackup = async (data: BackupData) => {
    setReviewItems(data.reviewItems)
    setDailyRecords(data.dailyRecords)
    let restored = { learned: 0, quizzes: 0 }
    try {
      if (data.learnedWords || data.quizRecords) restored = await restoreWordBooks(data.learnedWords ?? [], data.quizRecords ?? [])
    } catch (e) {
      console.error('恢复单词本失败:', e)
      window.alert('学习记录和复习项已导入，但单词本、测验记录恢复失败，请重试')
      return
    }
    window.alert(`导入成功：${data.dailyRecords.length} 条学习记录、${data.reviewItems.length} 条复习项、${restored.learned} 个学会的单词、${restored.quizzes} 条测验记录`)
  }
  /* 备份提醒：记录最近一次导出时间 */
  const [lastBackupAt, setLastBackupAt] = useState<number>(() => Number(localStorage.getItem('wbLastBackupAt') ?? 0))

  return (
    <div className="mx-auto mt-10 w-[min(94vw,900px)] pb-24">
      <PageHeader
        title="学习主页"
        right={
          <>
            <Link to="/typing" className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-500 hover:border-indigo-400 dark:border-gray-600">
              ✏️ 打字练习
            </Link>
            <Link to="/quiz" className="rounded-lg bg-indigo-500 px-3 py-1.5 text-sm text-white hover:bg-indigo-600">
              开始测验 →
            </Link>
            <BackupButtons reviewItems={reviewItems} dailyRecords={dailyRecords} onImport={importBackup} onExported={() => setLastBackupAt(Date.now())} />
          </>
        }
      />

      {/* 备份提醒 */}
      <BackupReminder reviewItems={reviewItems} dailyRecords={dailyRecords} lastBackupAt={lastBackupAt} onExport={() => setLastBackupAt(Date.now())} />

      {/* 上：累计学习统计 */}
      <div className="mb-6 grid grid-cols-2 gap-4">
        <StatCard label="已学习" value={totalDays} unit="天" sub={`连续 ${streak} 天`} />
        <StatCard label="共学习单词" value={totalWords} unit="个" sub={learnedWords === undefined ? '读取中…' : `今天学会 ${todayWords} 个`} />
      </div>

      {/* 下：复习 / 新学 */}
      <div className="grid gap-4 md:grid-cols-2">
        <EntryCard
          to="/review"
          tone="purple"
          icon="🧠"
          title="复习"
          desc="今天要复习什么、哪些已完成；按周或按月查看每天的复习任务，条目可直接小测"
          rows={[
            ['今日待复习', `${dueCount} 项`],
            ['今日已复习', `${doneCount} 项`],
            ['复习队列', `${queuedCount} 项`],
          ]}
        />
        <EntryCard
          to="/learn"
          tone="indigo"
          icon="📕"
          title="新学"
          desc="选择辞书与章节开始学习；按周或按月查看每天学了什么，学习记录可添加、修改；学会的单词、错题本和每次测验记录都在这里"
          rows={[
            ['当前辞书', currentDictInfo.name],
            ['当前章节', `第 ${currentChapter + 1} 章`],
            ['今天学会', `${todayWords} 个单词`],
          ]}
        />
      </div>
    </div>
  )
}

function StatCard({ label, value, unit, sub }: { label: string; value: number; unit: string; sub: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5 text-center shadow-sm dark:border-gray-700 dark:bg-gray-800">
      <div className="text-xs text-gray-400">{label}</div>
      <div className="mt-1 text-5xl font-bold text-indigo-500">
        {value}
        <span className="ml-1 text-lg font-normal text-gray-400">{unit}</span>
      </div>
      <div className="mt-1 text-sm text-gray-400">{sub}</div>
    </div>
  )
}

const TONE = {
  purple: { box: 'hover:border-purple-400', num: 'text-purple-500', btn: 'bg-purple-500 hover:bg-purple-600' },
  indigo: { box: 'hover:border-indigo-400', num: 'text-indigo-500', btn: 'bg-indigo-500 hover:bg-indigo-600' },
} as const

/** 复习 / 新学入口卡：整卡可点击进入 */
function EntryCard({ to, tone, icon, title, desc, rows }: { to: string; tone: keyof typeof TONE; icon: string; title: string; desc: string; rows: [string, string][] }) {
  const t = TONE[tone]
  return (
    <Link to={to} className={`flex flex-col rounded-xl border-2 border-gray-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md dark:border-gray-700 dark:bg-gray-800 ${t.box}`}>
      <div className="flex items-center gap-3">
        <span className="text-3xl">{icon}</span>
        <span className="text-2xl font-bold">{title}</span>
        <span className={`ml-auto rounded-full px-3 py-1 text-sm text-white ${t.btn}`}>进入 →</span>
      </div>
      <p className="mt-2 text-sm leading-6 text-gray-500 dark:text-gray-400">{desc}</p>
      <div className="mt-auto grid grid-cols-3 gap-2 pt-4 text-center">
        {rows.map(([k, v]) => (
          <div key={k} className="rounded-lg bg-gray-50 px-2 py-2 dark:bg-gray-700/50">
            <div className={`truncate text-base font-bold ${t.num}`} title={v}>
              {v}
            </div>
            <div className="truncate text-xs text-gray-400">{k}</div>
          </div>
        ))}
      </div>
    </Link>
  )
}
