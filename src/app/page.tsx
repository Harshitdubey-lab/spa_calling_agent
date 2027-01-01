"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  MapPin,
  Phone,
  Clock,
  Car,
  Sparkles,
  X,
  PhoneCall,
} from "lucide-react";
import { BookingForm } from "@/components/BookingForm";
import { Header } from "@/components/Header";
import { Hero } from "@/components/Hero";
import { LotusLogo } from "@/components/LotusLogo";
import { SafeSpaImage } from "@/components/SafeSpaImage";
import {
  ServiceCard,
  type PublicServiceDisplay,
} from "@/components/ServiceCard";

interface PublicSpaResponse {
  spa: {
    id: string;
    name: string;
    address: string;
    directions: string | null;
    parkingInfo: string | null;
    phone: string;
    email: string;
    timezone: string;
    currency: string;
    workingHours: Record<string, { open: string; close: string; closed?: boolean }>;
    cancellationPolicy: string;
    paymentMethods: string[];
  };
  services: Array<{
    id: string;
    name: string;
    category: string;
    description: string;
    durationMinutes: number;
    price: number;
    currency: string;
  }>;
  packages: Array<{
    id: string;
    name: string;
    description: string;
    durationMinutes: number;
    price: number;
    currency: string;
  }>;
  offers: Array<{
    id: string;
    title: string;
    description: string;
    promoCode: string | null;
    validUntil: string;
  }>;
  staff: Array<{
    id: string;
    name: string;
    roleTitle: string;
    skills: string[];
  }>;
  rooms: Array<{
    id: string;
    name: string;
    roomType: string;
    capacity: number;
  }>;
}

const IMAGE_FOR_RITUAL = (name: string, category: string): string => {
  const n = `${name} ${category}`.toLowerCase();
  if (n.includes("couple")) return "/images/spa/service-couples.jpg";
  if (n.includes("ayurved") || n.includes("abhyanga"))
    return "/images/spa/service-ayurveda.jpg";
  if (n.includes("facial")) return "/images/spa/service-facial.jpg";
  if (n.includes("scrub") || n.includes("salt"))
    return "/images/spa/service-scrub.jpg";
  if (n.includes("foot")) return "/images/spa/service-foot.jpg";
  if (n.includes("aroma")) return "/images/spa/service-aroma.jpg";
  if (n.includes("package") || n.includes("retreat") || n.includes("combo"))
    return "/images/spa/service-package.jpg";
  return "/images/spa/service-swedish.jpg";
};

const CURATED_FALLBACK_RITUALS: PublicServiceDisplay[] = [
  {
    id: "fallback-swedish",
    name: "Swedish Massage",
    category: "Massage",
    description:
      "Gentle flowing strokes with warm botanical oils to melt muscle tension and restore serene calm.",
    durationMinutes: 60,
    price: 2200,
    currency: "INR",
    imageSrc: "/images/spa/service-swedish.jpg",
  },
  {
    id: "fallback-ayurveda",
    name: "Ayurvedic Therapy",
    category: "Ayurveda",
    description:
      "Traditional warm herbal Abhyanga ritual balancing doshas, circulation, and deep vitality.",
    durationMinutes: 75,
    price: 3200,
    currency: "INR",
    imageSrc: "/images/spa/service-ayurveda.jpg",
  },
  {
    id: "fallback-facial",
    name: "Facial Therapy",
    category: "Facial",
    description:
      "Botanical cleansing, jade gua sha lymphatic sculpting, and radiant hydration mask.",
    durationMinutes: 45,
    price: 2500,
    currency: "INR",
    imageSrc: "/images/spa/service-facial.jpg",
  },
  {
    id: "fallback-couples",
    name: "Couples Massage",
    category: "Couples Suite",
    description:
      "Synchronized 60-minute relaxation therapy for two in our private Candlelit Sandalwood Suite.",
    durationMinutes: 90,
    price: 4999,
    currency: "INR",
    imageSrc: "/images/spa/service-couples.jpg",
  },
  {
    id: "fallback-scrub",
    name: "Body Scrub",
    category: "Body Ritual",
    description:
      "Mineral-rich Himalayan pink salt and rose petal polish followed by warm shea infusion.",
    durationMinutes: 45,
    price: 2100,
    currency: "INR",
    imageSrc: "/images/spa/service-scrub.jpg",
  },
  {
    id: "fallback-foot",
    name: "Foot Spa",
    category: "Reflexology",
    description:
      "Warm copper-basin floral soak with pressure-point reflexology to ground tired feet.",
    durationMinutes: 45,
    price: 1600,
    currency: "INR",
    imageSrc: "/images/spa/service-foot.jpg",
  },
  {
    id: "fallback-aroma",
    name: "Aromatherapy",
    category: "Holistic",
    description:
      "Custom-blended lavender, lemongrass, and sandalwood oils paired with slow restorative breathwork.",
    durationMinutes: 60,
    price: 2600,
    currency: "INR",
    imageSrc: "/images/spa/service-aroma.jpg",
  },
  {
    id: "fallback-package",
    name: "Wellness Packages",
    category: "Retreat",
    description:
      "Curated half-day sanctuary journeys combining massage, facial care, and herbal tea lounge.",
    durationMinutes: 105,
    price: 4200,
    currency: "INR",
    imageSrc: "/images/spa/service-package.jpg",
  },
];

