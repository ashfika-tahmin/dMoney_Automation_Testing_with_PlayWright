import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { request, type APIRequestContext, type APIResponse } from '@playwright/test';

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const GMAIL_MESSAGES_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
const GMAIL_PROFILE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/profile';
const OTP_MAIL_TEXT = 'Your One-Time Password';
const OTP_TIMEOUT_MS = 60_000;
const POLL_INTERVAL_MS = 3_000;
const OTP_TTL_MS = 2 * 60 * 1000;
const GMAIL_CLOCK_SKEW_TOLERANCE_MS = 5_000;
const STATE_FILE = path.resolve(__dirname, '..', '.otp-state.json');

export interface EmailMessage {
  messageId: string;
  receivedAt: number;
  subject: string;
  snippet: string;
  body: string;
  otp?: string;
}

interface GmailHeader {
  name: string;
  value: string;
}

interface GmailPart {
  body?: { data?: string };
  parts?: GmailPart[];
}

interface GmailMessage {
  id?: string;
  internalDate?: string;
  snippet?: string;
  payload?: { headers?: GmailHeader[] } & GmailPart;
}

export function extractOTP(emailContent: string): string {
  const otp = String(emailContent).match(/\b\d{4}\b/)?.[0];
  if (!otp) throw new Error('Could not find a 4-digit OTP in the Gmail message snippet.');
  return otp;
}

async function gmailClient(): Promise<APIRequestContext> {
  const token = process.env.GMAIL_API_TOKEN?.trim();
  if (!token) {
    throw new Error('GMAIL_API_TOKEN is not set in .env. Add a Gmail access token without the "Bearer " prefix.');
  }
  if (/^Bearer\s/i.test(token)) {
    throw new Error('Set GMAIL_API_TOKEN to the raw access token; do not include the "Bearer " prefix.');
  }

  return request.newContext({
    extraHTTPHeaders: { Authorization: `Bearer ${token}` },
  });
}

async function checkResponse(response: APIResponse, operation: string): Promise<void> {
  if (response.ok()) return;

  if (response.status() === 401) {
    throw new Error('GMAIL_API_TOKEN is expired or invalid. Add a fresh Gmail access token to .env without the "Bearer " prefix.');
  }
  if (response.status() === 403) {
    throw new Error('Gmail API access was denied. Ensure GMAIL_API_TOKEN has permission to read the Gmail inbox.');
  }
  throw new Error(`Gmail ${operation} request failed: ${response.status()}.`);
}

async function gmailGet(
  api: APIRequestContext,
  url: string,
  options: Parameters<APIRequestContext['get']>[1],
  operation: string,
): Promise<APIResponse> {
  try {
    return await api.get(url, options);
  } catch (error) {
    const errorType = error instanceof Error ? error.name : 'request error';
    const requestError = new Error(`Gmail ${operation} request failed before a response was received (${errorType}).`);
    requestError.name = errorType;
    throw requestError;
  }
}

function isRequestTimeout(error) {
  return error instanceof Error && error.name === 'TimeoutError';
}

function decodePart(part: GmailPart): string {
  if (part.body?.data) return Buffer.from(part.body.data, 'base64url').toString('utf8');
  return (part.parts || []).map(decodePart).join('\n');
}

function getUsedMessageIds(): Set<string> {
  if (!fs.existsSync(STATE_FILE)) return new Set();
  const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  if (!Array.isArray(saved.usedMessageIds)) throw new Error(`Invalid OTP state file: ${STATE_FILE}`);
  return new Set(saved.usedMessageIds);
}

function markMessageUsed(messageId: string): void {
  const usedMessageIds = getUsedMessageIds();
  usedMessageIds.add(messageId);
  fs.writeFileSync(STATE_FILE, JSON.stringify({ usedMessageIds: [...usedMessageIds] }, null, 2), 'utf8');
}

function headerValue(headers: GmailHeader[] | undefined, name: string): string {
  return (headers || []).find((header) => header.name.toLowerCase() === name.toLowerCase())?.value || '';
}

