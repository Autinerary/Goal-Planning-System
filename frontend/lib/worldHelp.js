// Kept identical in the two independent deployments. Language affects words, never location.
export const DIRECTORY = 'https://findahelpline.com/'

const labels = {
  en: {
    title: 'Talk to someone now', help: 'Help right now',
    danger: 'If you or someone else is in immediate danger, contact local emergency services where you are now.',
    choose: 'Choose your country to find a helpline',
    options: 'You don’t have to do this alone. Phone, text or chat options and hours vary by country. This link opens another website.',
    region: 'More numbers for Canada and the US', us: 'US', emergency: 'Emergency services',
    student: 'college and university students in Ontario', youth: 'young people',
    text: 'Text now', call: 'Call now', either: 'text or call', or: 'or', any: 'any time',
    note: 'Autinerary isn’t a crisis service and doesn’t provide medical advice.',
  },
  es: {
    title: 'Habla con alguien ahora', help: 'Ayuda inmediata',
    danger: 'Si tú u otra persona corren peligro inmediato, contacta ahora con los servicios de emergencia del lugar donde estás.',
    choose: 'Elige tu país para encontrar una línea de ayuda',
    options: 'No tienes que afrontar esto sin apoyo. Las opciones de llamada, mensajes o chat y los horarios varían según el país. El enlace abre otro sitio web.',
    region: 'Más números para Canadá y Estados Unidos', us: 'Estados Unidos', emergency: 'Emergencias',
    student: 'estudiantes de educación superior en Ontario', youth: 'jóvenes',
    text: 'Enviar SMS', call: 'Llamar', either: 'envía un SMS o llama al', or: 'o', any: 'a cualquier hora',
    note: 'Autinerary no es un servicio de crisis ni ofrece asesoramiento médico.',
  },
  fr: {
    title: 'Parler à quelqu’un maintenant', help: 'Aide immédiate',
    danger: 'Si vous ou une autre personne êtes en danger immédiat, contactez maintenant les services d’urgence là où vous êtes.',
    choose: 'Choisissez votre pays pour trouver une ligne d’aide',
    options: 'Vous pouvez demander du soutien. Les horaires et les possibilités d’appel, de SMS ou de clavardage varient selon les pays. Ce lien ouvre un autre site.',
    region: 'Autres numéros pour le Canada et les États-Unis', us: 'États-Unis', emergency: 'Urgences',
    student: 'étudiants du collégial et de l’université en Ontario', youth: 'jeunes',
    text: 'Envoyer un SMS', call: 'Appeler', either: 'envoyez un SMS ou appelez le', or: 'ou', any: 'à toute heure',
    note: 'Autinerary n’est pas un service de crise et ne donne pas de conseils médicaux.',
  },
  zh: {
    title: '现在就找人聊聊', help: '立即求助',
    danger: '如果你或他人正面临紧迫危险，请立即联系你所在地区的紧急救援服务。',
    choose: '选择所在国家或地区，查找求助热线',
    options: '你不必独自面对。电话、短信、在线聊天服务和开放时间因地区而异。此链接会打开其他网站。',
    region: '加拿大和美国的更多号码', us: '美国', emergency: '紧急救援', student: '安大略省高校学生', youth: '青少年',
    text: '发送短信', call: '拨打电话', either: '发短信或致电', or: '或', any: '全天',
    note: 'Autinerary 不提供危机干预服务或医疗建议。',
  },
  de: {
    title: 'Jetzt mit jemandem sprechen', help: 'Soforthilfe',
    danger: 'Wenn du oder eine andere Person in akuter Gefahr seid, verständige jetzt den örtlichen Notdienst an deinem Aufenthaltsort.',
    choose: 'Land auswählen und eine Anlaufstelle finden',
    options: 'Du musst das nicht allein schaffen. Telefon-, SMS- und Chatangebote sowie die Zeiten sind je nach Land unterschiedlich. Dieser Link öffnet eine andere Website.',
    region: 'Weitere Nummern für Kanada und die USA', us: 'USA', emergency: 'Notruf', student: 'Studierende in Ontario', youth: 'junge Menschen',
    text: 'SMS senden', call: 'Anrufen', either: 'SMS oder Anruf an', or: 'oder', any: 'jederzeit',
    note: 'Autinerary ist kein Krisendienst und bietet keine medizinische Beratung an.',
  },
  it: {
    title: 'Parla con qualcuno ora', help: 'Aiuto immediato',
    danger: 'Se tu o un’altra persona siete in pericolo immediato, contatta subito i servizi di emergenza del luogo in cui ti trovi.',
    choose: 'Scegli il paese in cui ti trovi per cercare una linea di aiuto',
    options: 'Non devi affrontare tutto senza aiuto. Le opzioni di chiamata, SMS e chat e gli orari variano in base al paese. Questo link apre un altro sito.',
    region: 'Altri numeri per il Canada e gli Stati Uniti', us: 'Stati Uniti', emergency: 'Emergenze', student: 'studenti di college e università in Ontario', youth: 'giovani',
    text: 'Invia un SMS', call: 'Chiama', either: 'invia un SMS o chiama il', or: 'o', any: 'a qualsiasi ora',
    note: 'Autinerary non è un servizio di assistenza in caso di crisi e non fornisce consigli medici.',
  },
  pt: {
    title: 'Fale com alguém agora', help: 'Ajuda imediata',
    danger: 'Se você ou outra pessoa estiver em perigo imediato, entre em contato agora com os serviços de emergência do local onde você está.',
    choose: 'Escolha seu país para encontrar uma linha de apoio',
    options: 'Você não precisa lidar com isso sem apoio. As opções de telefone, SMS e chat e os horários variam conforme o país. Este link abre outro site.',
    region: 'Mais números para o Canadá e os Estados Unidos', us: 'Estados Unidos', emergency: 'Emergências', student: 'estudantes do ensino superior em Ontário', youth: 'jovens',
    text: 'Enviar SMS', call: 'Ligar', either: 'envie um SMS ou ligue para', or: 'ou', any: 'a qualquer hora',
    note: 'Autinerary não é um serviço de atendimento a crises e não oferece orientação médica.',
  },
}

