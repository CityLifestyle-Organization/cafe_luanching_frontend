import achieveLogo from "../assets/images/logo/achieve-logo-light.png";
import cityLifestyleLogo from "../assets/images/run/city-lifestyle-white.png";
import creatorBanner from "../assets/images/creator/creator-banner.png";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FaCheck, FaExclamation, FaLock, FaCalendarCheck } from "react-icons/fa";
import CreateContactModal from "../Components/CreateContactModal";
import { getPublicFormLinkApi, getPublicFormStatusApi } from "../services/publicContactService";
import "../assets/CSS/PublicContactForm.css";

// Images live in /public/assets/images/site (same folder the marketing site uses).
const IMG = "/assets/images/site";
const cityToppersLogo = achieveLogo;
const parvHero = `${IMG}/parav_image.png`;

// Public contact form, opened by typing /city-lifestyle in the address bar
// (no login, no button). The form itself is the same one as Contact List ->
// Create Contact (CreateContactModal in publicMode); this page only wraps it
// in the "पर्व by City Toppers" design: logo header, event banner, tagline
// strip, then the form below.
//
// "Share Form Link": /form?link=<token> opens the same form, but limited to
// the quantity the admin chose. The link's name is filled in as the Reference
// (locked) and the form closes after the last place is taken.
// The plain /form (no ?link=...) is opened / closed from the admin panel
// (Form Links page -> "Public form (/form)" switch), no code change needed.

// "Registrations Full" / "Registrations Closed" card.
const renderClosedCard = (isFull) => (
  <div className="cityFormLinkNote cityFormLinkNote--blocked cityFormLinkNote--closed">
    <span className="cityFormLinkNote__icon" aria-hidden="true"><FaLock /></span>
    <h2>{isFull ? "Registrations Full" : "Registrations Closed"}</h2>
    <p className="cityFormLinkNote__lead">
      Thank you for your interest in Parv.
    </p>
    <p>
      {isFull
        ? "All the places have now been filled, and we are no longer able to accept new bookings."
        : "Registrations through this form are now closed, and we are no longer able to accept new bookings."}
    </p>
    <p className="cityFormLinkNote__sub">
      If you have already submitted your details, our team will contact you on your
      WhatsApp number. For any other assistance, please reach out to the City Toppers team.
    </p>
  </div>
);

// Plain /form (no link): registrations for this event are over - invite the
// person to the next event instead of showing "Registrations Full".
const renderNextEventCard = () => (
  <div className="cityFormLinkNote cityFormLinkNote--blocked cityFormLinkNote--success">
    <span className="cityFormLinkNote__icon" aria-hidden="true"><FaCalendarCheck /></span>
    <h2>See You at the Next Event</h2>
    <p className="cityFormLinkNote__lead">
      Thank you for your interest in Parv.
    </p>
    <p>
      Registrations for this event are now closed. We look forward to meeting you at our next event!
    </p>
    <p className="cityFormLinkNote__sub">
      If you have already submitted your details, our team will contact you on your
      WhatsApp number. For any other assistance, please reach out to the City Toppers team.
    </p>
  </div>
);