export default function PublicSpaHomePage() {
  const [data, setData] = useState<PublicSpaResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [exploreItem, setExploreItem] = useState<PublicServiceDisplay | null>(
    null
  );
  const [bookingPreselectId, setBookingPreselectId] = useState<string>("");

  useEffect(() => {
    let active = true;
    fetch("/api/public/spa")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setData(d);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const spaName = data?.spa?.name || "Serenity Wellness & Ayurveda Spa";

  // Combine verified backend services & packages with curated visuals (minimum 8 cards on showcase)
  const displayRituals: PublicServiceDisplay[] = useMemo(() => {
    if (!data) return CURATED_FALLBACK_RITUALS;
    const liveServices: PublicServiceDisplay[] = data.services.map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category,
      description: s.description,
      durationMinutes: s.durationMinutes,
      price: s.price,
      currency: s.currency,
      imageSrc: IMAGE_FOR_RITUAL(s.name, s.category),
      isPackage: false,
    }));
    const livePackages: PublicServiceDisplay[] = data.packages.map((p) => ({
      id: p.id,
      name: p.name,
      category: "Wellness Package",
      description: p.description,
      durationMinutes: p.durationMinutes,
      price: p.price,
      currency: p.currency,
      imageSrc: IMAGE_FOR_RITUAL(p.name, "package"),
      isPackage: true,
    }));

    const combined = [...liveServices, ...livePackages];
    if (combined.length >= 8) return combined;

    // Append curated showcase treatments not yet named in DB for a complete 8-card gallery,
    // while keeping verified backend booking targets intact.
    const existingLower = new Set(combined.map((c) => c.name.toLowerCase()));
    const extras = CURATED_FALLBACK_RITUALS.filter(
      (f) => !existingLower.has(f.name.toLowerCase())
    ).map((f) => ({
      ...f,
      id: liveServices[0]?.id || f.id,
    }));
    return [...combined, ...extras].slice(0, 8);
  }, [data]);

  const bookableList = useMemo(() => {
    if (!data) return [];
    return [
      ...data.services.map((s) => ({
        ...s,
        imageSrc: IMAGE_FOR_RITUAL(s.name, s.category),
        isPackage: false,
      })),
      ...data.packages.map((p) => ({
        ...p,
        category: "Wellness Package",
        imageSrc: IMAGE_FOR_RITUAL(p.name, "package"),
        isPackage: true,
      })),
    ];
  }, [data]);

  function handleBookFromCard(svc: PublicServiceDisplay) {
    const matchedLive =
      bookableList.find((b) => b.id === svc.id) || bookableList[0];
    if (matchedLive) {
      setBookingPreselectId(matchedLive.id);
    }
    const el = document.getElementById("book");
    el?.scrollIntoView({ behavior: "smooth" });
  }

  return (
    <div className="min-h-screen bg-[#F5F1E8] text-[#173D32]">
      <Header spaName={spaName} />

      <main>
        <Hero spaName={spaName} />

        {/* 2. SERVICE EXPLORATION */}
        <section id="services" className="py-20 sm:py-24 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-14">
            <div className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.25em] text-[#78634D] mb-3">
              <LotusLogo className="w-5 h-5 text-[#B79B62]" />
              Signature Treatments
            </div>
            <h2 className="font-serif text-4xl sm:text-5xl font-semibold text-[#173D32]">
              Explore Our Wellness Rituals
            </h2>
            <p className="mt-3 text-sm sm:text-base text-[#78634D] leading-relaxed">
              Every therapy is tailored with pure botanical oils, unhurried
              hands, and verified transparent pricing.
            </p>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-96 rounded-3xl bg-[#E6D4B6]/40 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {displayRituals.map((svc, idx) => (
                <ServiceCard
                  key={`${svc.name}-${idx}`}
                  service={svc}
                  variant={
                    idx % 3 === 0
                      ? "arch"
                      : idx % 3 === 1
                        ? "oval"
                        : "circle"
                  }
                  onExplore={(item) => setExploreItem(item)}
                  onBook={handleBookFromCard}
                />
              ))}
            </div>
          )}
        </section>

        {/* Curved Transition & 3. ABOUT THE SPA */}
        <section
          id="about"
          className="relative bg-[#E6D4B6]/35 border-y border-[#E6D4B6] py-20 sm:py-24 px-4 sm:px-6 lg:px-8 overflow-hidden"
        >
          {/* Decorative botanical curve */}
          <svg
            className="pointer-events-none absolute -top-10 -right-10 w-64 h-64 text-[#B79B62]/20"
            viewBox="0 0 200 200"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M20 180C60 120 110 70 180 25M85 115C65 90 65 60 85 38C108 55 110 88 85 115ZM125 82C132 55 152 38 182 38C178 68 154 85 125 82Z"
              stroke="currentColor"
              strokeWidth="1.5"
            />
          </svg>

          <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            {/* Asymmetrical Spa Photo Collage */}
            <div className="lg:col-span-6 grid grid-cols-12 gap-4 items-center">
              <div className="col-span-7 overflow-hidden rounded-t-[160px] rounded-b-3xl shadow-xl border-4 border-[#F5F1E8] aspect-[3/4]">
                <SafeSpaImage
                  src="/images/spa/login-sanctuary.jpg"
                  alt="Sunlit wellness lounge at the spa"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="col-span-5 space-y-4">
                <div className="overflow-hidden rounded-full shadow-lg border-4 border-[#F5F1E8] aspect-square">
                  <SafeSpaImage
                    src="/images/spa/service-ayurveda.jpg"
                    alt="Ayurvedic warm herbal oil ritual"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="overflow-hidden rounded-3xl shadow-lg border-4 border-[#F5F1E8] aspect-[4/3]">
                  <SafeSpaImage
                    src="/images/spa/service-package.jpg"
                    alt="Herbal tea sanctuary lounge"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>

            {/* Editorial Philosophy & Facilities */}
            <div className="lg:col-span-6 space-y-6">
              <div className="text-xs uppercase tracking-[0.25em] text-[#78634D]">
                Our Sanctuary Philosophy
              </div>
              <h2 className="font-serif text-4xl sm:text-5xl font-semibold text-[#173D32] leading-tight">
                Rooted in Botanical Calm &amp; Authentic Ayurveda
              </h2>
              <p className="text-base text-[#78634D] leading-relaxed">
                At {spaName}, every guest begins with quiet herbal tea,
                unhurried consultation, and warm organic oils pressed to restore
                equilibrium. Our serene suites pair natural travertine and timber
                with holistic care.
              </p>

              {/* Facilities & Therapists */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="rounded-2xl bg-[#F5F1E8] border border-[#E6D4B6] p-4">
                  <div className="font-serif text-lg font-semibold text-[#173D32] mb-1">
                    Sanctuary Suites
                  </div>
                  <p className="text-xs text-[#78634D] leading-relaxed">
                    {data?.rooms?.length
                      ? data.rooms
                          .map((r) => `${r.name} (${r.roomType})`)
                          .join(" · ")
                      : "Private Massage Suites, Botanical Facial Studio & Couple Suite"}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F5F1E8] border border-[#E6D4B6] p-4">
                  <div className="font-serif text-lg font-semibold text-[#173D32] mb-1">
                    Master Therapists
                  </div>
                  <p className="text-xs text-[#78634D] leading-relaxed">
                    {data?.staff?.length
                      ? data.staff
                          .map((s) => `${s.name} — ${s.roleTitle}`)
                          .join(" · ")
                      : "Certified Ayurvedic & Holistic Massage Specialists"}
                  </p>
                </div>
              </div>

              <div className="pt-2">
                <a
                  href="#book"
                  className="inline-flex items-center gap-2 px-8 py-3.5 rounded-full bg-[#454D29] hover:bg-[#173D32] text-[#F5F1E8] text-xs font-semibold uppercase tracking-widest transition shadow-md"
                >
                  Book Appointment
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* PACKAGES & SEASONAL OFFERS */}
        <section
          id="packages"
          className="py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
            <div>
              <div className="text-xs uppercase tracking-[0.25em] text-[#78634D] mb-2">
                Curated Journeys
              </div>
              <h2 className="font-serif text-4xl font-semibold text-[#173D32]">
                Retreat Packages &amp; Active Offers
              </h2>
            </div>
            <p className="text-sm text-[#78634D] max-w-md">
              Multi-ritual wellness experiences designed for unhurried
              restoration and shared tranquility.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {(data?.packages || []).map((pkg) => (
              <div
                key={pkg.id}
                className="rounded-3xl bg-[#FAF7F1] border border-[#E6D4B6] p-6 flex flex-col justify-between shadow-xs"
              >
                <div>
                  <span className="text-[11px] uppercase tracking-widest text-[#B79B62] font-semibold">
                    {pkg.durationMinutes} Minutes
                  </span>
                  <h3 className="font-serif text-2xl font-semibold text-[#173D32] mt-1">
                    {pkg.name}
                  </h3>
                  <p className="text-sm text-[#78634D] mt-2 leading-relaxed">
                    {pkg.description}
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-[#E6D4B6]/70 flex items-center justify-between">
                  <span className="font-serif text-2xl font-semibold text-[#173D32]">
                    {pkg.currency} {pkg.price.toLocaleString()}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setBookingPreselectId(pkg.id);
                      document
                        .getElementById("book")
                        ?.scrollIntoView({ behavior: "smooth" });
                    }}
                    className="px-5 py-2 rounded-full bg-[#454D29] text-[#F5F1E8] text-xs font-semibold uppercase tracking-wider hover:bg-[#173D32]"
                  >
                    Reserve
                  </button>
                </div>
              </div>
            ))}

            {(data?.offers || []).map((offer) => (
              <div
                key={offer.id}
                className="rounded-3xl bg-[#173D32] text-[#F5F1E8] p-6 flex flex-col justify-between shadow-md"
              >
                <div>
                  <span className="inline-flex items-center gap-1 text-[11px] uppercase tracking-widest text-[#E6D4B6] font-semibold">
                    <Sparkles className="w-3.5 h-3.5 text-[#B79B62]" />
                    Seasonal Privilege
                  </span>
                  <h3 className="font-serif text-2xl font-semibold mt-2">
                    {offer.title}
                  </h3>
                  <p className="text-sm text-[#E6D4B6]/90 mt-2 leading-relaxed">
                    {offer.description}
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-[#F5F1E8]/15 flex items-center justify-between text-xs">
                  {offer.promoCode && (
                    <span className="px-3 py-1 rounded-full bg-[#B79B62]/25 border border-[#B79B62] font-mono text-[#E6D4B6]">
                      Code: {offer.promoCode}
                    </span>
                  )}
                  <span className="text-[#E6D4B6]/75">
                    Valid until {new Date(offer.validUntil).toLocaleDateString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* GALLERY */}
        <section
          id="gallery"
          className="py-16 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto"
        >
          <div className="text-center mb-10">
            <div className="text-xs uppercase tracking-[0.25em] text-[#78634D] mb-2">
              Visual Serenity
            </div>
            <h2 className="font-serif text-4xl font-semibold text-[#173D32]">
              Inside the Sanctuary
            </h2>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { src: "/images/spa/service-couples.jpg", label: "Couples Suite" },
              { src: "/images/spa/service-foot.jpg", label: "Copper Foot Soak" },
              { src: "/images/spa/service-scrub.jpg", label: "Himalayan Salt Scrub" },
              { src: "/images/spa/service-aroma.jpg", label: "Botanical Apothecary" },
            ].map((item) => (
              <div
                key={item.label}
                className="group relative overflow-hidden rounded-3xl aspect-[4/5] border border-[#E6D4B6]"
              >
                <SafeSpaImage
                  src={item.src}
                  alt={item.label}
                  className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                />
                <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-[#173D32]/80 to-transparent text-[#F5F1E8] text-sm font-serif">
                  {item.label}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 7. GUIDED BOOKING SECTION */}
        <section
          id="book"
          className="py-20 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto"
        >
          <div className="text-center mb-10">
            <div className="text-xs uppercase tracking-[0.25em] text-[#78634D] mb-2">
              Live Sanctuary Availability
            </div>
            <h2 className="font-serif text-4xl sm:text-5xl font-semibold text-[#173D32]">
              Reserve Your Appointment
            </h2>
            <p className="mt-2 text-sm text-[#78634D]">
              Check real-time therapist &amp; suite availability, or call our AI
              Receptionist in Hindi, English, or Hinglish.
            </p>
          </div>

          <BookingForm
            services={bookableList}
            preselectedServiceId={bookingPreselectId}
          />
        </section>
      </main>

      {/* CONTACT & FOOTER */}
      <footer
        id="contact"
        className="bg-[#173D32] text-[#F5F1E8] pt-16 pb-10 px-4 sm:px-6 lg:px-8"
      >
        <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-10 pb-12 border-b border-[#F5F1E8]/15">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-[#F5F1E8]/10 border border-[#B79B62] flex items-center justify-center text-[#E6D4B6]">
                <LotusLogo className="w-6 h-6" />
              </div>
              <span className="font-serif text-2xl font-semibold">
                {spaName}
              </span>
            </div>
            <p className="text-sm text-[#E6D4B6]/80 leading-relaxed">
              {data?.spa?.cancellationPolicy ||
                "Free cancellation or rescheduling up to 4 hours before your appointment."}
            </p>
          </div>

          <div className="space-y-2.5 text-sm text-[#E6D4B6]/90">
            <div className="font-serif text-xl text-[#F5F1E8] mb-2">
              Visit &amp; Concierge
            </div>
            <div className="flex items-start gap-2">
              <MapPin className="w-4 h-4 text-[#B79B62] shrink-0 mt-1" />
              <span>
                {data?.spa?.address ||
                  "42 Linking Road, Bandra West, Mumbai 400050"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Phone className="w-4 h-4 text-[#B79B62] shrink-0" />
              <span>{data?.spa?.phone || "+912240001122"} (AI Voice Receptionist)</span>
            </div>
            <div className="flex items-start gap-2">
              <Car className="w-4 h-4 text-[#B79B62] shrink-0 mt-1" />
              <span>
                {data?.spa?.parkingInfo ||
                  "Complimentary valet parking available at the main gate."}
              </span>
            </div>
          </div>

          <div className="space-y-3 text-sm text-[#E6D4B6]/90">
            <div className="font-serif text-xl text-[#F5F1E8] mb-2">
              Hours &amp; Management
            </div>
            <div className="flex items-start gap-2">
              <Clock className="w-4 h-4 text-[#B79B62] shrink-0 mt-1" />
              <span>Mon–Thu 9 AM–9 PM · Fri–Sat till 10 PM · Sun 10 AM–9 PM</span>
            </div>
            <div className="pt-2 flex flex-wrap gap-3">
              <Link
                href="/login"
                className="px-5 py-2 rounded-full bg-[#E6D4B6] text-[#173D32] text-xs font-semibold uppercase tracking-wider hover:bg-[#F5F1E8]"
              >
                Owner &amp; Staff Login
              </Link>
              <Link
                href="/dashboard/browser-demo"
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full border border-[#B79B62] text-[#E6D4B6] text-xs font-semibold uppercase tracking-wider hover:bg-[#F5F1E8]/10"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                Voice AI Demo
              </Link>
            </div>
          </div>
        </div>
        <div className="max-w-7xl mx-auto pt-6 text-xs text-[#E6D4B6]/60 flex flex-col sm:flex-row justify-between gap-2">
          <span>© {new Date().getFullYear()} {spaName}.</span>
          <span>Payments accepted: {(data?.spa?.paymentMethods || ["UPI", "Cash", "Cards"]).join(" · ")}</span>
        </div>
      </footer>

      {/* Explore Service Detail Modal */}
      {exploreItem && (
        <div
          className="fixed inset-0 z-50 bg-[#173D32]/65 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#F5F1E8] rounded-3xl max-w-lg w-full overflow-hidden border border-[#E6D4B6] shadow-2xl">
            <div className="relative h-56">
              <SafeSpaImage
                src={exploreItem.imageSrc}
                alt={exploreItem.name}
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                onClick={() => setExploreItem(null)}
                className="absolute top-3 right-3 w-9 h-9 rounded-full bg-[#F5F1E8]/90 text-[#173D32] flex items-center justify-center"
                aria-label="Close service details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="text-xs uppercase tracking-widest text-[#B79B62] font-semibold">
                {exploreItem.category} · {exploreItem.durationMinutes} min
              </div>
              <h3 className="font-serif text-3xl font-semibold text-[#173D32]">
                {exploreItem.name}
              </h3>
              <p className="text-sm text-[#78634D] leading-relaxed">
                {exploreItem.description}
              </p>
              <div className="flex items-center justify-between pt-3 border-t border-[#E6D4B6]">
                <span className="font-serif text-2xl font-semibold text-[#173D32]">
                  {exploreItem.currency} {exploreItem.price.toLocaleString()}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const item = exploreItem;
                    setExploreItem(null);
                    handleBookFromCard(item);
                  }}
                  className="px-6 py-2.5 rounded-full bg-[#454D29] hover:bg-[#173D32] text-[#F5F1E8] text-xs font-semibold uppercase tracking-wider"
                >
                  Book This Ritual
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
