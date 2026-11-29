import { formatAppointment } from "../../utils/format";

/**
 * "10:00 – 11:00 IST (05:30 – 06:30 GMT your time)".
 * Visit / inspection slots are wall-clock times at the property in India;
 * viewers in another zone also see the equivalent local time.
 */
export default function AppointmentTime({ visit }) {
  const date = visit?.visit_date || visit?.inspection_date;
  const start = visit?.start_time || visit?.inspection_time;
  const { primary, local } = formatAppointment(date, start, visit?.end_time, visit?.time_zone);
  return (
    <span className="hm-appt">
      {primary}
      {local && <span className="hm-appt__local"> ({local} your time)</span>}
    </span>
  );
}
