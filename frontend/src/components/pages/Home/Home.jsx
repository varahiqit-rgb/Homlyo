import { useEffect, useState } from "react";

import HomeNavbar from "../../home/HomeNavbar";
import HeroSection from "../../home/HeroSection";
import TrustBar from "../../home/TrustBar";
import ServicesSection from "../../home/ServicesSection";
import MarketplacePreviewSection from "../../home/MarketplacePreviewSection";
import HowItWorksSection from "../../home/HowItWorksSection";
import StatsSection from "../../home/StatsSection";
import EnquirySection from "../../home/EnquirySection";
import FinalCta from "../../home/FinalCta";
import HomeFooter from "../../home/HomeFooter";
import LoginRequiredModal from "../../common/LoginRequiredModal";
import useRequireAuth from "../../../hooks/useRequireAuth";
import { clearPendingSearch } from "../../../utils/propertySearch";

import "../../home/Home.css";

/**
 * Public marketing Home Page.
 * A genuine React implementation of the reference design:
 * fixed navbar + hero + services + marketplace previews + how-it-works +
 * stats + enquiry + footer, with the reference's slide-up / scroll-reveal /
 * hover animations (all reduced-motion aware).
 *
 * Login-gated actions (viewing full property details, starting Property
 * Verification/Protection) share one `useRequireAuth` instance so only one
 * modal ever exists on the page.
 */
export default function Home({ navigateTo }) {
  // The app shell has no page scroll normally; make sure we're at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const { requireAuth, isModalOpen, closeModal, continueToLogin, continueToRegister } =
    useRequireAuth(navigateTo);

  // Set when the hero search opened the sign-in prompt, so the prompt can
  // say the search is kept; other gated actions use the default wording.
  const [pendingSearch, setPendingSearch] = useState("");

  const requireAuthFor = (action, targetPage, payload) => {
    setPendingSearch("");
    requireAuth(action, targetPage, payload);
  };

  const onCloseModal = () => {
    // Dismissed without signing in: forget the search so it can't turn up
    // later as an unexplained filter on the Properties page.
    if (pendingSearch) clearPendingSearch();
    setPendingSearch("");
    closeModal();
  };

  return (
    <div className="hm-home">
      <HomeNavbar navigateTo={navigateTo} />
      <main id="main-content" tabIndex={-1}>
        <HeroSection
          navigateTo={navigateTo}
          requireAuth={requireAuth}
          onGuestSearch={setPendingSearch}
        />
        <TrustBar />
        <ServicesSection navigateTo={navigateTo} requireAuth={requireAuthFor} />
        <MarketplacePreviewSection navigateTo={navigateTo} requireAuth={requireAuthFor} />
        <HowItWorksSection />
        <StatsSection />
        <EnquirySection />
        <FinalCta navigateTo={navigateTo} />
      </main>
      <HomeFooter navigateTo={navigateTo} />

      <LoginRequiredModal
        open={isModalOpen}
        onClose={onCloseModal}
        onLogin={continueToLogin}
        onRegister={continueToRegister}
        {...(pendingSearch && {
          message: `Sign in or create a free account to see properties matching “${pendingSearch}”. Your search is kept and runs as soon as you're signed in.`,
        })}
      />
    </div>
  );
}
