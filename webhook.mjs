// Webhook Telegram: pre_checkout_query, successful_payment, команды бота
import { PRICE, MONTH, now, bot, grant, revoke, paymentsDB } from "../lib/core.mjs";

export const config = { path: "/webhook" };
const { APP_URL, ADMIN_ID, WEBHOOK_SECRET } = process.env;
const say = (chat_id, text, extra = {}) => bot("sendMessage", { chat_id, text, ...extra }).catch(e => console.error("send", e.message));

async function onUpdate(u) {
  const q = u.pre_checkout_query; // на ответ даётся 10 секунд
  if (q) {
    const [prod, uid] = q.invoice_payload.split(":");
    const ok = prod === "pro_month" && +uid === q.from.id && q.currency === "XTR" && q.total_amount === PRICE;
    return bot("answerPreCheckoutQuery", { pre_checkout_query_id: q.id, ok, ...(ok ? {} : { error_message: "Счёт устарел, откройте оплату заново" }) });
  }
  const m = u.message; if (!m) return;
  const sp = m.successful_payment, P = paymentsDB();
  if (sp) { // приходит и при первой оплате, и при каждом продлении
    const cid = sp.telegram_payment_charge_id, uid = m.from.id;
    const seen = await P.get(cid, { type: "json" });
    await grant(uid, sp.subscription_expiration_date || now() + MONTH); // max(): повтор безопасен
    if (!seen) {
      await P.setJSON(cid, { user_id: uid, stars: sp.total_amount, payload: sp.invoice_payload, created: now() });
      await say(m.chat.id, "Pro активирован ⭐ Спасибо за поддержку!");
    }
    return;
  }
  const t = m.text || "", chat_id = m.chat.id;
  if (t.startsWith("/start")) return say(chat_id, "Угадывайте места на карте мира! ⚽🌍", { reply_markup: { inline_keyboard: [[{ text: "Играть", web_app: { url: APP_URL } }]] } });
  if (t.startsWith("/paysupport")) return say(chat_id, "Вопросы по оплате и возвратам: напишите на support@example.com и укажите ID платежа.");
  if (t.startsWith("/terms")) return say(chat_id, "Pro — подписка на 30 дней с автопродлением, оплата в Telegram Stars. Отмена — в настройках Telegram → Подписки. Возврат — по запросу через /paysupport.");
  if (t.startsWith("/refund") && String(m.from.id) === ADMIN_ID) { // /refund <charge_id>
    const cid = t.split(/\s+/)[1], row = cid && await P.get(cid, { type: "json" });
    if (!row) return say(chat_id, "Платёж не найден");
    await bot("refundStarPayment", { user_id: row.user_id, telegram_payment_charge_id: cid });
    await bot("editUserStarSubscription", { user_id: row.user_id, telegram_payment_charge_id: cid, is_canceled: true }).catch(() => {});
    await revoke(row.user_id);
    return say(chat_id, "Возврат выполнен");
  }
}

export default async req => {
  if (req.method !== "POST") return new Response("", { status: 405 });
  if (req.headers.get("x-telegram-bot-api-secret-token") !== WEBHOOK_SECRET) return new Response("", { status: 403 });
  try { await onUpdate(await req.json()); } // в serverless обработку нужно дождаться до ответа
  catch (e) { console.error("update", e); return new Response("error", { status: 500 }); } // 500 → Telegram повторит доставку
  return new Response("ok");
};
