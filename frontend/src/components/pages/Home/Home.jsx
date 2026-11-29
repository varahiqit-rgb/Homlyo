import { useEffect } from "react";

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

  return (
    <div className="hm-home">
      <HomeNavbar navigateTo={navigateTo} />
      <main>
        <HeroSection navigateTo={navigateTo} />
        <TrustBar />
        <ServicesSection navigateTo={navigateTo} requireAuth={requireAuth} />
        <MarketplacePreviewSection navigateTo={navigateTo} requireAuth={requireAuth} />
        <HowItWorksSection />
        <StatsSection />
        <EnquirySection />
        <FinalCta navigateTo={navigateTo} />
      </main>
      <HomeFooter navigateTo={navigateTo} />

      <LoginRequiredModal
        open={isModalOpen}
        onClose={closeModal}
        onLogin={continueToLogin}
        onRegister={continueToRegister}
      />
    </div>
  );
}
