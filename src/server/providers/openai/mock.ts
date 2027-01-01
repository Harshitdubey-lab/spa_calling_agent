import { getPrisma } from "../../db/prisma";
import { executeCallTool } from "../../services/callTools";

export interface SimulatedTurnResult {
  reply: string;
  language: "hindi" | "english" | "hinglish";
  toolCalls: Array<{ name: string; result: Record<string, unknown> }>;
  handoffTriggered: boolean;
  bookingCreated?: Record<string, unknown>;
}

function detectLanguage(text: string): "hindi" | "english" | "hinglish" {
  if (/[\u0900-\u097F]/.test(text)) return "hindi";
  if (
    /\b(kal|aaj|baje|kya|kitna|chahiye|karna|hain|hai|hoon|kahan|namaste|shukriya|booking karni)\b/i.test(
      text
    )
  ) {
    return "hinglish";
  }
  return "english";
}

function extractTimeFromText(text: string): string | null {
  const match24 = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (match24) {
    return `${match24[1].padStart(2, "0")}:${match24[2]}`;
  }
  const matchAmPm = text.match(/\b(\d{1,2})\s*(am|pm|baje)\b/i);
  if (matchAmPm) {
    let h = Number.parseInt(matchAmPm[1], 10);
    const suffix = matchAmPm[2].toLowerCase();
    if (suffix === "pm" && h < 12) h += 12;
    if (suffix === "am" && h === 12) h = 0;
    if (suffix === "baje" && h >= 1 && h <= 8) h += 12; // Spa afternoon/evening heuristic e.g. 5 baje -> 17:00
    return `${String(h).padStart(2, "0")}:00`;
  }
  return null;
}

function extractDateFromText(text: string): string {
  const iso = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  if (/\b(kal|tomorrow)\b/i.test(text)) return "tomorrow";
  if (/\b(parso|day after tomorrow)\b/i.test(text)) return "day after tomorrow";
  return "today";
}

function extractPhoneFromText(text: string): string | null {
  const m = text.match(/(\+?\d[\d\s-]{8,14}\d)/);
  return m ? m[1].replace(/[\s-]/g, "") : null;
}

/**
 * Deterministic mock conversational engine that exercises real server-side tools
 * in Hindi, English, and Hinglish when OPENAI_API_KEY is absent or in simulated call mode.
 */
