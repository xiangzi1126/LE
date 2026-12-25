import { pronunciationConfigAtom } from '@/store'
import type { PronunciationType } from '@/typings'
import { addHowlListener } from '@/utils'
import { romajiToHiragana } from '@/utils/kana'
import noop from '@/utils/noop'
import type { Howl } from 'howler'
import { useAtomValue } from 'jotai'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useSound from 'use-sound'
import type { HookOptions } from 'use-sound/dist/types'

const pronunciationApi = 'https://dict.youdao.com/dictvoice?audio='

// Youdao returns HTTP 500 for parentheses, quotation marks, and an encoded "&".
// Apostrophes inside a word, as in "don't", still pronounce.
function spokenWord(word: string): string {
  const withoutAmpersand = word.replace(/&/g, ' and ')
  const withoutMarks = withoutAmpersand.replace(/[()（）「」"“”]/g, '')
  const withoutLooseQuotes = withoutMarks.replace(/['‘’]+/g, (marks, offset, text) => {
    const before = text[offset - 1] ?? ''
    const after = text[offset + marks.length] ?? ''
    if (/[A-Za-z]/.test(before) && /[A-Za-z]/.test(after)) return marks
    return ''
  })
  // Youdao rejects a space before ! or ?. "goodbye !" and "Auf Wiedersehen !"
  // return 500. "goodbye!" and "Auf Wiedersehen!" return 200.
  return withoutLooseQuotes
    .replace(/\s+/g, ' ')
    .replace(/ ([!?])/g, '$1')
    .trim()
}

export function generateWordSoundSrc(word: string, pronunciation: Exclude<PronunciationType, false>): string {
  // Youdao rejects a slash. television/TV and aus/sprechen both 500.
  // Read the first spelling. The headword on screen is unchanged.
  const source = word.split('/')[0]
  const cleaned = spokenWord(source)
  if (!cleaned) return ''
  const spoken = pronunciation === 'romaji' ? romajiToHiragana(cleaned) : cleaned

  switch (pronunciation) {
    case 'uk':
      return `${pronunciationApi}${spoken}&type=1`
    case 'us':
      return `${pronunciationApi}${spoken}&type=2`
    case 'romaji':
      return `${pronunciationApi}${spoken}&le=jap`
    case 'zh':
      return `${pronunciationApi}${spoken}&le=zh`
    case 'ja':
      return `${pronunciationApi}${spoken}&le=jap`
    case 'de':
      return `${pronunciationApi}${spoken}&le=de`
    case 'hapin':
    case 'kk':
      return `${pronunciationApi}${spoken}&le=ru` // 有道不支持哈萨克语, 暂时用俄语发音兜底
    case 'id':
      return `${pronunciationApi}${spoken}&le=id`
    default:
      return ''
  }
}

/** 离线兜底：浏览器自带语音合成（Web Speech API），有道发音不可用/断网时降级 */
const TTS_LANG: Record<string, string> = { uk: 'en-GB', us: 'en-US', zh: 'zh-CN', ja: 'ja-JP', romaji: 'ja-JP', de: 'de-DE', id: 'id-ID' }

export default function usePronunciationSound(word: string, isLoop?: boolean) {
  const pronunciationConfig = useAtomValue(pronunciationConfigAtom)
  const loop = useMemo(() => (typeof isLoop === 'boolean' ? isLoop : pronunciationConfig.isLoop), [isLoop, pronunciationConfig.isLoop])
  const [isPlaying, setIsPlaying] = useState(false)

  const [play, { stop, sound }] = useSound(generateWordSoundSrc(word, pronunciationConfig.type), {
    html5: true,
    format: ['mp3'],
    loop,
    volume: pronunciationConfig.volume,
    rate: pronunciationConfig.rate,
  } as HookOptions)

  const speakFallback = useCallback(() => {
    const session = ++fallbackSessionRef.current
    fallbackAudioRef.current?.pause()
    fallbackAudioRef.current = null
    const text = spokenWord(word.split('/')[0])
    if (!text) {
      setIsPlaying(false)
      return
    }

    /* 系统语音也要等待声音列表；cancel 后延后一帧，避免部分浏览器把新语音一起取消。 */
    const speakWithBrowser = () => {
      if (session !== fallbackSessionRef.current) return
      if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
        setIsPlaying(false)
        console.warn('当前浏览器没有可用的系统语音')
        return
      }
      const synth = window.speechSynthesis
      let voicesTimer: number | undefined
      let started = false
      const start = () => {
        if (started || session !== fallbackSessionRef.current) return
        started = true
        window.clearTimeout(voicesTimer)
        synth.removeEventListener('voiceschanged', start)
        synth.cancel()
        const u = new SpeechSynthesisUtterance(text)
        const lang = TTS_LANG[pronunciationConfig.type as string] ?? 'en-US'
        u.lang = lang
        const voices = synth.getVoices()
        const voice = voices.find((v) => v.lang === lang) ?? voices.find((v) => v.lang.replace('_', '-').startsWith(lang.split('-')[0]))
        if (voice) u.voice = voice
        u.volume = Math.min(1, Math.max(0, pronunciationConfig.volume))
        u.rate = pronunciationConfig.rate
        u.onstart = () => {
          if (session === fallbackSessionRef.current) setIsPlaying(true)
        }
        u.onend = () => {
          if (session === fallbackSessionRef.current) setIsPlaying(false)
        }
        u.onerror = () => {
          if (session === fallbackSessionRef.current) setIsPlaying(false)
        }
        window.setTimeout(() => {
          if (session === fallbackSessionRef.current) synth.speak(u)
        }, 0)
      }

      if (synth.getVoices().length === 0) {
        synth.addEventListener('voiceschanged', start)
        voicesTimer = window.setTimeout(start, 500)
      } else {
        start()
      }
    }

    /* 有道不支持整句时，同一个接口通常仍支持句中每个单词：在线逐词兜底，再失败才用系统语音。 */
    const parts = text.split(/[\s-]+/).filter(Boolean)
    const isEnglish = pronunciationConfig.type === 'us' || pronunciationConfig.type === 'uk'
    if (navigator.onLine && isEnglish && parts.length > 1) {
      let partIndex = 0
      const playPart = () => {
        if (session !== fallbackSessionRef.current) return
        if (partIndex >= parts.length) {
          setIsPlaying(false)
          return
        }
        const src = generateWordSoundSrc(parts[partIndex], pronunciationConfig.type)
        if (!src) {
          partIndex += 1
          playPart()
          return
        }
        const audio = new Audio(src)
        let failed = false
        fallbackAudioRef.current = audio
        audio.onplaying = () => {
          if (session === fallbackSessionRef.current) setIsPlaying(true)
        }
        audio.onended = () => {
          if (fallbackAudioRef.current !== audio || session !== fallbackSessionRef.current) return
          fallbackAudioRef.current = null
          partIndex += 1
          window.setTimeout(playPart, 100)
        }
        const fail = () => {
          if (failed) return
          failed = true
          audio.pause()
          if (fallbackAudioRef.current === audio) fallbackAudioRef.current = null
          speakWithBrowser()
        }
        audio.onerror = fail
        audio.play().catch(fail)
      }
      playPart()
      return
    }
    speakWithBrowser()
  }, [word, pronunciationConfig])

  const fallbackRef = useRef(speakFallback)
  const fallbackAudioRef = useRef<HTMLAudioElement | null>(null)
  const fallbackSessionRef = useRef(0)
  /** 已请求播放但尚未开始；stop 后清空，避免迟到的失败事件误触发兜底 */
  const pendingRef = useRef(false)
  /** 当前音频地址确认取不到（HTTP 500 等），同一词条后续播放直接走兜底 */
  const brokenRef = useRef(false)
  const watchdogRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    fallbackRef.current = speakFallback
  }, [speakFallback])

  const toFallback = useCallback(() => {
    if (!pendingRef.current) return
    pendingRef.current = false
    window.clearTimeout(watchdogRef.current)
    fallbackRef.current()
  }, [])

  /** 离线或有道地址为空时直接用 TTS，否则走在线音频 */
  const playWithFallback = useCallback(() => {
    const online = typeof navigator === 'undefined' ? true : navigator.onLine
    if (!online || generateWordSoundSrc(word, pronunciationConfig.type) === '' || brokenRef.current) {
      fallbackRef.current()
      return
    }
    pendingRef.current = true
    window.clearTimeout(watchdogRef.current)
    // 网络卡住时既没有 play 也没有 error 事件，超时后转兜底，避免静音。
    watchdogRef.current = window.setTimeout(toFallback, 8000)
    play()
  }, [word, pronunciationConfig.type, play, toFallback])

  const stopAll = useCallback(() => {
    pendingRef.current = false
    window.clearTimeout(watchdogRef.current)
    stop()
    fallbackSessionRef.current += 1
    fallbackAudioRef.current?.pause()
    fallbackAudioRef.current = null
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
  }, [stop])

  useEffect(() => {
    return () => {
      fallbackSessionRef.current += 1
      fallbackAudioRef.current?.pause()
      if ('speechSynthesis' in window) window.speechSynthesis.cancel()
    }
  }, [])

  useEffect(() => {
    if (!sound) return
    sound.loop(loop)
    return noop
  }, [loop, sound])

  useEffect(() => {
    if (!sound) return
    brokenRef.current = false
    const unListens: Array<() => void> = []

    unListens.push(addHowlListener(sound, 'play', () => {
      pendingRef.current = false
      window.clearTimeout(watchdogRef.current)
      setIsPlaying(true)
    }))
    unListens.push(addHowlListener(sound, 'end', () => setIsPlaying(false)))
    unListens.push(addHowlListener(sound, 'pause', () => setIsPlaying(false)))
    // 地址取不到（有道对部分短语返回 HTTP 500）时，播放库只会触发 loaderror，不会触发 playerror。
    unListens.push(
      addHowlListener(sound, 'loaderror', () => {
        brokenRef.current = true
        setIsPlaying(false)
        toFallback() // 在线音频加载失败 → 逐词音频 / 系统语音兜底
      }),
    )
    unListens.push(
      addHowlListener(sound, 'playerror', () => {
        setIsPlaying(false)
        toFallback() // 播放被浏览器拦截 → 逐词音频 / 系统语音兜底
      }),
    )

    return () => {
      pendingRef.current = false
      window.clearTimeout(watchdogRef.current)
      setIsPlaying(false)
      unListens.forEach((unListen) => unListen())
      ;(sound as Howl).unload()
    }
  }, [sound])

  return { play: playWithFallback, stop: stopAll, isPlaying }
}

export function usePrefetchPronunciationSound(word: string | undefined) {
  const pronunciationConfig = useAtomValue(pronunciationConfigAtom)

  useEffect(() => {
    if (!word) return

    const soundUrl = generateWordSoundSrc(word, pronunciationConfig.type)
    if (soundUrl === '') return

    const head = document.head
    const isPrefetch = (Array.from(head.querySelectorAll('link[href]')) as HTMLLinkElement[]).some((el) => el.href === soundUrl)

    if (!isPrefetch) {
      const audio = new Audio()
      audio.src = soundUrl
      audio.preload = 'auto'

      // gpt 说这这两行能尽可能规避下载插件被触发问题。 本地测试不加也可以，考虑到别的插件可能有问题，所以加上保险
      audio.crossOrigin = 'anonymous'
      audio.style.display = 'none'

      head.appendChild(audio)

      return () => {
        head.removeChild(audio)
      }
    }
  }, [pronunciationConfig.type, word])
}
