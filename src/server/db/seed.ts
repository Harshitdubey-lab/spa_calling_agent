import bcrypt from "bcryptjs";
import {
  AdminRole,
  BookingStatus,
  CalendarSyncStatus,
  CallDirection,
  CallStatus,
  DeliveryStatus,
  HandoffStatus,
  IntegrationProvider,
  IntegrationStatus,
  NotificationChannel,
  PrismaClient,
  PublishStatus,
  TaskPriority,
  TaskStatus,
} from "@prisma/client";

export async function seedDatabase(prisma: PrismaClient) {
  const existingSpa = await prisma.spa.findUnique({
    where: { slug: "serenity-ayurveda-spa" },
  });

  if (existingSpa) {
    return existingSpa;
  }

  const spa = await prisma.spa.create({
    data: {
      name: "Serenity Wellness & Ayurveda Spa",
      slug: "serenity-ayurveda-spa",
      address: "42 Linking Road, Bandra West, Mumbai 400050",
      directions:
        "Located opposite Harmony Plaza, 200m from Bandra West Metro Gate 2.",
      parkingInfo: "Complimentary valet parking available at the main gate.",
      phone: "+912240001122",
      email: "care@serenityspa.example",
      ownerEmail: process.env.SPA_OWNER_EMAIL || "owner@serenityspa.example",
      timezone: "Asia/Kolkata",
      currency: "INR",
      workingHours: {
        mon: { open: "09:00", close: "21:00", closed: false },
        tue: { open: "09:00", close: "21:00", closed: false },
        wed: { open: "09:00", close: "21:00", closed: false },
        thu: { open: "09:00", close: "21:00", closed: false },
        fri: { open: "09:00", close: "21:30", closed: false },
        sat: { open: "09:00", close: "22:00", closed: false },
        sun: { open: "10:00", close: "21:00", closed: false },
      },
      bookingRules: {
        minAdvanceMinutes: 30,
        maxAdvanceDays: 60,
        bufferMinutes: 15,
        allowGroupBookings: true,
        maxGroupSize: 4,
      },
      cancellationPolicy:
        "Free cancellation or rescheduling up to 4 hours before the appointment. Cancellations within 4 hours may incur a 25% fee.",
      paymentMethods: ["UPI", "Cash", "Credit Card", "Debit Card", "Gift Voucher"],
      escalationPhone: process.env.STAFF_TRANSFER_NUMBER || "+919820001122",
      preferredGreeting:
        "Namaste! Welcome to Serenity Wellness & Ayurveda Spa. Main aapki AI receptionist hoon. Main services, prices aur appointment booking mein help kar sakti hoon. Aapko kis cheez mein help chahiye?",
      agentLanguage: "hinglish",
      agentLanguagesSupported: ["hindi", "english", "hinglish"],
      agentVoice: "coral",
      agentSpeakingStyle:
        "Warm, calm, polite, concise spa receptionist fluent in Hindi, English, and Hinglish.",
      rawAudioRecordingEnabled: false,
      dataRetentionDays: 90,
      outboundEnabled: false,
      outboundQuietHoursStart: "21:00",
      outboundQuietHoursEnd: "09:00",
    },
  });

  const ownerHash = await bcrypt.hash("OwnerPass123!", 10);
  const managerHash = await bcrypt.hash("ManagerPass123!", 10);

  const owner = await prisma.adminUser.create({
    data: {
      spaId: spa.id,
      email: "owner@serenityspa.example",
      passwordHash: ownerHash,
      name: "Ananya Sharma",
      role: AdminRole.OWNER,
    },
  });

  await prisma.adminUser.create({
    data: {
      spaId: spa.id,
      email: "manager@serenityspa.example",
      passwordHash: managerHash,
      name: "Rohan Mehta",
      role: AdminRole.MANAGER,
    },
  });

  const services = await Promise.all([
    prisma.service.create({
      data: {
        spaId: spa.id,
        name: "Swedish Full Body Massage",
        category: "Massage",
        description:
          "Gentle relaxing full-body massage using warm aromatherapy oils to ease muscle tension and stress.",
        durationMinutes: 60,
        price: 2200,
        currency: "INR",
      },
    }),
    prisma.service.create({
      data: {
        spaId: spa.id,
        name: "Deep Tissue Massage",
        category: "Massage",
        description:
          "Targeted slow-stroke therapy focusing on deep muscle knots, neck stiffness, and back pain relief.",
        durationMinutes: 60,
        price: 2800,
        currency: "INR",
      },
    }),
    prisma.service.create({
      data: {
        spaId: spa.id,
        name: "Ayurvedic Abhyanga Therapy",
        category: "Body Treatment",
        description:
          "Traditional warm herbal oil massage supporting circulation, lymphatic drainage, and deep relaxation.",
        durationMinutes: 75,
        price: 3200,
        currency: "INR",
      },
    }),
    prisma.service.create({
      data: {
        spaId: spa.id,
        name: "Hydra Glow Facial",
        category: "Facial",
        description:
          "Deep cleansing, gentle exfoliation, and botanical hydration mask for radiant skin.",
        durationMinutes: 45,
        price: 2500,
        currency: "INR",
      },
    }),
    prisma.service.create({
      data: {
        spaId: spa.id,
        name: "Himalayan Salt Body Scrub",
        category: "Body Treatment",
        description:
          "Exfoliating mineral salt polish followed by moisturizing shea butter wrap.",
        durationMinutes: 45,
        price: 2100,
        currency: "INR",
      },
    }),
  ]);

  await prisma.package.create({
    data: {
      spaId: spa.id,
      name: "Royal Serenity Couple Retreat",
      description:
        "60-minute Swedish Full Body Massage for two plus herbal steam and green tea service.",
      serviceIds: [services[0].id],
      durationMinutes: 90,
      price: 4999,
      currency: "INR",
    },
  });

  await prisma.package.create({
    data: {
      spaId: spa.id,
      name: "Weekend Glow Combo",
      description: "Swedish Full Body Massage (60 min) + Hydra Glow Facial (45 min).",
      serviceIds: [services[0].id, services[3].id],
      durationMinutes: 105,
      price: 4200,
      currency: "INR",
    },
  });

  const now = new Date();
  const nextMonth = new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000);
  await prisma.offer.create({
    data: {
      spaId: spa.id,
      title: "Weekday Morning Calm 15% Off",
      description: "15% off all massages Monday to Thursday between 9 AM and 1 PM.",
      discountPercent: 15,
      promoCode: "CALM15",
      validFrom: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000),
      validUntil: nextMonth,
      applicableServiceIds: [services[0].id, services[1].id, services[2].id],
      isActive: true,
    },
  });

  const staff1 = await prisma.staff.create({
    data: {
      spaId: spa.id,
      name: "Priya Nair",
      roleTitle: "Senior Massage Therapist",
      phone: "+919820002211",
      skills: [
        "Swedish Full Body Massage",
        "Deep Tissue Massage",
        "Ayurvedic Abhyanga Therapy",
      ],
    },
  });

  const staff2 = await prisma.staff.create({
    data: {
      spaId: spa.id,
      name: "Meera Kapoor",
      roleTitle: "Aesthetician & Body Therapist",
      phone: "+919820002212",
      skills: [
        "Hydra Glow Facial",
        "Himalayan Salt Body Scrub",
        "Swedish Full Body Massage",
      ],
    },
  });

  for (const staffMember of [staff1, staff2]) {
    for (let day = 0; day <= 6; day++) {
      await prisma.staffAvailability.create({
        data: {
          spaId: spa.id,
          staffId: staffMember.id,
          dayOfWeek: day,
          startTime: day === 0 ? "10:00" : "09:00",
          endTime: "21:00",
          isAvailable: true,
        },
      });
    }
  }

  const room1 = await prisma.room.create({
    data: {
      spaId: spa.id,
      name: "Lotus Suite 1",
      roomType: "Massage Suite",
      capacity: 1,
    },
  });

  await prisma.room.create({
    data: {
      spaId: spa.id,
      name: "Orchid Facial Studio",
      roomType: "Facial & Scrub Room",
      capacity: 1,
    },
  });

  await prisma.room.create({
    data: {
      spaId: spa.id,
      name: "Sandalwood Couple Suite",
      roomType: "Couple Suite",
      capacity: 2,
    },
  });

  const faqs = [
    {
      question: "What are your opening and closing hours?",
      answer:
        "We are open Monday to Thursday 9:00 AM to 9:00 PM, Friday 9:00 AM to 9:30 PM, Saturday 9:00 AM to 10:00 PM, and Sunday 10:00 AM to 9:00 PM.",
      category: "Hours",
      keywords: ["hours", "timing", "open", "close", "samay", "kab khulta"],
    },
    {
      question: "Is parking available at the spa?",
      answer:
        "Yes, complimentary valet parking is available at our main gate on Linking Road, Bandra West.",
      category: "Location & Parking",
      keywords: ["parking", "valet", "location", "address", "directions", "kahan"],
    },
    {
      question: "Do you offer gift vouchers or memberships?",
      answer:
        "Yes, digital and physical gift vouchers starting at INR 2,000 and 6-month Wellness Memberships (with 20% off treatments) are available at reception or via callback.",
      category: "Vouchers & Memberships",
      keywords: ["gift", "voucher", "membership", "card", "present"],
    },
    {
      question: "What payment methods do you accept?",
      answer:
        "We accept UPI, Cash, Credit Cards, Debit Cards, and Serenity Spa Gift Vouchers at the spa.",
      category: "Payments",
      keywords: ["payment", "upi", "cash", "card", "pay"],
    },
    {
      question: "What is your refund and cancellation policy?",
      answer:
        "You can cancel or reschedule free of charge up to 4 hours before your appointment. Cancellations made within 4 hours may incur a 25% fee.",
      category: "Policy",
      keywords: ["refund", "cancel", "reschedule", "policy"],
    },
  ];

  for (const faq of faqs) {
    await prisma.fAQ.create({
      data: {
        spaId: spa.id,
        question: faq.question,
        answer: faq.answer,
        category: faq.category,
        keywords: faq.keywords,
        language: "all",
        status: PublishStatus.PUBLISHED,
      },
    });
  }

  for (const provider of [
    IntegrationProvider.TWILIO,
    IntegrationProvider.OPENAI,
    IntegrationProvider.GOOGLE_CALENDAR,
    IntegrationProvider.RESEND,
    IntegrationProvider.WHATSAPP,
  ]) {
    await prisma.integration.create({
      data: {
        spaId: spa.id,
        provider,
        status: IntegrationStatus.MOCK,
        configJson: { mode: "mock", note: "Using local mock adapter until credentials are configured." },
      },
    });
  }

  const customer = await prisma.customer.create({
    data: {
      spaId: spa.id,
      name: "Kavita Verma",
      phone: "+919820009901",
      email: "kavita@example.com",
      preferredLanguage: "hinglish",
      outboundConsent: true,
    },
  });

  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  tomorrow.setHours(11, 0, 0, 0);
  const tomorrowEnd = new Date(tomorrow.getTime() + 60 * 60 * 1000);

  const call = await prisma.call.create({
    data: {
      spaId: spa.id,
      callSid: "CA_SEED_DEMO_001",
      callerPhone: "+919820009901",
      customerId: customer.id,
      direction: CallDirection.INBOUND,
      status: CallStatus.COMPLETED,
      language: "hinglish",
      startedAt: new Date(now.getTime() - 3 * 60 * 60 * 1000),
      endedAt: new Date(now.getTime() - 3 * 60 * 60 * 1000 + 185 * 1000),
      durationSeconds: 185,
      handoffStatus: HandoffStatus.NONE,
      consentGiven: true,
      isSimulated: true,
      transcript: [
        {
          role: "assistant",
          text: "Namaste! Welcome to Serenity Wellness & Ayurveda Spa. Main aapki AI receptionist hoon. Aapko kis cheez mein help chahiye?",
          timestamp: new Date(now.getTime() - 3 * 60 * 60 * 1000).toISOString(),
        },
        {
          role: "user",
          text: "Kal subah 11 baje Swedish massage book karni hai, price kya hai?",
          timestamp: new Date(now.getTime() - 3 * 60 * 60 * 1000 + 20000).toISOString(),
        },
        {
          role: "assistant",
          text: "Swedish Full Body Massage 60 minutes ki hai aur price INR 2,200 hai. Kal 11:00 AM par Priya ji available hain. Kya main aapki booking confirm kar doon?",
          timestamp: new Date(now.getTime() - 3 * 60 * 60 * 1000 + 40000).toISOString(),
        },
      ],
    },
  });

  const booking = await prisma.booking.create({
    data: {
      spaId: spa.id,
      customerId: customer.id,
      serviceId: services[0].id,
      staffId: staff1.id,
      roomId: room1.id,
      callId: call.id,
      startTime: tomorrow,
      endTime: tomorrowEnd,
      status: BookingStatus.CONFIRMED,
      priceQuoted: 2200,
      currency: "INR",
      idempotencyKey: "seed-booking-001",
      verificationCode: "4821",
      calendarSyncStatus: CalendarSyncStatus.SYNCED,
      calendarEventId: "mock-gcal-seed-001",
    },
  });

  await prisma.callSummary.create({
    data: {
      spaId: spa.id,
      callId: call.id,
      callerPhone: "+919820009901",
      customerName: "Kavita Verma",
      callDate: call.startedAt,
      durationSeconds: 185,
      language: "hinglish",
      mainQuery: "Swedish Full Body Massage price and booking",
      servicesDiscussed: ["Swedish Full Body Massage"],
      bookingStatus: "confirmed",
      appointmentTime: tomorrow.toISOString(),
      priceQuoted: "INR 2200",
      complaint: "none",
      callbackRequired: false,
      recommendedAction: "none",
      handoffStatus: HandoffStatus.NONE,
      shortSummary:
        "Kavita Verma inquired about Swedish Full Body Massage pricing (INR 2,200) and booked a 60-minute session for tomorrow at 11:00 AM with Priya Nair.",
    },
  });

  await prisma.notification.create({
    data: {
      spaId: spa.id,
      callId: call.id,
      bookingId: booking.id,
      channel: NotificationChannel.EMAIL,
      recipient: spa.ownerEmail,
      subject: "[Serenity Spa] Call Summary: Kavita Verma (Booking Confirmed)",
      body: "Customer: Kavita Verma\nQuery: Swedish Full Body Massage price and booking\nOutcome: Appointment confirmed\nPrice: INR 2200",
      status: DeliveryStatus.SENT,
      idempotencyKey: "seed-notif-001",
      attempts: 1,
      sentAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
    },
  });

  await prisma.callbackTask.create({
    data: {
      spaId: spa.id,
      callerPhone: "+919820007788",
      customerName: "Arjun Malhotra",
      reason: "Corporate group booking inquiry for 6 guests next Saturday",
      preferredTime: "Today 5:00 PM IST",
      priority: TaskPriority.HIGH,
      status: TaskStatus.OPEN,
      assignedToId: owner.id,
    },
  });

  return spa;
}
