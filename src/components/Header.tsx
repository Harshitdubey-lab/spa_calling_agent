"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { LotusLogo } from "./LotusLogo";

const LEFT_LINKS = [
  { href: "#home", label: "Home" },
  { href: "#about", label: "About Us" },
  { href: "#services", label: "Services" },
  { href: "#packages", label: "Packages" },
];

const RIGHT_LINKS = [
  { href: "#gallery", label: "Gallery" },
  { href: "#contact", label: "Contact" },
];

export function Header({
  spaName = "Serenity Wellness & Ayurveda Spa",
}: {
  spaName?: string;
}) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`fixed top-0 inset-x-0 z-50 transition-all duration-300 ${
        scrolled
          ? "bg-[#F5F1E8]/95 backdrop-blur-md border-b border-[#E6D4B6] text-[#173D32] shadow-sm"
          : "bg-gradient-to-b from-[#173D32]/65 to-transparent text-[#F5F1E8]"
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between gap-4">
        {/* Desktop Left Navigation */}
        <nav
          aria-label="Primary Left"
          className="hidden lg:flex items-center gap-7 text-sm tracking-wide font-medium"
        >
          {LEFT_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="hover:text-[#B79B62] transition-colors"
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Centered Circular Spa Logo */}
        <a
          href="#home"
          className="flex items-center gap-3 group shrink-0"
          aria-label={spaName}
        >
          <span
            className={`w-12 h-12 rounded-full flex items-center justify-center border transition-colors ${
              scrolled
                ? "bg-[#173D32] text-[#F5F1E8] border-[#B79B62]"
                : "bg-[#F5F1E8]/15 backdrop-blur-md text-[#F5F1E8] border-[#E6D4B6]/70"
            }`}
          >
            <LotusLogo className="w-7 h-7" />
          </span>
          <span className="font-serif text-lg sm:text-xl font-semibold tracking-wide max-w-[200px] sm:max-w-none truncate">
            {spaName}
          </span>
        </a>

        {/* Desktop Right Navigation */}
        <nav
          aria-label="Primary Right"
          className="hidden lg:flex items-center gap-6 text-sm tracking-wide font-medium"
        >
          {RIGHT_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="hover:text-[#B79B62] transition-colors"
            >
              {link.label}
            </a>
          ))}
          <a
            href="#book"
            className={`px-5 py-2.5 rounded-full text-xs uppercase tracking-widest font-semibold transition-all ${
              scrolled
                ? "bg-[#454D29] text-[#F5F1E8] hover:bg-[#173D32]"
                : "bg-[#E6D4B6] text-[#173D32] hover:bg-[#F5F1E8]"
            }`}
          >
            Book Appointment
          </a>
          <Link
            href="/login"
            className="text-xs uppercase tracking-wider opacity-85 hover:opacity-100 underline underline-offset-4"
          >
            Staff Portal
          </Link>
        </nav>

        {/* Mobile Toggle */}
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          className="lg:hidden p-2 rounded-full border border-current/25"
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden bg-[#F5F1E8] text-[#173D32] border-b border-[#E6D4B6] px-6 py-5 space-y-3 shadow-lg">
          {[...LEFT_LINKS, ...RIGHT_LINKS].map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={() => setMobileOpen(false)}
              className="block py-2 text-base font-medium border-b border-[#E6D4B6]/50"
            >
              {link.label}
            </a>
          ))}
          <div className="pt-2 flex flex-col gap-2.5">
            <a
              href="#book"
              onClick={() => setMobileOpen(false)}
              className="w-full text-center py-3 rounded-full bg-[#454D29] text-[#F5F1E8] text-sm font-semibold tracking-wide"
            >
              Book Appointment
            </a>
            <Link
              href="/login"
              onClick={() => setMobileOpen(false)}
              className="w-full text-center py-2.5 rounded-full border border-[#78634D]/40 text-[#78634D] text-sm font-medium"
            >
              Owner &amp; Staff Sign In
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
