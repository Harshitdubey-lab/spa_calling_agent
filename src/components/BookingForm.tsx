"use client";

import React, { useEffect, useState } from "react";
import { Calendar, CheckCircle2, Clock, Sparkles, User } from "lucide-react";
import type { PublicServiceDisplay } from "./ServiceCard";

interface SlotOption {
  startTimeIso: string;
  localTime: string;
  staffId: string;
  staffName: string;
  roomId: string;
  roomName: string;
}

interface BookingResult {
  id: string;
  status: string;
  verificationCode: string;
  serviceName: string;
  staffName: string;
  roomName: string;
  priceQuoted: number;
  currency: string;
  startTime: string;
}

export function BookingForm({
  services,
  preselectedServiceId,
  apiBase = "/api/public",
  onBooked,
}: {
  services: PublicServiceDisplay[];
  preselectedServiceId?: string;
  apiBase?: string;
  onBooked?: (booking: BookingResult) => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);
  const [selectedId, setSelectedId] = useState(
    preselectedServiceId || services[0]?.id || ""
  );
  const [date, setDate] = useState(
    new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<SlotOption | null>(null);
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState<BookingResult | null>(null);

  useEffect(() => {
    if (preselectedServiceId) {
      setSelectedId(preselectedServiceId);
      setStep(2);
      setConfirmed(null);
    }
  }, [preselectedServiceId]);

  useEffect(() => {
    if (!selectedId && services.length > 0) {
      setSelectedId(services[0].id);
    }
  }, [services, selectedId]);

  const selectedItem = services.find((s) => s.id === selectedId) || services[0];

  async function fetchSlots(targetDate: string, item?: PublicServiceDisplay) {
    if (!item) return;
    setLoadingSlots(true);
    setError("");
    setSelectedSlot(null);
    try {
      const paramKey = item.isPackage ? "packageId" : "serviceId";
      const res = await fetch(
        `${apiBase}/availability?date=${encodeURIComponent(targetDate)}&${paramKey}=${encodeURIComponent(item.id)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Unable to load available times.");
        setSlots([]);
      } else {
        setSlots(data.slots || []);
      }
    } catch {
      setError("Network error while checking live spa availability.");
      setSlots([]);
    } finally {
      setLoadingSlots(false);
    }
  }

  useEffect(() => {
    if (step === 3 && selectedItem) {
      fetchSlots(date, selectedItem);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, date, selectedId]);

  async function handleConfirmBooking() {
    if (!selectedItem || !selectedSlot) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`${apiBase}/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: guestName.trim(),
          customerPhone: guestPhone.trim(),
          customerEmail: guestEmail.trim() || undefined,
          ...(selectedItem.isPackage
            ? { packageId: selectedItem.id }
            : { serviceId: selectedItem.id }),
          date,
          localTime: selectedSlot.localTime,
          notes: notes.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(
          data.error || "Could not confirm booking. Please pick another slot."
        );
        setSubmitting(false);
        return;
      }
      setConfirmed(data.booking);
      setStep(6);
      onBooked?.(data.booking);
    } catch {
      setError("Network error while confirming reservation.");
    } finally {
      setSubmitting(false);
    }
  }

  const stepLabels = [
    "1. Treatment",
    "2. Date",
    "3. Time",
    "4. Guest",
    "5. Review",
    "6. Confirmed",
  ];

  return (
    <div className="bg-[#FAF7F1] rounded-3xl border border-[#E6D4B6] p-6 sm:p-8 shadow-lg">
      {/* Progress Pills */}
      <div className="flex flex-wrap gap-2 mb-6 pb-4 border-b border-[#E6D4B6]/70">
        {stepLabels.map((label, idx) => {
          const num = (idx + 1) as 1 | 2 | 3 | 4 | 5 | 6;
          const active = step === num;
          const done = step > num;
          return (
            <span
              key={label}
              className={`px-3 py-1 rounded-full text-xs font-medium transition ${
                active
                  ? "bg-[#454D29] text-[#F5F1E8]"
                  : done
                    ? "bg-[#E6D4B6] text-[#173D32]"
                    : "bg-[#F5F1E8] text-[#78634D] border border-[#E6D4B6]"
              }`}
            >
              {label}
            </span>
          );
        })}
      </div>

      {error && (
        <div className="mb-4 rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Step 1: Select Service */}
      {step === 1 && (
        <div className="space-y-4">
          <h3 className="font-serif text-2xl font-semibold text-[#173D32]">
            Select Your Wellness Ritual
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-80 overflow-y-auto pr-1">
            {services.map((svc) => (
              <button
                key={svc.id}
                type="button"
                onClick={() => {
                  setSelectedId(svc.id);
                  setStep(2);
                }}
                className={`text-left p-4 rounded-2xl border transition ${
                  selectedId === svc.id
                    ? "border-[#454D29] bg-[#E6D4B6]/40"
                    : "border-[#E6D4B6] bg-[#F5F1E8]/60 hover:bg-[#E6D4B6]/25"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-serif text-lg font-semibold text-[#173D32]">
                    {svc.name}
                  </span>
                  <span className="text-sm font-semibold text-[#454D29] whitespace-nowrap">
                    {svc.currency} {svc.price}
                  </span>
                </div>
                <p className="text-xs text-[#78634D] mt-1">
                  {svc.durationMinutes} min · {svc.category}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Step 2: Select Date */}
      {step === 2 && (
        <div className="space-y-5">
          <h3 className="font-serif text-2xl font-semibold text-[#173D32] flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[#B79B62]" />
            Choose Preferred Date
          </h3>
          <div>
            <label className="block text-xs uppercase tracking-wider text-[#78634D] mb-2">
              Appointment Date
            </label>
            <input
              type="date"
              value={date}
              min={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setDate(e.target.value)}
              className="w-full sm:w-72 px-4 py-3 rounded-2xl border border-[#B79B62]/60 bg-white text-[#173D32] text-sm focus:outline-none focus:ring-2 focus:ring-[#454D29]"
            />
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="px-5 py-2.5 rounded-full border border-[#78634D]/40 text-xs font-semibold uppercase tracking-wider text-[#78634D]"
            >
              Back
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="px-6 py-2.5 rounded-full bg-[#454D29] hover:bg-[#173D32] text-[#F5F1E8] text-xs font-semibold uppercase tracking-wider"
            >
              Check Live Slots
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Select Available Time */}
      {step === 3 && (
        <div className="space-y-5">
          <h3 className="font-serif text-2xl font-semibold text-[#173D32] flex items-center gap-2">
            <Clock className="w-5 h-5 text-[#B79B62]" />
            Available Times on {date}
          </h3>

          {loadingSlots ? (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="h-12 rounded-2xl bg-[#E6D4B6]/45 animate-pulse"
                />
              ))}
            </div>
          ) : slots.length === 0 ? (
            <div className="p-4 rounded-2xl bg-[#F5F1E8] border border-[#E6D4B6] text-sm text-[#78634D]">
              No openings remain on {date}. Please select another date.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 max-h-64 overflow-y-auto">
              {slots.map((slot) => (
                <button
                  key={`${slot.localTime}-${slot.staffId}`}
                  type="button"
                  onClick={() => {
                    setSelectedSlot(slot);
                    setStep(4);
                  }}
                  className={`p-3 rounded-2xl border text-left transition ${
                    selectedSlot?.localTime === slot.localTime
                      ? "bg-[#454D29] text-[#F5F1E8] border-[#454D29]"
                      : "bg-white hover:bg-[#E6D4B6]/30 border-[#E6D4B6] text-[#173D32]"
                  }`}
                >
                  <div className="font-semibold text-sm">{slot.localTime}</div>
                  <div className="text-[11px] opacity-75 truncate">
                    {slot.staffName}
                  </div>
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => setStep(2)}
            className="px-5 py-2.5 rounded-full border border-[#78634D]/40 text-xs font-semibold uppercase tracking-wider text-[#78634D]"
          >
            Change Date
          </button>
        </div>
      )}

      {/* Step 4: Guest Details */}
      {step === 4 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setStep(5);
          }}
          className="space-y-4"
        >
          <h3 className="font-serif text-2xl font-semibold text-[#173D32] flex items-center gap-2">
            <User className="w-5 h-5 text-[#B79B62]" />
            Guest Information
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs uppercase tracking-wider text-[#78634D] mb-1.5">
                Full Name *
              </label>
              <input
                required
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Aarav Sharma"
                className="w-full px-4 py-3 rounded-2xl border border-[#E6D4B6] bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs uppercase tracking-wider text-[#78634D] mb-1.5">
                Mobile Number *
              </label>
              <input
                required
                type="tel"
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                placeholder="+919820001122"
                className="w-full px-4 py-3 rounded-2xl border border-[#E6D4B6] bg-white text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs uppercase tracking-wider text-[#78634D] mb-1.5">
                Email (Optional)
              </label>
              <input
                type="email"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                placeholder="guest@example.com"
                className="w-full px-4 py-3 rounded-2xl border border-[#E6D4B6] bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs uppercase tracking-wider text-[#78634D] mb-1.5">
                Preferences / Notes
              </label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Mild pressure, herbal tea"
                className="w-full px-4 py-3 rounded-2xl border border-[#E6D4B6] bg-white text-sm"
              />
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="px-5 py-2.5 rounded-full border border-[#78634D]/40 text-xs font-semibold uppercase tracking-wider text-[#78634D]"
            >
              Back
            </button>
            <button
              type="submit"
              className="px-6 py-2.5 rounded-full bg-[#454D29] hover:bg-[#173D32] text-[#F5F1E8] text-xs font-semibold uppercase tracking-wider"
            >
              Review Reservation
            </button>
          </div>
        </form>
      )}

      {/* Step 5: Review & Confirm */}
      {step === 5 && selectedItem && selectedSlot && (
        <div className="space-y-5">
          <h3 className="font-serif text-2xl font-semibold text-[#173D32] flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#B79B62]" />
            Review Your Sanctuary Reservation
          </h3>
          <div className="rounded-2xl bg-[#F5F1E8] border border-[#E6D4B6] p-5 space-y-2 text-sm text-[#173D32]">
            <div className="flex justify-between">
              <span className="text-[#78634D]">Treatment</span>
              <span className="font-semibold">{selectedItem.name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#78634D]">Date &amp; Time</span>
              <span className="font-semibold">
                {date} at {selectedSlot.localTime}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#78634D]">Therapist &amp; Suite</span>
              <span className="font-semibold">
                {selectedSlot.staffName} · {selectedSlot.roomName}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#78634D]">Guest</span>
              <span className="font-semibold">
                {guestName} ({guestPhone})
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-[#E6D4B6] text-base font-semibold">
              <span>Total</span>
              <span>
                {selectedItem.currency} {selectedItem.price.toLocaleString()}
              </span>
            </div>
          </div>

          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setStep(4)}
              className="px-5 py-2.5 rounded-full border border-[#78634D]/40 text-xs font-semibold uppercase tracking-wider text-[#78634D]"
            >
              Edit Guest Details
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleConfirmBooking}
              className="px-7 py-3 rounded-full bg-[#454D29] hover:bg-[#173D32] disabled:opacity-60 text-[#F5F1E8] text-xs font-semibold uppercase tracking-wider"
            >
              {submitting ? "Confirming..." : "Confirm Appointment"}
            </button>
          </div>
        </div>
      )}

      {/* Step 6: Confirmed */}
      {step === 6 && confirmed && (
        <div className="text-center py-6 space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-[#E6D4B6]/60 text-[#173D32] flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8 text-[#454D29]" />
          </div>
          <h3 className="font-serif text-3xl font-semibold text-[#173D32]">
            Your Sanctuary Appointment is Confirmed
          </h3>
          <p className="text-sm text-[#78634D] max-w-md mx-auto">
            {confirmed.serviceName} with {confirmed.staffName} in{" "}
            {confirmed.roomName} on {date} at {selectedSlot?.localTime}.
          </p>
          <div className="inline-block px-5 py-2.5 rounded-2xl bg-[#F5F1E8] border border-[#B79B62] text-sm">
            Verification Code:{" "}
            <strong className="font-mono text-[#173D32]">
              {confirmed.verificationCode}
            </strong>
          </div>
          <div>
            <button
              type="button"
              onClick={() => {
                setConfirmed(null);
                setStep(1);
              }}
              className="mt-2 px-6 py-2.5 rounded-full border border-[#78634D]/40 text-xs font-semibold uppercase tracking-wider text-[#78634D] hover:text-[#173D32]"
            >
              Book Another Ritual
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
