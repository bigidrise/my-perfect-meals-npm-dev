import { Resend } from "resend";
import { tryCaptureDevEmail } from "./devEmailInbox";

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

if (!resend) {
  console.warn("[Email] RESEND_API_KEY not configured — email notifications disabled.");
}

type SendEmailInput = {
  to: string;
  subject: string;
  html: string;
};

export async function sendEmail({ to, subject, html }: SendEmailInput): Promise<void> {
  const from = "My Perfect Meals <noreply@mail.myperfectmeals.com>";
  if (tryCaptureDevEmail({ from, to, subject, html })) {
    return;
  }
  if (!resend) {
    console.warn(`[Email] RESEND_API_KEY not configured — skipped sending email to ${to} | subject: "${subject}"`);
    return;
  }
  try {
    await resend.emails.send({
      from,
      to,
      subject,
      html,
    });
  } catch (err) {
    console.error("[Email] Failed to send email to", to, err);
  }
}
