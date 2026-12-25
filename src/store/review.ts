import { atomWithStorage } from 'jotai/utils'
import { idDictionaryMap } from '@/resources/dictionary'

/** 艾宾浩斯复习间隔（天）：D+1 → +2 → +4 → +7 → +15 → +30，6 轮后毕业 */
export const REVIEW_INTERVALS = [1, 2, 4, 7, 15, 30]

export interface ReviewItem {
  id: string
  /** 单词、批次名或学习记录内容 */
  content: string
  /** 释义/备注 */
  trans: string
  /** 来源词库 id（自定义内容为空） */
  dictId?: string
  /** 来源章节号（0 起）：辞书章节复习项可一键跳转测验 */
  chapter?: number
  /** 所属批次名（如 part1224，按学习日期命名） */
  group?: string
  /** 类型：word=逐词复习（章节/测验错词），record=整条学习记录的聚合复习 */
  kind?: 'word' | 'record'
  /** 关联的学习记录 id（kind=record 时存在） */
  sourceRecordId?: string
  /** 已完成的复习轮数 0~6 */
  stage: number
  /** 下次复习日期 YYYY-MM-DD */
  nextDate: string
  /** 学习日期（批次日期）YYYY-MM-DD */
  studyDate: string
  /** 艾宾浩斯计划复习节点日期（按学习日期 + 间隔推算的 6 个节点） */
  planDates: string[]
  /** 实际复习历史（每次点记住了/忘了都会记录） */
  history: { date: string; ok: boolean }[]
  /** 聚合复习项包含的单词列表（kind=record 时可选） */
  words?: string[]
  createdAt: number
}

export type RecordCategory = '单词' | '听力' | '口语' | '技术日记' | '测验' | '其他'

export interface DailyRecord {
  id: string
  /** YYYY-MM-DD */
  date: string
  category: RecordCategory
  content: string
  count: number
  createdAt: number
  /** manual=手动添加（自动生成聚合复习项），auto=系统自动写入（测验/章节入队） */
  source?: 'manual' | 'auto'
  /** 类别=单词时可选：关联的辞书 id 与章节号（0 起），复习项可一键测验该章 */
  dictId?: string
  chapter?: number
  /** 测验记录：本次测验涉及的单词（去重），用于按不同单词统计学习量 */
  wordNames?: string[]
}

export interface PlanStage {
  id: string
  title: string
  note?: string
  status: 'todo' | 'doing' | 'done'
}

export const DEFAULT_PLAN_STAGES: PlanStage[] = [
  { id: 'stage-0', title: '阶段 0 · 起点校准', note: '牛津3000/四级词测试定位水平', status: 'doing' },
  { id: 'stage-1', title: '阶段 1 · 牛津5000 打底', note: '基础词汇重建', status: 'todo' },
  { id: 'stage-2', title: '阶段 2 · 雅思核心词', note: '新东方雅思7000', status: 'todo' },
  { id: 'stage-3', title: '阶段 3 · 听力专项', note: '王陆807 听力场景词', status: 'todo' },
  { id: 'stage-4', title: '阶段 4 · 首考 6.0', status: 'todo' },
  { id: 'stage-5', title: '阶段 5 · 进阶 6.5', status: 'todo' },
]

export const reviewItemsAtom = atomWithStorage<ReviewItem[]>('wbReviewItems', [])
export const dailyRecordsAtom = atomWithStorage<DailyRecord[]>('wbDailyRecords', [])
export const planStagesAtom = atomWithStorage<PlanStage[]>('wbPlanStages', DEFAULT_PLAN_STAGES)

/** 一次测验的成绩快照（用于每周复盘与长期趋势） */
export interface QuizSummary {
  id: string
  /** YYYY-MM-DD */
  date: string
  dictId: string
  dictName: string
  /** 第N章 / 整本词库 / 仅错题 / 复习小测 */
  source: string
  stats: Record<'A' | 'B' | 'C' | 'D', { attempts: number; firstCorrect: number }>
  /** 本次毕业（移出错题本）的词 */
  graduated: string[]
  /** 本次答错过的词 */
  wrongWords: string[]
  durationMs: number
  createdAt: number
}
export const quizHistoryAtom = atomWithStorage<QuizSummary[]>('wbQuizHistory', [])

