export type { Mail, Mailer } from "./mailer.ts";
export { consoleMailer } from "./console.ts";
export { createResendMailer } from "./resend.ts";
export { type AccessOpen, accessOpenEmail } from "./templates/access-open.ts";
export { loginCodeEmail } from "./templates/login-code.ts";
export { signupEmail } from "./templates/signup.ts";
