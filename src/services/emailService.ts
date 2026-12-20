import nodemailer, { Transporter } from 'nodemailer';

let cachedTransporter: Transporter | null = null;
let cachedKey = '';
let isEtherealMode = false;

const getTransporter = async (): Promise<Transporter> => {
  const smtpUser = (process.env.SMTP_USER || process.env.EMAIL_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || process.env.EMAIL_PASS || '').trim();
  const smtpHost = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10);

  const hasValidAppPass =
    Boolean(smtpUser) &&
    Boolean(smtpPass) &&
    !smtpPass.includes('your_16_char') &&
    !smtpPass.includes('your_gmail');

  const configKey = hasValidAppPass ? `${smtpHost}:${smtpPort}:${smtpUser}:${smtpPass}` : 'ethereal';

  if (cachedTransporter && cachedKey === configKey) {
    return cachedTransporter;
  }

  if (hasValidAppPass) {
    cachedTransporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });
    cachedKey = configKey;
    isEtherealMode = false;
    console.log(`[EmailService] Configured SMTP transport (${smtpHost} as ${smtpUser})`);
    return cachedTransporter;
  }

  // Automatic Ethereal fallback when App Password hasn't been entered yet in backend/.env
  const testAccount = await nodemailer.createTestAccount();
  cachedTransporter = nodemailer.createTransport({
    host: 'smtp.ethereal.email',
    port: 587,
    secure: false,
    auth: {
      user: testAccount.user,
      pass: testAccount.pass,
    },
  });
  cachedKey = 'ethereal';
  isEtherealMode = true;
  console.log('[EmailService] Using preview mail transport (set SMTP_PASS in backend/.env for Gmail delivery to rasmioff@gmail.com).');
  return cachedTransporter;
};

export interface EmailSendResult {
  sent: boolean;
  messageId?: string;
  previewUrl?: string | false;
  provider: string;
  recipient?: string;
}

export const sendEmail = async (options: {
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
}): Promise<EmailSendResult> => {
  try {
    const transporter = await getTransporter();
    const fromAddr = (process.env.SMTP_USER || process.env.EMAIL_USER || 'rasmioff@gmail.com').trim();

    const info = await transporter.sendMail({
      from: `"TICKTICK Workspace" <${fromAddr}>`,
      to: options.to,
      replyTo: options.replyTo,
      subject: options.subject,
      html: options.html,
    });

    const previewUrl = isEtherealMode ? nodemailer.getTestMessageUrl(info) : false;
    if (previewUrl) {
      console.log(`[EmailService] Preview mail ready (${options.subject}) -> ${previewUrl}`);
    } else {
      console.log(`[EmailService] Delivered mail (${options.subject}) -> ${options.to}`);
    }

    return {
      sent: true,
      messageId: info.messageId,
      previewUrl,
      provider: isEtherealMode ? 'preview' : 'gmail-smtp',
      recipient: options.to,
    };
  } catch (error: any) {
    console.warn('[EmailService] Email dispatch error:', error?.message);
    return {
      sent: false,
      provider: 'error',
    };
  }
};

export const sendContactEmail = async (payload: {
  name: string;
  email: string;
  subject: string;
  message: string;
}): Promise<EmailSendResult> => {
  const adminInbox = (process.env.SUPPORT_ADMIN_EMAIL || 'rasmioff@gmail.com').trim();
  return await sendEmail({
    to: adminInbox,
    replyTo: payload.email,
    subject: `[TICKTICK Contact] ${payload.subject} — ${payload.name}`,
    html: `
      <div style="font-family: Arial, sans-serif; padding: 24px; background: #f8fafc; color: #0f172a;">
        <h2 style="color: #2563eb; margin-top: 0;">New Contact Us Message</h2>
        <p><strong>From:</strong> ${payload.name} (${payload.email})</p>
        <p><strong>Topic:</strong> ${payload.subject}</p>
        <div style="background: #fff; padding: 16px; border-radius: 8px; border: 1px solid #e2e8f0; margin-top: 12px;">
          <p style="margin: 0; white-space: pre-wrap;">${payload.message}</p>
        </div>
      </div>
    `,
  });
};

export const sendTaskReminderEmail = async (payload: {
  to: string;
  userName: string;
  tasks: { title: string; deadline: string | Date; priority: string; status: string }[];
  reminderLabel?: string;
}): Promise<EmailSendResult> => {
  const taskItemsHtml = payload.tasks
    .map(
      (t) =>
        `<li style="margin-bottom: 8px;"><strong>${t.title}</strong> (${t.priority.toUpperCase()}) — Due: ${new Date(
          t.deadline
        ).toLocaleString()}</li>`
    )
    .join('');

  return await sendEmail({
    to: payload.to,
    subject: `TICKTICK Reminder: ${payload.reminderLabel || 'Scheduled Task Summary'} (${payload.tasks.length})`,
    html: `
      <div style="font-family: Arial, sans-serif; padding: 24px; background: #f8fafc; color: #0f172a;">
        <h2 style="color: #111827; margin-top: 0;">Hello ${payload.userName || 'User'},</h2>
        <p>Here is your <strong>${payload.reminderLabel || 'scheduled'}</strong> reminder:</p>
        <div style="background: #fff; padding: 16px; border-radius: 10px; border: 1px solid #e2e8f0;">
          <ul style="padding-left: 20px; margin: 0;">${taskItemsHtml}</ul>
        </div>
        <p style="margin-top: 16px; font-size: 13px; color: #64748b;">Open TICKTICK to update your task progress.</p>
      </div>
    `,
  });
};

export const sendTeamInviteEmail = async (payload: {
  to: string;
  inviterName: string;
  teamName: string;
  role: string;
  inviteLink: string;
}): Promise<EmailSendResult> => {
  return await sendEmail({
    to: payload.to,
    subject: `You're invited to join "${payload.teamName}" on TICKTICK`,
    html: `
      <div style="font-family: Arial, sans-serif; padding: 28px; background: #f8fafc; color: #0f172a;">
        <div style="max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 14px; padding: 28px; border: 1px solid #e2e8f0;">
          <h2 style="margin-top: 0; color: #111827;">Team Workspace Invitation</h2>
          <p style="line-height: 1.6;">
            <strong>${payload.inviterName}</strong> invited you to collaborate in
            <strong>${payload.teamName}</strong> as <strong>${payload.role}</strong>.
          </p>
          <div style="margin: 24px 0;">
            <a href="${payload.inviteLink}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 700; padding: 12px 24px; border-radius: 8px;">
              Accept Invitation &amp; Open Team
            </a>
          </div>
          <p style="font-size: 13px; color: #64748b; word-break: break-all;">
            Or open this link in your browser:<br />
            <a href="${payload.inviteLink}" style="color: #2563eb;">${payload.inviteLink}</a>
          </p>
        </div>
      </div>
    `,
  });
};
