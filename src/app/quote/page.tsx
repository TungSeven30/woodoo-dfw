import React, { Suspense } from "react";
import type { Metadata } from "next";
import { QuoteForm } from "@/components/LeadForms";
import { SiteFooter } from "@/components/SiteFooter";

export const metadata: Metadata = {
  title: "Get a Quote",
  description: "Send your kitchen or bath from the studio, with your own wall measurements, for a cabinet quote.",
  alternates: { canonical: "/quote" },
};

export default function QuotePage() {
  return (
    <div className="page-shell">
      <section className="quote-page">
        <div className="container form-split">
          <div>
            <h1 className="h2-serif">
              Get a quote. <span className="tone-2">From your measurements.</span>
            </h1>
            <p className="prose" style={{ marginTop: "0.75rem" }}>
              A person checks every cabinet, filler and panel before you get a price.
            </p>
          </div>
          <Suspense fallback={<p className="mono-label">Loading the form…</p>}>
            <QuoteForm />
          </Suspense>
        </div>
      </section>
      <SiteFooter />
    </div>
  );
}
