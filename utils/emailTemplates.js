export function buildVerificationEmailTemplate({ name, verifyUrl }) {
  return `
  <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #111827; max-width: 600px; margin: 0 auto;">
    <h2 style="margin: 0 0 12px;">Verify your email</h2>
    <p>Hello ${name || "there"},</p>
    <p>Thanks for joining RafeeKy. Please verify your email to activate your account.</p>
    <p style="margin: 20px 0;">
      <a href="${verifyUrl}" style="background: #2563eb; color: #ffffff; text-decoration: none; padding: 10px 16px; border-radius: 8px; display: inline-block;">
        Verify Email
      </a>
    </p>
    <p>This verification link expires in 15 minutes.</p>
    <p>If you did not create this account, you can safely ignore this email.</p>
  </div>
  `;
}
