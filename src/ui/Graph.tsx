import { useEffect, useMemo, useRef, useState } from 'react'
import { level, levelName, money, num, stamp } from '../engine/format'
import { pick, tr, type Tri } from '../engine/lang'
import type { Result, Role } from '../engine/types'
import { layout, type GEdge, type Pos } from './layout'

const SHORT_ROLE: Record<Role, Tri> = {
  source: ['источник', 'көзі', 'source'], transit: ['посредник', 'делдал', 'middleman'], final: ['получатель', 'алушы', 'recipient'],
  loop: ['участник круга', 'қатысушы', 'in the loop'], collector: ['сборщик', 'жинаушы', 'collector'], victim: ['заплатил', 'төледі', 'paid'],
  splitter: ['дробит', 'бөледі', 'splits'], split_to: ['получает', 'алады', 'receives'], burst: ['владелец', 'иесі', 'owner'],
  burst_to: ['получатель', 'алушы', 'recipient'], card: ['владелец карты', 'карта иесі', 'card owner'], spender: ['отправитель', 'жіберуші', 'sender'],
  spend_to: ['получатель', 'алушы', 'recipient'],
}
type Shape = 'circle' | 'square' | 'hex'
const shapeOf = (r?: Role): Shape =>
  r === 'transit' || r === 'loop' || r === 'collector' ? 'square' : r === 'final' || r === 'split_to' ? 'hex' : 'circle'

interface Props {
  res: Result
  nodes: string[]
  edges: GEdge[]
  kind?: string
  roles?: Record<string, Role>
  center?: string
  /** Счета, обведённые кольцом. */
  rings?: string[]
  /** Счёт, на котором деньги сейчас: вокруг него расходятся волны. */
  pulse?: string
  /** Насколько перевод прошёл: меньше 0 ещё не начался, от 0 до 1 деньги в пути, 1 дошли. */
  progress?: (e: GEdge) => number
  onPick?: (account: string) => void
}

