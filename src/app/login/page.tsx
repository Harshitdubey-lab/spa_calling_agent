import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { LoginCard } from "@/components/LoginCard";
import { SafeSpaImage } from "@/components/SafeSpaImage";

export default function LoginPage() {
  return (
    <div className="relative min-h-screen flex items-center justify-center p-4 sm:p-6 overflow-hidden bg-[#173D32]">
      {/* Full-screen sunlit luxury spa interior photography */}
      <SafeSpaImage
        src="/images/spa/login-sanctuary.jpg"
        alt="Warm sunlit luxury spa interior with botanical greenery"
        className="absolute inset-0 w-full h-full object-cover object-center"
      />

      {/* Soft warm beige & deep olive atmospheric tint */}
      <div
        className="absolute inset-0 bg-gradient-to-br from-[#454D29]/45 via-[#78634D]/25 to-[#173D32]/55"
        aria-hidden="true"
      />

      <Link
        href="/"
        className="absolute top-5 left-5 z-20 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#F5F1E8]/85 backdrop-blur-md border border-[#E6D4B6] text-xs font-semibold text-[#173D32] hover:bg-[#F5F1E8] transition"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to Sanctuary
      </Link>

      <div className="relative z-10 w-full flex justify-center">
        <LoginCard />
      </div>
    </div>
  );
}
