import type {
  CalendarBusySlot,
  CalendarEventInput,
  CalendarEventResult,
  CalendarProvider,
} from "../types";

export class MockCalendarProvider implements CalendarProvider {
  readonly mode = "MOCK" as const;
  public shouldFail = false;
  public events = new Map<string, CalendarEventInput & { eventId: string }>();

  async getBusySlots(): Promise<CalendarBusySlot[]> {
    return Array.from(this.events.values()).map((e) => ({
      start: e.startTime,
      end: e.endTime,
    }));
  }

  async createEvent(input: CalendarEventInput): Promise<CalendarEventResult> {
    if (this.shouldFail) {
      return {
        success: false,
        mode: "MOCK",
        error: "Mock calendar failure simulated",
      };
    }
    const eventId = `mock-gcal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this.events.set(eventId, { ...input, eventId });
    return { success: true, mode: "MOCK", eventId };
  }

  async updateEvent(
    _spaId: string,
    eventId: string,
    input: Partial<CalendarEventInput>
  ): Promise<CalendarEventResult> {
    if (this.shouldFail) {
      return {
        success: false,
        mode: "MOCK",
        error: "Mock calendar update failure simulated",
      };
    }
    const existing = this.events.get(eventId);
    if (existing) {
      this.events.set(eventId, { ...existing, ...input });
    }
    return { success: true, mode: "MOCK", eventId };
  }

  async deleteEvent(_spaId: string, eventId: string): Promise<CalendarEventResult> {
    if (this.shouldFail) {
      return {
        success: false,
        mode: "MOCK",
        error: "Mock calendar delete failure simulated",
      };
    }
    this.events.delete(eventId);
    return { success: true, mode: "MOCK", eventId };
  }
}
