import { useEffect, useRef, useState } from 'react'
import { calm } from './live'

/** Заставка: точка из логотипа прыгает по буквам, встаёт на своё место и открывает первый экран. */
const WORD = [...'LAST HOP']
const HOP = 135 // один прыжок, мс
const FROM = 160
const LAST = FROM + 7 * HOP // начало последнего, высокого прыжка
const LAND = LAST + 340
const FLY = LAND + 170
const END = FLY + 780

const part = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)))
const inOut = (p: number) => (p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2)

export function Intro() {
  const [on, setOn] = useState(() => !calm())
  const word = useRef<HTMLDivElement>(null)
  const dot = useRef<HTMLElement>(null)
  const trail = useRef<SVGPathElement>(null)
  const ring = useRef<SVGCircleElement>(null)

  useEffect(() => {
    if (!on) return
    const html = document.documentElement
    const page = document.querySelector<HTMLElement>('.page')!
    const logo = document.querySelector<HTMLElement>('.logo')!
    html.classList.add('intro')
    page.style.clipPath = 'circle(0px at 50% 50%)'
    let id = 0
    let dead = false
    const finish = () => {
      if (dead) return
      dead = true
      cancelAnimationFrame(id)
      html.classList.remove('intro', 'opening')
      page.style.clipPath = ''
      logo.style.visibility = ''
      setOn(false)
    }

    const play = () => {
      if (dead) return
      const box = word.current!
      const letters = [...box.children] as HTMLElement[]
      const size = parseFloat(getComputedStyle(box).fontSize)
      const at = box.getBoundingClientRect()
      const to = logo.getBoundingClientRect()
      // Размеры точки и высота букв берутся из шрифта, чтобы квадрат точно лёг на точку в логотипе.
      const pen = document.createElement('canvas').getContext('2d')!
      pen.font = `800 ${size}px 'Tektur Variable'`
      const stop = pen.measureText('.')
      const cap = pen.measureText('H').actualBoundingBoxAscent
      const side = stop.actualBoundingBoxRight + stop.actualBoundingBoxLeft
      const full = pen.measureText('H')
      const base = at.top + (at.height - full.fontBoundingBoxAscent - full.fontBoundingBoxDescent) / 2 + full.fontBoundingBoxAscent
      const last = letters.length - 1
      const point = letters[last].getBoundingClientRect().left - stop.actualBoundingBoxLeft + side / 2
      const seats = letters.slice(0, last).filter((l) => l.textContent!.trim())
      const spots = [
        { x: -side * 2, y: base - cap - side / 2 },
        ...seats.map((l) => { const r = l.getBoundingClientRect(); return { x: r.left + r.width / 2, y: base - cap - side / 2 } }),
        { x: point, y: base - side / 2 },
      ]
      const place = (t: number) => {
        const i = t < LAST ? Math.min(6, Math.floor(Math.max(0, t - FROM) / HOP)) : 7
        const p = t < LAST ? part(t, FROM + i * HOP, FROM + (i + 1) * HOP) : part(t, LAST, LAND)
        const a = spots[i], b = spots[i + 1]
        const high = i === 7 ? size * 0.9 : size * 0.34
        return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p - 4 * high * p * (1 - p), turn: (i + p) * 90 }
      }
      const cx = spots[8].x, cy = spots[8].y
      const far = Math.hypot(Math.max(cx, innerWidth - cx), Math.max(cy, innerHeight - cy)) + 40
      const k = parseFloat(getComputedStyle(logo).fontSize) / size
      const start = performance.now()

      const tick = (now: number) => {
        const t = now - start
        if (t >= END) return finish()
        seats.forEach((l, i) => {
          const hit = t - (FROM + (i + 1) * HOP)
          const press = hit < 0 ? 0 : Math.exp(-hit / 90) * Math.cos(hit / 45)
          l.style.transform = `translateY(${press * size * 0.1}px)`
          l.style.color = hit < 0 ? '' : `color-mix(in srgb, var(--accent) ${Math.round(100 * Math.exp(-hit / 160))}%, var(--text))`
        })
        // Путь точки: последние 260 мс.
        if (t < LAND + 260) {
          let d = ''
          for (let s = Math.max(0, t - 260); s <= Math.min(t, LAND); s += 10) { const p = place(s); d += `${d ? 'L' : 'M'}${p.x} ${p.y}` }
          trail.current!.setAttribute('d', d)
        } else trail.current!.setAttribute('d', '')

        const fly = inOut(part(t, FLY, END - 80))
        const s = 1 + (k - 1) * fly
        const mx = (to.left - at.left) * fly
        const my = (to.top + to.height / 2 - at.top - at.height / 2) * fly
        box.style.transform = `translate(${mx}px, ${my}px) scale(${s})`
        const p = place(Math.min(t, LAND))
        const squash = t < LAND ? 0 : Math.exp(-(t - LAND) / 70) * Math.cos((t - LAND) / 38) * 0.45
        const dx = at.left + mx + (p.x - at.left) * s
        const dy = at.top + at.height / 2 + my + (p.y - at.top - at.height / 2 + (squash * side) / 2) * s
        dot.current!.style.cssText = `width:${side}px;height:${side}px;opacity:1;transform:translate(${dx - side / 2}px,${dy - side / 2}px) scale(${s}) rotate(${p.turn}deg) scale(${1 + squash},${1 - squash})`

        const open = part(t, LAND + 60, END)
        const r = far * open ** 2.2
        page.style.clipPath = `circle(${r}px at ${cx + scrollX}px ${cy + scrollY}px)`
        ring.current!.setAttribute('cx', String(cx))
        ring.current!.setAttribute('cy', String(cy))
        ring.current!.setAttribute('r', String(r))
        ring.current!.style.opacity = open ? '1' : '0'
        if (open) html.classList.add('opening')
        id = requestAnimationFrame(tick)
      }
      logo.style.visibility = 'hidden'
      id = requestAnimationFrame(tick)
    }
    // Ждём шрифт, но не дольше полсекунды.
    Promise.race([document.fonts.load("800 60px 'Tektur Variable'", 'LAST HOP.'), new Promise((r) => setTimeout(r, 500))]).then(play, finish)
    const skip = ['pointerdown', 'keydown', 'wheel', 'resize'] as const
    skip.forEach((e) => addEventListener(e, finish))
    return () => {
      skip.forEach((e) => removeEventListener(e, finish))
      cancelAnimationFrame(id)
      dead = true
      html.classList.remove('intro', 'opening')
      page.style.clipPath = ''
      logo.style.visibility = ''
    }
  }, [on])

  if (!on) return null
  return (
    <div className="splash" aria-hidden="true">
      <svg><path ref={trail} /><circle ref={ring} style={{ opacity: 0 }} /></svg>
      <div className="word" ref={word}>{WORD.map((l, i) => <span key={i}>{l}</span>)}<span className="stop">.</span></div>
      <i ref={dot} />
    </div>
  )
}
