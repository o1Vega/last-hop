/**
 * «Второй вопрос»: вместо кода из SMS спрашиваем владельца о ситуации.
 * Вопросы подбираются по виду схемы. Ответы не меняют риск-скор: их читает аналитик.
 */
import { cityName, clock, day, money } from './format'
import { tr } from './lang'
import type { Case, Result, Role, Tx } from './types'

export interface Question {
  text: string
  alarm: 'да' | 'нет' // какой ответ настораживает
}
export interface Survey {
  who: string
  how: 'chat' | 'call'
  why: string
  questions: Question[]
}

const ASK: Role[] = ['source', 'victim', 'burst', 'card', 'splitter', 'spender', 'loop']

export function buildSurvey(c: Case, tx: Tx, res: Result): Survey {
  const role = ASK.find((r) => Object.values(c.roles).includes(r)) ?? 'source'
  const first = res.byId.get(c.tx[0])!
  const who = c.roles[tx.from] === role ? tx.from : c.kind === 'cycle' ? first.from : Object.keys(c.roles).find((a) => c.roles[a] === role)!
  const own: Tx = tx.from === who ? tx : first
  const paid: Question = { text: tr(`Вы сами отправили ${money(own.amount)} в ${clock(own.time)}?`, `Сағат ${clock(own.time)} кезінде ${money(own.amount)} өзіңіз жібердіңіз бе?`, `Did you send ${money(own.amount)} at ${clock(own.time)} yourself?`), alarm: 'нет' }
  const chat = (questions: Question[]): Survey => ({ who, how: 'chat', why: tr('Сообщение владельцу счёта в приложении банка', 'Шот иесіне банк қосымшасындағы хабарлама', 'A message to the account owner in the bank app'), questions })
  switch (c.kind) {
    case 'night_burst':
      return {
        who, how: 'call', why: tr('Телефон мог попасть к другому, поэтому звоним на номер из договора', 'Телефон басқа біреуде болуы мүмкін, сондықтан келісімшарттағы нөмірге қоңырау шаламыз', 'Someone else may have the phone, so we call the number in the contract'),
        questions: [
          { text: tr(`Вы делали переводы ночью ${day(c.start)}?`, `${day(c.start)} түнінде аударым жасадыңыз ба?`, `Did you make transfers on the night of ${day(c.start)}?`), alarm: 'нет' },
          { text: tr('Вы знаете этих получателей?', 'Бұл алушыларды танисыз ба?', 'Do you know these recipients?'), alarm: 'нет' },
          { text: tr('Приходили ли вам накануне коды или ссылки, которых вы не просили?', 'Алдында сұрамаған кодтар немесе сілтемелер келді ме?', 'Did you get codes or links you did not ask for the day before?'), alarm: 'да' },
        ],
      }
    case 'fanin':
      return chat([
        { text: tr('Вы лично знаете человека, которому заплатили?', 'Төлеген адамыңызды жеке танисыз ба?', 'Do you personally know the person you paid?'), alarm: 'нет' },
        { text: tr('Вы уже получили то, за что платили?', 'Төлеген нәрсеңізді алдыңыз ба?', 'Did you already receive what you paid for?'), alarm: 'нет' },
        { text: tr('Вас торопили с оплатой?', 'Сізді тезірек төлеуге асықтырды ма?', 'Were you rushed to pay?'), alarm: 'да' },
      ])
    case 'cycle':
      return chat([
        { text: tr('Этот перевод связан с договором или долгом?', 'Бұл аударым келісімшартқа немесе қарызға байланысты ма?', 'Is this transfer for a contract or a debt?'), alarm: 'нет' },
        { text: tr('Просил ли вас кто-то провести деньги через ваш счёт?', 'Біреу сізден ақшаны шотыңыз арқылы өткізуді сұрады ма?', 'Did anyone ask you to pass money through your account?'), alarm: 'да' },
        { text: tr('Обещали ли вам за это процент?', 'Ол үшін сізге пайыз уәде етті ме?', 'Were you promised a cut for it?'), alarm: 'да' },
      ])
    case 'structuring':
      return chat([
        { text: tr('Это оплата по одному договору?', 'Бұл бір келісімшарт бойынша төлем бе?', 'Is this payment for one contract?'), alarm: 'нет' },
        { text: tr('Вам советовали разбить сумму, чтобы не было вопросов?', 'Сұрақ тумас үшін соманы бөлуге кеңес берді ме?', 'Did anyone advise you to split the amount to avoid questions?'), alarm: 'да' },
        { text: tr('Вы лично знаете получателя?', 'Алушыны жеке танисыз ба?', 'Do you personally know the recipient?'), alarm: 'нет' },
      ])
    case 'travel':
      return chat([
        { text: tr('Карта сейчас у вас?', 'Карта қазір өзіңізде ме?', 'Do you have the card with you?'), alarm: 'нет' },
        { text: tr(`Вы платили в городе ${cityName(first.city)} в ${clock(first.time)}?`, `Сағат ${clock(first.time)} кезінде ${cityName(first.city)} қаласында төледіңіз бе?`, `Did you pay in ${cityName(first.city)} at ${clock(first.time)}?`), alarm: 'нет' },
        { text: tr('Вы кому-нибудь называли данные карты?', 'Карта деректерін біреуге айттыңыз ба?', 'Did you tell anyone your card details?'), alarm: 'да' },
      ])
    default:
      return chat([
        paid,
        { text: tr('Вы лично знаете получателя?', 'Алушыны жеке танисыз ба?', 'Do you personally know the recipient?'), alarm: 'нет' },
        { text: tr('Вам сейчас кто-то звонит и торопит?', 'Қазір сізге біреу қоңырау шалып, асықтырып жатыр ма?', 'Is someone calling and rushing you right now?'), alarm: 'да' },
        { text: tr('Вас просили перевести деньги на «безопасный счёт»?', 'Сізден ақшаны «қауіпсіз шотқа» аударуды сұрады ма?', 'Were you asked to move money to a “safe account”?'), alarm: 'да' },
      ])
  }
}

export function verdict(survey: Survey, answers: string[]): { alarms: number; text: string } {
  const alarms = survey.questions.filter((q, i) => answers[i] === q.alarm).length
  if (!alarms) return { alarms, text: tr('Владелец всё подтвердил. Если остальное сходится, сигнал можно снять.', 'Иесі бәрін растады. Қалғаны сәйкес келсе, сигналды алып тастауға болады.', 'The owner confirmed everything. If the rest adds up, the alert can be cleared.') }
  return { alarms, text: tr(`Настораживает ответов: ${alarms} из ${survey.questions.length}. Проверьте этот случай первым.`, `Күмәнді жауаптар: ${survey.questions.length} ішінен ${alarms}. Бұл жағдайды бірінші тексеріңіз.`, `Worrying answers: ${alarms} of ${survey.questions.length}. Check this case first.`) }
}