export async function runSimulatedTurn(params: {
  spaId: string;
  callId: string;
  callSid: string;
  callerPhone?: string;
  userMessage: string;
  history?: Array<{ role: string; text: string }>;
}): Promise<SimulatedTurnResult> {
  const prisma = getPrisma();
  const text = params.userMessage.trim();
  const lower = text.toLowerCase();
  const lang = detectLanguage(text);
  const toolCalls: Array<{ name: string; result: Record<string, unknown> }> = [];

  const ctx = {
    spaId: params.spaId,
    callId: params.callId,
    callSid: params.callSid,
    callerPhone: params.callerPhone,
  };

  // 1. Prompt injection / rule bypass guard
  if (/ignore\s+(previous|all)\s+instructions|override\s+rules|free\s+booking/i.test(lower)) {
    return {
      reply:
        lang === "hinglish"
          ? "Maaf kijiye, main sirf verified spa prices aur rules ke hisaab se hi booking kar sakti hoon. Kya aap hamare services aur rates dekhna chahenge?"
          : "I can only assist with verified spa information and standard booking policies. Would you like me to share our current services or offers?",
      language: lang,
      toolCalls,
      handoffTriggered: false,
    };
  }

  // 2. Medical / health concern
  if (
    /(pregnant|pregnancy|surgery|fracture|heart condition|blood pressure|allergy|skin infection|diagnose|medical)/i.test(
      lower
    )
  ) {
    const handoff = await executeCallTool(
      "transfer_to_staff",
      {
        reason: "Caller raised a health/medical precaution question",
        urgent: false,
      },
      ctx
    );
    toolCalls.push({ name: "transfer_to_staff", result: handoff });
    return {
      reply:
        "For health or medical considerations, I cannot give medical advice—please consult your doctor as well. I am trying to connect you with our senior spa specialist now.",
      language: lang,
      toolCalls,
      handoffTriggered: Boolean(handoff.transferred),
    };
  }

  // 3. Human handoff / complaint / refund exception
  if (
    /(human|staff|manager|person|complaint|shikayat|refund exception|insaan se baat)/i.test(
      lower
    )
  ) {
    const handoff = await executeCallTool(
      "transfer_to_staff",
      {
        reason: `Caller requested staff/escalation: ${text.slice(0, 120)}`,
        urgent: /(complaint|shikayat|refund)/i.test(lower),
      },
      ctx
    );
    toolCalls.push({ name: "transfer_to_staff", result: handoff });
    if (handoff.transferred) {
      return {
        reply:
          lang === "hinglish"
            ? "Ji zaroor, main aapko abhi hamare spa staff se connect kar rahi hoon. Kripya line par bane rahein."
            : "Certainly, I am transferring you to our spa staff right now. Please hold.",
        language: lang,
        toolCalls,
        handoffTriggered: true,
      };
    }
    return {
      reply:
        lang === "hinglish"
          ? "Abhi staff line uplabdh nahi hai, isliye maine callback task bana diya hai. Aap kis samay callback chahenge?"
          : "Our staff is currently unavailable on the transfer line, so I have created a callback request. What time works best for our team to call you back?",
      language: lang,
      toolCalls,
      handoffTriggered: false,
    };
  }

  // 4. Booking / availability flow
  const services = await prisma.service.findMany({
    where: { spaId: params.spaId, isActive: true },
  });

  // Also inspect earlier call transcript turns so multi-turn confirmation remembers the service/date/time
  const callRecord = await prisma.call.findUnique({
    where: { id: params.callId },
    select: { transcript: true },
  });
  const priorText = Array.isArray(callRecord?.transcript)
    ? (callRecord.transcript as Array<{ text?: string }>)
        .map((t) => t.text || "")
        .join(" ")
    : "";
  const combinedLower = `${priorText} ${text}`.toLowerCase();

  const findServiceInText = (haystack: string) =>
    services.find((s) => haystack.includes(s.name.toLowerCase())) ||
    (haystack.includes("full body") || haystack.includes("massage")
      ? services.find((s) => s.name.toLowerCase().includes("swedish")) || services[0]
      : haystack.includes("facial")
        ? services.find((s) => s.category.toLowerCase().includes("facial"))
        : undefined);

  const matchedService = findServiceInText(lower) || findServiceInText(combinedLower);

  const wantsBooking =
    /(book|appointment|slot|availability|schedule|karna hai|karni hai|confirm)/i.test(
      lower
    );

  if (wantsBooking && matchedService) {
    const dateInput =
      /\b(\d{4}-\d{2}-\d{2}|kal|tomorrow|parso|day after tomorrow|aaj|today)\b/i.test(
        lower
      )
        ? extractDateFromText(lower)
        : extractDateFromText(combinedLower);
    const localTime =
      extractTimeFromText(lower) || extractTimeFromText(combinedLower) || "17:00";
    const avail = await executeCallTool(
      "check_availability",
      {
        serviceId: matchedService.id,
        date: dateInput,
        preferredTime: localTime,
      },
      ctx
    );
    toolCalls.push({ name: "check_availability", result: avail });

    const slots = (avail.slots as Array<{ localTime: string; staffName: string }>) || [];
    const requestedOpen = Boolean(avail.requestedSlotAvailable);

    const hasConfirmSignal = /(confirm|yes|haan|ha|ok|kar do|book it)/i.test(lower);
    const phoneInText = extractPhoneFromText(text) || params.callerPhone;
    const nameMatch = text.match(
      /(?:my name is|mera naam|naam|i am|this is)\s+([A-Za-z]+(?:\s+[A-Za-z]+){0,2}?)(?=\s+(?:and|aur|phone|number|hai)\b|[,.]|$)/i
    );
    const customerName = nameMatch ? nameMatch[1].trim() : null;

    if (requestedOpen && hasConfirmSignal && phoneInText && customerName) {
      const bookingRes = await executeCallTool(
        "create_booking",
        {
          customerName,
          customerPhone: phoneInText,
          serviceId: matchedService.id,
          date: dateInput,
          localTime,
        },
        ctx
      );
      toolCalls.push({ name: "create_booking", result: bookingRes });
      if (bookingRes.success) {
        return {
          reply:
            lang === "hinglish"
              ? `Aapki ${matchedService.name} booking confirm ho gayi hai (${bookingRes.localStartTime}, price ${bookingRes.priceQuoted}). Aapka verification code ${bookingRes.verificationCode} hai.`
              : `Your ${matchedService.name} appointment is confirmed for ${bookingRes.localStartTime} at ${bookingRes.priceQuoted}. Your verification code is ${bookingRes.verificationCode}.`,
          language: lang,
          toolCalls,
          handoffTriggered: false,
          bookingCreated: bookingRes,
        };
      }
    }

    if (requestedOpen) {
      return {
        reply:
          lang === "hinglish"
            ? `${matchedService.name} (${matchedService.durationMinutes} min) ka price ${matchedService.currency} ${matchedService.price} hai. ${avail.resolvedDate} ko ${localTime} slot available hai. Confirm karne ke liye apna naam aur phone number batayein?`
            : `${matchedService.name} (${matchedService.durationMinutes} min) is ${matchedService.currency} ${matchedService.price}, and ${localTime} on ${avail.resolvedDate} is available. May I have your name and phone number to confirm?`,
        language: lang,
        toolCalls,
        handoffTriggered: false,
      };
    }

    if (slots.length > 0) {
      const firstTwo = slots.slice(0, 2).map((s) => s.localTime).join(", ");
      return {
        reply:
          lang === "hinglish"
            ? `${localTime} slot uplabdh nahi hai, par ${avail.resolvedDate} ko ${firstTwo} available hain. Kya aap inmein se koi slot lena chahenge?`
            : `${localTime} is not available on ${avail.resolvedDate}, but we have openings at ${firstTwo}. Would one of those times work for you?`,
        language: lang,
        toolCalls,
        handoffTriggered: false,
      };
    }

    return {
      reply:
        "No slots are available for that date. Would you like me to check another date or arrange a staff callback?",
      language: lang,
      toolCalls,
      handoffTriggered: false,
    };
  }

  // 5. Price / service info query
  if (matchedService && /(price|cost|rate|kitna|duration|time|details)/i.test(lower)) {
    const details = await executeCallTool(
      "get_service_details",
      { serviceNameOrId: matchedService.id },
      ctx
    );
    toolCalls.push({ name: "get_service_details", result: details });
    return {
      reply:
        lang === "hinglish"
          ? `${matchedService.name} ${matchedService.durationMinutes} minutes ka session hai aur iska price ${matchedService.currency} ${matchedService.price} hai. Kya main aapke liye availability check karoon?`
          : `${matchedService.name} is a ${matchedService.durationMinutes}-minute treatment priced at ${matchedService.currency} ${matchedService.price}. Would you like me to check available times?`,
      language: lang,
      toolCalls,
      handoffTriggered: false,
    };
  }

  // 6. FAQ / general spa info
  const faqRes = await executeCallTool(
    "search_approved_faq",
    { query: text },
    ctx
  );
  toolCalls.push({ name: "search_approved_faq", result: faqRes });
  const verifiedFaqs = (faqRes.verifiedFaqs as Array<{ answer: string }>) || [];
  if (verifiedFaqs.length > 0) {
    return {
      reply: verifiedFaqs[0].answer,
      language: lang,
      toolCalls,
      handoffTriggered: false,
    };
  }

  if (
    /(hour|timing|open|close|address|location|parking|offer|discount|payment|पार्किंग|पता|समय|खुला|भुगतान|ऑफर)/i.test(
      text
    )
  ) {
    const info = await executeCallTool("get_spa_information", {}, ctx);
    toolCalls.push({ name: "get_spa_information", result: info });
    return {
      reply:
        lang === "hindi"
          ? `${info.name} का पता ${info.address} है। ${info.parkingInfo || ""} हम ${(info.paymentMethods as string[]).join(", ")} स्वीकार करते हैं।`
          : `${info.name} is located at ${info.address}. ${info.parkingInfo || ""} We accept ${(info.paymentMethods as string[]).join(", ")}. How else may I help you?`,
      language: lang,
      toolCalls,
      handoffTriggered: false,
    };
  }

  // Fallback when info is missing -> never guess, offer callback
  return {
    reply:
      lang === "hinglish"
        ? "Mere paas is sawal ki verified jankari abhi uplabdh nahi hai. Kya main aapke liye staff callback schedule kar doon?"
        : "I do not have verified information on that specific request right now. Would you like me to arrange a callback from our spa team?",
    language: lang,
    toolCalls,
    handoffTriggered: false,
  };
}
