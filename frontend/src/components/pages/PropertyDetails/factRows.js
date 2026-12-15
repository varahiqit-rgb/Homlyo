import { formatDate, formatINR } from "../../../utils/format";
import {
  AVAILABILITY_OPTIONS,
  FACING_OPTIONS,
  FURNISHING_OPTIONS,
  groupOf,
} from "../../../constants/listingForm";
import { displayLabel } from "../../../utils/displayLabel";

const pick = (list, v) => list.find(([k]) => k === v)?.[1];
const n = (v) => (v === null || v === undefined || v === "" ? null : Number(v));

/** The optional listing details that were filled in (nothing is invented). */
export function factRows(p) {
  const land = groupOf(p.property_type) === "land";
  const rows = [
    [land ? "Plot / land area" : "Built-up area", n(p.area) ? `${n(p.area).toLocaleString("en-IN")} sq.ft` : null],
    ["Carpet area", n(p.carpet_area) ? `${n(p.carpet_area).toLocaleString("en-IN")} sq.ft` : null],
    ["Plot area", n(p.plot_area) ? `${n(p.plot_area).toLocaleString("en-IN")} sq.ft` : null],
    ["Balconies", n(p.balconies)],
    ["Floor", n(p.floor_number) === null ? null
      : `${n(p.floor_number) === 0 ? "Ground" : n(p.floor_number) < 0 ? "Basement" : n(p.floor_number)}${n(p.total_floors) ? ` of ${n(p.total_floors)}` : ""}`],
    ["Total floors", n(p.floor_number) === null ? n(p.total_floors) : null],
    ["Furnishing", displayLabel(p.furnishing_display) || pick(FURNISHING_OPTIONS, p.furnishing)],
    ["Parking", n(p.parking)],
    ["Facing", displayLabel(p.facing_display) || pick(FACING_OPTIONS, p.facing)],
    ["Age", n(p.property_age_years) === null ? null : `${n(p.property_age_years)} years`],
    ["Availability", displayLabel(p.availability_display) || pick(AVAILABILITY_OPTIONS, p.availability)],
    [p.availability === "under_construction" ? "Expected possession" : "Available from",
      p.available_from ? formatDate(p.available_from) : null],
    ["Maintenance", n(p.maintenance_monthly) === null ? null : `${formatINR(p.maintenance_monthly)} / month`],
    ["Security deposit", n(p.security_deposit) === null ? null : formatINR(p.security_deposit)],
    ["Lease term", n(p.lease_duration_months) ? `${n(p.lease_duration_months)} months` : null],
    ["Price negotiable", p.price_negotiable ? "Yes" : null],
    [p.in_gated_community ? "Community" : "Project", p.project_name || null],
    ["Developer", p.developer_name || null],
    ["Listed by", p.listed_by === "agent" || p.listed_by === "builder"
      ? `${p.listed_by === "agent" ? "Agent" : "Builder"}${p.agent_name ? ` - ${p.agent_name}` : ""}`
      : "Owner"],
  ];
  return rows.filter(([, v]) => v !== null && v !== undefined && v !== "");
}

