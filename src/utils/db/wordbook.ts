import { useLiveQuery } from 'dexie-react-hooks'
import { todayStr } from '@/store/review'
import { db } from '.'
import { WordRecord } from './record'
import type { ILearnedWord, IQuizRecord, IWordRecord } from './record'

/** 单词本的唯一键：去掉首尾空格并转小写，同一单词只保留一条 */
export function wordKey(name: string): string {
  return name.trim().toLowerCase()
}

const transText = (trans: string | string[] | undefined): string => (Array.isArray(trans) ? trans.join('；') : String(trans ?? ''))

/**
 * 答错一个词：写入错题本（同一词只保留一行，错误次数累加），并从「学会的单词本」移除。
 * 一个词不会同时出现在两个单词本里。
 */
export async function markWrongWord(name: string, dictId: string, chapter: number | null): Promise<void> {
  await db.transaction('rw', db.learnedWords, db.wordRecords, async () => {
    await db.learnedWords.delete(wordKey(name))
    // 测验来源的记录（timing 为空）：旧版本可能同一词存了多行，这里合并成一行并把错误次数相加
    const quizRows = await db.wordRecords.where({ word: name, dict: dictId }).and((r) => r.timing.length === 0).toArray()
    if (quizRows.length === 0) {
      await db.wordRecords.add(new WordRecord(name, dictId, chapter ?? 0, [], 1, {}))
    } else {
      const first = quizRows[0]
      const total = quizRows.reduce((n, r) => n + (r.wrongCount || 0), 0) + 1
      await db.wordRecords.update((first as { id?: number }).id!, { wrongCount: total, chapter: chapter ?? first.chapter })
      if (quizRows.length > 1) {
        await db.wordRecords
          .where('id')
          .anyOf(quizRows.slice(1).map((r) => (r as { id?: number }).id!))
          .delete()
      }
    }
  })
}

/**
 * 保存一次测验的结果：
 * - 通过的词（四种题型全部一次答对）加入「学会的单词本」，同时移出错题本；
 * - 答错过的词在作答时已写入错题本（见 markWrongWord）；
 * - 本次测验（通过 / 答错清单）写入测验记录。
 */
export async function saveQuizResult(input: {
  dictId: string
  dictName: string
  source: string
  passed: { name: string; trans?: string | string[] }[]
  wrong: { name: string }[]
  attempts: number
  durationMs: number
}): Promise<void> {
  const { dictId } = input
  const date = todayStr()
  const now = Date.now()
  await db.transaction('rw', db.learnedWords, db.wordRecords, db.quizRecords, async () => {
    for (const w of input.passed) {
      const key = wordKey(w.name)
      // 已经在单词本里的词保留原学会日期，避免重复计入「今天学会」
      if (!(await db.learnedWords.get(key))) {
        await db.learnedWords.add({ word: key, dictId, trans: transText(w.trans), learnedDate: date, learnedAt: now })
      }
      await db.wordRecords.where({ word: w.name, dict: dictId }).modify({ wrongCount: 0 })
    }
    await db.quizRecords.add({
      date,
      dictId,
      dictName: input.dictName,
      source: input.source,
      passed: input.passed.map((w) => w.name),
      wrong: input.wrong.map((w) => w.name),
      attempts: input.attempts,
      durationMs: input.durationMs,
      createdAt: now,
    })
  })
}

let seeded = false
/**
 * 一次性补录：旧版本只在「仅错题」测验里记录了「四题型全对」的词（quizHistory.graduated），
 * 把它们补进「学会的单词本」。旧的其他测验没有保存通过的词，无法还原。重复执行不会重复写入。
 */
export async function seedLearnedFromHistory(entries: { date: string; dictId: string; graduated: string[] }[]): Promise<void> {
  if (seeded) return
  seeded = true
  try {
    const have = new Set((await db.learnedWords.toArray()).map((w) => w.word))
    const rows: ILearnedWord[] = []
    for (const e of entries) {
      for (const name of e.graduated ?? []) {
        const key = wordKey(name)
        if (have.has(key)) continue
        have.add(key)
        rows.push({ word: key, dictId: e.dictId, trans: '', learnedDate: e.date, learnedAt: 0 })
      }
    }
    if (rows.length > 0) await db.learnedWords.bulkAdd(rows)
  } catch (err) {
    seeded = false
    console.error('补录学会的单词失败:', err)
  }
}

/* ====== React 绑定（数据变化时自动刷新） ====== */

/** 学会的单词本全部单词；数据库尚未读完时为 undefined */
export function useLearnedWords(): ILearnedWord[] | undefined {
  return useLiveQuery(() => db.learnedWords.toArray(), [])
}

/** 错题本：错误次数大于 0 的记录（按单词去重前） */
export function useWrongWordRecords(): IWordRecord[] | undefined {
  return useLiveQuery(() => db.wordRecords.where('wrongCount').above(0).toArray(), [])
}

/** 每次测验的记录，最新的在前 */
export function useQuizRecords(): IQuizRecord[] | undefined {
  return useLiveQuery(() => db.quizRecords.orderBy('createdAt').reverse().toArray(), [])
}
