import { useEffect, useRef, useState } from 'react'

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Цифры перекатываются, как на табло. */
export function Roll({ text }: { text: string }) {
  return (
    <strong aria-label={text}>
      <span aria-hidden="true" className="roll">
        {[...text].map((c, i) => /\d/.test(c)
          ? <span key={text.length - i} className="digit"><span style={{ transform: `translateY(${-Number(c) * 10}%)` }}>{[...'0123456789'].map((d) => <i key={d}>{d}</i>)}</span></span>
          : <span key={text.length - i} className="unit">{c}</span>)}
      </span>
    </strong>
  )
}

const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 240, 480, 1440]

/** Полоска времени: каждая чёрточка это минута (или несколько), они гаснут по мере того, как время уходит. */
export function Minutes({ total, left }: { total: number; left: number }) {
  const unit = STEPS.find((s) => total / s <= 90) ?? total / 90
  const all = Math.max(1, Math.round(total / unit))
  const lit = Math.min(all, Math.ceil(left / unit - 1e-6))
  return (
    <div className="minutes" aria-hidden="true">
      {Array.from({ length: all }, (_, i) => <i key={i} className={i < all - lit ? 'gone' : i === all - lit ? 'now' : ''} />)}
    </div>
  )
}

/** Число набегает от нуля при первом показе. */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [n, setN] = useState(() => (calm() ? value : 0))
  const from = useRef(0)
  useEffect(() => {
    if (calm()) return setN(value)
    const start = from.current
    const t0 = performance.now()
    let id = requestAnimationFrame(function tick(t) {
      const p = Math.min(1, Math.max(0, (t - t0) / 800))
      const now = start + (value - start) * (1 - (1 - p) ** 3)
      from.current = now
      setN(p < 1 ? now : value)
      if (p < 1) id = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(id)
  }, [value])
  return <>{format(n)}</>
}
