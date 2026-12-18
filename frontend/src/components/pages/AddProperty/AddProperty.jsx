import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Crown, Send } from "lucide-react";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader } from "../../ui/Card";
import { Skeleton, ErrorState } from "../../ui/States";
import {
  AmenitiesStep,
  CategoryStep,
  DetailsStep,
  LocationStep,
  PhotosStep,
  ReviewStep,
} from "./ListingSteps";
import NextSteps from "./NextSteps";
import {
  createProperty,
  deletePropertyImage,
  getPropertyDetails,
  patchProperty,
  uploadPropertyImage,
} from "../../../api/propertyApi";
import { getMyMembership } from "../../../api/membershipApi";
import { getMyProfessional } from "../../../api/platformApi";
import { readNavPayload, safeGet, safeRemove, safeSet } from "../../../utils/storage";
import { fieldErrorsFrom } from "../../../utils/apiErrors";
import { shrinkPhoto } from "../../../utils/photoPrep";
import { FREE_LISTING_LIMIT } from "../../../constants/serviceNames";
import {
  EMPTY_LISTING,
  PHOTO_LIMITS,
  WIZARD_STEPS,
  changedFields,
  fromListing,
  photoError,
  photoTypeError,
  stepErrors,
  toPayload,
} from "../../../constants/listingForm";
import "./AddProperty.css";

// Which wizard step owns each API field (to jump to the first error).
const FIELD_STEP = {
  title: 0, description: 0, property_type: 0, purpose: 0,
  location: 1, locality: 1, city: 1, state: 1, pincode: 1, project_name: 1, developer_name: 1,
  area_unit: 2,
  latitude: 1, longitude: 1, amenities: 3, nearby_facilities: 3, video_url: 3, image: 4,
};

// A new listing's text answers are kept in this browser while the wizard is
// open, so a refresh or a lost connection doesn't wipe them. Photos can't be
// kept this way; the restored draft says so. Cleared after publishing.
const DRAFT_KEY = "homlyo_listing_draft_v1";
const readDraft = () => {
  try {
    const d = JSON.parse(safeGet(DRAFT_KEY) || "null");
    return d && typeof d === "object" && d.form ? d : null;
  } catch {
    return null;
  }
};

const NO_PHOTOS = {
  cover: null, existingCover: null, removeCover: false,
  gallery: [], existingGallery: [], plans: [], existingPlans: [], removeIds: [],
};

/**
 * ADD / EDIT PROPERTY - a six-step wizard (category, location, details,
 * amenities, photos, review) covering all seven marketplace categories.
 *
 * Only essential fields are required; everything else is marked optional.
 * The server owns `owner`, verification and listing visibility: a new
 * listing is live immediately with verification "not requested", and the
 * owner may then choose optional next steps (NextSteps). Photos are checked
 * in the browser (type, size) and again on the server (real image content).
 */
