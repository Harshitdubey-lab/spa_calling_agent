import { TaskPriority, TaskStatus } from "@prisma/client";
import { z } from "zod";
import { getPrisma } from "../db/prisma";
import { safeLog } from "../security/redact";
import { checkSpaAvailability } from "./availability";
import {
  cancelBooking,
  createBooking,
  formatBookingTimeLocal,
  rescheduleBooking,
  verifyBookingAccess,
} from "./booking";
import { initiateHumanHandoff } from "./handoff";
import { searchApprovedKnowledge } from "./knowledge";

export interface CallToolContext {
  spaId: string;
  callId?: string;
  callSid?: string;
  callerPhone?: string;
}

export const REALTIME_TOOL_DEFINITIONS = [
  {
    type: "function",
    name: "get_spa_information",
    description:
      "Get verified spa address, directions, parking info, opening/closing hours, cancellation policy, payment methods, and active offers.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "search_approved_faq",
    description:
      "Search verified published FAQs and approved business knowledge documents (vouchers, memberships, parking, policies, etc.).",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Customer's question or topic keywords" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "list_services",
    description:
      "List active spa services, massages, facials, body treatments, packages, and active offers with verified prices and durations.",
    parameters: {
      type: "object",
      properties: {
        category: {
          type: "string",
          description: "Optional category filter such as Massage, Facial, Body Treatment",
        },
      },
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "get_service_details",
    description:
      "Get full verified details, duration, and price for a specific spa service or package by name or ID.",
    parameters: {
      type: "object",
      properties: {
        serviceNameOrId: { type: "string" },
      },
      required: ["serviceNameOrId"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "check_availability",
    description:
      "Check real-time therapist, room, and calendar availability for a service/package on a given date ('today', 'tomorrow', 'kal', or YYYY-MM-DD).",
    parameters: {
      type: "object",
      properties: {
        serviceId: { type: "string" },
        packageId: { type: "string" },
        date: { type: "string", description: "Date like 'tomorrow', 'kal', or 'YYYY-MM-DD'" },
        preferredTime: { type: "string", description: "Optional 24-hour time HH:mm like '17:00'" },
      },
      required: ["date"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "create_booking",
    description:
      "Create a confirmed appointment booking ONLY after checking availability, quoting the verified price/time, and getting explicit customer confirmation.",
    parameters: {
      type: "object",
      properties: {
        customerName: { type: "string" },
        customerPhone: { type: "string" },
        serviceId: { type: "string" },
        packageId: { type: "string" },
        date: { type: "string" },
        localTime: { type: "string", description: "24-hour HH:mm e.g. '17:00'" },
        notes: { type: "string" },
        idempotencyKey: { type: "string" },
      },
      required: ["customerName", "customerPhone", "date", "localTime"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "verify_booking_access",
    description:
      "Verify customer identity before viewing, rescheduling, or cancelling an existing appointment.",
    parameters: {
      type: "object",
      properties: {
        customerPhone: { type: "string" },
        bookingId: { type: "string" },
        verificationCode: { type: "string" },
      },
      required: ["customerPhone"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "reschedule_booking",
    description:
      "Reschedule a verified customer booking to a new date and time.",
    parameters: {
      type: "object",
      properties: {
        bookingId: { type: "string" },
        customerPhone: { type: "string" },
        verificationCode: { type: "string" },
        newDate: { type: "string" },
        newLocalTime: { type: "string" },
      },
      required: ["bookingId", "customerPhone", "newDate", "newLocalTime"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "cancel_booking",
    description:
      "Cancel a verified customer booking after verifying phone and 4-digit verification code.",
    parameters: {
      type: "object",
      properties: {
        bookingId: { type: "string" },
        customerPhone: { type: "string" },
        verificationCode: { type: "string" },
        reason: { type: "string" },
      },
      required: ["bookingId", "customerPhone", "verificationCode"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "create_callback_task",
    description:
      "Create a callback task for spa staff when information is missing, customer requests group booking/custom exception, or staff transfer is unavailable.",
    parameters: {
      type: "object",
      properties: {
        callerPhone: { type: "string" },
        customerName: { type: "string" },
        reason: { type: "string" },
        preferredTime: { type: "string" },
        priority: { type: "string", enum: ["LOW", "NORMAL", "HIGH", "URGENT"] },
      },
      required: ["callerPhone", "reason"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "transfer_to_staff",
    description:
      "Transfer the call to a human spa staff member for human requests, serious complaints, refund exceptions, sensitive health issues, or operational failures.",
    parameters: {
      type: "object",
      properties: {
        reason: { type: "string" },
        customerName: { type: "string" },
        preferredCallbackTime: { type: "string" },
        urgent: { type: "boolean" },
      },
      required: ["reason"],
      additionalProperties: false,
    },
  },
] as const;

export async function executeCallTool(
  toolName: string,
  rawArgs: unknown,
  ctx: CallToolContext
): Promise<Record<string, unknown>> {
  const prisma = getPrisma();
  const args = (rawArgs && typeof rawArgs === "object" ? rawArgs : {}) as Record<
    string,
    unknown
  >;

  try {
    switch (toolName) {
      case "get_spa_information": {
        const spa = await prisma.spa.findUnique({ where: { id: ctx.spaId } });
        if (!spa) return { error: "Spa not found" };
        const now = new Date();
        const activeOffers = await prisma.offer.findMany({
          where: {
            spaId: ctx.spaId,
            isActive: true,
            validFrom: { lte: now },
            validUntil: { gte: now },
          },
          select: {
            title: true,
            description: true,
            discountPercent: true,
            discountFlat: true,
            promoCode: true,
            validUntil: true,
          },
        });
        return {
          name: spa.name,
          address: spa.address,
          directions: spa.directions,
          parkingInfo: spa.parkingInfo,
          phone: spa.phone,
          timezone: spa.timezone,
          currency: spa.currency,
          workingHours: spa.workingHours,
          cancellationPolicy: spa.cancellationPolicy,
          paymentMethods: spa.paymentMethods,
          bookingRules: spa.bookingRules,
          activeOffers,
        };
      }

      case "search_approved_faq": {
        const parsed = z.object({ query: z.string().min(1) }).parse(args);
        return await searchApprovedKnowledge(ctx.spaId, parsed.query);
      }

      case "list_services": {
        const parsed = z
          .object({ category: z.string().optional() })
          .parse(args);
        const now = new Date();
        const [services, packages, offers] = await Promise.all([
          prisma.service.findMany({
            where: {
              spaId: ctx.spaId,
              isActive: true,
              ...(parsed.category
                ? {
                    category: {
                      contains: parsed.category,
                      mode: "insensitive",
                    },
                  }
                : {}),
            },
            orderBy: { category: "asc" },
          }),
          prisma.package.findMany({
            where: { spaId: ctx.spaId, isActive: true },
          }),
          prisma.offer.findMany({
            where: {
              spaId: ctx.spaId,
              isActive: true,
              validFrom: { lte: now },
              validUntil: { gte: now },
            },
          }),
        ]);
        return {
          services: services.map((s) => ({
            id: s.id,
            name: s.name,
            category: s.category,
            durationMinutes: s.durationMinutes,
            price: s.price,
            currency: s.currency,
            description: s.description,
          })),
          packages: packages.map((p) => ({
            id: p.id,
            name: p.name,
            durationMinutes: p.durationMinutes,
            price: p.price,
            currency: p.currency,
            description: p.description,
          })),
          activeOffers: offers.map((o) => ({
            title: o.title,
            description: o.description,
            promoCode: o.promoCode,
            validUntil: o.validUntil.toISOString(),
          })),
        };
      }

      case "get_service_details": {
        const parsed = z
          .object({ serviceNameOrId: z.string().min(1) })
          .parse(args);
        const q = parsed.serviceNameOrId.trim();
        const service = await prisma.service.findFirst({
          where: {
            spaId: ctx.spaId,
            isActive: true,
            OR: [
              { id: q },
              { name: { contains: q, mode: "insensitive" } },
            ],
          },
        });
        if (service) {
          return { found: true, kind: "service", item: service };
        }
        const pkg = await prisma.package.findFirst({
          where: {
            spaId: ctx.spaId,
            isActive: true,
            OR: [
              { id: q },
              { name: { contains: q, mode: "insensitive" } },
            ],
          },
        });
        if (pkg) {
          return { found: true, kind: "package", item: pkg };
        }
        return {
          found: false,
          message:
            "Service not found in verified spa catalog. Do not guess; offer a staff callback if needed.",
        };
      }

      case "check_availability": {
        const parsed = z
          .object({
            serviceId: z.string().optional(),
            packageId: z.string().optional(),
            date: z.string().min(1),
            preferredTime: z.string().optional(),
          })
          .parse(args);

        let resolvedServiceId = parsed.serviceId;
        if (resolvedServiceId) {
          const byIdOrName = await prisma.service.findFirst({
            where: {
              spaId: ctx.spaId,
              isActive: true,
              OR: [
                { id: resolvedServiceId },
                { name: { contains: resolvedServiceId, mode: "insensitive" } },
              ],
            },
            select: { id: true },
          });
          if (byIdOrName) {
            resolvedServiceId = byIdOrName.id;
          }
        }

        const res = await checkSpaAvailability({
          spaId: ctx.spaId,
          dateInput: parsed.date,
          serviceId: resolvedServiceId,
          packageId: parsed.packageId,
          preferredTime: parsed.preferredTime,
        });
        return {
          ...res,
          slots: res.slots.slice(0, 8),
          totalAvailableSlots: res.slots.length,
        };
      }

      case "create_booking": {
        const parsed = z
          .object({
            customerName: z.string().min(1),
            customerPhone: z.string().min(6),
            serviceId: z.string().optional(),
            packageId: z.string().optional(),
            date: z.string().min(1),
            localTime: z.string().regex(/^\d{2}:\d{2}$/),
            notes: z.string().optional(),
            idempotencyKey: z.string().optional(),
          })
          .parse(args);

        if (!parsed.serviceId && !parsed.packageId) {
          return {
            success: false,
            error: "Either serviceId or packageId is required to create a booking.",
          };
        }

        const spa = await prisma.spa.findUnique({ where: { id: ctx.spaId } });
        const result = await createBooking({
          spaId: ctx.spaId,
          customerName: parsed.customerName,
          customerPhone: parsed.customerPhone,
          serviceId: parsed.serviceId,
          packageId: parsed.packageId,
          dateInput: parsed.date,
          localTime: parsed.localTime,
          callId: ctx.callId,
          idempotencyKey: parsed.idempotencyKey,
          notes: parsed.notes,
          actorType: "AI_AGENT",
        });

        return {
          success: true,
          deduplicated: result.deduplicated,
          bookingId: result.booking.id,
          verificationCode: result.booking.verificationCode,
          status: result.booking.status,
          serviceName:
            result.booking.service?.name || result.booking.package?.name,
          staffName: result.booking.staff.name,
          roomName: result.booking.room.name,
          localStartTime: formatBookingTimeLocal(
            result.booking.startTime,
            spa?.timezone || "Asia/Kolkata"
          ),
          priceQuoted: `${result.booking.currency} ${result.booking.priceQuoted}`,
          calendarSyncStatus: result.booking.calendarSyncStatus,
        };
      }

      case "verify_booking_access": {
        const parsed = z
          .object({
            customerPhone: z.string().min(6),
            bookingId: z.string().optional(),
            verificationCode: z.string().optional(),
          })
          .parse(args);

        const res = await verifyBookingAccess({
          spaId: ctx.spaId,
          customerPhone: parsed.customerPhone,
          bookingId: parsed.bookingId,
          verificationCode: parsed.verificationCode,
        });
        return {
          verified: res.verified,
          reason: res.reason,
          bookings: res.bookings.map((b) => ({
            id: b.id,
            serviceName: b.service?.name || b.package?.name,
            startTime: b.startTime.toISOString(),
            status: b.status,
            staffName: b.staff.name,
            priceQuoted: `${b.currency} ${b.priceQuoted}`,
          })),
        };
      }

      case "reschedule_booking": {
        const parsed = z
          .object({
            bookingId: z.string().min(1),
            customerPhone: z.string().min(6),
            verificationCode: z.string().optional(),
            newDate: z.string().min(1),
            newLocalTime: z.string().regex(/^\d{2}:\d{2}$/),
          })
          .parse(args);

        const updated = await rescheduleBooking({
          spaId: ctx.spaId,
          bookingId: parsed.bookingId,
          customerPhone: parsed.customerPhone,
          verificationCode: parsed.verificationCode,
          newDateInput: parsed.newDate,
          newLocalTime: parsed.newLocalTime,
          actorType: "AI_AGENT",
        });

        return {
          success: true,
          bookingId: updated.id,
          status: updated.status,
          startTime: updated.startTime.toISOString(),
          staffName: updated.staff.name,
          roomName: updated.room.name,
        };
      }

      case "cancel_booking": {
        const parsed = z
          .object({
            bookingId: z.string().min(1),
            customerPhone: z.string().min(6),
            verificationCode: z.string().min(4),
            reason: z.string().optional(),
          })
          .parse(args);

        const cancelled = await cancelBooking({
          spaId: ctx.spaId,
          bookingId: parsed.bookingId,
          customerPhone: parsed.customerPhone,
          verificationCode: parsed.verificationCode,
          reason: parsed.reason,
          actorType: "AI_AGENT",
        });

        return {
          success: true,
          bookingId: cancelled.id,
          status: cancelled.status,
        };
      }

      case "create_callback_task": {
        const parsed = z
          .object({
            callerPhone: z.string().min(4),
            customerName: z.string().optional(),
            reason: z.string().min(2),
            preferredTime: z.string().optional(),
            priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
          })
          .parse(args);

        const task = await prisma.callbackTask.create({
          data: {
            spaId: ctx.spaId,
            callId: ctx.callId || null,
            callerPhone: parsed.callerPhone,
            customerName: parsed.customerName || null,
            reason: parsed.reason,
            preferredTime: parsed.preferredTime || null,
            priority: (parsed.priority as TaskPriority) || TaskPriority.NORMAL,
            status: TaskStatus.OPEN,
          },
        });
        return {
          success: true,
          callbackTaskId: task.id,
          message: "Callback task created for spa staff.",
        };
      }

      case "transfer_to_staff": {
        const parsed = z
          .object({
            reason: z.string().min(2),
            customerName: z.string().optional(),
            preferredCallbackTime: z.string().optional(),
            urgent: z.boolean().optional(),
          })
          .parse(args);

        return await initiateHumanHandoff({
          spaId: ctx.spaId,
          callId: ctx.callId,
          callSid: ctx.callSid,
          callerPhone: ctx.callerPhone,
          customerName: parsed.customerName,
          reason: parsed.reason,
          preferredCallbackTime: parsed.preferredCallbackTime,
          urgent: parsed.urgent,
        });
      }

      default:
        return { error: `Unknown tool: ${toolName}` };
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Tool execution error";
    safeLog("warn", "Call tool execution failed", {
      toolName,
      spaId: ctx.spaId,
      error: msg,
    });
    return {
      success: false,
      error: msg,
    };
  }
}
