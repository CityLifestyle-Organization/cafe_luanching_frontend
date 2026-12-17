import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { FaCheckCircle, FaRegCalendarCheck, FaMapMarkerAlt, FaClock } from "react-icons/fa";

import { getPublicRsvpApi, submitPublicRsvpApi } from "../services/publicRsvpService";
import logo from "../assets/images/parv-logo.png";
import cityLogo from "../assets/images/logo/city-lifestyle-logo.jpg";
import cafeBeatsLogo from "../assets/images/logo/cafe-beats-signature.png";
import "../assets/CSS/PublicRsvp.css";

// Public page opened from the Yes / No buttons of the attendance-reminder
// WhatsApp message:
//   /rsvp/yes/:token     /rsvp/no/:token
//
// It is a stand-alone page: no link to it exists anywhere on the website,
// it is not indexed by search engines (noindex below), and it only works with
// the guest's own private token. Opening the page saves the answer straight
// away (one tap = done); the guest can switch the answer on the same page,
// and a guest who taps the other button later simply updates their answer.
const firstNameOf = (name) => String(name || "").trim().split(/\s+/)[0] || "";

export default function PublicRsvp() {
  const { answer: rawAnswer, token } = useParams();
  const answer = String(rawAnswer || "").toLowerCase();

  const [state, setState] = useState("loading"); // loading | done | error
  const [info, setInfo] = useState(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [switching, setSwitching] = useState(false);

  // React 18 StrictMode runs effects twice in development; only save once.
  const savedFor = useRef("");

  // Keep this page out of search engines.
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow, noarchive";
    document.head.appendChild(meta);

    const previousTitle = document.title;
    document.title = "Attendance Confirmation | Parv";

    return () => {
      document.head.removeChild(meta);
      document.title = previousTitle;
    };
  }, []);

  const save = useCallback(
    async (value) => {
      try {
        const res = await submitPublicRsvpApi(token, value);
        setInfo(res?.data || null);
        setStatus(res?.data?.status || value);
        setError("");
        setState("done");
      } catch (err) {
        setError(
          err?.response?.data?.message ||
            "We could not save your response right now. Please try again."
        );
        setState("error");
      }
    },
    [token]
  );

  useEffect(() => {
    if (answer !== "yes" && answer !== "no") {
      setError("This link is not valid.");
      setState("error");
      return;
    }

    const key = `${token}:${answer}`;
    if (savedFor.current === key) return;
    savedFor.current = key;

    setState("loading");
    save(answer);
  }, [answer, token, save]);

  const handleSwitch = async () => {
    const next = status === "yes" ? "no" : "yes";
    setSwitching(true);
    await save(next);
    setSwitching(false);
  };

  const name = firstNameOf(info?.guestName);
  const event = info?.event;
  const isYes = status === "yes";
  // Let's Run reminder (Run Report): City Lifestyle branding and its own wording.
  const isRun = Boolean(event?.teamName);
  const hasVenue = Boolean(event?.venue || event?.address);
  // Guest event pages (not Let's Run) show the Café Beats Signature logo.
  const isCafeBeats = !isRun;

  useEffect(() => {
    if (!isRun) return undefined;
    const previousTitle = document.title;
    document.title = "Attendance Confirmation | Let's Run";
    return () => {
      document.title = previousTitle;
    };
  }, [isRun]);

  return (
    <div className="rsvpPage">
      <div className="rsvpCard">
        {info && (
          <img
            className={`rsvpCard__logo${isCafeBeats && !event?.rsvpLogo ? " rsvpCard__logo--cafe" : ""}`}
            src={event?.rsvpLogo || (isRun ? cityLogo : isCafeBeats ? cafeBeatsLogo : logo)}
            alt={event?.rsvpLogo ? event.title : isRun ? "City Lifestyle" : isCafeBeats ? "Café Beats Signature" : "Parv"}
            style={isRun && !event?.rsvpLogo ? { borderRadius: "50%" } : undefined}
          />
        )}

        {state === "loading" && (
          <div className="rsvpCard__center">
            <div className="rsvpCard__spinner" aria-label="Saving your response" />
            <p className="rsvpCard__muted">Saving your response...</p>
          </div>
        )}

        {state === "error" && (
          <div className="rsvpCard__center">
            <h1 className="rsvpCard__title">Unable to process your response</h1>
            <p className="rsvpCard__text">{error}</p>
            <p className="rsvpCard__muted">
              If you need any help, please contact the Parv team.
            </p>
          </div>
        )}

        {state === "done" && event && (
          <>
            <div className={`rsvpCard__icon ${isYes ? "rsvpCard__icon--yes" : "rsvpCard__icon--no"}`}>
              {isYes ? <FaCheckCircle /> : <FaRegCalendarCheck />}
            </div>

            {isRun ? (
              isYes ? (
                <>
                  <h1 className="rsvpCard__title">You&apos;re confirmed!</h1>
                  <p className="rsvpCard__text">
                    Dear {name || "Runner"}, thank you for confirming your attendance. We look
                    forward to seeing you at <strong>{event.title}</strong> on{" "}
                    <strong>{event.date}</strong> at <strong>{event.time}</strong>.
                  </p>
                </>
              ) : (
                <>
                  <h1 className="rsvpCard__title">Thank you for letting us know</h1>
                  <p className="rsvpCard__text">
                    Dear {name || "Runner"}, we have noted that you will not be able to attend{" "}
                    <strong>{event.title}</strong>. We are sorry to miss you and hope to see you
                    at the next one.
                  </p>
                </>
              )
            ) : isYes ? (
              <>
                <h1 className="rsvpCard__title">Thank you for confirming!</h1>
                <p className="rsvpCard__text">
                  Dear {name || "Guest"}, thank you for confirming your attendance. We
                  are delighted that you will be joining us at{" "}
                  <strong>{event.title}</strong> and we look forward to welcoming you.
                </p>
              </>
            ) : (
              <>
                <h1 className="rsvpCard__title">Thank you for your response</h1>
                <p className="rsvpCard__text">
                  Dear {name || "Guest"}, thank you for informing us. We have noted
                  that you will not be able to attend <strong>{event.title}</strong>.
                  We completely understand, and while we will miss your presence, we
                  hope to have the pleasure of hosting you at one of our upcoming
                  events.
                </p>
              </>
            )}

            <dl className="rsvpCard__details">
              <div>
                <dt><FaRegCalendarCheck /> Date</dt>
                <dd>{event.date}</dd>
              </div>
              <div>
                <dt><FaClock /> Time</dt>
                <dd>{event.time}</dd>
              </div>
              {hasVenue && (
                <div>
                  <dt><FaMapMarkerAlt /> Venue</dt>
                  <dd>
                    {event.venue}
                    {event.address ? <span className="rsvpCard__sub">{event.address}</span> : null}
                  </dd>
                </div>
              )}
            </dl>

            {isYes && event.mapLink ? (
              <a className="rsvpCard__link" href={event.mapLink} target="_blank" rel="noreferrer">
                View venue location
              </a>
            ) : null}

            <div className="rsvpCard__switch">
              <span>{isYes ? "Your plans changed?" : "Changed your mind?"}</span>
              <button type="button" onClick={handleSwitch} disabled={switching}>
                {switching
                  ? "Updating..."
                  : isYes
                  ? "I will not be able to attend"
                  : "Yes, I will attend"}
              </button>
            </div>

            <p className="rsvpCard__footer">
              Warm regards,
              <br />
              Team {event.teamName || "Parv"}
            </p>
          </>
        )}
      </div>
    </div>
  );
}