function AddProperty({ navigateTo, mode = "create" }) {
  const editId = useMemo(() => (mode === "edit" ? readNavPayload() : null), [mode]);
  const isEdit = Boolean(editId);

  const [draft] = useState(() => (isEdit ? null : readDraft()));
  const [form, setForm] = useState(() => ({ ...EMPTY_LISTING, ...(draft?.form || {}) }));
  const [restored, setRestored] = useState(Boolean(draft));
  const touched = useRef(Boolean(draft));
  const submitting = useRef(false);
  // The lister (or a restored draft) already chose who is listing.
  const listedByTouched = useRef(Boolean(draft));
  const [original, setOriginal] = useState(null);
  const [photos, setPhotos] = useState(NO_PHOTOS);
  const [photoErrors, setPhotoErrors] = useState([]);
  // Photos can't be kept in a draft, so a restored draft never reopens past
  // the Photos step - otherwise the listing could be published without them.
  const [step, setStep] = useState(() =>
    Math.min(Number(draft?.step) || 0, WIZARD_STEPS.findIndex((s) => s.key === "photos")));
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState(isEdit ? "loading" : "idle"); // loading | idle | saving | done | error
  const [progress, setProgress] = useState("");
  const [serverError, setServerError] = useState("");
  const [saved, setSaved] = useState(null);
  const [uploadIssues, setUploadIssues] = useState([]);
  const [membership, setMembership] = useState(null);
  const [limitBlocked, setLimitBlocked] = useState(false);
  const headingRef = useRef(null);

  useEffect(() => {
    if (isEdit) return undefined;
    let cancelled = false;
    getMyMembership().then((m) => !cancelled && setMembership(m)).catch(() => {});
    // Agents and builders list for clients: start "Listed by" on their
    // professional role and name (they can still change it).
    getMyProfessional()
      .then((d) => {
        const prof = d?.profile;
        if (cancelled || !prof || listedByTouched.current || !["agent", "builder"].includes(prof.kind)) return;
        setForm((f) => ({
          ...f,
          listed_by: prof.kind,
          agent_name: f.agent_name || prof.company_name || prof.display_name || "",
        }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isEdit]);

  // Save the text answers of a new listing as the lister goes.
  useEffect(() => {
    if (isEdit || status === "done" || !touched.current) return;
    safeSet(DRAFT_KEY, JSON.stringify({ form, step, savedAt: Date.now() }));
  }, [form, step, isEdit, status]);

  const discardDraft = () => {
    safeRemove(DRAFT_KEY);
    touched.current = false;
    setForm({ ...EMPTY_LISTING });
    setErrors({});
    setStep(0);
    setRestored(false);
  };

  const loadListing = useCallback(async () => {
    setStatus("loading");
    try {
      const p = await getPropertyDetails(editId);
      setOriginal(p);
      setForm(fromListing(p));
      const gallery = p.gallery || [];
      setPhotos({
        ...NO_PHOTOS,
        existingCover: p.image || null,
        existingGallery: gallery.filter((g) => g.kind === "photo"),
        existingPlans: gallery.filter((g) => g.kind === "floor_plan"),
      });
      setStatus("idle");
    } catch (err) {
      setServerError(err?.message || "Unable to load this property.");
      setStatus("error");
    }
  }, [editId]);

  useEffect(() => {
    if (isEdit) loadListing();
  }, [isEdit, loadListing]);

  // Move focus to the step heading so keyboard / screen-reader users land
  // at the top of the new step.
  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  const update = (patch) => {
    touched.current = true;
    if ("listed_by" in patch || "agent_name" in patch) listedByTouched.current = true;
    setForm((f) => ({ ...f, ...patch }));
    setErrors((e) => {
      const next = { ...e };
      Object.keys(patch).forEach((k) => delete next[k]);
      return next;
    });
  };
  const set = (k) => (e) => update({ [k]: e.target.value });

  const onPick = async (kind, fileList) => {
    const picked = Array.from(fileList || []);
    const problems = [];
    const files = [];
    // A photo over 5 MB (most phone cameras) gets a smaller copy made in the
    // browser instead of being refused; the server limit stays 5 MB.
    for (const f of picked) {
      let file = f;
      if (!photoTypeError(f) && f.size > PHOTO_LIMITS.maxBytes) {
        file = (await shrinkPhoto(f, PHOTO_LIMITS.maxBytes)) || f;
      }
      const err = photoError(file);
      if (err) {
        problems.push(file === f && f.size > PHOTO_LIMITS.maxBytes
          ? `"${f.name}" is larger than 5 MB and couldn't be made smaller in this browser. Please choose a smaller photo.`
          : err);
        continue;
      }
      files.push(file);
    }
    setPhotos((p) => {
      const next = { ...p };
      for (const f of files) {
        if (kind === "floor_plan") {
          if (next.plans.length + next.existingPlans.length >= PHOTO_LIMITS.floorPlans) {
            problems.push(`You can add up to ${PHOTO_LIMITS.floorPlans} floor plans.`);
            break;
          }
          next.plans = [...next.plans, f];
        } else if (!next.cover && !next.existingCover) {
          next.cover = f;
        } else {
          if (next.gallery.length + next.existingGallery.length >= PHOTO_LIMITS.gallery) {
            problems.push(`You can add up to ${PHOTO_LIMITS.gallery} more photos besides the cover.`);
            break;
          }
          next.gallery = [...next.gallery, f];
        }
      }
      return next;
    });
    setPhotoErrors(problems);
  };

  const validateStep = (i) => {
    const e = stepErrors(WIZARD_STEPS[i].key, form);
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const next = () => {
    if (!validateStep(step)) return;
    setStep((s) => Math.min(s + 1, WIZARD_STEPS.length - 1));
  };
  const back = () => setStep((s) => Math.max(0, s - 1));
  const goTo = (i) => {
    // Jumping back is always allowed; forward only through valid steps.
    for (let k = 0; k < i; k += 1) {
      const e = stepErrors(WIZARD_STEPS[k].key, form);
      if (Object.keys(e).length) {
        setErrors(e);
        setStep(k);
        return;
      }
    }
    setStep(i);
  };

  const uploadPhotos = async (id) => {
    const issues = [];
    const tasks = [];
    if (photos.cover) tasks.push({ label: photos.cover.name, run: () => {
      const body = new FormData();
      body.append("image", photos.cover);
      return patchProperty(id, body);
    } });
    photos.gallery.forEach((f) => tasks.push({ label: f.name, run: () => uploadPropertyImage(id, f, { kind: "photo" }) }));
    photos.plans.forEach((f) => tasks.push({ label: f.name, run: () => uploadPropertyImage(id, f, { kind: "floor_plan" }) }));
    for (let i = 0; i < tasks.length; i += 1) {
      setProgress(`Uploading photo ${i + 1} of ${tasks.length}…`);
      try {
        await tasks[i].run();
      } catch (err) {
        const msg = Object.values(fieldErrorsFrom(err))[0] || err?.message || "upload failed";
        issues.push(`${tasks[i].label}: ${msg}`);
      }
    }
    return issues;
  };

  const submit = async () => {
    // A double click / double Enter must never publish the listing twice.
    if (submitting.current) return;
    for (let k = 0; k < WIZARD_STEPS.length - 1; k += 1) {
      const e = stepErrors(WIZARD_STEPS[k].key, form);
      if (Object.keys(e).length) {
        setErrors(e);
        setStep(k);
        return;
      }
    }
    submitting.current = true;
    setServerError("");
    setStatus("saving");
    const payload = toPayload(form);
    try {
      let property;
      if (isEdit) {
        const changes = changedFields(payload, original);
        setProgress("Saving changes…");
        property = Object.keys(changes).length ? await patchProperty(editId, changes) : original;
        for (const imageId of photos.removeIds) {
          setProgress("Removing photos…");
          try {
            await deletePropertyImage(editId, imageId);
          } catch {
            /* reported below via a reload of the listing */
          }
        }
        if (photos.removeCover && !photos.cover) {
          property = await patchProperty(editId, { image: null });
        }
      } else {
        setProgress("Publishing your listing…");
        property = await createProperty(payload);
      }
      if (!isEdit) safeRemove(DRAFT_KEY);
      const issues = await uploadPhotos(property.id);
      setUploadIssues(issues);
      setSaved(property);
      setStatus("done");
      window.scrollTo?.(0, 0);
    } catch (err) {
      setStatus("idle");
      const fieldErrs = fieldErrorsFrom(err);
      setErrors(fieldErrs);
      const firstStep = Math.min(
        ...Object.keys(fieldErrs).map((k) => FIELD_STEP[k] ?? 2),
        WIZARD_STEPS.length - 1,
      );
      if (Object.keys(fieldErrs).length) setStep(firstStep);
      if (!isEdit && err?.status === 403 && /limit|membership/i.test(err?.message || "")) {
        setLimitBlocked(true);
        setServerError(err?.message || "Your free listing limit has been reached.");
      } else if (err?.status === 429) {
        setServerError("You've listed several properties in a short time. Please wait a while and try again. Your answers are saved in this browser.");
      } else {
        setServerError(
          err?.status === 403
            ? isEdit
              ? "You can only edit your own property."
              : err?.message || "Your account can't list properties right now."
            : Object.keys(fieldErrs).length
              ? "Please correct the highlighted fields."
              : err?.message || "We couldn't save the listing. Please try again.",
        );
      }
    } finally {
      submitting.current = false;
      setProgress("");
    }
  };

  const heading = isEdit ? "Edit property" : "List a property";
  const active = isEdit ? "my-properties" : "add-property";

  if (status === "loading") {
    return (
      <AppShell active={active} navigateTo={navigateTo} title={heading}>
        <Card>
          <Skeleton h={24} w="40%" />
          <Skeleton h={44} style={{ marginTop: 16 }} />
          <Skeleton h={110} style={{ marginTop: 12 }} />
        </Card>
      </AppShell>
    );
  }

  if (status === "error") {
    return (
      <AppShell active={active} navigateTo={navigateTo} title={heading}>
        <ErrorState message={serverError} onRetry={loadListing} />
      </AppShell>
    );
  }

  if (status === "done") {
    return (
      <AppShell active={active} navigateTo={navigateTo} title={heading}>
        {isEdit ? (
          <Card className="lf-saved">
            <CheckCircle2 size={44} color="var(--hm-success)" aria-hidden="true" />
            <h2>Changes saved</h2>
            <p>
              {original?.is_verified
                ? "Editing a legally verified listing sends it back to the legal team for re-verification."
                : "Your listing has been updated in the marketplace."}
            </p>
            {uploadIssues.length > 0 && (
              <div className="hm-alert hm-alert--error" role="alert">
                Some photos didn't upload:
                <ul className="lf-errlist">{uploadIssues.map((m) => <li key={m}>{m}</li>)}</ul>
              </div>
            )}
            <div className="lf-saved__actions">
              <button className="hm-btn" onClick={() => navigateTo("property-details", saved.id)}>View property</button>
              <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("my-properties")}>My properties</button>
            </div>
          </Card>
        ) : (
          <NextSteps property={saved} navigateTo={navigateTo} uploadIssues={uploadIssues} />
        )}
      </AppShell>
    );
  }

  const stepKey = WIZARD_STEPS[step].key;
  const stepProps = { form, set, update, errors };
  const last = step === WIZARD_STEPS.length - 1;

  return (
    <AppShell active={active} navigateTo={navigateTo} title={heading}>
      <PageHeader
        title={heading}
        subtitle={
          isEdit
            ? "Update any step, then review and save."
            : "Six short steps. Your listing goes live as soon as you submit; verification and protection are optional extras."
        }
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo(isEdit ? "my-properties" : "dashboard")}>
            <ArrowLeft size={16} aria-hidden="true" /> Cancel
          </button>
        }
      />

      {!isEdit && membership && (
        <div className="hm-alert hm-alert--info" style={{ marginBottom: 16 }}>
          Free listings used: {Math.min(membership.free_used, membership.free_limit)}/{membership.free_limit} ·{" "}
          Free listings remaining: {membership.free_remaining}
          {membership.free_used >= FREE_LISTING_LIMIT && membership.can_post_property && (
            <> — Your {FREE_LISTING_LIMIT} free property listings have been used.</>
          )}
        </div>
      )}

      {restored && !limitBlocked && (
        <div className="hm-alert hm-alert--info lf-draft" role="status">
          <span>We restored the listing you started earlier in this browser. Photos aren't kept, so add them again on the Photos step.</span>
          <button type="button" className="hm-btn hm-btn--ghost hm-btn--sm" onClick={discardDraft}>Start over</button>
        </div>
      )}

      {limitBlocked ? (
        <Card className="lf-saved">
          <Crown size={40} color="var(--hm-accent-dark)" aria-hidden="true" />
          <h2>Free listing limit reached</h2>
          <p>Your free listing limit has been reached. Choose a membership plan to continue posting properties.</p>
          <div className="lf-saved__actions">
            <button className="hm-btn" onClick={() => navigateTo("memberships")}>View membership plans</button>
            <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("dashboard")}>Maybe later</button>
          </div>
        </Card>
      ) : (
        <div className="lf">
          <nav className="lf-steps" aria-label="Listing steps">
            <ol>
              {WIZARD_STEPS.map((s, i) => (
                <li key={s.key} className={i === step ? "is-current" : i < step ? "is-done" : ""}>
                  <button type="button" onClick={() => goTo(i)} aria-current={i === step ? "step" : undefined}>
                    <span className="lf-steps__n">{i < step ? <CheckCircle2 size={14} aria-hidden="true" /> : i + 1}</span>
                    <span className="lf-steps__l">{s.label}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          <Card className="lf-card">
            <h2 className="lf-card__h" tabIndex={-1} ref={headingRef}>
              <span>Step {step + 1} of {WIZARD_STEPS.length}</span> {WIZARD_STEPS[step].label}
            </h2>

            {serverError && <div className="hm-alert hm-alert--error" role="alert">{serverError}</div>}

            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (last) submit();
                else next();
              }}
            >
              {stepKey === "category" && <CategoryStep {...stepProps} />}
              {stepKey === "location" && <LocationStep {...stepProps} />}
              {stepKey === "details" && <DetailsStep {...stepProps} />}
              {stepKey === "amenities" && <AmenitiesStep {...stepProps} />}
              {stepKey === "photos" && (
                <PhotosStep form={form} photos={photos} setPhotos={setPhotos} photoErrors={photoErrors} onPick={onPick} />
              )}
              {stepKey === "review" && <ReviewStep form={form} photos={photos} goTo={goTo} />}

              <div className="lf-nav">
                <button type="button" className="hm-btn hm-btn--ghost" onClick={back} disabled={step === 0 || status === "saving"}>
                  <ArrowLeft size={16} aria-hidden="true" /> Back
                </button>
                {status === "saving" && <span className="lf-progress" role="status">{progress}</span>}
                {last ? (
                  <button type="submit" className="hm-btn" disabled={status === "saving"}>
                    {status === "saving" ? (
                      <><span className="hm-spinner" /> Saving…</>
                    ) : (
                      <><Send size={16} aria-hidden="true" /> {isEdit ? "Save changes" : "Publish listing"}</>
                    )}
                  </button>
                ) : (
                  <button type="submit" className="hm-btn">
                    Continue <ArrowRight size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            </form>
          </Card>
        </div>
      )}
    </AppShell>
  );
}

export default AddProperty;
