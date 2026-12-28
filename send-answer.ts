// Supabase の Edge Function「send-answer」：管理ページで書いた回答を、自分のメールに送る
// 秘密の値（RESEND_API_KEY・ADMIN_EMAIL）は Supabase の Secrets に入れる。ファイルには書かない
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const when = (t: string) => new Date(t).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "POST だけ受けます" }, 405);

  // ログインしている管理者だけ
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: "ログインしてください" }, 401);
  const { data: admin } = await db.rpc("is_admin");
  if (!admin) return reply({ error: "管理者ではありません" }, 403);

  const key = Deno.env.get("RESEND_API_KEY"), to = Deno.env.get("ADMIN_EMAIL");
  if (!key || !to) return reply({ error: "Secrets に RESEND_API_KEY と ADMIN_EMAIL がありません" }, 500);

  const input = await req.json().catch(() => ({}));
  let subject: string, text: string, replyTo: string | undefined;
  if (input.test) {
    subject = "【RIUのゲーム制作部屋】メールのテスト";
    text = "管理ページからのテストです。このメールが届いたら、回答の送信は使えます。";
  } else {
    const answer = String(input.answer ?? "").trim();
    if (!answer) return reply({ error: "回答が空です" }, 400);
    if (answer.length > 8000) return reply({ error: "回答が長すぎます" }, 400);
    const { data: m, error } = await db.from("messages").select("*").eq("id", input.id).single();
    if (error || !m) return reply({ error: "その質問が見つかりません" }, 404);
    const what = m.kind === "contact" ? "直接連絡" : "フィードバック";
    subject = `【回答】${m.subject || `${m.category ?? what}／${m.game ?? ""}`}`;
    text = `${answer}\n\n──── もとの${what}（${when(m.created_at)}）────\n` +
      (m.subject ? `用件：${m.subject}\n` : "") + (m.game ? `どれについて：${m.game}\n` : "") + (m.category ? `種類：${m.category}\n` : "") +
      `\n${m.body}\n\n返信用のメール：${m.reply_email || "なし"}\n` +
      (m.reply_email ? "（このメールに「返信」すると、送り先がこの人になります）\n" : "");
    replyTo = m.reply_email || undefined;
  }

  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: "RIUのゲーム制作部屋 <onboarding@resend.dev>", to: [to], subject, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  if (!r.ok) return reply({ error: "メールを送れませんでした（" + r.status + "）：" + (await r.text()).slice(0, 300) }, 502);

  if (!input.test) {
    const { error } = await db.from("messages")
      .update({ answer: String(input.answer).trim(), answered_at: new Date().toISOString(), status: "済み" }).eq("id", input.id);
    if (error) return reply({ error: "メールは送れましたが、記録できませんでした：" + error.message }, 500);
  }
  return reply({ ok: true });
});
