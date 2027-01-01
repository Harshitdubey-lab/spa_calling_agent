import { getEnv, getProviderModes } from "../config/env";
import { GoogleCalendarProvider } from "./calendar/google";
import { MockCalendarProvider } from "./calendar/mock";
import { GmailOAuthEmailProvider } from "./email/gmail";
import { MockEmailProvider } from "./email/mock";
import { TwilioTelephonyProvider } from "./twilio/live";
import { MockTelephonyProvider } from "./twilio/mock";
import type {
  CalendarProvider,
  EmailProvider,
  TelephonyProvider,
  WhatsAppProvider,
} from "./types";
import { CloudWhatsAppProvider } from "./whatsapp/cloud";
import { MockWhatsAppProvider } from "./whatsapp/mock";

export interface ProviderRegistry {
  telephony: TelephonyProvider;
  calendar: CalendarProvider;
  email: EmailProvider;
  whatsapp: WhatsAppProvider;
}

let customProviders: Partial<ProviderRegistry> = {};
let defaultRegistry: ProviderRegistry | null = null;

export function getProviders(): ProviderRegistry {
  const modes = getProviderModes(getEnv());
  if (!defaultRegistry) {
    defaultRegistry = {
      telephony:
        modes.twilio === "LIVE"
          ? new TwilioTelephonyProvider()
          : new MockTelephonyProvider(),
      calendar:
        modes.googleCalendar === "LIVE"
          ? new GoogleCalendarProvider()
          : new MockCalendarProvider(),
      email:
        modes.gmail === "LIVE"
          ? new GmailOAuthEmailProvider()
          : new MockEmailProvider(),
      whatsapp:
        modes.whatsapp === "LIVE"
          ? new CloudWhatsAppProvider()
          : new MockWhatsAppProvider(),
    };
  }
  return {
    telephony: customProviders.telephony || defaultRegistry.telephony,
    calendar: customProviders.calendar || defaultRegistry.calendar,
    email: customProviders.email || defaultRegistry.email,
    whatsapp: customProviders.whatsapp || defaultRegistry.whatsapp,
  };
}

export function overrideProvidersForTesting(
  overrides: Partial<ProviderRegistry>
): void {
  customProviders = overrides;
}

export function resetProvidersForTesting(): void {
  customProviders = {};
  defaultRegistry = null;
}