/* ===== 日期工具 ===== */
export function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function addDaysStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  date.setDate(date.getDate() + days)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

/** 新建一个复习项：记录学习日期、计划节点（学习日期+1/2/4/7/15/30），首次复习在学习次日 */
export function makeReviewItem(content: string, trans: string, dictId?: string, opts?: { group?: string; studyDate?: string }): ReviewItem {
  const studyDate = opts?.studyDate ?? todayStr()
  return {
    id: uid(),
    content,
    trans,
    dictId,
    group: opts?.group,
    stage: 0,
    nextDate: addDaysStr(studyDate, REVIEW_INTERVALS[0]),
    studyDate,
    planDates: REVIEW_INTERVALS.map((n) => addDaysStr(studyDate, n)),
    history: [],
    createdAt: Date.now(),
  }
}

/**
 * 把词加入复习队列（纯函数）：按 content+dictId 去重，返回新数组。
 * opts.group 为批次名（如 part1224），opts.studyDate 为学习日期（默认今天）。
 */
export function enqueueWords(
  items: ReviewItem[],
  words: { name: string; trans?: string | string[] }[],
  dictId?: string,
  opts?: { group?: string; studyDate?: string },
): { next: ReviewItem[]; added: number } {
  const existKeys = new Set(items.map((i) => i.content + '#' + (i.dictId ?? '')))
  const next = [...items]
  let added = 0
  for (const w of words) {
    const key = w.name + '#' + (dictId ?? '')
    if (existKeys.has(key)) continue
    existKeys.add(key)
    const trans = Array.isArray(w.trans) ? w.trans.join('；') : (w.trans ?? '')
    next.push(makeReviewItem(w.name, trans, dictId, opts))
    added++
  }
  return { next, added }
}

/** 学习记录 → 一条聚合复习项（整条记录一个复习项，不逐词展开）；带辞书章节的记录生成可测验的复习项 */
export function makeRecordReviewItem(rec: DailyRecord): ReviewItem {
  return {
    id: uid(),
    content: rec.content,
    trans: `学习记录 · ${rec.category}${rec.count ? ` · ${rec.count}` : ''}`,
    kind: 'record',
    sourceRecordId: rec.id,
    dictId: rec.dictId,
    chapter: rec.chapter,
    stage: 0,
    nextDate: addDaysStr(rec.date, REVIEW_INTERVALS[0]),
    studyDate: rec.date,
    planDates: REVIEW_INTERVALS.map((n) => addDaysStr(rec.date, n)),
    history: [],
    createdAt: Date.now(),
  }
}

/**
 * 补齐「学习记录 → 复习项」：手动添加的学习记录（source 非 auto）自动生成一条聚合复习项。
 * 幂等：已有关联复习项（sourceRecordId）、测验记录（错词已逐词入队）、章节入队记录（单词已逐词入队）的跳过。
 */
export function backfillRecordReviews(records: DailyRecord[], items: ReviewItem[]): { next: ReviewItem[]; added: number } {
  const have = new Set(items.map((i) => i.sourceRecordId))
  const groups = items.map((i) => i.group).filter((g): g is string => Boolean(g))
  const next = [...items]
  let added = 0
  for (const r of records) {
    if (have.has(r.id)) continue
    if (r.source === 'auto') continue
    if (r.category === '测验') continue // 测验错词已逐词入队
    if (groups.some((g) => r.content.startsWith(g + '（'))) continue // 章节入队的记录，单词已逐词入队
    next.push(makeRecordReviewItem(r))
    added++
  }
  return { next, added }
}

