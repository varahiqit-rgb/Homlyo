import { memo } from "react";

import useDisplayCurrency from "../../hooks/useDisplayCurrency";
import { formatConverted, formatINR } from "../../utils/format";

/**
 * A property price. INR is always shown and is the real price; when the
 * visitor picked another display currency (Profile) and rates are
 * configured, an "≈ US$ 60,120" line is added and labelled indicative.
 */
function Price({ amount, className = "", convertedClassName = "hm-price__fx" }) {
  const { currency, rate } = useDisplayCurrency();
  const converted = formatConverted(amount, currency, rate);
  return (
    <span className={`hm-price ${className}`.trim()}>
      <span className="hm-price__inr">{formatINR(amount)}</span>
      {converted && (
        <span className={convertedClassName} title="Indicative conversion. Prices are in INR.">
          {converted}
        </span>
      )}
    </span>
  );
}

export default memo(Price);
