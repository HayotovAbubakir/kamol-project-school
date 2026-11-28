import {
  getAttendanceForStudentMonth,
  getCampusVisitsForStudentMonth,
  getLinkByChat,
  getMonthPaid,
  getPaymentsForStudent,
  getStudentGroups,
  tashkentMonthYear,
  unlinkChat,
} from './db.mjs'
import {
  attendanceYears,
  buildMonthKeyboard,
  buildYearKeyboard,
  parseMonthPickerCallback,
} from './davomat.mjs'
import { BTN, LEGACY_BTN, keyboardForRole, mainKeyboard, removeKeyboard, staffKeyboard } from './keyboard.mjs'

const LEGACY_BTN_UNLINK = LEGACY_BTN.unlink
import {
  alreadyLinked,
  attendanceMonthText,
  campusVisitsMonthText,
  linkedOk,
  menuText,
  needLink,
  paymentsText,
  scheduleText,
  statusText,
  unlinked,
} from './messages.mjs'
import { InlineKeyboard } from 'grammy'

/** Worker UTC’da ishlaydi; maktab oyi Asia/Tashkent bo‘yicha hisoblanadi. */
function currentMonthYear() {
  return tashkentMonthYear()
}

function roleLabel(role) {
  return ({
    student: 'o‘quvchi',
    teacher: 'o‘qituvchi',
    reception: 'qabulxona',
    owner: 'egasi',
  })[role] || 'foydalanuvchi'
}

/**
 * O‘quvchi ID: `KS-` + 6 ta 16-lik belgi (Worker shunday yaratadi).
 * Bo‘sh joy, chiziqcha va prefiks yo‘qligini kechiradi: "ks a7f2c9", "KSA7F2C9", "A7F2C9".
 * Mos kelmasa null qaytaradi.
 */
export function normalizeStudentCode(text) {
  const compact = String(text || '').toUpperCase().replace(/[\s\-_–—]+/g, '')
  const match = compact.match(/^(?:KS)?([0-9A-F]{6})$/)
  return match ? `KS-${match[1]}` : null
}

const USER_FACING_ERROR = /[‘’ʻʼ]|topilmadi|yuborilgan|kerak|yaroqsiz|ulanmagan|oshmasligi|kamida|muddati|ishlating|tegishli emas|band|ruxsat/i

function dbHint(err) {
  const message = err instanceof Error ? err.message : ''
  if (/R2|file content/i.test(message)) return 'Faylni xavfsiz saqlab bo‘lmadi. PDF yoki rasm yuboring.'
  // Worker o‘zbekcha, foydalanuvchi uchun yozilgan xabar qaytargan bo‘lsa — uni ko‘rsatamiz.
  if (message && message.length <= 300 && USER_FACING_ERROR.test(message)) return message
  return 'Xatolik yuz berdi. Birozdan keyin qayta urinib ko‘ring.'
}

async function safeReply(ctx, fn) {
  try {
    await fn()
  } catch (err) {
    if (ctx.callbackQuery) {
      try { await ctx.answerCallbackQuery() } catch { /* allaqachon javob berilgan */ }
    }
    console.error('Telegram handler failed', {
      name: err instanceof Error ? err.name : 'UnknownError',
      message: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? String(err.stack || '').split('\n').slice(0, 5).join(' | ') : '',
    })
    try {
      await ctx.reply(dbHint(err))
    } catch {
      /* ignore */
    }
  }
}

async function requireStudent(db, chatId, ctx, webAppUrl) {
  const link = await getLinkByChat(db, chatId)
  const student = link?.students
  if (student) {
    const telegramId = Number(ctx.from?.id)
    if (telegramId && typeof db.syncTelegramBinding === 'function') {
      await db.syncTelegramBinding(chatId, telegramId).catch(() => {})
    }
    return student
  }
  const profile = await db.getProfileByTelegram(Number(ctx.from?.id))
  if (profile && profile.role !== 'student') {
    await ctx.reply(`${profile.name}, bu buyruq ota-ona yoki o‘quvchi uchun. Mini Appni oching.`, {
      reply_markup: staffKeyboard(webAppUrl),
    })
    return null
  }
  await ctx.reply(needLink(), removeKeyboard())
  return null
}