// `creator` = the /creator page: the same form and design, but it is always open
// and never uses a share link (?link=...).
export default function PublicContactForm({ creator = false }) {
  const [searchParams] = useSearchParams();
  const token = creator ? "" : (searchParams.get("link") || "").trim();

  const [linkInfo, setLinkInfo] = useState(null);
  const [linkLoading, setLinkLoading] = useState(Boolean(token));
  const [linkError, setLinkError] = useState("");
  const [justSubmitted, setJustSubmitted] = useState(false);
  // Plain /form only: null = still checking, true = open, false = closed.
  const [plainOpen, setPlainOpen] = useState(null);

  useEffect(() => {
    if (token || creator) return;
    getPublicFormStatusApi()
      .then((res) => setPlainOpen(res?.data?.open !== false))
      // If the status cannot be read, show the form: the server still refuses it when closed.
      .catch(() => setPlainOpen(true));
  }, [token, creator]);

  const loadLink = useCallback(async () => {
    if (!token) return;
    try {
      const res = await getPublicFormLinkApi(token);
      setLinkInfo(res?.data || null);
      setLinkError("");
    } catch (err) {
      setLinkError(err?.response?.data?.message || "This form link is not valid.");
    } finally {
      setLinkLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadLink();
  }, [loadLink]);

  const renderBody = () => {
    if (creator) {
      return <CreateContactModal publicMode creatorMode onClose={() => {}} />;
    }

    if (!token) {
      if (plainOpen === null) return <p className="cityFormLinkNote">Loading...</p>;
      return plainOpen
        ? <CreateContactModal publicMode onClose={() => {}} />
        : renderNextEventCard();
    }

    if (linkLoading) {
      return <p className="cityFormLinkNote">Loading...</p>;
    }

    if (linkError) {
      return (
        <div className="cityFormLinkNote cityFormLinkNote--blocked cityFormLinkNote--warn">
          <span className="cityFormLinkNote__icon" aria-hidden="true"><FaExclamation /></span>
          <h2>Link not available</h2>
          <p className="cityFormLinkNote__lead">{linkError}</p>
          <p className="cityFormLinkNote__sub">
            Please check the link you received or ask the person who shared it to send it again.
          </p>
        </div>
      );
    }

    if (!linkInfo?.available) {
      if (justSubmitted) {
        return (
          <div className="cityFormLinkNote cityFormLinkNote--blocked cityFormLinkNote--success">
            <span className="cityFormLinkNote__icon" aria-hidden="true"><FaCheck /></span>
            <h2>Thank you!</h2>
            <p className="cityFormLinkNote__lead">Your details have been received successfully.</p>
            <p>
              Our team will review your submission and get back to you shortly to let you know
              whether your participation in Parv is confirmed (<b>Yes / No</b>). We will contact
              you on the WhatsApp number you have provided.
            </p>
          </div>
        );
      }

      return renderClosedCard(linkInfo?.state === "full");
    }

    return (
      <>
        <p className="cityFormLinkNote cityFormLinkNote--places">
          {linkInfo.editionName && <b>{linkInfo.editionName} - </b>}
          <span>{linkInfo.remaining} of {linkInfo.quantity} places left (Single = 1, Couple = 2)</span>
        </p>
        <CreateContactModal
          publicMode
          onClose={() => {}}
          formLink={{ token, name: linkInfo.name }}
          onLinkSubmitted={() => {
            setJustSubmitted(true);
            loadLink();
          }}
          // The last place was taken while this person was filling the form.
          onLinkUnavailable={loadLink}
        />
      </>
    );
  };

  return (
    <div className="cityForm">
      <header className="cityFormHeader">
        {/* /creator page: City Lifestyle logo */}
        <img
          src={creator ? cityLifestyleLogo : cityToppersLogo}
          alt={creator ? "City Lifestyle" : "Achieve - create it, achieve it"}
          className="cityFormLogo"
        />
        {/* /creator page: no "पर्व BY CITY TOPPERS" */}
        {!creator && (
          <div className="cityFormParv">
            <span className="cityFormParvHindi">पर्व</span>
            <span className="cityFormParvBy">BY CITY TOPPERS</span>
          </div>
        )}
      </header>

      {/* /creator page: "Calling all Content Creators" banner (no dark shade) */}
      <section className={`cityFormHero${creator ? " cityFormHero--creator" : ""}`}>
        <img
          src={creator ? creatorBanner : parvHero}
          alt={creator ? "Calling all content creators - freelance with City Lifestyle" : "Parv by City Toppers gathering"}
        />
        {!creator && <span className="cityFormHeroShade" aria-hidden="true" />}
      </section>

      {/* /creator page: no tagline / about text under the banner */}
      {!creator && (
      <section className="cityFormTagline">
        <ul className="cityFormTags">
          <li>🎶 AMBITION·</li>
          <li>🎊 FESTIVITY·</li>
          <li>✨ INNOVATION</li>
        </ul>
        <p className="cityFormAbout">
          The gathering of the city&apos;s elite. Where Gujarat&apos;s most
          accomplished leaders come together to celebrate success, forge
          alliances, and ignite the next chapter of innovation.
        </p>
      </section>
      )}

      <main className="cityFormBody">
        {renderBody()}
      </main>
    </div>
  );
}