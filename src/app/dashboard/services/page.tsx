"use client";

import React, { useEffect, useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";

interface ServiceItem {
  id: string;
  name: string;
  category: string;
  description: string;
  durationMinutes: number;
  price: number;
  currency: string;
  isActive: boolean;
}

interface PackageItem {
  id: string;
  name: string;
  description: string;
  durationMinutes: number;
  price: number;
  currency: string;
}

interface OfferItem {
  id: string;
  title: string;
  description: string;
  promoCode: string | null;
  validFrom: string;
  validUntil: string;
  isActive: boolean;
}

export default function ServicesPage() {
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [offers, setOffers] = useState<OfferItem[]>([]);
  const [form, setForm] = useState({
    name: "",
    category: "Massage",
    description: "",
    durationMinutes: 60,
    price: 2500,
  });

  async function load() {
    const res = await fetch("/api/services");
    if (res.ok) {
      const data = await res.json();
      setServices(data.services || []);
      setPackages(data.packages || []);
      setOffers(data.offers || []);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function createService(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/services", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        durationMinutes: Number(form.durationMinutes),
        price: Number(form.price),
      }),
    });
    if (res.ok) {
      setForm({
        name: "",
        category: "Massage",
        description: "",
        durationMinutes: 60,
        price: 2500,
      });
      load();
    }
  }

  async function toggleActive(svc: ServiceItem) {
    await fetch(`/api/services/${svc.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !svc.isActive }),
    });
    load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#173D32]">
          Services, Packages &amp; Offers
        </h1>
        <p className="text-sm text-[#78634D]">
          Verified wellness catalog read live by both your public website and Gemini AI receptionist.
        </p>
      </div>

      <form
        onSubmit={createService}
        className="bg-[#FAF7F1] rounded-3xl border border-[#E6D4B6] p-5 grid grid-cols-1 md:grid-cols-6 gap-3 items-end"
      >
        <div className="md:col-span-2">
          <label className="block text-xs font-medium text-stone-600 mb-1">
            Service Name
          </label>
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="w-full px-3 py-1.5 border border-stone-300 rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600 mb-1">
            Category
          </label>
          <select
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
            className="w-full px-3 py-1.5 border border-stone-300 rounded-lg text-sm bg-white"
          >
            <option value="Massage">Massage</option>
            <option value="Facial">Facial</option>
            <option value="Body Treatment">Body Treatment</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600 mb-1">
            Duration (min)
          </label>
          <input
            type="number"
            required
            value={form.durationMinutes}
            onChange={(e) =>
              setForm({ ...form, durationMinutes: Number(e.target.value) })
            }
            className="w-full px-3 py-1.5 border border-stone-300 rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-600 mb-1">
            Price
          </label>
          <input
            type="number"
            required
            value={form.price}
            onChange={(e) =>
              setForm({ ...form, price: Number(e.target.value) })
            }
            className="w-full px-3 py-1.5 border border-stone-300 rounded-lg text-sm"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 bg-emerald-700 text-white rounded-lg text-sm font-medium"
        >
          Add Service
        </button>
        <div className="md:col-span-6">
          <input
            required
            placeholder="Service description"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className="w-full px-3 py-1.5 border border-stone-300 rounded-lg text-sm"
          />
        </div>
      </form>

      <div className="bg-white rounded-xl border border-stone-200 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-stone-50 border-b border-stone-200 text-xs text-stone-500 uppercase">
            <tr>
              <th className="px-4 py-3">Service</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Duration</th>
              <th className="px-4 py-3">Price</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {services.map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-3">
                  <div className="font-medium text-stone-900">{s.name}</div>
                  <div className="text-xs text-stone-500">{s.description}</div>
                </td>
                <td className="px-4 py-3 text-xs">{s.category}</td>
                <td className="px-4 py-3 text-xs">{s.durationMinutes} min</td>
                <td className="px-4 py-3 font-medium">
                  {s.currency} {s.price}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={s.isActive ? "PUBLISHED" : "CANCELLED"} />
                </td>
                <td className="px-4 py-3">
                  <button
                    onClick={() => toggleActive(s)}
                    className="text-xs text-emerald-700 hover:underline font-medium"
                  >
                    {s.isActive ? "Deactivate" : "Activate"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-white rounded-xl border border-stone-200 p-5 space-y-3">
          <h2 className="font-semibold text-stone-900">Spa Packages</h2>
          {packages.map((p) => (
            <div key={p.id} className="p-3 rounded-lg border border-stone-200 text-sm">
              <div className="flex justify-between font-medium">
                <span>{p.name}</span>
                <span>
                  {p.currency} {p.price}
                </span>
              </div>
              <p className="text-xs text-stone-500 mt-1">
                {p.durationMinutes} min · {p.description}
              </p>
            </div>
          ))}
        </div>

        <div className="bg-white rounded-xl border border-stone-200 p-5 space-y-3">
          <h2 className="font-semibold text-stone-900">Active Offers</h2>
          {offers.map((o) => (
            <div key={o.id} className="p-3 rounded-lg border border-stone-200 text-sm">
              <div className="flex justify-between font-medium">
                <span>{o.title}</span>
                {o.promoCode && <StatusBadge status={o.promoCode} />}
              </div>
              <p className="text-xs text-stone-500 mt-1">{o.description}</p>
              <p className="text-[11px] text-stone-400 mt-1">
                Valid until {new Date(o.validUntil).toLocaleDateString()}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
