import type { ReactNode } from "react";
import type { ClientProfile, ProRole } from "./proData";
import type { ProfessionalGlucoseClientSummary } from "@shared/professionalGlucose";

/**
 * Data and action seams for the shared Studio pages. Pages own all presentation;
 * an adapter only replaces where data comes from and where actions go.
 */
export interface StudioCareTeamAdapter {
  emailPlaceholder: string;
  /** Resolves with the message to show. Rejects with the reason nothing happened. */
  invite(input: { email: string; role: ProRole }): Promise<string>;
  saveAvailability(input: { status: string; backAt: string | null; awayFrom: string | null }): Promise<void>;
}

export interface StudioCheckIn {
  id: string; clientUserId: string; clientName: string; dueAt: string; note: string | null; done: boolean;
}
export interface StudioCheckInSource {
  load(): Promise<StudioCheckIn[]>;
  markDone(id: string): Promise<void>;
}
export interface StudioAlertPreferencesSource {
  load(): Promise<{ intervals?: string[]; enabled?: boolean } | null>;
  save(input: { intervals: string[]; enabled: boolean }): Promise<void>;
}
export interface StudioActivationSource {
  load(): Promise<Array<{ clientUserId: string; clientEmail: string; status: string; paidAt: string; hoursSincePaid: number; overdue: boolean }>>;
  activate(clientUserId: string): Promise<void>;
}
export interface StudioRosterMessage {
  id: string; body: string; clientUserId: string; clientName: string; createdAt: string; isUnread: boolean; contentType?: string;
}
export interface StudioRosterSnapshot {
  clients: ClientProfile[];
  unread: Record<string, number>;
  glucose: Record<string, ProfessionalGlucoseClientSummary>;
}
export interface StudioRosterAdapter {
  load(): Promise<StudioRosterSnapshot>;
  inbox(): Promise<StudioRosterMessage[]>;
  markRead(clientId: string): void;
  archive(clientId: string): Promise<void>;
  restore(clientId: string): Promise<void>;
  remove(clientId: string): Promise<void>;
  protocolFlags(clientId: string): Record<string, boolean | undefined> | undefined;
  checkIns: StudioCheckInSource;
  alerts: StudioAlertPreferencesSource;
  activation: StudioActivationSource;
  /** Exactly one of these decides what "Open" does. Neither means the live folder. */
  openClient?(clientId: string): void;
  renderFolder?(props: { client: ClientProfile; onClose(): void }): ReactNode;
}
