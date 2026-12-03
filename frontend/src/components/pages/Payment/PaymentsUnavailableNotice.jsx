import { PAYMENTS_UNAVAILABLE_MESSAGE } from "../../../api/paymentApi";

/** Shown wherever a payment could start while payments are switched off. */
export default function PaymentsUnavailableNotice({ style }) {
  return (
    <div className="hm-alert hm-alert--info" role="status" style={style}>
      <strong>{PAYMENTS_UNAVAILABLE_MESSAGE}</strong> You can still browse plans; checkout
      will be available again soon. Nothing has been charged.
    </div>
  );
}
