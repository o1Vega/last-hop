interface Downloads { save(file: { filename: string; data: string }): Promise<unknown> }
declare global {
  interface Window { claude?: { use?: (name: string) => Promise<unknown> } }
}

/** Скачивание файла. На странице claude.ai обычная ссылка не работает, там файл отдаёт сама площадка. */
export async function save(name: string, text: string): Promise<void> {
  if (window.claude?.use) {
    const d = (await window.claude.use('downloads')) as Downloads | null
    if (d) await d.save({ filename: name, data: text }).catch(() => {})
    return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
