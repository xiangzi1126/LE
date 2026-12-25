import type { Word } from '@/typings'
import { formatTranslation } from '@/utils/translation'

export async function wordListFetcher(url: string): Promise<Word[]> {
  const URL_PREFIX: string = REACT_APP_DEPLOY_ENV === 'pages' ? '/qwerty-learner' : ''

  const response = await fetch(URL_PREFIX + url)
  const words: Word[] = await response.json()
  // 仅整理自定义词库 D_learn；部分内置词库使用英文释义，不能套用删除规则。
  if (!url.includes('/D_learn.json')) return words
  return words.map((word) => ({
    ...word,
    trans: Array.isArray(word.trans) ? word.trans.map(formatTranslation) : [formatTranslation(String(word.trans ?? ''))],
  }))
}
