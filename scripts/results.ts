/** Пересчитать results.csv: npm run results [-- файл.csv куда.csv] */
import { readFileSync, writeFileSync } from 'node:fs'
import { decode, loadTransactions, resultsCsv } from '../src/engine/csv'
import { analyze } from '../src/engine/engine'

const [src = 'public/transactions.csv', dst = 'results.csv'] = process.argv.slice(2)
try {
  const res = analyze(loadTransactions(decode(readFileSync(src))).tx)
  writeFileSync(dst, resultsCsv(res.tx))
  console.log(`${dst}: операций ${res.tx.length}, с оценкой 70 и выше ${res.tx.filter((t) => t.score >= 70).length}, случаев ${res.cases.length}`)
} catch (e) {
  console.error('Ошибка:', (e as Error).message)
  process.exit(1)
}
