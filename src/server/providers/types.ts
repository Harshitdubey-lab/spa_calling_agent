export interface TransferResult {
  success: boolean;
  mode: "LIVE" | "MOCK";
  callSid: string;
  targetNumber?: string;
  error?: string;
}

export interface OutboundCallResult {
  success: boolean;
  mode: "LIVE" | "MOCK";
  callSid?: string;
  status?: string;
  error?: string;
}

export interface TelephonyProvider {
  readonly mode: "LIVE" | "MOCK";
  transferCall(params: {
    callSid: string;
    targetNumber: string;
    actionUrl: string;
    callerId?: string;
    announcement?: string;
  }): Promise<TransferResult>;
  initiateOutboundCall(params: {
    to: string;
    from: string;
    twimlUrl: string;
    statusCallbackUrl: string;
  }): Promise<OutboundCallResult>;
  hangupCall(callSid: string): Promise<{ success: boolean; error?: string }>;
  listVerifiedCallerIds(): Promise<string[]>;
  isTrialAccount(): Promise<boolean>;
}

export interface CalendarBusySlot {
  start: Date;
  end: Date;
}

export interface CalendarEventInput {
  spaId: string;
  summary: string;
  description: string;
  startTime: Date;
  endTime: Date;
  timezone: string;
  attendeeEmail?: string;
}

export interface CalendarEventResult {
  success: boolean;
  mode: "LIVE" | "MOCK";
  eventId?: string;
  error?: string;
}

export interface CalendarProvider {
  readonly mode: "LIVE" | "MOCK";
  getBusySlots(params: {
    spaId: string;
    timeMin: Date;
    timeMax: Date;
    timezone: string;
  }): Promise<CalendarBusySlot[]>;
  createEvent(input: CalendarEventInput): Promise<CalendarEventResult>;
  updateEvent(
    spaId: string,
    eventId: string,
    input: Partial<CalendarEventInput>
  ): Promise<CalendarEventResult>;
  deleteEvent(spaId: string, eventId: string): Promise<CalendarEventResult>;
}

export interface EmailSendResult {
  success: boolean;
  mode: "LIVE" | "MOCK";
  messageId?: string;
  error?: string;
}

export interface EmailProvider {
  readonly mode: "LIVE" | "MOCK";
  sendEmail(params: {
    spaId?: string;
    to: string;
    from: string;
    subject: string;
    text: string;
    html?: string;
    idempotencyKey?: string;
  }): Promise<EmailSendResult>;
}

export interface WhatsAppSendResult {
  success: boolean;
  mode: "LIVE" | "MOCK";
  messageId?: string;
  error?: string;
}

export interface WhatsAppProvider {
  readonly mode: "LIVE" | "MOCK";
  sendTextMessage(params: {
    to: string;
    body: string;
  }): Promise<WhatsAppSendResult>;
}
