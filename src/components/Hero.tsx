import React from "react";
import { SafeSpaImage } from "./SafeSpaImage";

export function Hero({
  spaName = "Serenity Wellness & Ayurveda Spa",
  heroImage = "/images/spa/hero-retreat.jpg",
}: {
  spaName?: string;
  heroImage?: string;
}) {
  return (
    <section
      id="home"
      className="relative min-h-[90vh] flex items-center justify-center overflow-hidden bg-[#173D32]"
    >
      {/* Full-width cinematic spa photography */}
      <SafeSpaImage
        src={heroImage}
        alt={`${spaName} tranquil sanctuary pool and wellness pavilion`}
        fallbackLabel={spaName}
        className="absolute inset-0 w-full h-full object-cover object-center scale-[1.02]"
      />

      {/* Warm atmospheric dark gradient overlay for crisp text readability */}
      <div
        className="absolute inset-0 bg-gradient-to-b from-[#173D32]/60 via-[#173D32]/40 to-[#173D32]/75"
        aria-hidden="true"
      />

      {/* Decorative floating botanical SVG line art */}
      <svg
        className="pointer-events-none absolute top-24 left-6 w-36 h-36 text-[#E6D4B6]/35 hidden md:block"
        viewBox="0 0 120 120"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M15 105C30 70 55 45 100 20M52 60C35 55 24 44 22 28C38 28 50 38 56 54M72 44C74 28 85 18 102 18C99 35 88 45 72 44Z"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>
      <svg
        className="pointer-events-none absolute bottom-28 right-8 w-44 h-44 text-[#E6D4B6]/30 hidden md:block"
        viewBox="0 0 140 140"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M125 120C95 95 75 65 55 20M86 80C106 78 120 66 124 48C106 46 92 58 86 80ZM68 54C50 52 38 40 36 22C54 24 66 36 68 54Z"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>

      {/* Hero Center Content */}
      <div className="relative z-10 max-w-4xl mx-auto px-6 pt-24 pb-28 text-center text-[#F5F1E8] animate-fade-in-up">
        <p className="text-xs sm:text-sm uppercase tracking-[0.28em] text-[#E6D4B6] mb-4">
          {spaName} · Luxury Holistic Sanctuary
        </p>
        <h1 className="font-serif text-4xl sm:text-6xl lg:text-7xl font-medium leading-[1.08] tracking-tight">
          Discover Your Wellness Retreat
        </h1>
        <p className="mt-5 text-base sm:text-xl text-[#F5F1E8]/90 max-w-2xl mx-auto font-light leading-relaxed">
          Experience personalized spa rituals for body and mind, guided by
          ancient Ayurvedic wisdom and calm botanical hospitality.
        </p>

        <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-4">
          <a
            href="#book"
            className="w-full sm:w-auto px-8 py-3.5 rounded-full bg-[#E6D4B6] hover:bg-[#F5F1E8] text-[#173D32] font-semibold text-sm tracking-wider uppercase transition-all shadow-lg"
          >
            Book Appointment
          </a>
          <a
            href="#services"
            className="w-full sm:w-auto px-8 py-3.5 rounded-full border border-[#E6D4B6]/80 hover:bg-[#F5F1E8]/15 text-[#F5F1E8] font-medium text-sm tracking-wider uppercase transition-all backdrop-blur-xs"
          >
            Explore Services
          </a>
        </div>
      </div>

      {/* Smooth curved bottom transition into Ivory #F5F1E8 */}
      <div className="absolute bottom-0 inset-x-0 overflow-hidden leading-none pointer-events-none">
        <svg
          viewBox="0 0 1440 90"
          preserveAspectRatio="none"
          className="w-full h-12 sm:h-20 text-[#F5F1E8]"
        >
          <path
            fill="currentColor"
            d="M0,48 C360,104 1080,-8 1440,56 L1440,90 L0,90 Z"
          />
        </svg>
      </div>
    </section>
  );
}
