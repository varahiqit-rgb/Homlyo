import { IconShield } from "../../home/icons";
import { isSandboxSession } from "../../../api/gatewayCheckout";

/**
 * Tells the customer which payment mode the BACKEND reported for this
 * checkout - never guessed on the client.
 *   mock            -> sandbox, no real money
 *   gateway + test  -> real gateway in test mode (test cards only)
 *   gateway + live  -> nothing shown (normal checkout)
 */
export default function PaymentModeBanner({ session }) {
  if (isSandboxSession(session)) {
    return (
      <div className="pay-sandbox-banner" role="note">
        <IconShield width={18} height={18} />
        <div>
          <strong>Sandbox / Test mode</strong>
          <span>
            No real money is charged. Payments are still created, signed and
            verified on the server exactly as in production.
          </span>
        </div>
      </div>
    );
  }
  if (session.mode !== "live") {
    return (
      <div className="pay-sandbox-banner" role="note">
        <IconShield width={18} height={18} />
        <div>
          <strong>Payment gateway test mode ({session.provider})</strong>
          <span>Use the gateway's test card / UPI details. No real money is charged.</span>
        </div>
      </div>
    );
  }
  return null;
}
