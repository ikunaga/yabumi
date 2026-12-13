// テスト用: ローカルの Supabase のメールの受け箱（Mailpit）。宛先ごとに読み、終わったら自分のテストの分だけ消す（受け箱は共有）
export const MAILPIT_URL = process.env.MAILPIT_TEST_URL ?? "http://127.0.0.1:55324";

type Summary = { ID: string; Subject: string; To: { Address: string }[] };

export async function mailsTo(email: string): Promise<Summary[]> {
  const res = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  if (!res.ok) throw new Error(`Mailpit: ${res.status}`);
  return ((await res.json()) as { messages: Summary[] }).messages;
}

export async function mailText(id: string): Promise<string> {
  const res = await fetch(`${MAILPIT_URL}/api/v1/message/${id}`);
  if (!res.ok) throw new Error(`Mailpit: ${res.status}`);
  return ((await res.json()) as { Text: string }).Text;
}

export async function deleteMailsTo(email: string): Promise<void> {
  const ids = (await mailsTo(email)).map((m) => m.ID);
  if (ids.length) await fetch(`${MAILPIT_URL}/api/v1/messages`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ IDs: ids }) });
}
