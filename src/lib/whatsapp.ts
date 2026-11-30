import { toWhatsAppNumber } from './phone';

/** wa.me link with the message pre-filled. Without a usable number, WhatsApp asks who to send to. */
export function whatsAppLink(phone: string | null | undefined, text: string): string {
  const number = phone ? toWhatsAppNumber(phone) : null;
  return `https://wa.me/${number ?? ''}?text=${encodeURIComponent(text)}`;
}
