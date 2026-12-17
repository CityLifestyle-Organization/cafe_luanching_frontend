import { useState, useRef, useEffect, useCallback } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, useNavigate, useLocation } from "react-router-dom";
import {
  FaArrowLeft,
  FaPlus,
  FaRegCalendarAlt,
  FaUpload,
  FaTimes,
} from "react-icons/fa";
import { createEvent, updateEvent, getEventById } from "../redux/event/eventThunk";
import { clearEventState } from "../redux/event/eventSlice";
import { showSuccess, showError } from "../utilits/toast";
import RichTextEditor from "../Components/RichTextEditor";
import EventImagesSection, { EVENT_IMAGE_KEYS } from "../Components/EventImagesSection";
import { fieldBox } from "../Components/PassDesign";
import "../assets/CSS/RichTextEditor.css";
import "../assets/CSS/CreateEvent.css";
import Sidebar from '../Components/Sidebar';
import Header from "../Components/Header";

// Module-level constants — created once, not on every render.
const ACCEPTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/jpg", "image/webp"];

// The app is used by Admins in India, and `datetime-local` inputs produce an
// offset-less string like "2026-08-15T20:00" (the browser's own wall-clock
// value, no timezone info attached). Sent as-is, that string is ambiguous:
// when the server parses it, JS treats an offset-less date-time string as
// *local time of whichever machine is running the code* — not the Admin's
// browser. If the server isn't also running in IST, the stored Date ends up
// shifted by the difference between the two timezones.
//
// Fix: attach the fixed IST offset (+05:30) explicitly before sending, so
// the string is a fully-qualified, unambiguous ISO 8601 value regardless of
// what timezone the server itself runs in. This intentionally hardcodes IST
// rather than pulling in a timezone library, since every Admin using this
// form is in India — if that ever changes, this is the one place to revisit.
const IST_OFFSET = "+05:30";

const toISTISOString = (localDateTimeValue) => {
  if (!localDateTimeValue) return localDateTimeValue;
  // `datetime-local` values are "YYYY-MM-DDTHH:mm" (no seconds). Pad with
  // ":00" seconds, then attach the explicit offset.
  const withSeconds =
    localDateTimeValue.length === 16
      ? `${localDateTimeValue}:00`
      : localDateTimeValue;
  return `${withSeconds}${IST_OFFSET}`;
};

// --- Latitude / Longitude helpers -----------------------------------------
const LAT_MIN = -90;
const LAT_MAX = 90;
const LON_MIN = -180;
const LON_MAX = 180;

// Strips any character that can't be part of a signed decimal number as the
// user types/pastes, so letters and stray symbols never make it into state.
// Also collapses to at most one leading "-" and one ".".
const sanitizeCoordinateInput = (raw) => {
  let val = raw.replace(/[^0-9.-]/g, "");
  val = val[0] === "-" ? "-" + val.slice(1).replace(/-/g, "") : val.replace(/-/g, "");
  const firstDot = val.indexOf(".");
  if (firstDot !== -1) {
    val = val.slice(0, firstDot + 1) + val.slice(firstDot + 1).replace(/\./g, "");
  }
  return val;
};

// Returns an error message string, or null when the value is valid.
// Empty/incomplete values ("", "-", ".") are treated as "not yet an error"
// here — required-field emptiness is reported separately by the required
// fields check so we don't show two different errors for one empty field.
const validateCoordinate = (value, min, max, label) => {
  if (value === "" || value === "-" || value === ".") return null;
  const num = Number(value);
  if (Number.isNaN(num)) return `${label} must be a valid number.`;
  if (num < min || num > max) return `${label} must be between ${min} and ${max}.`;
  return null;
};

