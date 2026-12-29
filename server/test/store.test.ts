import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { MarksError, parseMarks, readMarks, writeMarks, type Marks } from '../src/store'

const dir = await mkdtemp(path.join(tmpdir(), 'last-hop-marks-'))
afterAll(async () => { await rm(dir, { recursive: true, force: true }) })

describe('parseMarks', () => {
  it('проходит валидацию для обычного тела', () => {
    const marks = parseMarks({
      marks: {
        'case:T000001:chain': { status: 'check', note: 'позвонить', done: [0, 2] },
        'acc:ACC0127': { status: 'clear', note: '' },
        'case:T000002:cycle': { status: '', note: '' },
      },
    })
    expect(marks['case:T000001:chain']).toEqual({ status: 'check', note: 'позвонить', done: [0, 2] })
    expect(marks['acc:ACC0127']).toEqual({ status: 'clear', note: '' })
  })

  it('убирает дубликаты из done и сортирует', () => {
    const marks = parseMarks({ marks: { 'case:T000001:chain': { status: 'check', note: '', done: [2, 0, 2, 1] } } })
    expect(marks['case:T000001:chain']!.done).toEqual([0, 1, 2])
  })

  it('отклоняет неровные тела', () => {
    for (const body of [null, [], 'x', {}, { marks: [] }, { marks: { 'a': 'b' } }]) {
      expect(() => parseMarks(body)).toThrow(MarksError)
    }
  })

  it('отклоняет плохой status и плохой ключ', () => {
    expect(() => parseMarks({ marks: { 'a': { status: 'nope', note: '' } } })).toThrow(MarksError)
    expect(() => parseMarks({ marks: { '../etc': { status: 'check', note: '' } } })).toThrow(MarksError)
  })

  it('отклоняет плохой done', () => {
    for (const done of ['x', -1, 1.5, '2', [0, 'x']]) {
      expect(() => parseMarks({ marks: { 'a': { status: 'check', note: '', done } } })).toThrow(MarksError)
    }
  })

  it('обрезает длинную заметку', () => {
    const marks = parseMarks({ marks: { 'a': { status: 'check', note: 'x'.repeat(999) } } })
    expect(marks['a']!.note.length).toBe(500)
  })
})

describe('readMarks / writeMarks', () => {
  it('roundtrip: записать и прочитать', async () => {
    const fileKey = '78:1000:T000001:T000999:12345678'
    const marks: Marks = { 'case:T000001:chain': { status: 'check', note: 'заметка', done: [1] } }
    await writeMarks(dir, fileKey, marks)
    expect(await readMarks(dir, fileKey)).toEqual(marks)
  })

  it('возвращает null, если файла нет', async () => {
    expect(await readMarks(dir, 'нет-такого-ключа')).toBeNull()
  })

  it('целиком заменяет предыдущую запись', async () => {
    const fileKey = '78:100:T000001:T000099:1'
    await writeMarks(dir, fileKey, { a: { status: 'check', note: '' } } as Marks)
    await writeMarks(dir, fileKey, { b: { status: 'clear', note: '' } } as Marks)
    expect(await readMarks(dir, fileKey)).toEqual({ b: { status: 'clear', note: '' } })
  })

  it('имена файлов в каталоге — hex-хэши, без цифр из ключа', async () => {
    const fileKey = '78:1000:T000001:T000999:12345678'
    await writeMarks(dir, fileKey, { a: { status: 'check', note: '' } })
    const { readdir } = await import('node:fs/promises')
    const names = await readdir(dir)
    expect(names.length).toBeGreaterThan(0)
    for (const n of names) expect(n).toMatch(/^[0-9a-f]{64}\.json$/)
    // и в имени нет ни T000001, ни других частей ключа
    const joined = names.join(',')
    expect(joined).not.toContain('T000001')
    expect(joined).not.toContain('12345678')
  })
})
