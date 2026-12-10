import { Building2, FileSearch, Percent, Ruler } from "lucide-react";

export const TOOLS = Object.freeze([
  { slug: "rental-yield", title: "Rental yield", icon: Percent, blurb: "Gross and net yield after costs and empty months." },
  { slug: "area", title: "Area converter", icon: Ruler, blurb: "sq.ft, sq.m, sq.yd, acres, hectares, cents, guntha and more." },
  { slug: "price", title: "Price per sq.ft", icon: Building2, blurb: "Rate per unit area, and the price of another size at that rate." },
  { slug: "stamp-duty", title: "Stamp duty & registration", icon: FileSearch, blurb: "Estimate one-time government charges from your state’s rates." },
]);
