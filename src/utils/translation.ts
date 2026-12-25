/** 释义统一显示为中文：词性缩写翻译成中文，括号中的英文注释和示例移除。 */
export function formatTranslation(trans: string): string {
  const parts: Record<string, string> = {
    n: '名词',
    v: '动词',
    vt: '及物动词',
    vi: '不及物动词',
    adj: '形容词',
    adv: '副词',
    prep: '介词',
    conj: '连词',
    pron: '代词',
    num: '数词',
    art: '冠词',
    int: '感叹词',
    aux: '助动词',
    phr: '短语',
    pl: '复数',
    abbr: '缩写',
  }

  let text = trans.replace(/\b([a-z]+)\./g, (match, key: string, offset: number, full: string) => {
    const before = full[offset - 1] ?? ''
    // 只处理独立词性标记，不改动英文单词内部的字母。
    if (before && /[A-Za-z]/.test(before)) return match
    return parts[key] ?? match
  })

  text = text.replace(/[（(]([^（）()]*)[）)]/g, (whole, inner: string) => {
    if (!/[A-Za-z]/.test(inner)) return whole
    const chinese = inner
      .replace(/[A-Za-z]+(?:['’][A-Za-z]+)*/g, '')
      .replace(/如\s+/g, '如')
      .replace(/^[\s=＝:：,，;；-]+|[\s=＝:：,，;；-]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    // 纯英文注释或例句直接删除；中英混排时尽量保留中文说明。
    return chinese && /[\u4e00-\u9fff]/.test(chinese) ? `（${chinese}）` : ''
  })

  return text.replace(/\s+([；;，,])/g, '$1').replace(/\s{2,}/g, ' ').trim()
}
