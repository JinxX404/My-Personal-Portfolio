import React, { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import ContactForm from "./components/ContactForm";
import ContactInfo from "./components/ContactInfo";
import ContactSection from "components/style-d/ContactSection";
import { useI18n } from "i18n/I18nContext";
import { usePublicServices } from "hooks/usePublicServices";
import { prepareServices } from "lib/services.mjs";

const ContactHub = () => {
  const [searchParams] = useSearchParams();
  const serviceId = searchParams.get("service");
  // A link from a service card opens the project form about that service.
  const [selectedInquiryType, setSelectedInquiryType] = useState(serviceId ? "project" : "general");
  const { t, lang } = useI18n();
  const { services } = usePublicServices();
  const service = useMemo(
    () => (serviceId ? prepareServices(services, lang).find((item) => item.id === serviceId) : null),
    [serviceId, services, lang]
  );
  const initialSubject = service ? t("contact.form.serviceSubject", { service: service.title }) : "";

  return (
    <div className="d-wrap d-page">
      <ContactSection numbered={false} />

      {/* Main Content */}
      <section className="pb-16 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">
            {/* Contact Form */}
            <div className="lg:col-span-2">
              <ContactForm
                selectedInquiryType={selectedInquiryType}
                onInquiryTypeChange={setSelectedInquiryType}
                initialSubject={initialSubject}
              />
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
