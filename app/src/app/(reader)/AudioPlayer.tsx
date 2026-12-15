'use client'

import { useEffect, useRef, useState } from 'react'
import { Icon } from './Browse'

type Track = { title: string; artist?: string; cover?: string; src: string; seconds: number }
const clock = (seconds: number) => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')

// One active track per document. Switching does not implicitly resume the previous track.
let active: HTMLAudioElement | undefined

export function AudioPlayer(track: Track) {
  return <Player key={track.src} {...track}/>
}

function Player({ title, artist, cover, src, seconds }: Track) {
  const ref = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [status, setStatus] = useState('')
  const [failed, setFailed] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [duration, setDuration] = useState(seconds)
  const [ready, setReady] = useState(false)
  const [muted, setMuted] = useState(false)
  const [volume, setVolume] = useState(1)
  const [systemVolume, setSystemVolume] = useState(false)

  useEffect(() => {
    const audio = ref.current!
    const stop = () => audio.pause()
    window.addEventListener('pagehide', stop)
    return () => {
      window.removeEventListener('pagehide', stop)
      if (active === audio) active = undefined
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
  }, [])

  function fail() {
    setFailed(true)
    setPlaying(false)
    setReady(false)
    setStatus('播放失败，请重试')
  }

  function toggle() {
    const audio = ref.current!
    if (!audio.paused && !failed) return audio.pause()
    if (active !== audio) active?.pause()
    active = audio
    if (failed || !audio.hasAttribute('src')) {
      setFailed(false)
      setReady(false)
      setElapsed(0)
      audio.src = src
      audio.load()
    }
    setStatus('加载中…')
    // Keep play() in the original user gesture for mobile browsers.
    audio.play().catch(error => {
      if (ref.current === audio && error.name !== 'AbortError') fail()
    })
  }

  const action = failed ? '重试' : playing ? '暂停' : '播放'
  return <section className="audioPlayer" aria-label={'音乐 · ' + title}>
    <audio ref={ref} preload="none"
      onPlay={() => setPlaying(true)}
      onPlaying={() => setStatus('播放中')}
      onWaiting={e => { if (!e.currentTarget.paused) setStatus('缓冲中…') }}
      onPause={e => {
        if (e.currentTarget.error) return
        setPlaying(false)
        setStatus(e.currentTarget.ended ? '已结束' : '已暂停')
      }}
      onEnded={() => { setPlaying(false); setStatus('已结束') }}
      onError={fail}
      onLoadedMetadata={e => {
        const length = e.currentTarget.duration
        if (Number.isFinite(length) && length > 0) {
          setDuration(length)
          setReady(true)
        }
      }}
      onTimeUpdate={e => setElapsed(e.currentTarget.currentTime)}
      onVolumeChange={e => { setMuted(e.currentTarget.muted); setVolume(e.currentTarget.volume) }}/>
    <div className="trackRow">
      {cover && <img src={cover} alt="" width="60" height="60" loading="lazy"/>}
      <div className="trackName"><strong>{title}</strong>{artist && <span>{artist}</span>}</div>
      <button className="trackPlay" type="button" aria-label={action + ' · ' + title} onClick={toggle}>
        {failed ? '重试' : <Icon name={playing ? 'pause' : 'play'}/>}
      </button>
    </div>
    <div className="trackTime">
      <span>{clock(elapsed)}</span>
      <input type="range" aria-label="播放进度" min="0" max={duration} step="0.1" disabled={!ready}
        value={Math.min(elapsed, duration)} aria-valuetext={clock(elapsed) + ' / ' + clock(duration)}
        onChange={e => {
          const next = e.currentTarget.valueAsNumber
          ref.current!.currentTime = next
          setElapsed(next)
        }}/>
      <span>{clock(duration)}</span>
    </div>
    <div className="trackRow">
      <span role="status">{status}</span>
      <button type="button" onClick={() => { ref.current!.muted = !muted }}>
        {muted ? '取消静音' : '静音'}
      </button>
      {systemVolume ? <span>系统音量</span> :
        <input type="range" aria-label="音量" min="0" max="1" step="0.05" value={volume}
          aria-valuetext={Math.round(volume * 100) + '%'}
          onChange={e => {
            const audio = ref.current!
            const value = e.currentTarget.valueAsNumber
            try { audio.volume = value } catch { setSystemVolume(true) }
            if (Math.abs(audio.volume - value) > 0.01) setSystemVolume(true)
            audio.muted = false
          }}/>}
    </div>
  </section>
}
