import { Bot, Context } from "grammy"
import { config } from "../../infra/config/index.js"
import {
  CONVERSATION_FALLBACK_REPLY,
  countConversationEventsToday,
  handleConversationEvent,
} from "../../application/conversation.js"
import { buildTelegramEvent } from "./events.js"
import { isTelegramChatAllowed } from "./access.js"
import { setTelegramRuntimeStatus } from "../../application/runtime-health.js"

export const bot = new Bot(config.telegramToken)

const knownChats = new Set<number>()
let pollingPromise: Promise<void> | null = null
let errorHandlerInstalled = false

bot.use(async (ctx, next) => {
  const chatId = ctx.chat?.id
  if (typeof chatId !== "number") return
  if (!isTelegramChatAllowed(chatId, config.telegramAllowedChatIds)) {
    console.warn("[telegram access] ignored unauthorized chat")
    return
  }
  await next()
})

bot.command("start", async (ctx: Context) => {
  if (ctx.chat) knownChats.add(ctx.chat.id)
  await ctx.reply(`Persona OS is online.\nChat ID: ${ctx.chat?.id}`)
})

bot.command("stats", async (ctx: Context) => {
  const today = countConversationEventsToday()
  await ctx.reply(`Events today: ${today}`)
})

bot.on("message:text", async (ctx: Context) => {
  if (!ctx.message || !ctx.from || !ctx.chat) return

  const chatId = ctx.chat.id
  const userId = ctx.from.id
  const text = ctx.message.text ?? ""
  const msgId = ctx.message.message_id

  knownChats.add(chatId)

  const { event, shouldReply } = buildTelegramEvent({
    chatId,
    userId,
    text,
    messageId: msgId,
    replyTo: ctx.message.reply_to_message?.message_id,
    evaluationRunId: process.env.PERSONA_EVALUATION_RUN_ID,
  })

  try {
    const result = await handleConversationEvent(event, { shouldReply })
    if (!shouldReply || result.duplicate) return
    await ctx.reply(result.companionReply ?? CONVERSATION_FALLBACK_REPLY, { reply_to_message_id: msgId })
  } catch {
    console.error("[telegram error] message handling failed")
    await ctx.reply(CONVERSATION_FALLBACK_REPLY, { reply_to_message_id: msgId })
  }
})

export async function startBot(): Promise<void> {
  if (pollingPromise) return pollingPromise

  setTelegramRuntimeStatus("starting")

  if (!errorHandlerInstalled) {
    bot.catch(() => {
      console.error("[telegram bot error] update failed")
    })
    errorHandlerInstalled = true
  }

  const started = bot.start({
    onStart: () => {
      if (!bot.isRunning()) return
      setTelegramRuntimeStatus("running")
      console.log("telegram bot started")
    },
  })
  const tracked = started.then(
    () => { setTelegramRuntimeStatus("stopped") },
    (err) => {
      setTelegramRuntimeStatus("failed")
      throw err
    },
  ).finally(() => {
    if (pollingPromise === tracked) pollingPromise = null
  })
  pollingPromise = tracked
  return tracked
}

export async function stopBot(): Promise<void> {
  const activePolling = pollingPromise
  if (bot.isRunning()) {
    await bot.stop()
  }
  await activePolling?.catch(() => undefined)
  if (!config.telegramToken) setTelegramRuntimeStatus("disabled")
  else if (bot.isRunning()) setTelegramRuntimeStatus("running")
  else setTelegramRuntimeStatus("stopped")
}