async function editOrReply(ctx, text) {
  try {
    await ctx.editMessageText(text)
  } catch (error) {
    const description = String(error?.description || error?.message || '')
    if (/message is not modified/i.test(description)) return
    if (/message to edit not found|message can.t be edited|message_id_invalid/i.test(description)) {
      await ctx.reply(text)
      return
    }
    throw error
  }
}

export function splitTelegramText(value, maxLength = 3800) {
  if (!Number.isInteger(maxLength) || maxLength < 1) {
    throw new RangeError('Telegram matn bo‘lagi uzunligi musbat butun son bo‘lishi kerak.')
  }
  let text = String(value || '').trim()
  const chunks = []
  while (text.length > maxLength) {
    let end = text.lastIndexOf('\n', maxLength)
    if (end < maxLength / 2) end = text.lastIndexOf(' ', maxLength)
    if (end < maxLength / 2) end = maxLength
    if (end > 0 && end < text.length
      && text.charCodeAt(end - 1) >= 0xD800 && text.charCodeAt(end - 1) <= 0xDBFF
      && text.charCodeAt(end) >= 0xDC00 && text.charCodeAt(end) <= 0xDFFF) {
      end -= 1
    }
    chunks.push(text.slice(0, end).trimEnd())
    text = text.slice(end).trimStart()
  }
  if (text) chunks.push(text)
  return chunks
}

async function selectedHomework(ctx, db) {
  const chatId = ctx.chat.id
  const existing = await getLinkByChat(db, chatId)
  if (!existing?.students) {
    await ctx.reply(needLink(), removeKeyboard())
    return null
  }

  let targetHomework = await db.getPendingHomework(chatId)
  if (!targetHomework) {
    const homeworkList = await db.getStudentHomework(chatId)
    if (homeworkList.length > 1) {
      const keyboard = new InlineKeyboard()
      for (const homework of homeworkList.slice(0, 30)) {
        // Kod nuqtalari bo‘yicha qisqartiramiz — emoji yarmi qolib ketmasin.
        const title = [...String(homework.title || 'Uy vazifasi')].slice(0, 48).join('')
        keyboard.text(title, `homework:${homework.id}`).row()
      }
      await ctx.reply('Fayl qaysi vazifa uchun? Tanlang:', { reply_markup: keyboard })
      return null
    }
    targetHomework = homeworkList[0] || null
    if (targetHomework) await db.selectHomework(chatId, targetHomework.id)
  }
  if (!targetHomework) {
    await ctx.reply('Hozir topshirish uchun ochiq vazifa yo‘q.')
    return null
  }
  return targetHomework
}

async function replyDraftStatus(ctx, db, homeworkId, title) {
  const draft = await db.getHomeworkDraftState(ctx.chat.id, homeworkId)
  if (!draft) throw new Error('Vazifa draftini topib bo‘lmadi.')
  const hasContent = Boolean(String(draft.content_text || draft.text_answer || '').trim())
    || draft.files?.some((file) => file.kind === 'attachment')
  const proof = draft.files?.find((file) => file.kind === 'voice' || file.kind === 'video_note')
  if (hasContent && proof) {
    const keyboard = new InlineKeyboard().text('Yuborish', `submit-homework:${homeworkId}`)
    await ctx.reply(`“${title}” uchun material va ${proof.kind === 'voice' ? 'ovozli xabar' : 'dumaloq video'} tayyor. Yuborishni tasdiqlang.`, {
      reply_markup: keyboard,
    })
  } else {
    const missing = [
      !hasContent ? 'kamida bitta fayl yoki matn' : '',
      !proof ? 'kamida 3 soniyalik bitta dumaloq video yoki ovozli xabar' : '',
    ].filter(Boolean).join(' va ')
    await ctx.reply(`Draft saqlandi. Yuborish uchun ${missing} kerak.`)
  }
}

async function handleUploadMessage(ctx, db) {
  const targetHomework = await selectedHomework(ctx, db)
  if (!targetHomework) return
  const file = ctx.message.document || ctx.message.photo?.at(-1)
  if (!file) return
  if (file.file_size > 20 * 1024 * 1024) {
    await ctx.reply('Bot orqali 20 MB gacha fayl yuboriladi. Kattaroq faylni ilovadan yuklang.')
    return
  }
  await db.addTelegramHomeworkFile(ctx.chat.id, targetHomework.homework_id || targetHomework.id, file.file_id, {
    name: ctx.message.document?.file_name || 'telegram-rasm.jpg',
    mimeType: ctx.message.document?.mime_type || 'image/jpeg',
    telegramChatId: ctx.chat.id,
    telegramMessageId: ctx.message.message_id,
  })
  await replyDraftStatus(ctx, db, targetHomework.homework_id || targetHomework.id, targetHomework.title)
}

