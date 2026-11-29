import { useCallback, useEffect, useState } from "react";
import { Bookmark, Trash2, RefreshCw, MapPin } from "lucide-react";

import "./SavedProperties.css";

import AppShell from "../../ui/AppShell";
import { PageHeader } from "../../ui/Card";
import Badge from "../../ui/Badge";
import { CardSkeletonGrid, EmptyState, ErrorState } from "../../ui/States";

import { apiGet, apiDelete } from "../../../api/api";
import { asList, formatINR, mediaUrl } from "../../../utils/format";
import PropertyImage from "../../ui/PropertyImage";

const SAVED = "/api/dashboard/saved-properties/";
const inr = formatINR;

/**
 * Saved properties — GET /api/dashboard/saved-properties/ (scoped to the
 * user). Each row embeds a `property` object; removal calls DELETE on the
 * saved-property row id.
 */
function SavedProperties({ navigateTo }) {
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(null);

  const load = useCallback(async () => {
    setStatus("loading");
    setError("");
    try {
      setItems(asList(await apiGet(SAVED)));
      setStatus("ready");
    } catch (err) {
      setError(err?.message || "Unable to load saved properties.");
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (row) => {
    setRemoving(row.id);
    // optimistic
    setItems((prev) => prev.filter((x) => x.id !== row.id));
    try {
      await apiDelete(`${SAVED}${row.id}/`);
    } catch {
      // put it back if the server rejected
      setItems((prev) => [row, ...prev]);
      setError("Couldn't remove that property. Please try again.");
    } finally {
      setRemoving(null);
    }
  };

  return (
    <AppShell active="saved-properties" navigateTo={navigateTo} title="Saved">
      <PageHeader
        title="Saved properties"
        subtitle={`${items.length} saved`}
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={load}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />

      {status === "loading" ? (
        <CardSkeletonGrid count={4} />
      ) : status === "error" ? (
        <ErrorState message={error} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Bookmark}
          title="No saved properties"
          message="Save properties while browsing to compare them later."
          action={
            <button className="hm-btn" onClick={() => navigateTo("properties")}>
              Browse properties
            </button>
          }
        />
      ) : (
        <div className="ap-propgrid">
          {items.map((row) => {
            const p = row.property || {};
            return (
              <article className="ap-prop" key={row.id}>
                <button
                  className="ap-prop__media"
                  style={{ border: 0, padding: 0, width: "100%", cursor: "pointer" }}
                  onClick={() => navigateTo("property-details", row.property_id || p.id)}
                >
                  {mediaUrl(p.image) ? (
                    <PropertyImage property={p} />
                  ) : (
                    <div className="ap-prop__ph">🏠</div>
                  )}
                  {p.is_verified != null && (
                    <span className="ap-prop__tag">
                      <Badge status={p.is_verified ? "verified" : "pending"}>
                        {p.is_verified ? "Verified" : "Pending"}
                      </Badge>
                    </span>
                  )}
                </button>
                <div className="ap-prop__body">
                  <h3>{p.title || `Property #${row.property_id}`}</h3>
                  <span className="ap-prop__loc">
                    <MapPin size={13} style={{ verticalAlign: "-2px" }} />{" "}
                    {p.city ? `${p.city}, ${p.state}` : p.location || "—"}
                  </span>
                  {p.price != null && <span className="ap-prop__price">{inr(p.price)}</span>}
                </div>
                <div className="ap-prop__foot">
                  <button
                    className="hm-btn hm-btn--ghost hm-btn--block"
                    onClick={() => navigateTo("property-details", row.property_id || p.id)}
                  >
                    View
                  </button>
                  <button
                    className="hm-btn hm-btn--ghost"
                    aria-label="Remove"
                    disabled={removing === row.id}
                    onClick={() => remove(row)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}

export default SavedProperties;