export function Graph({ res, nodes, edges, kind = '', roles, center, rings, pulse, progress, onPick }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 800, h: 440 })
  const [moved, setMoved] = useState<Pos>({})
  const [tip, setTip] = useState<{ x: number; y: number; lines: string[] } | null>(null)
  const drag = useRef<{ id: string; far: boolean } | null>(null)

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(box.current!)
    return () => ro.disconnect()
  }, [])
  const { w, h } = size
  const key = nodes.join() + edges.map((e) => e.id).join()
  const base = useMemo(() => layout(nodes, edges, kind, w, h, center), [key, kind, w, h, center])
  useEffect(() => setMoved({}), [key, w, h])
  const pos: Pos = { ...base, ...moved }

  const r = nodes.length > 24 ? 13 : nodes.length > 14 || w < 480 ? 17 : nodes.length <= 6 && w > 620 && h > 330 ? 31 : 23
  const top = Math.max(...edges.map((e) => e.amount), 1)
  const twin = useMemo(() => {
    const n = new Map<string, number>()
    const at = edges.map((e) => {
      const k = [e.from, e.to].sort().join('\n')
      n.set(k, (n.get(k) ?? 0) + 1)
      return n.get(k)!
    })
    return edges.map((e, i) => ({ i: at[i], n: n.get([e.from, e.to].sort().join('\n'))! }))
  }, [key])

  const point = (ev: React.PointerEvent) => {
    const b = box.current!.getBoundingClientRect()
    return { x: ev.clientX - b.left, y: ev.clientY - b.top }
  }
  const hover = (lines: string[]) => ({
    onPointerMove: (ev: React.PointerEvent) => !drag.current && setTip({ ...point(ev), lines }),
    onPointerLeave: () => setTip(null),
  })
  const reached = new Set(edges.filter((e) => !progress || progress(e) >= 0).flatMap((e) => (!progress || progress(e) >= 1 ? [e.from, e.to] : [e.from])))
  const seen = (id: string) => !edges.length || reached.has(id)
  const crowded = w < 480 && nodes.length > 20 // на телефоне подписываем только главное
  const labels = edges.length <= 8

  return (
    <div className="graph" ref={box}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${num(nodes.length, 'account')}, ${num(edges.length, 'transfer')}`}>
        <defs>
          {(['low', 'mid', 'high'] as const).map((l) => (
            <marker key={l} id={`tip-${l}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="11" markerHeight="11" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0L10 5L0 10z" className={`fill-${l}`} />
            </marker>
          ))}
        </defs>
        {edges.map((e, i) => {
          const a = pos[e.from]
          const b = pos[e.to]
          const p = progress ? progress(e) : 1
          const l = level(e.score)
          const bend = curve(a, b, r, twin[i], e.from < e.to ? 1 : -1)
          const width = 1.6 + 4 * Math.sqrt(e.amount / top)
          return (
            <g key={e.id} className={p < 0 ? 'edge future' : 'edge'}>
              <path d={bend.d} className={`line-${l}`} strokeWidth={width} markerEnd={`url(#tip-${l})`} />
              <path d={bend.d} className="hit" {...hover([e.label ?? e.id, `${e.from} → ${e.to}`, `${money(e.amount)}, ${stamp(e.time)}`, `${tr('риск', 'тәуекел', 'risk')} ${e.score}`])} />
              {labels && <text className={r > 25 ? 'sum big' : 'sum'} x={bend.tag.x} y={bend.tag.y + 5}>{money(e.amount)}</text>}
              {p > 0 && p < 1 && <>
                <path d={bend.d} pathLength={1} className="comet" strokeWidth={width + 3} strokeDasharray="0.3 2" strokeDashoffset={0.3 - 1.3 * p} />
                <circle cx={bend.at(Math.min(1, p * 1.3)).x} cy={bend.at(Math.min(1, p * 1.3)).y} r={width + 4} className="coin" />
              </>}
            </g>
          )
        })}
        {nodes.map((id) => {
          const acc = res.accountById.get(id)!
          const { x, y } = pos[id]
          const role = roles?.[id]
          return (
            <g key={id} transform={`translate(${x} ${y})`} className={seen(id) ? 'node' : 'node future'}
              {...(onPick ? { tabIndex: 0, role: 'button', 'aria-label': `${id}, ${tr('риск', 'тәуекел', 'risk')} ${acc.score}`, onKeyDown: (ev: React.KeyboardEvent) => ev.key === 'Enter' && onPick(id) } : {})}
              onPointerDown={(ev) => { drag.current = { id, far: false }; ev.currentTarget.setPointerCapture(ev.pointerId); setTip(null) }}
              onPointerMove={(ev) => {
                const q = point(ev)
                if (drag.current?.id !== id) return setTip({ ...q, lines: seen(id) ? [id, `${tr('риск счёта', 'шот тәуекелі', 'account risk')} ${acc.score}`, acc.role] : [id, tr('деньги сюда ещё не дошли', 'ақша мұнда әлі жетпеген', 'the money has not come here yet')] })
                if (drag.current.far || Math.hypot(q.x - x, q.y - y) > 6) {
                  drag.current.far = true
                  setMoved((m) => ({ ...m, [id]: { x: Math.max(r, Math.min(w - r, q.x)), y: Math.max(r, Math.min(h - r - 30, q.y)) } }))
                }
              }}
              onPointerUp={() => { const d = drag.current; drag.current = null; if (d && !d.far) onPick?.(id) }}
              onPointerCancel={() => (drag.current = null)}
              onPointerLeave={() => setTip(null)}>
              {id === pulse && <circle r={r} className="wave" />}
              {(id === center || rings?.includes(id)) && <circle r={r + 7} className="ring" />}
              <g className={seen(id) ? 'body in' : 'body'}><Body shape={shapeOf(role)} r={r} className={`fill-${level(acc.score)}`} /></g>
              <text className={`num on-${level(acc.score)}`} y={5} style={{ fontSize: r > 25 ? 20 : r > 15 ? 15 : 12 }}>{seen(id) ? acc.score : '?'}</text>
              {(!crowded || id === center || rings?.includes(id)) && <text className="name" y={r + 17}>{id.length > 13 ? id.slice(0, 12) + '…' : id}</text>}
              {role && nodes.length <= 8 && w >= 350 && <text className="part" y={r + 34}>{pick(SHORT_ROLE[role])}</text>}
            </g>
          )
        })}
      </svg>
      <p className="legend" aria-hidden="true">{tr('Риск счёта', 'Шот тәуекелі', 'Account risk')}: {(['low', 'mid', 'high'] as const).map((l) => <span key={l} className={l}>{levelName(l)}</span>)}</p>
      {tip && (
        <div className="tip" style={{ left: Math.min(tip.x + 14, Math.max(0, w - 236)), top: tip.y > h - 120 ? tip.y - 104 : tip.y + 14 }}>
          {tip.lines.map((s, i) => <div key={i}>{s}</div>)}
        </div>
      )}
    </div>
  )
}

