/** Раскладка графа. Форма подсказывает схему: цепочка идёт линией, круг стоит кругом, сбор выглядит звездой. */
export interface GEdge {
  id: string
  from: string
  to: string
  amount: number
  score: number
  time: number
  label?: string
}
export type Pos = Record<string, { x: number; y: number }>

/** Сколько счетов в самом длинном пути цепочки. */
function steps(nodes: string[], edges: GEdge[]): number {
  const d = new Map(nodes.map((n) => [n, 1]))
  for (const e of edges) d.set(e.to, Math.max(d.get(e.to)!, d.get(e.from)! + 1))
  return Math.max(...d.values())
}

export function layout(nodes: string[], edges: GEdge[], kind: string, w: number, h: number, center?: string): Pos {
  // Узкое место: цепочку ведём сверху вниз, чтобы подписи не слипались.
  const tall = w < h * 1.05 || ((kind === 'chain' || kind === 'transit') && w < steps(nodes, edges) * 80 && h > 220)
  const raw = place(nodes, edges, kind, tall, center)
  const xs = nodes.map((n) => raw[n].x)
  const ys = nodes.map((n) => raw[n].y)
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)]
  const [dx, dy] = [Math.max(...xs) - x0, Math.max(...ys) - y0]
  const px = Math.min(74, w * 0.16)
  // Простую цепочку на широком экране делаем плоской, чтобы стрелки не шли через подписи.
  const flat = !tall && kind === 'chain' && edges.length === nodes.length - 1 && edges.every((e, i) => !i || edges[i - 1].to === e.from)
  const [top, bottom] = flat ? [h * 0.34, h * 0.42] : [44, w > 620 ? 106 : 84]
  const res: Pos = Object.fromEntries(nodes.map((n) => [n, {
    x: dx < 1e-6 ? w / 2 : px + ((raw[n].x - x0) / dx) * (w - 2 * px),
    y: dy < 1e-6 ? h / 2 : top + ((raw[n].y - y0) / dy) * (h - top - bottom),
  }]))
  if (nodes.length > 8) spread(nodes, res, w, h)
  return res
}

/** Раздвигает счета, которые наехали друг на друга вместе с подписями. */
function spread(nodes: string[], pos: Pos, w: number, h: number) {
  const k = Math.min(1, Math.sqrt((w * h * 0.55) / (nodes.length * 78 * 58)))
  const [gx, gy] = [78 * k, 58 * k]
  for (let step = 0; step < 200; step++) {
    let moved = false
    for (let i = 0; i < nodes.length; i++)
      for (let j = 0; j < i; j++) {
        const [a, b] = [pos[nodes[i]], pos[nodes[j]]]
        const [ox, oy] = [gx - Math.abs(a.x - b.x), gy - Math.abs(a.y - b.y)]
        if (ox <= 0 || oy <= 0) continue
        moved = true
        if (ox / gx < oy / gy) {
          const s = a.x >= b.x ? 0.5 : -0.5
          a.x += ox * s
          b.x -= ox * s
        } else {
          const s = a.y >= b.y ? 0.5 : -0.5
          a.y += oy * s
          b.y -= oy * s
        }
      }
    for (const n of nodes) {
      pos[n].x = Math.max(38, Math.min(w - 38, pos[n].x))
      pos[n].y = Math.max(24, Math.min(h - 62, pos[n].y))
    }
    if (!moved) return
  }
}

function place(nodes: string[], edges: GEdge[], kind: string, tall: boolean, center?: string): Pos {
  const pos: Pos = {}
  if (nodes.length === 2) {
    const e = edges[0]
    const [a, b] = e && e.from !== e.to ? [e.from, e.to] : nodes
    return tall ? { [a]: { x: 0, y: 0 }, [b]: { x: 0, y: 1 } } : { [a]: { x: 0, y: 0 }, [b]: { x: 1, y: 0 } }
  }
  if (kind === 'cycle') {
    const ring = [...new Set(edges.flatMap((e) => [e.from, e.to]))]
    ring.forEach((n, i) => {
      const a = (2 * Math.PI * i) / ring.length - Math.PI / 2
      pos[n] = { x: Math.cos(a), y: Math.sin(a) }
    })
    return pos
  }
  if (kind === 'chain' || kind === 'transit') {
    const depth: Record<string, number> = Object.fromEntries(nodes.map((n) => [n, 0]))
    for (const e of edges) depth[e.to] = Math.max(depth[e.to], depth[e.from] + 1)
    const layers: string[][] = []
    for (const n of nodes) (layers[depth[n]] ??= []).push(n)
    const wide = Math.max(...layers.map((l) => l.length)) > 1
    layers.forEach((l, i) => l.forEach((n, j) => {
      const side = l.length > 1 ? j - (l.length - 1) / 2 : wide ? 0 : i % 2 ? 0.5 : -0.5
      pos[n] = tall ? { x: side, y: i } : { x: i, y: side }
    }))
    return pos
  }
  const degree = (n: string) => edges.filter((e) => e.from === n || e.to === n).length
  const hub = center ?? nodes.reduce((a, b) => (degree(b) > degree(a) ? b : a))
  if (nodes.length > 2 && degree(hub) === edges.length) {
    pos[hub] = { x: 0, y: 0 }
    const around = nodes.filter((n) => n !== hub)
    around.forEach((n, i) => {
      const a = (2 * Math.PI * (i + 0.5)) / around.length - Math.PI / 2
      pos[n] = { x: Math.cos(a), y: Math.sin(a) }
    })
    return pos
  }
  return force(nodes, edges, hub)
}

/** Небольшая силовая раскладка без случайности: один и тот же граф всегда выглядит одинаково. */
function force(nodes: string[], edges: GEdge[], hub: string): Pos {
  const n = nodes.length
  const p = nodes.map((id, i) => {
    const a = i * 2.39996
    const r = id === hub ? 0 : 0.3 + 0.7 * Math.sqrt(i / n)
    return { x: r * Math.cos(a), y: r * Math.sin(a) }
  })
  const at = new Map(nodes.map((id, i) => [id, i]))
  const pairs = [...new Set(edges.map((e) => [at.get(e.from)!, at.get(e.to)!].sort((a, b) => a - b).join()))]
    .map((s) => s.split(',').map(Number)).filter(([a, b]) => a !== b)
  const k = 1.3 / Math.sqrt(n)
  for (let step = 0; step < 320; step++) {
    const move = p.map(() => ({ x: 0, y: 0 }))
    const pull = (i: number, j: number, f: (d: number) => number) => {
      const dx = p[i].x - p[j].x
      const dy = p[i].y - p[j].y
      const d = Math.hypot(dx, dy) || 1e-3
      const v = f(d) / d
      move[i].x += dx * v
      move[i].y += dy * v
      move[j].x -= dx * v
      move[j].y -= dy * v
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) pull(i, j, (d) => (k * k) / d)
    for (const [a, b] of pairs) pull(a, b, (d) => (-d * d) / k)
    const heat = 0.12 * (1 - step / 320)
    p.forEach((q, i) => {
      if (nodes[i] === hub) return
      const l = Math.hypot(move[i].x, move[i].y) || 1
      q.x += (move[i].x / l) * Math.min(l, heat)
      q.y += (move[i].y / l) * Math.min(l, heat)
    })
  }
  return Object.fromEntries(nodes.map((id, i) => [id, p[i]]))
}
