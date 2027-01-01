import { google } from "googleapis";
import { IntegrationProvider, IntegrationStatus } from "@prisma/client";
import { getEnv } from "../../config/env";
import { getPrisma } from "../../db/prisma";
import { decryptJson, encryptJson } from "../../security/crypto";
import { safeLog } from "../../security/redact";
import type {
  CalendarBusySlot,
  CalendarEventInput,
  CalendarEventResult,
  CalendarProvider,
} from "../types";

export interface StoredGoogleTokens {
  access_token?: string | null;
  refresh_token?: string | null;
  expiry_date?: number | null;
  scope?: string;
  token_type?: string | null;
  calendarId?: string;
  email?: string;
}

export function createGoogleOAuthClient() {
  const env = getEnv();
  return new google.auth.OAuth2(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_REDIRECT_URI
  );
}

export function getGoogleAuthUrl(state: string): string {
  const oauth2Client = createGoogleOAuthClient();
  return oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [
      "https://www.googleapis.com/auth/calendar.events",
      "https://www.googleapis.com/auth/calendar.readonly",
      "https://www.googleapis.com/auth/gmail.send",
    ],
    state,
  });
}

export async function getAuthorizedGoogleClient(spaId: string) {
  const prisma = getPrisma();
  const env = getEnv();
  const integration = await prisma.integration.findUnique({
    where: {
      spaId_provider: {
        spaId,
        provider: IntegrationProvider.GOOGLE_CALENDAR,
      },
    },
  });

  if (!integration?.encryptedCredentials) {
    throw new Error(
      "Google OAuth (Calendar & Gmail) is not connected for this spa"
    );
  }

  const tokens = decryptJson<StoredGoogleTokens>(
    integration.encryptedCredentials
  );
  const oauth2Client = createGoogleOAuthClient();
  oauth2Client.setCredentials(tokens);

  oauth2Client.on("tokens", async (newTokens) => {
    try {
      const merged: StoredGoogleTokens = {
        ...tokens,
        ...newTokens,
        refresh_token: newTokens.refresh_token || tokens.refresh_token,
      };
      await prisma.integration.update({
        where: { id: integration.id },
        data: {
          encryptedCredentials: encryptJson(merged),
          status: IntegrationStatus.CONNECTED,
          lastVerifiedAt: new Date(),
        },
      });
    } catch (err) {
      safeLog("warn", "Failed to persist refreshed Google OAuth tokens", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  const calendarId =
    tokens.calendarId ||
    (integration.configJson as { calendarId?: string } | null)?.calendarId ||
    env.GOOGLE_CALENDAR_ID ||
    "primary";

  return { oauth2Client, calendarId, tokens };
}

export class GoogleCalendarProvider implements CalendarProvider {
  readonly mode = "LIVE" as const;

  private async getAuthorizedCalendar(spaId: string) {
    const { oauth2Client, calendarId } = await getAuthorizedGoogleClient(spaId);
    return {
      calendar: google.calendar({ version: "v3", auth: oauth2Client }),
      calendarId,
    };
  }

  async getBusySlots(params: {
    spaId: string;
    timeMin: Date;
    timeMax: Date;
    timezone: string;
  }): Promise<CalendarBusySlot[]> {
    try {
      const { calendar, calendarId } = await this.getAuthorizedCalendar(
        params.spaId
      );
      const response = await calendar.freebusy.query({
        requestBody: {
          timeMin: params.timeMin.toISOString(),
          timeMax: params.timeMax.toISOString(),
          timeZone: params.timezone,
          items: [{ id: calendarId }],
        },
      });
      const busy = response.data.calendars?.[calendarId]?.busy || [];
      return busy
        .filter((b) => b.start && b.end)
        .map((b) => ({
          start: new Date(b.start as string),
          end: new Date(b.end as string),
        }));
    } catch (error) {
      safeLog("warn", "Google Calendar freebusy check failed", {
        spaId: params.spaId,
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    }
  }

  async createEvent(input: CalendarEventInput): Promise<CalendarEventResult> {
    try {
      const { calendar, calendarId } = await this.getAuthorizedCalendar(
        input.spaId
      );
      const res = await calendar.events.insert({
        calendarId,
        requestBody: {
          summary: input.summary,
          description: input.description,
          start: {
            dateTime: input.startTime.toISOString(),
            timeZone: input.timezone,
          },
          end: {
            dateTime: input.endTime.toISOString(),
            timeZone: input.timezone,
          },
          ...(input.attendeeEmail
            ? { attendees: [{ email: input.attendeeEmail }] }
            : {}),
        },
      });
      return {
        success: true,
        mode: "LIVE",
        eventId: res.data.id || undefined,
      };
    } catch (error) {
      return {
        success: false,
        mode: "LIVE",
        error:
          error instanceof Error
            ? error.message
            : "Google Calendar createEvent failed",
      };
    }
  }

  async updateEvent(
    spaId: string,
    eventId: string,
    input: Partial<CalendarEventInput>
  ): Promise<CalendarEventResult> {
    try {
      const { calendar, calendarId } = await this.getAuthorizedCalendar(spaId);
      const res = await calendar.events.patch({
        calendarId,
        eventId,
        requestBody: {
          ...(input.summary ? { summary: input.summary } : {}),
          ...(input.description ? { description: input.description } : {}),
          ...(input.startTime
            ? {
                start: {
                  dateTime: input.startTime.toISOString(),
                  timeZone: input.timezone || "UTC",
                },
              }
            : {}),
          ...(input.endTime
            ? {
                end: {
                  dateTime: input.endTime.toISOString(),
                  timeZone: input.timezone || "UTC",
                },
              }
            : {}),
        },
      });
      return {
        success: true,
        mode: "LIVE",
        eventId: res.data.id || eventId,
      };
    } catch (error) {
      return {
        success: false,
        mode: "LIVE",
        error:
          error instanceof Error
            ? error.message
            : "Google Calendar updateEvent failed",
      };
    }
  }

  async deleteEvent(
    spaId: string,
    eventId: string
  ): Promise<CalendarEventResult> {
    try {
      const { calendar, calendarId } = await this.getAuthorizedCalendar(spaId);
      await calendar.events.delete({ calendarId, eventId });
      return { success: true, mode: "LIVE", eventId };
    } catch (error) {
      return {
        success: false,
        mode: "LIVE",
        error:
          error instanceof Error
            ? error.message
            : "Google Calendar deleteEvent failed",
      };
    }
  }
}
