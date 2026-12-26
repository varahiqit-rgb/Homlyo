import { HOMLYO_WHATSAPP, SUPPORT_WHATSAPP_MESSAGE } from "../../utils/whatsappLink";
import WhatsAppButton from "./WhatsAppButton";

/**
 * Floating "WhatsApp HOMLYO" link on the public site. Bottom-left, stacked
 * with the back-to-top button, so it never sits on the Live Chat launcher
 * (bottom-right). It opens a WhatsApp chat with HOMLYO and a draft question;
 * the visitor sends it themselves.
 */
export default function FloatingWhatsAppButton({ message = SUPPORT_WHATSAPP_MESSAGE }) {
  return (
    <WhatsAppButton
      phone={`+${HOMLYO_WHATSAPP.number}`}
      message={message}
      className="hm-wa-float"
      label="WhatsApp HOMLYO"
      ariaLabel={`WhatsApp HOMLYO on ${HOMLYO_WHATSAPP.display} (opens WhatsApp in a new tab)`}
    />
  );
}
