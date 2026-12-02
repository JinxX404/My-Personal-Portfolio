import React, { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import Icon from "components/AppIcon";

import ContactForm from "./components/ContactForm";
import ContactInfo from "./components/ContactInfo";
import ContactSection from "components/style-d/ContactSection";
import { usePortfolioSettings } from "context/PortfolioSettingsContext";
import { safeHref } from "lib/safeUrl";
import { useI18n } from "i18n/I18nContext";
import { usePublicServices } from "hooks/usePublicServices";
import { prepareServices } from "lib/services.mjs";

const ContactHub = () => {
  const [searchParams] = useSearchParams();
  const serviceId = searchParams.get("service");
  // A link from a service card opens the project form about that service.
  const [selectedInquiryType, setSelectedInquiryType] = useState(serviceId ? "project" : "general");
  const { siteSettings, profile } = usePortfolioSettings();
  const formEnabled = siteSettings?.enable_contact_form !== false;
  const email = profile?.email?.trim();
  const { t, lang } = useI18n();
  const { services } = usePublicServices();
  const service = useMemo(
    () => (serviceId ? prepareServices(services, lang).find((item) => item.id === serviceId) : null),
    [serviceId, services, lang]
  );
  const initialSubject = service ? t("contact.form.serviceSubject", { service: service.title }) : "";

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        duration: 0.6,
        staggerChildren: 0.1,
      },
    },
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 20 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: 0.5 },
    },
  };

  return (
    <div className="d-wrap d-page">
      <ContactSection numbered={false} />

      {/* Main Content */}
      <section className="pb-16 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">
            {/* Contact Form */}
            <div className="lg:col-span-2">
              {formEnabled ? (
                <ContactForm
                  selectedInquiryType={selectedInquiryType}
                  onInquiryTypeChange={setSelectedInquiryType}
                  initialSubject={initialSubject}
                />
              ) : (
                <div className="bg-surface rounded-2xl shadow-lg p-8 border border-border dark:border-border-strong text-center">
                  <Icon name="Mail" size={32} className="mx-auto text-accent dark:text-accent-text mb-4" />
                  <h2 className="text-2xl font-bold text-text-primary mb-2">{t("contact.closedTitle")}</h2>
                  <p className="text-text-secondary mb-6">
                    {t("contact.closedBody")}
                  </p>
                  {email && safeHref(`mailto:${email}`) && (
                    <a href={`mailto:${email}`} dir="ltr" className="btn-primary inline-flex">
                      {email}
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* Contact Information */}
            <div>
              <ContactInfo />
            </div>
          </div>
        </div>
      </section>

    </div>
  );
};

export default ContactHub;
