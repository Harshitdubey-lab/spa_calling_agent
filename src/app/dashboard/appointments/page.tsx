"use client";

import React, { useEffect, useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";

interface BookingItem {
  id: string;
  startTime: string;
  endTime: string;
  status: string;
  priceQuoted: number;
  currency: string;
  verificationCode: string;
  calendarSyncStatus: string;
  customer: { name: string; phone: string };
  service: { id: string; name: string } | null;
  package: { id: string; name: string } | null;
  staff: { id: string; name: string };
  room: { id: string; name: string };
}

interface ServiceOpt {
  id: string;
  name: string;
  price: number;
  durationMinutes: number;
}

export default function AppointmentsPage() {
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [services, setServices] = useState<ServiceOpt[]>([]);
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({
    customerName: "",
    customerPhone: "",
    serviceId: "",
    date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    localTime: "16:00",
  });

  async function loadAll() {
    const [bRes, sRes] = await Promise.all([
      fetch("/api/bookings"),
      fetch("/api/services"),
    ]);
    if (bRes.ok) {
      const d = await bRes.json();
      setBookings(d.bookings || []);
    }
    if (sRes.ok) {
      const d = await sRes.json();
      const svcs = d.services || [];
      setServices(svcs);
      if (!form.serviceId && svcs.length > 0) {
        setForm((prev) => ({ ...prev, serviceId: svcs[0].id }));
      }
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    const res = await fetch("/api/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.error || "Failed to create booking");
      return;
    }
    setMessage("Booking confirmed and synced.");
    setForm((prev) => ({ ...prev, customerName: "", customerPhone: "" }));
    loadAll();
  }

  async function handleCancel(id: string) {
    await fetch(`/api/bookings/${id}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "Cancelled by staff in dashboard" }),
    });
    loadAll();
  }

  async function handleReschedule(id: string) {
    const newDate = prompt("Enter new date (YYYY-MM-DD):", form.date);
    const newTime = prompt("Enter new time (HH:mm 24h):", "17:00");
    if (!newDate || !newTime) return;
    const res = await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: newDate, localTime: newTime }),
    });
    const d = await res.json();
    if (!res.ok) {
      alert(d.error || "Reschedule failed");
    }
    loadAll();
  }

  // Group bookings by date for Calendar View
  const groupedByDate = bookings.reduce<Record<string, BookingItem[]>>(
    (acc, b) => {
      const day = new Date(b.startTime).toISOString().slice(0, 10);
      acc[day] = acc[day] || [];
      acc[day].push(b);
      return acc;
    },
    {}
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#173D32]">
            Sanctuary Appointments
          </h1>
          <p className="text-sm text-[#78634D]">
            Manage guest reservations, therapist &amp; suite allocation, and Google Calendar sync.
          </p>
        </div>
        <div className="inline-flex rounded-full border border-[#E6D4B6] bg-[#FAF7F1] p-1 text-xs font-semibold">
          <button
            onClick={() => setViewMode("list")}
            className={`px-4 py-1.5 rounded-full transition ${
              viewMode === "list"
                ? "bg-[#454D29] text-[#F5F1E8]"
                : "text-[#78634D]"
            }`}
          >
            List View
          </button>
          <button
            onClick={() => setViewMode("calendar")}
            className={`px-4 py-1.5 rounded-full transition ${
              viewMode === "calendar"
                ? "bg-[#454D29] text-[#F5F1E8]"
                : "text-[#78634D]"
            }`}
          >
            Calendar View
          </button>
        </div>
      </div>

      {/* Create booking form */}
      <form
        onSubmit={handleCreate}
        className="bg-[#FAF7F1] rounded-3xl border border-[#E6D4B6] p-5 grid grid-cols-1 md:grid-cols-6 gap-3 items-end"
      >
        <div>
          <label className="block text-xs font-medium text-stone-600 mb-1">
            Customer Name
          </label>
          <input
            required
            value={form.customerName}
            onChange={(e) =>
              setForm({ ...form, customerName: e.target.value })
            }
            className="w-full px-3 py-1.5 border border-stone-300 rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600 mb-1">
            Phone
          </label>
          <input
            required
            placeholder="+919820001111"
            value={form.customerPhone}
            onChange={(e) =>
              setForm({ ...form, customerPhone: e.target.value })
            }
            className="w-full px-3 py-1.5 border border-stone-300 rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600 mb-1">
            Service
          </label>
          <select
            value={form.serviceId}
            onChange={(e) => setForm({ ...form, serviceId: e.target.value })}
            className="w-full px-3 py-1.5 border border-stone-300 rounded-lg text-sm bg-white"
          >
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.durationMinutes}m · {s.price})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600 mb-1">
            Date
          </label>
          <input
            type="date"
            required
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
            className="w-full px-3 py-1.5 border border-stone-300 rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600 mb-1">
            Time (24h)
          </label>
          <input
            type="time"
            required
            value={form.localTime}
            onChange={(e) => setForm({ ...form, localTime: e.target.value })}
            className="w-full px-3 py-1.5 border border-stone-300 rounded-lg text-sm"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-sm font-medium"
        >
          New Booking
        </button>
        {message && (
          <div className="md:col-span-6 text-xs text-emerald-700 font-medium">
            {message}
          </div>
        )}
      </form>

      {viewMode === "list" ? (
        <div className="bg-white rounded-xl border border-stone-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-stone-50 border-b border-stone-200 text-xs text-stone-500 uppercase">
              <tr>
                <th className="px-4 py-3">Date & Time</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Treatment</th>
                <th className="px-4 py-3">Staff & Room</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Calendar</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {bookings.map((b) => (
                <tr key={b.id}>
                  <td className="px-4 py-3 text-xs">
                    {new Date(b.startTime).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-stone-900">
                      {b.customer.name}
                    </div>
                    <div className="text-xs text-stone-500">
                      {b.customer.phone} · Code: {b.verificationCode}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div>{b.service?.name || b.package?.name}</div>
                    <div className="text-xs text-stone-500">
                      {b.currency} {b.priceQuoted}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div>{b.staff.name}</div>
                    <div className="text-stone-500">{b.room.name}</div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={b.status} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={b.calendarSyncStatus} />
                  </td>
                  <td className="px-4 py-3 space-x-2">
                    {b.status !== "CANCELLED" && (
                      <>
                        <button
                          onClick={() => handleReschedule(b.id)}
                          className="text-xs text-emerald-700 hover:underline font-medium"
                        >
                          Reschedule
                        </button>
                        <button
                          onClick={() => handleCancel(b.id)}
                          className="text-xs text-red-600 hover:underline font-medium"
                        >
                          Cancel
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {Object.entries(groupedByDate).map(([date, dayItems]) => (
            <div
              key={date}
              className="bg-white rounded-xl border border-stone-200 p-4 space-y-3"
            >
              <div className="font-semibold text-sm text-stone-900 border-b border-stone-100 pb-2">
                {date}
              </div>
              {dayItems.map((b) => (
                <div
                  key={b.id}
                  className="p-3 rounded-lg bg-stone-50 border border-stone-200 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-emerald-900">
                      {new Date(b.startTime).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <StatusBadge status={b.status} />
                  </div>
                  <div className="font-medium text-stone-900">
                    {b.service?.name || b.package?.name}
                  </div>
                  <div className="text-stone-600">
                    {b.customer.name} · {b.staff.name} ({b.room.name})
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
