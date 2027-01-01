"use client";

import React, { useEffect, useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";

interface KnowledgeDoc {
  id: string;
  title: string;
  sourceType: string;
  status: string;
  extractedJson: {
    services?: Array<{ name: string; price: number; durationMinutes: number }>;
    faqs?: Array<{ question: string; answer: string }>;
    facts?: string[];
  } | null;
  createdAt: string;
}

interface FaqItem {
  id: string;
  question: string;
  answer: string;
  category: string;
  status: string;
}

export default function KnowledgePage() {
  const [documents, setDocuments] = useState<KnowledgeDoc[]>([]);
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [docTitle, setDocTitle] = useState("");
  const [docText, setDocText] = useState("");
  const [sourceType, setSourceType] = useState<"TEXT" | "CSV">("TEXT");
  const [file, setFile] = useState<File | null>(null);
  const [faqForm, setFaqForm] = useState({
    question: "",
    answer: "",
    category: "General",
  });
  const [statusMsg, setStatusMsg] = useState("");

  async function load() {
    const res = await fetch("/api/knowledge");
    if (res.ok) {
      const data = await res.json();
      setDocuments(data.documents || []);
      setFaqs(data.faqs || []);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleImport(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg("");
    let res: Response;
    if (file) {
      const fd = new FormData();
      fd.append("file", file);
      if (docTitle) fd.append("title", docTitle);
      res = await fetch("/api/knowledge/import", { method: "POST", body: fd });
    } else {
      res = await fetch("/api/knowledge/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: docTitle || "Spa Document",
          sourceType,
          content: docText,
        }),
      });
    }
    if (res.ok) {
      setStatusMsg(
        "Extracted draft saved below. Review extracted items before publishing."
      );
      setDocTitle("");
      setDocText("");
      setFile(null);
      load();
    } else {
      const d = await res.json();
      setStatusMsg(d.error || "Import failed");
    }
  }

  async function handlePublish(doc: KnowledgeDoc) {
    const res = await fetch("/api/knowledge/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ documentId: doc.id }),
    });
    if (res.ok) {
      const d = await res.json();
      setStatusMsg(
        `Published ${d.servicesPublished} services and ${d.faqsPublished} FAQs for live calls.`
      );
      load();
    }
  }

  async function handleAddFaq(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/knowledge/faqs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...faqForm, publish: true }),
    });
    if (res.ok) {
      setFaqForm({ question: "", answer: "", category: "General" });
      load();
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#173D32]">
          Business Knowledge Base
        </h1>
        <p className="text-sm text-[#78634D]">
          Import CSV service lists, TXT, or PDF files, review extracted facts, and publish verified data to the AI receptionist.
        </p>
      </div>

      {statusMsg && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-2 text-sm text-emerald-800">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={handleImport}
          className="bg-white rounded-xl border border-stone-200 p-5 space-y-3"
        >
          <h2 className="font-semibold text-stone-900">
            Import CSV / Text / PDF Document
          </h2>
          <input
            placeholder="Document Title (e.g. Summer Price Menu)"
            value={docTitle}
            onChange={(e) => setDocTitle(e.target.value)}
            className="w-full px-3 py-1.5 border border-stone-300 rounded-lg text-sm"
          />
          <div className="flex items-center gap-3">
            <select
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value as "TEXT" | "CSV")}
              className="px-3 py-1.5 border border-stone-300 rounded-lg text-sm bg-white"
            >
              <option value="TEXT">Plain Text / Q&A</option>
              <option value="CSV">CSV Service / FAQ List</option>
            </select>
            <input
              type="file"
              accept=".csv,.txt,.pdf"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="text-xs text-stone-600"
            />
          </div>
          {!file && (
            <textarea
              rows={5}
              placeholder={
                sourceType === "CSV"
                  ? "name,category,duration,price,description\nAroma Massage,Massage,60,2400,Relaxing essential oil therapy"
                  : "Q: Do you offer couple massages?\nA: Yes, our Sandalwood Couple Suite hosts 2 guests."
              }
              value={docText}
              onChange={(e) => setDocText(e.target.value)}
              className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
            />
          )}
          <button
            type="submit"
            className="px-4 py-2 bg-emerald-700 text-white rounded-lg text-sm font-medium"
          >
            Extract & Save Draft
          </button>
        </form>

        <form
          onSubmit={handleAddFaq}
          className="bg-white rounded-xl border border-stone-200 p-5 space-y-3"
        >
          <h2 className="font-semibold text-stone-900">Add Approved FAQ</h2>
          <input
            required
            placeholder="Question (e.g. Do you accept UPI?)"
            value={faqForm.question}
            onChange={(e) =>
              setFaqForm({ ...faqForm, question: e.target.value })
            }
            className="w-full px-3 py-1.5 border border-stone-300 rounded-lg text-sm"
          />
          <textarea
            required
            rows={3}
            placeholder="Verified answer..."
            value={faqForm.answer}
            onChange={(e) => setFaqForm({ ...faqForm, answer: e.target.value })}
            className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
          />
          <input
            placeholder="Category"
            value={faqForm.category}
            onChange={(e) =>
              setFaqForm({ ...faqForm, category: e.target.value })
            }
            className="w-full px-3 py-1.5 border border-stone-300 rounded-lg text-sm"
          />
          <button
            type="submit"
            className="px-4 py-2 bg-emerald-700 text-white rounded-lg text-sm font-medium"
          >
            Publish FAQ
          </button>
        </form>
      </div>

      {/* Extracted documents review queue */}
      <div className="bg-white rounded-xl border border-stone-200 p-5 space-y-4">
        <h2 className="font-semibold text-stone-900">
          Imported Documents (Review Before Publishing)
        </h2>
        {documents.length === 0 ? (
          <p className="text-sm text-stone-500">No documents imported yet.</p>
        ) : (
          documents.map((doc) => (
            <div
              key={doc.id}
              className="p-4 rounded-lg border border-stone-200 space-y-2"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-sm text-stone-900">
                    {doc.title}
                  </span>
                  <StatusBadge status={doc.sourceType} />
                  <StatusBadge status={doc.status} />
                </div>
                {doc.status !== "PUBLISHED" && (
                  <button
                    onClick={() => handlePublish(doc)}
                    className="px-3 py-1 bg-emerald-700 text-white rounded-lg text-xs font-medium"
                  >
                    Approve & Publish
                  </button>
                )}
              </div>
              {doc.extractedJson && (
                <div className="text-xs text-stone-600 bg-stone-50 p-3 rounded border border-stone-100 space-y-1">
                  <div>
                    Extracted Services: {doc.extractedJson.services?.length || 0} ·
                    FAQs: {doc.extractedJson.faqs?.length || 0} · Facts:{" "}
                    {doc.extractedJson.facts?.length || 0}
                  </div>
                  {doc.extractedJson.services?.map((s, idx) => (
                    <div key={idx}>
                      • Service: {s.name} ({s.durationMinutes} min, {s.price})
                    </div>
                  ))}
                  {doc.extractedJson.faqs?.map((f, idx) => (
                    <div key={idx}>
                      • Q: {f.question} → A: {f.answer}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Published FAQs */}
      <div className="bg-white rounded-xl border border-stone-200 p-5 space-y-3">
        <h2 className="font-semibold text-stone-900">Published FAQs</h2>
        <div className="divide-y divide-stone-100">
          {faqs.map((faq) => (
            <div key={faq.id} className="py-3 text-sm">
              <div className="flex items-center gap-2 font-medium text-stone-900">
                <span>{faq.question}</span>
                <StatusBadge status={faq.status} />
              </div>
              <p className="text-xs text-stone-600 mt-1">{faq.answer}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