async function findLatestMessage({
  query,
  notBefore = 0,
  timeoutMs,
  requiredText,
  otpOnly = false,
  ignoredMessageIds = new Set<string>(),
  allowClockSkew = false,
}: {
  query: string;
  notBefore?: number;
  timeoutMs: number;
  requiredText?: RegExp;
  otpOnly?: boolean;
  ignoredMessageIds?: Set<string>;
  allowClockSkew?: boolean;
}): Promise<EmailMessage> {
  const api = await gmailClient();
  const deadline = Date.now() + timeoutMs;
  const usedMessageIds = otpOnly ? getUsedMessageIds() : new Set();

  try {
    while (Date.now() < deadline) {
      const remainingMs = deadline - Date.now();
      let listResponse;
      try {
        listResponse = await gmailGet(api, GMAIL_MESSAGES_URL, {
          params: { q: query, maxResults: 20 },
          timeout: Math.min(30_000, remainingMs),
        }, 'list');
      } catch (error) {
        if (!isRequestTimeout(error)) throw error;
        if (Date.now() >= deadline) break;
        const retryDelay = Math.min(POLL_INTERVAL_MS, deadline - Date.now());
        if (retryDelay > 0) await new Promise((resolve) => setTimeout(resolve, retryDelay));
        continue;
      }
      await checkResponse(listResponse, 'list');
      const { messages } = await listResponse.json() as { messages?: GmailMessage[] };

      for (const item of messages || []) {
        if (!item.id || usedMessageIds.has(item.id) || ignoredMessageIds.has(item.id)) continue;

        const remainingReadMs = deadline - Date.now();
        if (remainingReadMs <= 0) break;

        let mailResponse;
        try {
          mailResponse = await gmailGet(api, `${GMAIL_MESSAGES_URL}/${item.id}`, {
            params: { format: 'full' },
            timeout: Math.min(30_000, remainingReadMs),
          }, 'read');
        } catch (error) {
          if (!isRequestTimeout(error)) throw error;
          if (Date.now() >= deadline) break;
          continue;
        }
        await checkResponse(mailResponse, 'read');
        const message = await mailResponse.json() as GmailMessage;
        const receivedAt = Number(message.internalDate);
        const earliestReceivedAt = notBefore - (allowClockSkew ? GMAIL_CLOCK_SKEW_TOLERANCE_MS : 0);
        if (!Number.isFinite(receivedAt) || receivedAt < earliestReceivedAt) continue;
        if (otpOnly && Date.now() - receivedAt > OTP_TTL_MS) continue;

        const subject = headerValue(message.payload?.headers, 'Subject');
        const snippet = message.snippet || '';
        const body = decodePart(message.payload || {});
        const content = [body, snippet].filter(Boolean).join('\n');
        if (requiredText && !requiredText.test(`${subject}\n${content}`)) continue;

        let otp;
        if (otpOnly) {
          try {
            otp = extractOTP(snippet || content);
          } catch {
            continue;
          }
        }

        const result = {
          messageId: item.id,
          receivedAt,
          subject,
          snippet,
          body: content,
          otp,
        };
        if (otpOnly) markMessageUsed(item.id);
        return result;
      }

      const sleepMs = Math.min(POLL_INTERVAL_MS, deadline - Date.now());
      if (sleepMs > 0) await new Promise((resolve) => setTimeout(resolve, sleepMs));
    }

    throw new Error(otpOnly
      ? 'No new 4-digit DMoney OTP email received within 60 seconds of starting login.'
      : 'No matching recent email arrived in Gmail before the timeout.');
  } finally {
    await api.dispose();
  }
}

export async function getAuthenticatedGmailAddress(): Promise<string> {
  const api = await gmailClient();
  try {
    const response = await gmailGet(api, GMAIL_PROFILE_URL, {}, 'profile');
    await checkResponse(response, 'profile');
    const profile = await response.json() as { emailAddress?: string };
    if (!profile.emailAddress) {
      throw new Error('Gmail API did not return an email address for the access-token account.');
    }
    return profile.emailAddress;
  } finally {
    await api.dispose();
  }
}

export async function getRecentOtpMessageIds(): Promise<Set<string>> {
  const api = await gmailClient();
  try {
    const response = await gmailGet(api, GMAIL_MESSAGES_URL, {
      params: { q: 'newer_than:10m', maxResults: 100 },
      timeout: 30_000,
    }, 'list');
    await checkResponse(response, 'list');
    const { messages } = await response.json() as { messages?: GmailMessage[] };
    return new Set((messages || []).map((message) => message.id).filter(Boolean));
  } finally {
    await api.dispose();
  }
}

export async function readLatestOtp({
  notBefore = Date.now(),
  timeoutMs = OTP_TIMEOUT_MS,
  ignoredMessageIds,
  allowClockSkew = false,
}: {
  notBefore?: number;
  timeoutMs?: number;
  ignoredMessageIds?: Set<string>;
  allowClockSkew?: boolean;
} = {}): Promise<string> {
  const email = await findLatestMessage({
    query: 'newer_than:10m',
    notBefore,
    timeoutMs,
    requiredText: new RegExp(OTP_MAIL_TEXT, 'i'),
    otpOnly: true,
    ignoredMessageIds,
    allowClockSkew,
  });
  if (!email.otp) throw new Error('Gmail returned an OTP email without an OTP value.');
  return email.otp;
}

export async function readLatestEmail({
  notBefore = Date.now(),
  timeoutMs = Number(process.env.OTP_TIMEOUT_MS || 90000),
  query = 'newer_than:10m',
  requiredText,
  allowClockSkew = false,
}: {
  notBefore?: number;
  timeoutMs?: number;
  query?: string;
  requiredText?: RegExp;
  allowClockSkew?: boolean;
} = {}): Promise<EmailMessage> {
  return findLatestMessage({ query, notBefore, timeoutMs, requiredText, allowClockSkew });
}