function Body({ shape, r, className }: { shape: Shape; r: number; className: string }) {
  if (shape === 'square') return <rect x={-r * 0.94} y={-r * 0.94} width={r * 1.88} height={r * 1.88} rx={r * 0.28} className={className} />
  if (shape === 'hex') {
    const pts = [0, 1, 2, 3, 4, 5].map((i) => `${r * 1.12 * Math.cos((i * Math.PI) / 3)},${r * 1.12 * Math.sin((i * Math.PI) / 3)}`)
    return <polygon points={pts.join(' ')} className={className} />
  }
  return <circle r={r} className={className} />
}

type P = { x: number; y: number }
function curve(a: P, b: P, r: number, twin: { i: number; n: number }, side: number) {
  if (a.x === b.x && a.y === b.y) {
    const at = () => ({ x: a.x, y: a.y - r - 34 })
    return { d: `M${a.x - 8} ${a.y - r}C${a.x - 44} ${a.y - r - 52} ${a.x + 44} ${a.y - r - 52} ${a.x + 8} ${a.y - r}`, tag: { x: a.x, y: a.y - r - 52 }, at }
  }
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy) || 1
  const off = twin.n > 1 ? (twin.i - (twin.n + 1) / 2) * Math.min(56, 260 / twin.n) * side : len * 0.05
  const c = { x: (a.x + b.x) / 2 - (dy / len) * off * 2, y: (a.y + b.y) / 2 + (dx / len) * off * 2 }
  const edge = (from: P, gap: number) => {
    const l = Math.hypot(c.x - from.x, c.y - from.y) || 1
    return { x: from.x + ((c.x - from.x) / l) * gap, y: from.y + ((c.y - from.y) / l) * gap }
  }
  const s = edge(a, r + 2)
  const e = edge(b, r + 5)
  const at = (t: number) => ({ x: (1 - t) ** 2 * s.x + 2 * t * (1 - t) * c.x + t * t * e.x, y: (1 - t) ** 2 * s.y + 2 * t * (1 - t) * c.y + t * t * e.y })
  // Подпись суммы стоит рядом со стрелкой, а не поверх неё.
  const up = dx >= 0 ? 1 : -1
  const m = at(0.5)
  const gap = 12 + 34 * Math.abs(dy / len)
  // На короткой стрелке подпись не помещается между счетами, поэтому поднимаем её над ними.
  if (len < 2 * r + 116 && twin.n === 1) return { d: `M${s.x} ${s.y}Q${c.x} ${c.y} ${e.x} ${e.y}`, tag: { x: m.x, y: Math.min(a.y, b.y) - r - 14 }, at }
  const tag = { x: m.x + (dy / len) * gap * up, y: m.y - (dx / len) * gap * up }
  return { d: `M${s.x} ${s.y}Q${c.x} ${c.y} ${e.x} ${e.y}`, tag, at }
}