export function worldHelp(code = 'en') {
  const lang = typeof code === 'string' && Object.hasOwn(labels, code) ? code : 'en'
  const words = labels[/** @type {keyof typeof labels} */ (lang)]
  const ca = { es: 'Canadá', zh: '加拿大', de: 'Kanada', pt: 'Canadá' }[lang] || 'Canada'
  // Regional numbers are explicit, not suggestions based on a profile, IP or language.
  const lines = [
    { name: `${words.emergency} (${ca} / ${words.us})`, how: '911', tel: '911' },
    { name: `9-8-8 Suicide Crisis Helpline (${ca})`, how: `${words.either} 9-8-8, ${words.any}`, tel: '988', sms: '988' },
    { name: `988 Suicide & Crisis Lifeline (${words.us})`, how: `${words.either} 988, ${words.any}`, tel: '988', sms: '988', outsideCanada: true },
    { name: `Good2Talk (${words.student}, ${ca})`, how: 'SMS: GOOD2TALKON → 686868 · 1-866-925-5454', tel: '18669255454', sms: '686868', smsBody: 'GOOD2TALKON' },
    { name: `Kids Help Phone (${words.youth}, ${ca})`, how: 'SMS: CONNECT → 686868 · 1-800-668-6868', tel: '18006686868', sms: '686868', smsBody: 'CONNECT' },
  ]
  return { ...words, lines }
}

export function smsHref(to, body = '') {
  return `sms:${to}${body ? `?&body=${encodeURIComponent(body)}` : ''}`
}

/** Show the start of the current exchange's help, not the bottom of a tall card.
 * A reply can arrive while someone is already using the card under their question.
 * @param {HTMLElement} log
 * @param {ReadonlyArray<{ role: string, care?: boolean }>} turns
 * @param {Element | null} [previous]
 */
export function revealCare(log, turns, previous = null) {
  const last = turns.at(-1), before = turns.at(-2)
  if (!last?.care && !(last?.role === 'assistant' && before?.role === 'user' && before.care)) return null
  const cards = log.querySelectorAll('[data-care-card]')
  const card = cards[cards.length - 1]
  if (!card) return null
  if (card !== previous) {
    const top = log.scrollTop + card.getBoundingClientRect().top - log.getBoundingClientRect().top
    log.scrollTo({ top, behavior: 'instant' })
  }
  return card
}