import { expect, type Page } from '@playwright/test';
import { SignUpPage, type AgentRegistrationData } from '../pages/signUpPage';
import { LoginPage } from '../pages/loginPage';
import { AdminUsersPage } from '../pages/adminUsersPage';
import { DepositPage } from '../pages/depositPage';
import { getAuthenticatedGmailAddress } from '../utils/readMail';

export interface ScenarioAgent extends AgentRegistrationData {}

export interface ScenarioState {
  agent: ScenarioAgent;
  registeredEmail: string;
  customerPhone: string;
  registration: {
    email: string;
    successMessage?: string;
    created: boolean;
    alreadyRegistered: boolean;
  };
  registrationMessage?: string;
  initialStatus: string;
  adminEmail: string;
  adminPassword: string;
  systemEmail: string;
  systemPassword: string;
  systemDeposit?: { transactionId: string; fromPhone: string; toPhone: string; amount: number };
}

export function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in the project .env before running the assignment.`);
  return value;
}

export async function createAgentData(
  { useConfiguredEmail = true }: { useConfiguredEmail?: boolean } = {},
): Promise<ScenarioAgent> {
  const suffix = Date.now().toString();
  const emailSuffix = suffix.slice(-4).padStart(4, '0');
  const configuredAgentEmail = useConfiguredEmail ? process.env.AGENT_EMAIL : '';
  const gmail = process.env.TEST_GMAIL_ADDRESS
    || process.env.GMAIL_USER
    || process.env.AGENT_EMAIL
    || await getAuthenticatedGmailAddress();
  const [localPart, domain] = gmail.split('@');
  if (!localPart || domain?.toLowerCase() !== 'gmail.com') {
    throw new Error('The configured or OAuth-authenticated Gmail account must be a Gmail address for +alias registration.');
  }

  return {
    name: process.env.AGENT_NAME || 'Agen1',
    email: configuredAgentEmail || `${localPart}+${emailSuffix}@${domain}`,
    password: requiredEnv('AGENT_PASSWORD'),
    newPassword: requiredEnv('AGENT_NEW_PASSWORD'),
    phone: `01${suffix.slice(-9).padStart(9, '0')}`,
    nid: suffix.slice(-13),
  };
}

export async function resolveCustomerPhone(page: Page): Promise<string> {
  if (process.env.CUSTOMER_PHONE) return process.env.CUSTOMER_PHONE;
  const customerEmail = requiredEnv('CUSTOMER_EMAIL');
  return new AdminUsersPage(page).getCustomerPhone(customerEmail);
}

export async function registerAndReviewAgent(
  page: Page,
  { useConfiguredEmail = true }: { useConfiguredEmail?: boolean } = {},
): Promise<ScenarioState> {
  const agent = await createAgentData({ useConfiguredEmail });
  const adminEmail = requiredEnv('ADMIN_EMAIL');
  const adminPassword = requiredEnv('ADMIN_PASSWORD');
  const systemEmail = requiredEnv('SYSTEM_EMAIL');
  const systemPassword = requiredEnv('SYSTEM_PASSWORD');

  const registration = await new SignUpPage(page).registerAgent(agent);
  const registeredEmail = registration.email;
  const adminLogin = new LoginPage(page);
  await adminLogin.login(adminEmail, adminPassword, { requireOtp: false });
  await adminLogin.assertDashboardRole('Admin');

  const adminUsers = new AdminUsersPage(page);
  const initialStatus = await adminUsers.getStatus(registeredEmail);
  const userRow = await adminUsers.findUserByEmail(registeredEmail);
  await expect(userRow).toContainText(agent.name);
  await expect(userRow.locator('td').nth(5)).toHaveText('Agent');
  agent.phone = (await userRow.locator('td').nth(3).innerText()).trim();
  if (!agent.phone) throw new Error(`Agent ${registeredEmail} has no phone number in the Admin User List.`);
  const customerPhone = await resolveCustomerPhone(page);
  return {
    agent,
    registeredEmail,
    customerPhone,
    registration,
    registrationMessage: registration.successMessage,
    initialStatus,
    adminEmail,
    adminPassword,
    systemEmail,
    systemPassword,
  };
}

export async function activateScenarioAgent(page: Page, state: ScenarioState): Promise<void> {
  await new AdminUsersPage(page).activateUser(state.registeredEmail);
  await new AdminUsersPage(page).logout();
}

export async function fundScenarioAgent(
  page: Page,
  state: ScenarioState,
): Promise<{ transactionId: string; fromPhone: string; toPhone: string; amount: number }> {
  const systemLogin = new LoginPage(page);
  await systemLogin.login(state.systemEmail, state.systemPassword, { requireOtp: false });
  const systemDeposit = await new DepositPage(page).deposit('SYSTEM', state.agent.phone, 2000);
  await new DepositPage(page).logout();
  return systemDeposit;
}

