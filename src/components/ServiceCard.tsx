"use client";

import React from "react";
import { Clock, Sparkles } from "lucide-react";
import { SafeSpaImage } from "./SafeSpaImage";

export interface PublicServiceDisplay {
  id: string;
  name: string;
  category: string;
  description: string;
  durationMinutes: number;
  price: number;
  currency: string;
  imageSrc: string;
  isPackage?: boolean;
}

export function ServiceCard({
  service,
  variant = "arch",
  onExplore,
  onBook,
}: {
  service: PublicServiceDisplay;
  variant?: "arch" | "oval" | "circle";
  onExplore: (svc: PublicServiceDisplay) => void;
  onBook: (svc: PublicServiceDisplay) => void;
}) {
  const imageShapeClass =
    variant === "circle"
      ? "rounded-full aspect-square max-w-[240px] mx-auto"
      : variant === "oval"
        ? "rounded-[48%] aspect-[4/4.5]"
        : "rounded-t-[140px] rounded-b-2xl aspect-[4/4.2]";

  return (
    <article className="group bg-[#FAF7F1] rounded-3xl border border-[#E6D4B6]/80 p-4 sm:p-5 shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col justify-between">
      <div>
        <div
          className={`overflow-hidden bg-[#E6D4B6]/40 relative ${imageShapeClass}`}
        >
          <SafeSpaImage
            src={service.imageSrc}
            alt={service.name}
            fallbackLabel={service.category}
            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
          />
          <span className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-[#F5F1E8]/90 backdrop-blur-xs text-[11px] uppercase tracking-widest font-medium text-[#454D29] border border-[#E6D4B6] whitespace-nowrap">
            {service.category}
          </span>
        </div>

        <div className="mt-5 text-center sm:text-left">
          <h3 className="font-serif text-2xl font-semibold text-[#173D32] leading-snug">
            {service.name}
          </h3>
          <p className="mt-2 text-sm text-[#78634D] leading-relaxed line-clamp-3">
            {service.description}
          </p>
        </div>
      </div>

      <div className="mt-5 pt-4 border-t border-[#E6D4B6]/60 space-y-4">
        <div className="flex items-center justify-between text-sm">
          <span className="inline-flex items-center gap-1.5 text-[#78634D]">
            <Clock className="w-4 h-4 text-[#B79B62]" />
            {service.durationMinutes} min
          </span>
          <span className="font-serif text-xl font-semibold text-[#173D32] inline-flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-[#B79B62]" />
            {service.currency} {service.price.toLocaleString()}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onExplore(service)}
            className="py-2.5 px-3 rounded-full border border-[#78634D]/40 text-[#78634D] hover:border-[#173D32] hover:text-[#173D32] text-xs font-semibold uppercase tracking-wider transition"
          >
            Explore
          </button>
          <button
            type="button"
            onClick={() => onBook(service)}
            className="py-2.5 px-3 rounded-full bg-[#454D29] hover:bg-[#173D32] text-[#F5F1E8] text-xs font-semibold uppercase tracking-wider transition"
          >
            Book Now
          </button>
        </div>
      </div>
    </article>
  );
}
