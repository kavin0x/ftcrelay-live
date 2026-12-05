export type ContactField = "email" | "phone" | "discord" | "slack";

export function canShareField(input: {
  sharerIsMinor: boolean;
  recipientIsAdult: boolean;
  field: ContactField;
}): { ok: true } | { ok: false; reason: string } {
  const privateChannel = input.field === "phone" || input.field === "email";
  if (input.sharerIsMinor && input.recipientIsAdult && privateChannel) {
    return { ok: false, reason: "Minors cannot share a phone number or personal email with an adult" };
  }
  return { ok: true };
}

const PHONE = /\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

export function offPlatformLeak(text: string): boolean {
  return PHONE.test(text) || EMAIL.test(text);
}