async function replyHolat(ctx, db, student, webAppUrl) {
  const { month, year } = currentMonthYear()
  const groups = await getStudentGroups(db, student.id)
  const expected = groups.reduce((sum, g) => sum + (Number(g.monthly_fee) || 0), 0)
  const paid = await getMonthPaid(db, student.id, month, year)
  const remaining = Math.max(0, expected - paid)
  await ctx.reply(
    statusText({ student, groups, expected, paid, remaining, month, year }),
    { reply_markup: mainKeyboard(webAppUrl) },
  )
}

function pickerKindLabel(kind) {
  return kind === 'tashrif' ? 'tashriflarni' : 'davomatni'
}

async function promptMonthPicker(ctx, db, student, webAppUrl, kind = 'davomat') {
  const joinedAt = student.joined_at || student.joinedAt || ''
  const years = attendanceYears(joinedAt)
  if (years.length > 1) {
    await ctx.reply(`Qaysi yil bo‘yicha ${pickerKindLabel(kind)} ko‘rasiz?`, {
      reply_markup: buildYearKeyboard(years, { prefix: kind }),
    })
    return
  }
  const [year] = years
  await ctx.reply(`Qaysi oy? (${year}-yil)`, {
    reply_markup: buildMonthKeyboard(year, joinedAt, { showBack: false, prefix: kind }),
  })
}

async function sendDavomatMonth(ctx, db, student, webAppUrl, year, month) {
  const rows = await getAttendanceForStudentMonth(db, student.id, year, month)
  const chunks = splitTelegramText(attendanceMonthText(rows, year, month))
  for (const [index, chunk] of chunks.entries()) {
    await ctx.reply(chunk, index === chunks.length - 1
      ? { reply_markup: mainKeyboard(webAppUrl) }
      : undefined)
  }
}

async function sendTashrifMonth(ctx, db, student, webAppUrl, year, month) {
  const rows = await getCampusVisitsForStudentMonth(db, student.id, year, month)
  const chunks = splitTelegramText(campusVisitsMonthText(rows, year, month))
  for (const [index, chunk] of chunks.entries()) {
    await ctx.reply(chunk, index === chunks.length - 1
      ? { reply_markup: mainKeyboard(webAppUrl) }
      : undefined)
  }
}

async function replyJadval(ctx, db, student, webAppUrl) {
  const rows = await db.getStudentSchedule(student.id)
  const chunks = splitTelegramText(scheduleText(rows))
  for (const [index, chunk] of chunks.entries()) {
    await ctx.reply(chunk, index === chunks.length - 1
      ? { reply_markup: mainKeyboard(webAppUrl) }
      : undefined)
  }
}

async function replyTolov(ctx, db, student, webAppUrl) {
  const rows = await getPaymentsForStudent(db, student.id, 50)
  const chunks = splitTelegramText(paymentsText(rows))
  for (const [index, chunk] of chunks.entries()) {
    await ctx.reply(chunk, index === chunks.length - 1
      ? { reply_markup: mainKeyboard(webAppUrl) }
      : undefined)
  }
}

async function unlinkCurrentChat(ctx, db) {
  if (typeof db.unlinkTelegramUser === 'function') {
    await db.unlinkTelegramUser(ctx.chat.id, ctx.from?.id)
  } else {
    await unlinkChat(db, ctx.chat.id)
  }
  await ctx.reply(unlinked(), removeKeyboard())
}

/** Bitta xabar: birinchi so‘z login, qolgani parol. Parolda bo‘sh joy bo‘lishi mumkin. */
export function parseLoginMessage(text) {
  const value = String(text || '').trim()
  const space = value.search(/\s/)
  if (space < 2) return null
  const username = value.slice(0, space).trim()
  const password = value.slice(space).trim()
  if (username.length < 2 || !password) return null
  if (password.length < 6) return { error: 'short' }
  return { username, password }
}