// --- Date helpers -----------------------------------------------------------
// Builds a "YYYY-MM-DDTHH:mm" string (the format <input type="datetime-local">
// uses) from the *current* local time, so it's never hardcoded and always
// reflects "now" whenever it's called.
const getNowLocalDateTimeString = () => {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(
    now.getHours()
  )}:${pad(now.getMinutes())}`;
};

// Reverse of toISTISOString, for edit-mode prefill: converts a stored ISO
// datetime (e.g. "2026-09-02T08:51:00.000Z") into the "YYYY-MM-DDTHH:mm"
// shape <input type="datetime-local"> expects. Uses the browser's local
// Date getters — the same approach Event.jsx's formatDateTime already
// relies on to display Start/End correctly — so it round-trips the exact
// wall-clock value an IST-based Admin originally entered.
const toLocalDateTimeInputValue = (isoString) => {
  if (!isoString) return "";
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
};

// Returns an error message, or null when valid. `getNowLocalDateTimeString()`
// is re-evaluated on every call (never cached), so the check always reflects
// the actual current local time, not a value captured once at page load.
// Required-field emptiness is handled separately by the required-fields
// check, so an empty value is not treated as an error here.
//
// `skipPastCheck` is used in edit mode: an event that's already Expired
// legitimately has a start/end in the past, and editing other fields on
// it must not be blocked just because those existing date values are now
// "in the past" relative to today. "End before Start" is still enforced
// either way — that's a real data-integrity error, not a past-date one.
const validateStartDateTime = (value, skipPastCheck = false) => {
  if (!value) return null;
  if (!skipPastCheck && value < getNowLocalDateTimeString()) {
    return "Start date and time cannot be in the past.";
  }
  return null;
};

const validateEndDateTime = (value, startValue, skipPastCheck = false) => {
  if (!value) return null;
  if (!skipPastCheck && value < getNowLocalDateTimeString()) {
    return "End date and time cannot be in the past.";
  }
  if (startValue && value < startValue) {
    return "End date and time cannot be before the start date and time.";
  }
  return null;
};

// --- API field-error mapping -------------------------------------------------
// Best-effort: maps a backend field name to the local formData key we use.
// Adjust the right-hand keys/left-hand backend names here if the real API
// error shape (from eventThunk/eventSlice) differs from what's assumed below.
const API_FIELD_MAP = {
  latitude: "latitude",
  longitude: "longitude",
  startDateTime: "startDateTime",
  endDateTime: "endDateTime",
  title: "title",
  name: "title",
  edition: "edition",
  venueName: "venueName",
  address: "address",
  dressCode: "dressCode",
  mapLink: "mapLink",
  description: "description",
  termsConditions: "termsConditions",
};

// Tries to pull field-level messages out of an API error payload without
// ever handing the raw error object to the UI. Handles a plain
// { field: message } map, and the common { errors: { field: message } } /
// { errors: [{ field, message }] } shapes. Returns null when nothing
// mappable is found, so callers fall back to the existing generic toast.
const extractFieldErrors = (err) => {
  if (!err || typeof err !== "object") return null;

  const source = err.errors && typeof err.errors === "object" ? err.errors : err;
  const mapped = {};

  if (Array.isArray(source)) {
    source.forEach((item) => {
      const key = item?.field && API_FIELD_MAP[item.field];
      if (key && item.message) mapped[key] = item.message;
    });
  } else {
    Object.entries(source).forEach(([field, message]) => {
      const key = API_FIELD_MAP[field];
      if (key && typeof message === "string") mapped[key] = message;
    });
  }

  return Object.keys(mapped).length > 0 ? mapped : null;
};

// Small inline error line, rendered directly under a field.
const FieldError = ({ message, id }) =>
  message ? (
    <p
      id={id}
      className="createEvent__fieldErrorMsg"
      style={{ color: "#dc3545", fontSize: "0.85rem", marginTop: "4px", marginBottom: 0 }}
    >
      {message}
    </p>
  ) : null;

const REQUIRED_FIELDS = [
  { key: "title", label: "Title" },
  { key: "edition", label: "Edition" },
  { key: "startDateTime", label: "Start Date & Time" },
  { key: "endDateTime", label: "End Date & Time" },
  { key: "venueName", label: "Venue Name" },
  { key: "latitude", label: "Latitude" },
  { key: "longitude", label: "Longitude" },
  { key: "address", label: "Address" },
  { key: "description", label: "Description" },
  { key: "termsConditions", label: "Terms & Conditions" },
];

// Tiptap's empty output is "<p></p>", not "", so plain/rich text fields
// need different emptiness checks.
const RICH_TEXT_FIELDS = new Set(["description", "termsConditions"]);

const isRichTextEmpty = (html) =>
  !html || html.replace(/<[^>]*>/g, "").trim() === "";

const isFieldEmpty = (key, value) =>
  RICH_TEXT_FIELDS.has(key)
    ? isRichTextEmpty(value)
    : !value || (typeof value === "string" && value.trim() === "");

// Values a WhatsApp template variable can be (same keys as the backend, utils/waTemplateVars.js).
const WA_VAR_KEYS = [
  ["name", "Guest name"],
  ["title", "Event title"],
  ["edition", "Edition"],
  ["editionName", "Edition, else title"],
  ["date", "13-12-2026"],
  ["longDate", "13 December 2026"],
  ["time", "Start time"],
  ["venue", "Venue + address"],
  ["venueName", "Venue name"],
  ["address", "Address"],
  ["mapLink", "Google Maps link"],
  ["dressCode", "Dress code"],
  ["passLink", "Pass link"],
  ["invitationId", "Invitation ID"],
  ["bookingNumber", "Booking number"],
  ["guests", "No. of guests"],
  ["invitedBy", "Invited by"],
];

// Messages of an event, in groups.
const WA_GROUPS = [
  {
    title: "Registration, pass & reminder",
    sub: "The main messages every guest gets.",
    items: [
      {
        prefix: "waRegistration",
        heading: "Registration received",
        sub: "Sent right after someone submits the public form.",
        tplPlaceholder: "blank = default (.env)",
        varsPlaceholder: "name, title, invitedBy",
      },
      {
        prefix: "waInvitation",
        heading: "Invitation / pass",
        sub: "Sent with the digital pass link when the guest is approved / booked.",
        tplPlaceholder: "event_invitation_template (blank = default)",
        varsPlaceholder:
          "name, title, name, guests, date, time, venueName, dressCode, invitationId, passLink, mapLink",
      },
      {
        prefix: "waReminder",
        heading: "Reminder (Yes / No)",
        sub: "Attendance reminder with Yes and No buttons.",
        tplPlaceholder: "blank = default (.env)",
        varsPlaceholder: "name, title, longDate, time, venueName",
      },
    ],
  },
  {
    title: "Invitation cards",
    sub: "The card design itself is uploaded in Invite Cards. Here only the message that goes with it.",
    items: [
      {
        prefix: "waInviteCard",
        heading: "Invite Cards message",
        sub: "Bulk send from the Invite Cards page (uses the active event).",
        tplPlaceholder: "blank = default (.env)",
        varsPlaceholder: "name",
      },
      {
        prefix: "waGuestCard",
        heading: "Guest List invitation card",
        sub: "Guest List -> select guests -> Send Invitation Card.",
        tplPlaceholder: "invition_card_template (blank = default)",
        varsPlaceholder: "name",
      },
    ],
  },
  {
    title: "Pass changes",
    sub: "Messages sent when an admin cancels a pass or rejects a guest.",
    items: [
      {
        prefix: "waPassCancel",
        heading: "Pass cancelled",
        sub: "Sent when Cancel Pass is used.",
        tplPlaceholder: "pass_cancelled_notice (blank = default)",
        varsPlaceholder: "name, editionName",
      },
      {
        prefix: "waRejection",
        heading: "Rejected",
        sub: "Sent once when a guest is marked Rejected.",
        tplPlaceholder: "parv_next_invitation (blank = default)",
        varsPlaceholder: "name",
      },
    ],
  },
  {
    title: "Invite Cards - text only",
    sub: "Used instead of the card message above when you want NO card image (plain text template).",
    items: [
      {
        prefix: "waInviteText",
        heading: "Invite Cards text message",
        sub: "If this is filled, Invite Cards sends this text template (no card image).",
        tplPlaceholder: "blank = card message / default (.env)",
        varsPlaceholder: "name",
      },
    ],
  },
];

const WA_MESSAGES = WA_GROUPS.flatMap((g) => g.items);

const WA_FORM_DEFAULTS = WA_MESSAGES.reduce(
  (acc, m) => ({
    ...acc,
    [`${m.prefix}Template`]: "",
    [`${m.prefix}Language`]: "",
    [`${m.prefix}Vars`]: "",
  }),
  {}
);

const INITIAL_FORM_DATA = {
  ...WA_FORM_DEFAULTS,
  title: "",
  edition: "",
  startDateTime: "",
  endDateTime: "",
  venueName: "",
  latitude: "",
  longitude: "",
  address: "",
  dressCode: "Traditional",
  mapLink: "",
  description: "",
  termsConditions: "",
  passQrBox: { x: 50, y: 70, size: 40 },
  passFields: {},
  videoLink: "",
  videoLinks: [],
};

export default function CreateEvent() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { loading, error, success, message } = useSelector((state) => state.event);

  // This page is reused for both Create and Edit — no /edit-event/:id or
  // /create-event/:id route. Edit mode is driven entirely by whether
  // Event.jsx navigated here with an eventId in location.state.
  const eventId = location.state?.eventId || null;
  const isEditMode = Boolean(eventId);

  // True only while the initial getEventById fetch (to populate the form)
  // is in flight. Kept separate from the shared `loading` flag in the
  // slice, which is also used by the Create/Update submit button — mixing
  // the two would show "Creating..."/disable the button during the fetch.
  const [isFetchingEvent, setIsFetchingEvent] = useState(isEditMode);
  const [fetchError, setFetchError] = useState(null);

  // Single consolidated state object for all plain form fields.
  const [formData, setFormData] = useState(INITIAL_FORM_DATA);

  // Image is kept separate from formData: it's a File + derived preview URL,
  // not a plain serializable field, and is appended to FormData independently.
  const [uploadedImage, setUploadedImage] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState(null);

  // The event's current image, as returned by the API (a Cloudinary URL,
  // not a File). Shown as the preview in edit mode until/unless the Admin
  // picks a new file. If they never pick a new file, no "image" field is
  // sent on update at all — eventService.updateEvent already keeps the
  // existing image untouched in that case, so nothing else needs to change
  // there.
  const [existingImageUrl, setExistingImageUrl] = useState(null);

  // Create / Edit form is split in 2 parts: 1 = event details, 2 = messages & pass design
  // (optional). Pass / Yes-No page pictures: picked files / removals, and the urls the event
  // already has (edit mode). See Components/EventImagesSection.jsx.
  const [activePart, setActivePart] = useState(1);
  const [imageEdits, setImageEdits] = useState({});
  // Which message boxes of tab 2 are open (a box with a value opens by itself, see below).
  const [openMessages, setOpenMessages] = useState({});
  const toggleMessage = useCallback((prefix) => {
    setOpenMessages((prev) => ({ ...prev, [prefix]: !prev[prefix] }));
  }, []);
  const [existingImages, setExistingImages] = useState({});

  // Template Variables boxes: the variable chips above them add their word to the box the
  // admin touched last (`varsField` = that form field, e.g. "waInvitationVars").
  const [varsField, setVarsField] = useState("");
  const addVarKey = useCallback(
    (key) => {
      if (!varsField) {
        showError("Click inside a Template Variables box first, then click the word you want to add.");
        return;
      }
      setFormData((prev) => {
        const current = String(prev[varsField] || "").trim().replace(/,\s*$/, "");
        return { ...prev, [varsField]: current ? `${current}, ${key}` : key };
      });
    },
    [varsField]
  );
  const handleImageEdit = useCallback((key, next) => {
    setImageEdits((prev) => ({ ...prev, [key]: next }));
  }, []);

  // Field-level validation/API errors, keyed by formData field name, shown
  // directly under their respective inputs instead of via Toastify.
  const [formErrors, setFormErrors] = useState({});

  // Drives the `min` bound on the Start/End datetime-local pickers. Seeded
  // once at mount, then refreshed whenever the user actually interacts with
  // a picker (focus/click) rather than on an interval timer — the value at
  // the moment of interaction is what matters for what's selectable.
  const [nowLocalDateTime, setNowLocalDateTime] = useState(() => getNowLocalDateTimeString());

  const startDateTimeRef = useRef(null);
  const endDateTimeRef = useRef(null);
  const uploadImageInputRef = useRef(null);

  // Generate/revoke the image preview URL whenever the selected file changes.
  useEffect(() => {
    if (!uploadedImage) {
      setImagePreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(uploadedImage);
    setImagePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [uploadedImage]);

  // Edit mode: fetch the event by id and populate the form. Runs once per
  // eventId (i.e. once per visit to this page in edit mode) — not on every
  // render — since re-fetching on unrelated state changes would stomp
  // whatever the Admin has already typed.
  useEffect(() => {
    if (!isEditMode) return;

    let cancelled = false;
    setIsFetchingEvent(true);
    setFetchError(null);

    dispatch(getEventById(eventId))
      .unwrap()
      .then((payload) => {
        if (cancelled) return;
        const event = payload?.data;
        if (!event) return;

        setFormData({
          title: event.title || "",
          edition: event.edition || "",
          startDateTime: toLocalDateTimeInputValue(event.startDateTime),
          endDateTime: toLocalDateTimeInputValue(event.endDateTime),
          venueName: event.venueName || "",
          latitude: event.latitude != null ? String(event.latitude) : "",
          longitude: event.longitude != null ? String(event.longitude) : "",
          address: event.address || "",
          dressCode: event.dressCode || "Traditional",
          mapLink: event.mapLink || "",
          description: event.description || "",
          termsConditions: event.termsConditions || "",
          passQrBox: event.passQrBox || { x: 50, y: 70, size: 40 },
          passFields: event.passFields || {},
          videoLink: "",
          videoLinks: Array.isArray(event.videoLinks) ? event.videoLinks : [],
          ...WA_MESSAGES.reduce(
            (acc, m) => ({
              ...acc,
              [`${m.prefix}Template`]: event[`${m.prefix}Template`] || "",
              [`${m.prefix}Language`]: event[`${m.prefix}Language`] || "",
              [`${m.prefix}Vars`]: event[`${m.prefix}Vars`] || "",
            }),
            {}
          ),
        });
        setExistingImageUrl(event.image || null);
        setExistingImages(
          EVENT_IMAGE_KEYS.reduce((acc, key) => ({ ...acc, [key]: event.eventImages?.[key]?.url || "" }), {})
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setFetchError(
          typeof err === "string" ? err : "Failed to load event details."
        );
      })
      .finally(() => {
        if (!cancelled) setIsFetchingEvent(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditMode, eventId]);

  // Drive success/error feedback, form reset, redirect, and store cleanup
  // from a single source of truth (the slice) rather than duplicating this
  // logic inside handleSubmit's promise chain.
  useEffect(() => {
    if (success) {
      showSuccess(
        message || (isEditMode ? "Event updated successfully" : "Event created successfully")
      );
      setFormData(INITIAL_FORM_DATA);
      setUploadedImage(null);
      setImageEdits({});
      setActivePart(1);
      setFormErrors({});
      dispatch(clearEventState());
      navigate("/event");
    } else if (error) {
      // Field-specific API errors go under their field; only a truly
      // generic/unmappable error still falls back to the existing toast.
      const apiFieldErrors = extractFieldErrors(error);
      if (apiFieldErrors) {
        setFormErrors((prev) => ({ ...prev, ...apiFieldErrors }));
      } else {
        showError(typeof error === "string" ? error : "Something went wrong. Please try again.");
      }
      dispatch(clearEventState());
    }
  }, [success, error, message, dispatch, navigate, isEditMode]);

  const openDateTimePicker = useCallback((ref) => {
    setNowLocalDateTime(getNowLocalDateTimeString());
    const el = ref.current;
    if (!el) return;
    if (typeof el.showPicker === "function") {
      try {
        el.showPicker();
      } catch (err) {
        el.focus();
      }
    } else {
      el.focus();
    }
  }, []);

  // Also refresh on focus (e.g. Tab key), since focusing doesn't always
  // go through openDateTimePicker's click path.
  const refreshNowLocalDateTime = useCallback(() => {
    setNowLocalDateTime(getNowLocalDateTimeString());
  }, []);

  // Clears a single field's inline error, if any. Used everywhere a field
  // changes so a stale error never lingers once the user starts fixing it.
  const clearFieldError = useCallback((field) => {
    setFormErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  // Generic change handler for plain <input>/<textarea> fields bound to formData.
  const handleFieldChange = useCallback(
    (field) => (e) => {
      const val = e.target.value;
      setFormData((prev) => ({ ...prev, [field]: val }));
      clearFieldError(field);
    },
    [clearFieldError]
  );

  // Latitude/Longitude change handler: sanitizes to numeric-only input as the
  // user types or pastes, then clears any existing error for that field.
  const handleCoordinateChange = useCallback(
    (field) => (e) => {
      const sanitized = sanitizeCoordinateInput(e.target.value);
      setFormData((prev) => ({ ...prev, [field]: sanitized }));
      clearFieldError(field);
    },
    [clearFieldError]
  );

  // On blur, surface a format/range error immediately (in addition to the
  // submit-time check) without waiting for the user to hit Create.
  const handleCoordinateBlur = useCallback(
    (field, min, max, label) => (e) => {
      const err = validateCoordinate(e.target.value, min, max, label);
      setFormErrors((prev) => {
        if (!err) {
          if (!prev[field]) return prev;
          const next = { ...prev };
          delete next[field];
          return next;
        }
        return { ...prev, [field]: err };
      });
    },
    []
  );

  // Start Date & Time: validates immediately against the current moment
  // (not just via the picker's `min`, which some browsers/mobile pickers
  // don't fully enforce for the time portion), and re-checks End so an
  // "End before Start" error clears/appears the instant Start changes.
  const handleStartDateTimeChange = useCallback(
    (e) => {
      const val = e.target.value;
      setFormData((prev) => ({ ...prev, startDateTime: val }));
      setFormErrors((prev) => {
        const next = { ...prev };

        const startErr = validateStartDateTime(val, isEditMode);
        if (startErr) next.startDateTime = startErr;
        else delete next.startDateTime;

        const endErr = validateEndDateTime(formData.endDateTime, val, isEditMode);
        if (endErr) next.endDateTime = endErr;
        else delete next.endDateTime;

        return next;
      });
    },
    [formData.endDateTime, isEditMode]
  );

  // End Date & Time: validates immediately against both "now" and Start.
  const handleEndDateTimeChange = useCallback(
    (e) => {
      const val = e.target.value;
      setFormData((prev) => ({ ...prev, endDateTime: val }));
      setFormErrors((prev) => {
        const endErr = validateEndDateTime(val, formData.startDateTime, isEditMode);
        if (!endErr) {
          if (!prev.endDateTime) return prev;
          const next = { ...prev };
          delete next.endDateTime;
          return next;
        }
        return { ...prev, endDateTime: endErr };
      });
    },
    [formData.startDateTime, isEditMode]
  );

  // RichTextEditor passes the HTML string directly (not an event).
  const handleDescriptionChange = useCallback((value) => {
    setFormData((prev) => ({ ...prev, description: value }));
    clearFieldError("description");
  }, [clearFieldError]);

  const handleTermsConditionsChange = useCallback((value) => {
    setFormData((prev) => ({ ...prev, termsConditions: value }));
    clearFieldError("termsConditions");
  }, [clearFieldError]);

  const handleImageChange = useCallback((e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      e.target.value = "";
      showError("Please upload a valid image file (PNG, JPG, JPEG, or WEBP)");
      return;
    }
    setUploadedImage(file);
  }, []);

  const handleChangeImageClick = useCallback(() => {
    uploadImageInputRef.current?.click();
  }, []);

  const handleRemoveImage = useCallback(() => {
    setUploadedImage(null);
    if (uploadImageInputRef.current) {
      uploadImageInputRef.current.value = "";
    }
  }, []);

  const handleAddVideoLink = useCallback(() => {
    setFormData((prev) => {
      const trimmed = prev.videoLink.trim();
      if (trimmed === "") return prev;
      return {
        ...prev,
        videoLinks: [...prev.videoLinks, trimmed],
        videoLink: "",
      };
    });
  }, []);

  const handleVideoLinkKeyDown = useCallback(
    (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleAddVideoLink();
      }
    },
    [handleAddVideoLink]
  );

  const handleRemoveVideoLink = useCallback((indexToRemove) => {
    setFormData((prev) => ({
      ...prev,
      videoLinks: prev.videoLinks.filter((_, index) => index !== indexToRemove),
    }));
  }, []);

  const handleClose = useCallback(() => {
    navigate("/event");
  }, [navigate]);

  // Builds the multipart payload expected by createEventApi and dispatches
  // the existing Service -> Thunk -> Slice flow. Validation runs first so we
  // never construct FormData (or hit the network) for an invalid submission.
  const handleSubmit = useCallback(async () => {
    if (loading) return; // guards against duplicate submits while a request is in flight

    const errors = {};

    for (const field of REQUIRED_FIELDS) {
      const value = formData[field.key];
      if (isFieldEmpty(field.key, value)) {
        errors[field.key] = `${field.label} is required.`;
      }
    }

    // Latitude / Longitude — skip format/range check if already flagged empty
    // above, so only one error shows per field.
    if (!errors.latitude) {
      const latErr = validateCoordinate(formData.latitude, LAT_MIN, LAT_MAX, "Latitude");
      if (latErr) errors.latitude = latErr;
    }
    if (!errors.longitude) {
      const lonErr = validateCoordinate(formData.longitude, LON_MIN, LON_MAX, "Longitude");
      if (lonErr) errors.longitude = lonErr;
    }

    // Start/End Date & Time — final safety-net check, reusing the exact
    // same validators the live field handlers use (so "now" is evaluated
    // fresh here too, never a stale captured value). In edit mode the
    // past-date check is skipped: an already-Expired event legitimately
    // has a start/end in the past, and saving other changes to it must
    // not be blocked just because of that. "End before Start" is still
    // enforced regardless of mode.
    if (!errors.startDateTime) {
      const startErr = validateStartDateTime(formData.startDateTime, isEditMode);
      if (startErr) errors.startDateTime = startErr;
    }

    if (!errors.endDateTime) {
      const endErr = validateEndDateTime(
        formData.endDateTime,
        formData.startDateTime,
        isEditMode
      );
      if (endErr) errors.endDateTime = endErr;
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      setActivePart(1); // every required field is in part 1
      return;
    }

    setFormErrors({});

    const payload = new FormData();
    payload.append("title", formData.title);
    payload.append("edition", formData.edition.trim());
    // Attach the explicit IST offset so the stored Date is unambiguous
    // regardless of the server's own timezone (see toISTISOString above).
    payload.append("startDateTime", toISTISOString(formData.startDateTime));
    payload.append("endDateTime", toISTISOString(formData.endDateTime));
    payload.append("venueName", formData.venueName);
    payload.append("latitude", formData.latitude);
    payload.append("longitude", formData.longitude);
    payload.append("address", formData.address);
    payload.append("dressCode", formData.dressCode.trim() || "Traditional");
    payload.append("mapLink", formData.mapLink.trim());
    payload.append("description", formData.description);
    payload.append("termsConditions", formData.termsConditions);
    payload.append("videoLinks", JSON.stringify(formData.videoLinks));

    payload.append("passQrBox", JSON.stringify(formData.passQrBox));
    payload.append("passFields", JSON.stringify(formData.passFields));

    // Messages: template name / language / variables (blank = the .env / default one).
    WA_MESSAGES.forEach((m) => {
      ["Template", "Language", "Vars"].forEach((part) => {
        const field = `${m.prefix}${part}`;
        payload.append(field, String(formData[field] || "").trim());
      });
    });

    // Pass / Yes-No page pictures: a new file replaces the old one, "Remove" clears it
    // (back to the default). Untouched ones are not sent at all.
    EVENT_IMAGE_KEYS.forEach((key) => {
      const edit = imageEdits[key];
      if (!edit) return;
      if (edit.file) payload.append(key, edit.file);
      else if (edit.removed) payload.append(`remove${key[0].toUpperCase()}${key.slice(1)}`, "true");
    });

    if (uploadedImage) {
      payload.append("image", uploadedImage);
    }
    // No "image" field appended when editing without a new file — the
    // backend (eventService.updateEvent) already keeps the existing
    // image/imagePublicId untouched whenever req.file is absent.

    if (isEditMode) {
      dispatch(updateEvent({ id: eventId, data: payload }));
    } else {
      dispatch(createEvent(payload));
    }
  }, [loading, formData, uploadedImage, imageEdits, dispatch, isEditMode, eventId]);

  // Derived from the `nowLocalDateTime` state so it stays in sync with
  // whatever the pickers were last refreshed to (see openDateTimePicker /
  // refreshNowLocalDateTime above) — never a separately-stale value.
  const endDateTimeMin =
    formData.startDateTime && formData.startDateTime > nowLocalDateTime
      ? formData.startDateTime
      : nowLocalDateTime;

  const pageTitle = isEditMode ? "Edit Event" : "Create Event";

  return (
    <div className="Event__page appPage">
       <Sidebar/>
         <div className="EventPage__mainArea appMain">
               <Header title={pageTitle} />
      <div className="appContent">
      <div className="createEvent__container">
        <div className="createEvent__header">
          <h1 className="createEvent__title appPageTitle">{pageTitle}</h1>
          <div className="createEvent__breadcrumb">
           <Link to="/dashboard">Dashboard</Link>
            <span className="createEvent__breadcrumbSep">-</span>
            <span className="createEvent__breadcrumbLink">Event</span>
            <span className="createEvent__breadcrumbLink">{pageTitle}</span>
          </div>
          <button type="button" className="createEvent__backLink" onClick={handleClose}>
            <FaArrowLeft />
            Back Page
          </button>
        </div>

        {isEditMode && isFetchingEvent ? (
          <div className="createEvent__body" style={{ textAlign: "center", padding: "40px 0" }}>
            Loading event details...
          </div>
        ) : isEditMode && fetchError ? (
          <div className="createEvent__body" style={{ textAlign: "center", padding: "40px 0", color: "#dc3545" }}>
            {fetchError}
          </div>
        ) : (
        <div className="createEvent__body">
          <div className="createEvent__steps" role="tablist" aria-label="Create event parts">
            <button
              type="button"
              role="tab"
              aria-selected={activePart === 1}
              className={`createEvent__step ${activePart === 1 ? "createEvent__step--active" : ""}`}
              onClick={() => setActivePart(1)}
            >
              <span className="createEvent__stepNum">1</span>
              <span className="createEvent__stepText">
                <strong>Event details</strong>
                <small>Name, date, venue, description</small>
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activePart === 2}
              className={`createEvent__step ${activePart === 2 ? "createEvent__step--active" : ""}`}
              onClick={() => setActivePart(2)}
            >
              <span className="createEvent__stepNum">2</span>
              <span className="createEvent__stepText">
                <strong>Messages &amp; pass design</strong>
                <small>WhatsApp templates &amp; images (optional)</small>
              </span>
            </button>
          </div>

          {/* PART 1 - the event itself */}
          <div className={`createEvent__grid ${activePart === 1 ? "" : "createEvent__grid--hidden"}`}>
            <div className="createEvent__column">
              <div className="createEvent__fieldGroup">
                <label className="createEvent__label" htmlFor="createEvent-title">
                  Title <span className="createEvent__required">*</span>
                </label>
                <input
                  id="createEvent-title"
                  type="text"
                  className="createEvent__input"
                  placeholder="Enter The Title"
                  value={formData.title}
                  onChange={handleFieldChange("title")}
                  aria-describedby={formErrors.title ? "createEvent-title-error" : undefined}
                />
                <FieldError id="createEvent-title-error" message={formErrors.title} />
              </div>

              <div className="createEvent__fieldGroup">
                <label className="createEvent__label" htmlFor="createEvent-edition">
                  Edition <span className="createEvent__required">*</span>
                </label>
                <input
                  id="createEvent-edition"
                  type="text"
                  className="createEvent__input"
                  placeholder="Enter The Edition (e.g. Parv 6)"
                  value={formData.edition}
                  onChange={handleFieldChange("edition")}
                  aria-describedby={formErrors.edition ? "createEvent-edition-error" : undefined}
                />
                <FieldError id="createEvent-edition-error" message={formErrors.edition} />
              </div>
                     
              <div className="createEvent__fieldRow">
                <div className="createEvent__fieldGroup">
                  <label className="createEvent__label" htmlFor="createEvent-startDateTime">
                    Start Date &amp; Time <span className="createEvent__required">*</span>
                  </label>
                  <div className="createEvent__inputIconWrap">
                    <input
                      id="createEvent-startDateTime"
                      ref={startDateTimeRef}
                      type="datetime-local"
                      className="createEvent__input createEvent__inputWithIcon"
                      value={formData.startDateTime}
                      onChange={handleStartDateTimeChange}
                      onClick={() => openDateTimePicker(startDateTimeRef)}
                      onFocus={refreshNowLocalDateTime}
                      min={nowLocalDateTime}
                      aria-describedby={
                        formErrors.startDateTime ? "createEvent-startDateTime-error" : undefined
                      }
                    />
                    <FaRegCalendarAlt
                      className="createEvent__inputIcon"
                      onClick={() => openDateTimePicker(startDateTimeRef)}
                    />
                  </div>
                  <FieldError
                    id="createEvent-startDateTime-error"
                    message={formErrors.startDateTime}
                  />
                </div>

                <div className="createEvent__fieldGroup">
                  <label className="createEvent__label" htmlFor="createEvent-endDateTime">
                    End Date &amp; Time <span className="createEvent__required">*</span>
                  </label>
                  <div className="createEvent__inputIconWrap">
                    <input
                      id="createEvent-endDateTime"
                      ref={endDateTimeRef}
                      type="datetime-local"
                      className="createEvent__input createEvent__inputWithIcon"
                      value={formData.endDateTime}
                      onChange={handleEndDateTimeChange}
                      onClick={() => openDateTimePicker(endDateTimeRef)}
                      onFocus={refreshNowLocalDateTime}
                      min={endDateTimeMin}
                      aria-describedby={
                        formErrors.endDateTime ? "createEvent-endDateTime-error" : undefined
                      }
                    />
                    <FaRegCalendarAlt
                      className="createEvent__inputIcon"
                      onClick={() => openDateTimePicker(endDateTimeRef)}
                    />
                  </div>
                  <FieldError id="createEvent-endDateTime-error" message={formErrors.endDateTime} />
                </div>
              </div>

              <div className="createEvent__fieldGroup">
                <label className="createEvent__label" htmlFor="createEvent-venueName">
                  venue name <span className="createEvent__required">*</span>
                </label>
                <input
                  id="createEvent-venueName"
                  type="text"
                  className="createEvent__input"
                  placeholder="venue name"
                  value={formData.venueName}
                  onChange={handleFieldChange("venueName")}
                  aria-describedby={formErrors.venueName ? "createEvent-venueName-error" : undefined}
                />
                <FieldError id="createEvent-venueName-error" message={formErrors.venueName} />
              </div>

              <div className="createEvent__fieldRow">
                <div className="createEvent__fieldGroup">
                  <label className="createEvent__label" htmlFor="createEvent-latitude">
                    Latitude <span className="createEvent__required">*</span>
                  </label>
                  <input
                    id="createEvent-latitude"
                    type="text"
                    inputMode="decimal"
                    className="createEvent__input"
                    placeholder="Latitude"
                    value={formData.latitude}
                    onChange={handleCoordinateChange("latitude")}
                    onBlur={handleCoordinateBlur("latitude", LAT_MIN, LAT_MAX, "Latitude")}
                    aria-describedby={formErrors.latitude ? "createEvent-latitude-error" : undefined}
                  />
                  <FieldError id="createEvent-latitude-error" message={formErrors.latitude} />
                </div>

                <div className="createEvent__fieldGroup">
                  <label className="createEvent__label" htmlFor="createEvent-longitude">
                    Longitude <span className="createEvent__required">*</span>
                  </label>
                  <input
                    id="createEvent-longitude"
                    type="text"
                    inputMode="decimal"
                    className="createEvent__input"
                    placeholder="Longitude"
                    value={formData.longitude}
                    onChange={handleCoordinateChange("longitude")}
                    onBlur={handleCoordinateBlur("longitude", LON_MIN, LON_MAX, "Longitude")}
                    aria-describedby={
                      formErrors.longitude ? "createEvent-longitude-error" : undefined
                    }
                  />
                  <FieldError id="createEvent-longitude-error" message={formErrors.longitude} />
                </div>
              </div>

              <div className="createEvent__fieldGroup">
                <label className="createEvent__label" htmlFor="createEvent-address">
                  Address <span className="createEvent__required">*</span>
                </label>
                <textarea
                  id="createEvent-address"
                  className="createEvent__input createEvent__addressTextarea"
                  placeholder="Address"
                  rows={1}
                  value={formData.address}
                  onChange={handleFieldChange("address")}
                  aria-describedby={formErrors.address ? "createEvent-address-error" : undefined}
                />
                <FieldError id="createEvent-address-error" message={formErrors.address} />
              </div>

              <div className="createEvent__fieldGroup">
                <label className="createEvent__label" htmlFor="createEvent-dressCode">Dress Code</label>
                <input
                  id="createEvent-dressCode"
                  type="text"
                  className="createEvent__input"
                  placeholder="Traditional"
                  value={formData.dressCode}
                  onChange={handleFieldChange("dressCode")}
                />
              </div>

              <div className="createEvent__fieldGroup">
                <label className="createEvent__label" htmlFor="createEvent-mapLink">Venue Map Link (optional)</label>
                <input
                  id="createEvent-mapLink"
                  type="text"
                  className="createEvent__input"
                  placeholder="https://maps.app.goo.gl/... (blank = auto link from latitude/longitude)"
                  value={formData.mapLink}
                  onChange={handleFieldChange("mapLink")}
                />
              </div>

              <div className="createEvent__fieldGroup">
                <label className="createEvent__label" htmlFor="createEvent-uploadImage">Upload Image</label>
                <div className="createEvent__uploadArea">
                  <label className="createEvent__uploadBox" htmlFor="createEvent-uploadImage">
                    <input
                      id="createEvent-uploadImage"
                      ref={uploadImageInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/jpg,image/webp"
                      className="createEvent__uploadInput"
                      onChange={handleImageChange}
                    />
                    {imagePreviewUrl || existingImageUrl ? (
                      <img
                        src={imagePreviewUrl || existingImageUrl}
                        alt="Event preview"
                        className="createEvent__uploadPreviewImg"
                      />
                    ) : (
                      <FaUpload className="createEvent__uploadIcon" />
                    )}
                  </label>

                  {uploadedImage && (
                    <div className="createEvent__uploadInfo">
                      <span className="createEvent__uploadFileName">{uploadedImage.name}</span>
                      <div className="createEvent__uploadActions">
                        <button
                          type="button"
                          className="createEvent__uploadActionBtn createEvent__uploadActionBtn--change"
                          onClick={handleChangeImageClick}
                        >
                          Change Image
                        </button>
                        <button
                          type="button"
                          className="createEvent__uploadActionBtn createEvent__uploadActionBtn--remove"
                          onClick={handleRemoveImage}
                        >
                          Remove Image
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="createEvent__column">
              <div className="createEvent__fieldGroup">
                <label className="createEvent__label" htmlFor="createEvent-description">
                  Description <span className="createEvent__required">*</span>
                </label>
                <RichTextEditor
                  value={formData.description}
                  onChange={handleDescriptionChange}
                  placeholder="Write event description..."
                />
                <FieldError message={formErrors.description} />
              </div>

              <div className="createEvent__fieldGroup">
                <label className="createEvent__label" htmlFor="createEvent-terms">
                  Terms &amp; Condition <span className="createEvent__required">*</span>
                </label>
                <RichTextEditor
                  value={formData.termsConditions}
                  onChange={handleTermsConditionsChange}
                  placeholder="Write terms & conditions..."
                />
                <FieldError message={formErrors.termsConditions} />
              </div>

              <div className="createEvent__fieldGroup">
                <label className="createEvent__label" htmlFor="createEvent-videoLink">
                  Video Link
                </label>
                <div className="createEvent__inlineField">
                  <input
                    id="createEvent-videoLink"
                    type="url"
                    className="createEvent__input"
                    placeholder="Upload Video Link"
                    value={formData.videoLink}
                    onChange={handleFieldChange("videoLink")}
                    onKeyDown={handleVideoLinkKeyDown}
                  />
                  <button
                    type="button"
                    className="createEvent__addVideoButton"
                    onClick={handleAddVideoLink}
                    aria-label="Add video link"
                  >
                    <FaPlus />
                  </button>
                </div>

                {formData.videoLinks.length > 0 && (
                  <ul className="createEvent__videoList">
                    {formData.videoLinks.map((link, index) => (
                      <li key={`${link}-${index}`} className="createEvent__videoListItem">
                        <span className="createEvent__videoListItemText">{link}</span>
                        <button
                          type="button"
                          className="createEvent__videoListItemRemove"
                          onClick={() => handleRemoveVideoLink(index)}
                          aria-label="Remove video link"
                        >
                          <FaTimes />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>

          {/* PART 2 - WhatsApp messages and pass / Yes-No page pictures (all optional) */}
          <div className={`createEvent__grid ${activePart === 2 ? "" : "createEvent__grid--hidden"}`}>
            <div className="createEvent__column">
              <section className="createEvent__card">
                <div className="createEvent__cardHead">
                  <h3 className="createEvent__cardTitle">WhatsApp messages</h3>
                  <p className="createEvent__cardSub">
                    Optional. Leave a message blank to keep the default template of the server.
                    Fill it to use a new approved template for this event &ndash; no code change.
                  </p>
                </div>

                <div className="waKeys">
                  <span className="waKeys__title">Variables you can use in {"{{1}}, {{2}}"} ...</span>
                  <div className="waKeys__list">
                    {WA_VAR_KEYS.map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        className="waKeys__chip waKeys__chip--btn"
                        title={`${label} - click to add it to the Template Variables box`}
                        onClick={() => addVarKey(key)}
                      >
                        {key}
                      </button>
                    ))}
                  </div>
                </div>

                {WA_GROUPS.map((group) => (
                  <div key={group.title} className="waGroup">
                    <div className="waGroup__head">
                      <h4 className="createEvent__subTitle">{group.title}</h4>
                      <p className="createEvent__hint">{group.sub}</p>
                    </div>

                    {group.items.map((m) => {
                      const tpl = String(formData[`${m.prefix}Template`] || "").trim();
                      const isOpen = Boolean(openMessages[m.prefix]);
                      return (
                        <div key={m.prefix} className={`waItem ${isOpen ? "waItem--open" : ""}`}>
                          <button
                            type="button"
                            className="waItem__head"
                            onClick={() => toggleMessage(m.prefix)}
                            aria-expanded={isOpen}
                          >
                            <span className="waItem__text">
                              <strong>{m.heading}</strong>
                              <small>{m.sub}</small>
                            </span>
                            <span className={`waItem__badge ${tpl ? "waItem__badge--custom" : ""}`}>
                              {tpl || "Default"}
                            </span>
                            <span className="waItem__chevron" aria-hidden="true">
                              {isOpen ? "\u25B2" : "\u25BC"}
                            </span>
                          </button>

                          {isOpen && (
                            <div className="waItem__body">
                              <div className="createEvent__fieldRow">
                                <div className="createEvent__fieldGroup">
                                  <label className="createEvent__label" htmlFor={`createEvent-${m.prefix}Template`}>
                                    Template Name
                                  </label>
                                  <input
                                    id={`createEvent-${m.prefix}Template`}
                                    data-no-autocap="true"
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    type="text"
                                    className="createEvent__input"
                                    placeholder={m.tplPlaceholder}
                                    value={formData[`${m.prefix}Template`]}
                                    onChange={handleFieldChange(`${m.prefix}Template`)}
                                  />
                                </div>
                                <div className="createEvent__fieldGroup">
                                  <label className="createEvent__label" htmlFor={`createEvent-${m.prefix}Language`}>
                                    Language
                                  </label>
                                  <input
                                    id={`createEvent-${m.prefix}Language`}
                                    data-no-autocap="true"
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    type="text"
                                    className="createEvent__input"
                                    placeholder="en"
                                    value={formData[`${m.prefix}Language`]}
                                    onChange={handleFieldChange(`${m.prefix}Language`)}
                                  />
                                </div>
                              </div>

                              {(
                                <div className="createEvent__fieldGroup">
                                  <label className="createEvent__label" htmlFor={`createEvent-${m.prefix}Vars`}>
                                    Template Variables
                                  </label>
                                  <textarea
                                    id={`createEvent-${m.prefix}Vars`}
                                    data-no-autocap="true"
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    className="createEvent__input createEvent__varsTextarea"
                                    rows={Math.min(8, Math.max(3, Math.ceil(String(formData[`${m.prefix}Vars`] || "").length / 55)))}
                                    placeholder={m.varsPlaceholder}
                                    value={formData[`${m.prefix}Vars`]}
                                    onFocus={() => setVarsField(`${m.prefix}Vars`)}
                                    onChange={(e) => {
                                      // one list on ONE line: a new line would break the list
                                      const val = e.target.value.replace(/\s*[\r\n]+\s*/g, " ");
                                      setFormData((prev) => ({ ...prev, [`${m.prefix}Vars`]: val }));
                                      clearFieldError(`${m.prefix}Vars`);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") e.preventDefault();
                                    }}
                                  />
                                  <small className="createEvent__hint">
                                    Separate with commas. First word = {"{{1}}"}, second = {"{{2}}"} and so on.
                                    Blank = default order. Click a word above to add it here.
                                  </small>
                                  {String(formData[`${m.prefix}Vars`] || "").trim() && (
                                    <div className="waVars__map" aria-label="Variable order">
                                      {String(formData[`${m.prefix}Vars`])
                                        .split(",")
                                        .map((word) => word.trim())
                                        .filter(Boolean)
                                        .map((word, index) => (
                                          <span key={`${word}-${index}`} className="waVars__pair">
                                            <b>{`{{${index + 1}}}`}</b> {word}
                                          </span>
                                        ))}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </section>
            </div>

            <div className="createEvent__column">
              <section className="createEvent__card">
                <div className="createEvent__cardHead">
                  <h3 className="createEvent__cardTitle">Pass &amp; page images</h3>
                  <p className="createEvent__cardSub">
                    Background and logo of the guest pass, and the logo of the Yes / No page. Optional.
                  </p>
                </div>
                <EventImagesSection
                  value={imageEdits}
                  existing={existingImages}
                  onChange={handleImageEdit}
                  qrBox={formData.passQrBox}
                  onQrBoxChange={(next) => setFormData((prev) => ({ ...prev, passQrBox: { ...prev.passQrBox, ...next } }))}
                  passFields={formData.passFields}
                  onPassFieldsChange={(key, next) =>
                    setFormData((prev) => ({
                      ...prev,
                      passFields: { ...prev.passFields, [key]: { ...fieldBox(prev.passFields, key), ...next } },
                    }))
                  }
                />
              </section>
            </div>
          </div>

          <div className="createEvent__actions">
            {activePart === 1 ? (
              <button type="button" className="createEvent__stepButton" onClick={() => setActivePart(2)}>
                Next: Messages &amp; pass design &rarr;
              </button>
            ) : (
              <button type="button" className="createEvent__stepButton" onClick={() => setActivePart(1)}>
                &larr; Back to event details
              </button>
            )}
            <button type="button" className="createEvent__closeButton" onClick={handleClose}>
              Close
            </button>
            <button
              type="button"
              className="createEvent__createButton"
              onClick={handleSubmit}
              disabled={loading}
            >
              {loading
                ? isEditMode
                  ? "Updating..."
                  : "Creating..."
                : isEditMode
                ? "Update"
                : "Create"}
            </button>
          </div>
        </div>
        )}
      </div>
      </div>
      </div>
    </div>
  );
}