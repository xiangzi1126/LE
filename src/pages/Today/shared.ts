import { useEffect } from 'react'
import { useAtom } from 'jotai'
import { seedLearnedFromHistory } from '@/utils/db/wordbook'
import { backfillRecordReviews, collapseWordItems, dailyRecordsAtom, effectiveNodes, quizHistoryAtom, reviewItemsAtom, type ReviewItem } from '@/store/review'

/** 学习记录与复习队列的数据同步（幂等），主页、复习、新学三个页面共用 */
export function useStudySync() {
  const [reviewItems, setReviewItems] = useAtom(reviewItemsAtom)
  const [dailyRecords, setDailyRecords] = useAtom(dailyRecordsAtom)
  const [quizHistory] = useAtom(quizHistoryAtom)

  /* 一次性补录：旧测验里「四题型全对」的词补进学会的单词本（函数内部保证只执行一次） */
  useEffect(() => {
    void seedLearnedFromHistory(quizHistory)
  }, [quizHistory])

  /* 手动添加的学习记录自动生成一条聚合复习项（含历史记录补齐） */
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

  return { reviewItems, setReviewItems, dailyRecords, setDailyRecords }
}

/** 该复习项在指定日期是否有待完成的复习节点（逾期节点已顺延到今天） */
export function isPendingOn(item: ReviewItem, date: string, today: string): boolean {
  return effectiveNodes(item, today).some((d, i) => i >= item.stage && d === date)
}

/** 该复习项在指定日期是否实际复习过，以及当天最后一次结果 */
export function reviewResultOn(item: ReviewItem, date: string): { ok: boolean } | null {
  const entries = (item.history ?? []).filter((h) => h.date === date)
  return entries.length > 0 ? { ok: entries[entries.length - 1].ok } : null
}