export function registerHandlers(bot, db, webAppUrl, token) {
  if (!token) throw new Error('Telegram bot token is required.')

  async function setPrivateChatMenuButton(ctx) {
    if (ctx.chat?.type !== 'private' || !webAppUrl || typeof ctx.api?.setChatMenuButton !== 'function') return
    try {
      await ctx.api.setChatMenuButton({
        chat_id: ctx.chat.id,
        menu_button: {
          type: 'web_app',
          text: 'Ilovani ochish',
          web_app: { url: webAppUrl },
        },
      })
    } catch (error) {
      // Menyu tugmasi deploy skriptida ham o‘rnatiladi; bu xato /start oqimini to‘xtatmasin.
      console.error('setChatMenuButton failed', error instanceof Error ? error.message : String(error))
    }
  }

  // O‘quvchi ma’lumotlari (to‘lov, davomat) guruhlarga chiqmasligi uchun bot faqat shaxsiy chatda ishlaydi.
  if (typeof bot.use === 'function') {
    bot.use(async (ctx, next) => {
      const type = ctx.chat?.type
      if (!type || type === 'private') {
        if (type === 'private') void setPrivateChatMenuButton(ctx)
        return next()
      }
      if (ctx.callbackQuery) {
        try { await ctx.answerCallbackQuery({ text: 'Bot faqat shaxsiy chatda ishlaydi.' }) } catch { /* ignore */ }
        return undefined
      }
      if (/^\/\w+/.test(String(ctx.message?.text || ''))) {
        try { await ctx.reply('Bot faqat shaxsiy chatda ishlaydi.') } catch { /* ignore */ }
      }
      return undefined
    })
  }

  bot.command('start', async (ctx) => {
    if (ctx.chat.type !== 'private') {
      await ctx.reply('Bu buyruq faqat shaxsiy chatda ishlaydi.')
      return
    }

    await safeReply(ctx, async () => {
      await setPrivateChatMenuButton(ctx)
      const chatId = ctx.chat.id
      const payload = String(ctx.match || '').trim()
      if (payload.startsWith('hw_')) {
        const homeworkId = payload.slice(3)
        const student = await requireStudent(db, chatId, ctx, webAppUrl)
        if (!student) return
        const homework = await db.selectHomework(chatId, homeworkId)
        if (!homework?.title) {
          await ctx.reply('Uy vazifasi topilmadi yoki sizga biriktirilmagan.')
          return
        }
        await ctx.reply(`“${homework.title}”\n\n1) Fayl, rasm yoki matn yuboring.\n2) Ovozli xabar yoki dumaloq video yuboring (kamida 3 soniya).\n3) “Yuborish” ni bosing.`)
        return
      }
      const studentCode = normalizeStudentCode(payload)
      if (payload && !studentCode && !payload.includes(' ')) {
        const staff = payload.startsWith('login_')
        const code = staff ? payload.slice(6) : payload
        const profile = await db.consumeInvite(code, Number(ctx.from.id), staff)
        await ctx.reply(`Telegram akkaunt ulandi, ${profile.name} (${roleLabel(profile.role)}).`, {
          reply_markup: keyboardForRole(profile.role, webAppUrl),
        })
        return
      }
      const link = await getLinkByChat(db, chatId)
      if (link?.students) {
        const telegramId = Number(ctx.from?.id)
        if (telegramId && typeof db.syncTelegramBinding === 'function') {
          await db.syncTelegramBinding(chatId, telegramId).catch(() => {})
        }
        await ctx.reply(alreadyLinked(link.students), { reply_markup: mainKeyboard(webAppUrl) })
        return
      }
      const profile = await db.getProfileByTelegram(Number(ctx.from.id))
      if (profile && profile.role !== 'student') {
        await ctx.reply(`${profile.name}, ilovani oching.`, {
          reply_markup: staffKeyboard(webAppUrl),
        })
        return
      }
      // Login va parol bilan ulanmagan chat.
      await db.setLoginStep?.(ctx.chat.id, 'username', '')
      await ctx.reply('Assalomu alaykum! Kamol School boti.\n\nAvval loginni yuboring. Keyin parolni so‘rayman.', removeKeyboard())
    })
  })

  bot.command('login', async (ctx) => {
    if (ctx.chat.type !== 'private') {
      await ctx.reply('Login faqat shaxsiy chatda ishlaydi.')
      return
    }

    await safeReply(ctx, async () => {
      await setPrivateChatMenuButton(ctx)
      const parsed = parseLoginMessage(String(ctx.match || ''))
      if (!parsed || parsed.error) {
        await db.setLoginStep?.(ctx.chat.id, 'username', '')
        await ctx.reply('Loginni yuboring.', removeKeyboard())
        return
      }
      const profile = await db.loginWithPassword(parsed.username, parsed.password, ctx.chat.id, Number(ctx.from.id))
      await db.clearLoginStep?.(ctx.chat.id)
      if (profile.role === 'student') {
        await ctx.reply(linkedOk(profile), { reply_markup: mainKeyboard(webAppUrl) })
        return
      }
      await ctx.reply(`${profile.name}, ilovani oching.`, {
        reply_markup: staffKeyboard(webAppUrl),
      })
    })
  })

  bot.command('savol', async (ctx) => {
    await safeReply(ctx, async () => {
      const student = await requireStudent(db, ctx.chat.id, ctx, webAppUrl)
      if (!student) return
      const text = String(ctx.match || '').trim()
      if (!text) {
        await ctx.reply('Yozing: /savol Savolingiz')
        return
      }
      await db.createQuestion(ctx.chat.id, text)
      await ctx.reply('Savol yuborildi. Javob shu chatga keladi.')
    })
  })

  bot.callbackQuery(/^homework:([0-9a-f-]{36})$/, async (ctx) => {
    await safeReply(ctx, async () => {
      const homeworkId = ctx.match[1]
      const homework = await db.selectHomework(ctx.chat.id, homeworkId)
      await ctx.answerCallbackQuery({ text: 'Vazifa tanlandi.' })
      await editOrReply(ctx, `${homework?.title ? `“${homework.title}”\n` : ''}Endi fayl, rasm yoki matn yuboring, keyin kamida 3 soniyalik ovozli xabar yoki dumaloq video yuboring.`)
    })
  })

  bot.callbackQuery(/^(davomat|tashrif):(y:\d{4}|m:\d{4}-\d{2}|back)$/, async (ctx) => {
    await safeReply(ctx, async () => {
      const student = await requireStudent(db, ctx.chat.id, ctx, webAppUrl)
      if (!student) return
      const parsed = parseMonthPickerCallback(ctx.callbackQuery?.data || '')
      if (!parsed) {
        await ctx.answerCallbackQuery({ text: 'Noto‘g‘ri tanlov.' })
        return
      }
      const joinedAt = student.joined_at || student.joinedAt || ''
      if (parsed.action === 'back') {
        const years = attendanceYears(joinedAt)
        await ctx.answerCallbackQuery()
        await ctx.editMessageText(`Qaysi yil bo‘yicha ${pickerKindLabel(parsed.kind)} ko‘rasiz?`, {
          reply_markup: buildYearKeyboard(years, { prefix: parsed.kind }),
        })
        return
      }
      if (parsed.action === 'year') {
        await ctx.answerCallbackQuery({ text: `${parsed.year}-yil` })
        await ctx.editMessageText(`Qaysi oy? (${parsed.year}-yil)`, {
          reply_markup: buildMonthKeyboard(parsed.year, joinedAt, {
            showBack: attendanceYears(joinedAt).length > 1,
            prefix: parsed.kind,
          }),
        })
        return
      }
      await ctx.answerCallbackQuery()
      if (parsed.kind === 'tashrif') {
        await sendTashrifMonth(ctx, db, student, webAppUrl, parsed.year, parsed.month)
        return
      }
      await sendDavomatMonth(ctx, db, student, webAppUrl, parsed.year, parsed.month)
    })
  })

  bot.callbackQuery(/^submit-homework:([0-9a-f-]{36})$/, async (ctx) => {
    await safeReply(ctx, async () => {
      await db.confirmHomework(ctx.chat.id, ctx.match[1])
      await ctx.answerCallbackQuery({ text: 'Topshiriq yuborildi.' })
      await editOrReply(ctx, 'Vazifa o‘qituvchiga yuborildi ✅')
    })
  })

  // Eskirgan yoki noma’lum tugma bosilganda yuklanish belgisi osilib qolmasin.
  bot.on('callback_query:data', async (ctx) => {
    try {
      await ctx.answerCallbackQuery({ text: 'Bu tugma eskirgan. /menu ni bosing.' })
    } catch { /* ignore */ }
  })

  bot.command('menu', async (ctx) => {
    await safeReply(ctx, async () => {
      const student = await requireStudent(db, ctx.chat.id, ctx, webAppUrl)
      if (!student) return
      await ctx.reply(`${student.name}\n\n${menuText()}`, { reply_markup: mainKeyboard(webAppUrl) })
    })
  })

  bot.command('holat', async (ctx) => {
    await safeReply(ctx, async () => {
      const student = await requireStudent(db, ctx.chat.id, ctx, webAppUrl)
      if (!student) return
      await replyHolat(ctx, db, student, webAppUrl)
    })
  })

  bot.command('jadval', async (ctx) => {
    await safeReply(ctx, async () => {
      const student = await requireStudent(db, ctx.chat.id, ctx, webAppUrl)
      if (!student) return
      await replyJadval(ctx, db, student, webAppUrl)
    })
  })

  bot.command('davomat', async (ctx) => {
    await safeReply(ctx, async () => {
      const student = await requireStudent(db, ctx.chat.id, ctx, webAppUrl)
      if (!student) return
      await promptMonthPicker(ctx, db, student, webAppUrl, 'davomat')
    })
  })

  bot.command('tashrif', async (ctx) => {
    await safeReply(ctx, async () => {
      const student = await requireStudent(db, ctx.chat.id, ctx, webAppUrl)
      if (!student) return
      await promptMonthPicker(ctx, db, student, webAppUrl, 'tashrif')
    })
  })

  bot.command('tolov', async (ctx) => {
    await safeReply(ctx, async () => {
      const student = await requireStudent(db, ctx.chat.id, ctx, webAppUrl)
      if (!student) return
      await replyTolov(ctx, db, student, webAppUrl)
    })
  })

  bot.command('unlink', async (ctx) => {
    await safeReply(ctx, async () => {
      await unlinkCurrentChat(ctx, db)
    })
  })

  bot.on('message:document', async (ctx) => {
    await safeReply(ctx, async () => {
      const caption = String(ctx.message.caption || '')
      if (/^\/savol(?:@\w+)?\s+/i.test(caption)) {
        const student = await requireStudent(db, ctx.chat.id, ctx, webAppUrl)
        if (!student) return
        await db.createQuestion(ctx.chat.id, caption.replace(/^\/savol(?:@\w+)?\s+/i, '').trim(), {
          file_id: ctx.message.document.file_id,
          file_name: ctx.message.document.file_name || 'savol-fayli',
          file_kind: 'attachment',
        })
        await ctx.reply('Savol va fayl yuborildi.')
        return
      }
      await handleUploadMessage(ctx, db)
    })
  })

  bot.on('message:photo', async (ctx) => {
    await safeReply(ctx, async () => {
      const caption = String(ctx.message.caption || '')
      if (/^\/savol(?:@\w+)?\s+/i.test(caption)) {
        const student = await requireStudent(db, ctx.chat.id, ctx, webAppUrl)
        if (!student) return
        const photo = ctx.message.photo.at(-1)
        await db.createQuestion(ctx.chat.id, caption.replace(/^\/savol(?:@\w+)?\s+/i, '').trim(), {
          file_id: photo.file_id,
          file_name: 'savol-rasmi.jpg',
          file_kind: 'attachment',
        })
        await ctx.reply('Savol va rasm yuborildi.')
        return
      }
      await handleUploadMessage(ctx, db)
    })
  })

  for (const [messageType, proofKind] of [['voice', 'voice'], ['video_note', 'video_note']]) {
    bot.on(`message:${messageType}`, async (ctx) => {
      await safeReply(ctx, async () => {
        const caption = String(ctx.message.caption || '')
        if (proofKind === 'voice' && /^\/savol(?:@\w+)?\s+/i.test(caption)) {
          const student = await requireStudent(db, ctx.chat.id, ctx, webAppUrl)
          if (!student) return
          await db.createQuestion(ctx.chat.id, caption.replace(/^\/savol(?:@\w+)?\s+/i, '').trim(), {
            file_id: ctx.message.voice.file_id,
            file_name: 'savol-ovoz.ogg',
            file_kind: 'voice',
          })
          await ctx.reply('Savol va ovozli xabar yuborildi.')
          return
        }
        const targetHomework = await selectedHomework(ctx, db)
        if (!targetHomework) return
        const proof = ctx.message[messageType]
        if (!proof || Number(proof.duration || 0) < 3) {
          await ctx.reply('Juda qisqa. Kamida 3 soniya yozib yuboring.')
          return
        }
        const draft = await db.getHomeworkDraftState(ctx.chat.id, targetHomework.homework_id || targetHomework.id)
        if (draft?.files?.some((file) => file.kind === 'voice' || file.kind === 'video_note')) {
          await ctx.reply('Ovozli xabar allaqachon qo‘shilgan. “Yuborish” ni bosing.')
          return
        }
        await db.addTelegramHomeworkFile(ctx.chat.id, targetHomework.homework_id || targetHomework.id, proof.file_id, {
          kind: proofKind,
          duration: proof.duration,
          mimeType: proofKind === 'voice' ? 'audio/ogg' : 'video/mp4',
          telegramChatId: ctx.chat.id,
          telegramMessageId: ctx.message.message_id,
        })
        await replyDraftStatus(ctx, db, targetHomework.homework_id || targetHomework.id, targetHomework.title)
      })
    })
  }

  // Oddiy video va audio fayl tasdiq sifatida qabul qilinmaydi — foydalanuvchiga aniq aytamiz.
  for (const messageType of ['video', 'audio']) {
    bot.on(`message:${messageType}`, async (ctx) => {
      await safeReply(ctx, async () => {
        await ctx.reply('Faqat ovozli xabar (mikrofon) yoki dumaloq video qabul qilinadi.')
      })
    })
  }

  bot.on('message:text', async (ctx) => {
    await safeReply(ctx, async () => {
      const text = (ctx.message.text || '').trim()
      if (text.startsWith('/')) return

      const chatId = ctx.chat.id
      const existing = await getLinkByChat(db, chatId)

      if (existing?.students) {
        const student = existing.students
        if (text === BTN.holat) {
          await replyHolat(ctx, db, student, webAppUrl)
          return
        }
        if (text === BTN.jadval) {
          await replyJadval(ctx, db, student, webAppUrl)
          return
        }
        if (text === BTN.davomat) {
          await promptMonthPicker(ctx, db, student, webAppUrl, 'davomat')
          return
        }
        if (text === BTN.tashrif) {
          await promptMonthPicker(ctx, db, student, webAppUrl, 'tashrif')
          return
        }
        if (text === BTN.tolov || text === LEGACY_BTN.tolov) {
          await replyTolov(ctx, db, student, webAppUrl)
          return
        }
        if (text === BTN.unlink || text === LEGACY_BTN_UNLINK) {
          await unlinkCurrentChat(ctx, db)
          return
        }
        const pending = await db.getPendingHomework(chatId)
        if (pending) {
          await db.addHomeworkText(chatId, pending.homework_id, text)
          await replyDraftStatus(ctx, db, pending.homework_id, pending.title)
          return
        }
        await ctx.reply(menuText(), { reply_markup: mainKeyboard(webAppUrl) })
        return
      }

      const staffProfile = await db.getProfileByTelegram(Number(ctx.from.id))
      if (staffProfile && staffProfile.role !== 'student') {
        await ctx.reply(`${staffProfile.name}, ilovani oching.`, {
          reply_markup: staffKeyboard(webAppUrl),
        })
        return
      }

      const oneLine = parseLoginMessage(text)
      if (oneLine && !oneLine.error) {
        const profile = await db.loginWithPassword(oneLine.username, oneLine.password, chatId, Number(ctx.from.id))
        await db.clearLoginStep?.(chatId)
        if (profile.role === 'student') {
          await ctx.reply(linkedOk(profile), { reply_markup: mainKeyboard(webAppUrl) })
          return
        }
        await ctx.reply(`${profile.name}, ilovani oching.`, { reply_markup: staffKeyboard(webAppUrl) })
        return
      }
      const pending = typeof db.getLoginStep === 'function' ? await db.getLoginStep(chatId) : null
      if (pending?.step === 'password' && pending.username) {
        if (text.length < 6) {
          await ctx.reply('Parol kamida 6 ta belgi.')
          return
        }
        const profile = await db.loginWithPassword(pending.username, text, chatId, Number(ctx.from.id))
        await db.clearLoginStep?.(chatId)
        if (profile.role === 'student') {
          await ctx.reply(linkedOk(profile), { reply_markup: mainKeyboard(webAppUrl) })
          return
        }
        await ctx.reply(`${profile.name}, ilovani oching.`, { reply_markup: staffKeyboard(webAppUrl) })
        return
      }
      const username = text.trim()
      if (username.length < 2 || /\s/.test(username)) {
        await ctx.reply('Loginni yuboring.')
        return
      }
      await db.setLoginStep?.(chatId, 'password', username)
      await ctx.reply('Parolni yuboring.')
    })
  })
}
