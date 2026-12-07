import * as React from "react";
import { render } from "@react-email/components";
import { TEMPLATES } from "@/lib/email-templates/registry";

const SITE_NAME = "lmudanmark-dk";
const SENDER_DOMAIN = "notify.www.lmudanmark.dk";
const FROM_DOMAIN = "www.lmudanmark.dk";

/** Server-side enqueue of a registered app email to one recipient (same rules as the send route). */
export async function enqueueAppEmail(templateName: string, recipient: string, idempotencyKey: string, templateData: Record<string, unknown>) {
  const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server");
  const template = TEMPLATES[templateName];
  if (!template) throw new Error(`Unknown template ${templateName}`);
  const email = recipient.toLowerCase();
  const messageId = crypto.randomUUID();
  const { data: suppressed } = await sb.from("suppressed_emails").select("id").eq("email", email).maybeSingle();
  if (suppressed) {
    await sb.from("email_send_log").insert({ message_id: messageId, template_name: templateName, recipient_email: recipient, status: "suppressed" });
    return false;
  }
  let { data: tok } = await sb.from("email_unsubscribe_tokens").select("token, used_at").eq("email", email).maybeSingle();
  if (!tok) {
    const bytes = new Uint8Array(32); crypto.getRandomValues(bytes);
    const token = Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
    await sb.from("email_unsubscribe_tokens").upsert({ token, email }, { onConflict: "email", ignoreDuplicates: true });
    ({ data: tok } = await sb.from("email_unsubscribe_tokens").select("token, used_at").eq("email", email).maybeSingle());
  }
  if (!tok || tok.used_at) return false;
  const element = React.createElement(template.component, templateData);
  const html = await render(element);
  const text = await render(element, { plainText: true });
  const subject = typeof template.subject === "function" ? template.subject(templateData) : template.subject;
  await sb.from("email_send_log").insert({ message_id: messageId, template_name: templateName, recipient_email: recipient, status: "pending" });
  const { error } = await sb.rpc("enqueue_email", { queue_name: "transactional_emails", payload: {
    message_id: messageId, to: recipient, from: `${SITE_NAME} <noreply@${FROM_DOMAIN}>`, sender_domain: SENDER_DOMAIN,
    subject, html, text, purpose: "transactional", label: templateName, idempotency_key: idempotencyKey,
    unsubscribe_token: tok.token, queued_at: new Date().toISOString(),
  } });
  if (error) throw new Error(error.message);
  return true;
}