/** 复习判定：记住了 → 进入下一轮；忘了 → 回到第 1 轮（节点按今天重算）；毕业 → 移除。返回 null 表示毕业移除 */
export function advanceReview(item: ReviewItem, remembered: boolean): ReviewItem | null {
  const t = todayStr()
  const history = [...(item.history ?? []), { date: t, ok: remembered }]
  if (!remembered) {
    return {
      ...item,
      history,
      stage: 0,
      nextDate: addDaysStr(t, REVIEW_INTERVALS[0]),
      planDates: REVIEW_INTERVALS.map((n) => addDaysStr(t, n)),
    }
  }
  const newStage = item.stage + 1
  if (newStage >= REVIEW_INTERVALS.length) return null // 毕业
  return {
    ...item,
    history,
    stage: newStage,
    nextDate: addDaysStr(t, REVIEW_INTERVALS[newStage]),
    // 重新锚定：已完成节点记录实际完成日期，未完成节点从今天起按间隔顺延
    planDates: REVIEW_INTERVALS.map((n, i) => (i < newStage ? (history[i]?.date ?? t) : addDaysStr(t, n))),
  }
}

/** 日期差（to - from，天） */
export function diffDays(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  return Math.round((new Date(ty, tm - 1, td).getTime() - new Date(fy, fm - 1, fd).getTime()) / 86400000)
}

/**
 * 有效复习节点（用于日历显示）：已完成节点用实际日期；
 * 若逾期未复习（nextDate < today），所有未完成节点整体顺延——第一个待复习节点移到今天，后续间隔不变。
 */
export function effectiveNodes(item: ReviewItem, today: string): string[] {
  const planned = item.planDates?.length === REVIEW_INTERVALS.length ? item.planDates : REVIEW_INTERVALS.map((n) => addDaysStr(item.studyDate ?? today, n))
  const shift = diffDays(item.nextDate, today)
  if (shift <= 0) return planned
  return planned.map((d, i) => (i < item.stage ? d : addDaysStr(d, shift)))
}

/**
 * 一次性迁移：把旧的「逐词复习项」（同词库+同学习日期、未开始复习的）合并成一条聚合复习项。
 * 幂等：合并结果为 record 类型，不会被再次合并；已开始复习（有历史）的逐词项保持不动。
 */
export function collapseWordItems(items: ReviewItem[]): { next: ReviewItem[]; changed: number } {
  const isLegacyWord = (i: ReviewItem) => (i.kind ?? 'word') === 'word' && i.stage === 0 && (i.history?.length ?? 0) === 0
  const groups = new Map<string, ReviewItem[]>()
  const keep: ReviewItem[] = []
  for (const i of items) {
    if (!isLegacyWord(i)) {
      keep.push(i)
      continue
    }
    const study = i.studyDate ?? addDaysStr(i.nextDate, -1)
    const key = `${i.dictId ?? ''}|${study}|${i.group ?? ''}`
    const arr = groups.get(key) ?? []
    arr.push(i)
    groups.set(key, arr)
  }
  if (groups.size === 0) return { next: items, changed: 0 }
  const merged: ReviewItem[] = []
  for (const arr of Array.from(groups.values())) {
    if (arr.length === 1) {
      merged.push(arr[0])
      continue
    }
    const first = arr[0]
    const dictName = first.dictId ? (idDictionaryMap[first.dictId]?.name ?? first.dictId) : ''
    const study = first.studyDate ?? addDaysStr(first.nextDate, -1)
    merged.push({
      id: uid(),
      content: first.group ? `${first.group}（${dictName} · ${arr.length} 词）` : `${dictName || '词库复习'} · ${arr.length} 词`,
      trans: `词库复习 · ${arr.length} 词`,
      dictId: first.dictId,
      group: first.group,
      kind: 'record',
      words: arr.map((w) => w.content),
      stage: 0,
      nextDate: first.nextDate,
      studyDate: study,
      planDates: first.planDates?.length === REVIEW_INTERVALS.length ? first.planDates : REVIEW_INTERVALS.map((n) => addDaysStr(study, n)),
      history: [],
      createdAt: Date.now(),
    })
  }
  return { next: [...keep, ...merged], changed: groups.size }
}

/** 连续学习天数：从今天（或昨天）往回数有记录的连续天数 */
export function calcStreak(dates: Set<string>): number {
  let streak = 0
  let d = todayStr()
  if (!dates.has(d)) d = addDaysStr(d, -1)
  while (dates.has(d)) {
    streak++
    d = addDaysStr(d, -1)
  }
  return streak
}
