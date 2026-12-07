const { expect } = require('@playwright/test');
const { SignUpPage } = require('../pages/signUpPage');
const { LoginPage } = require('../pages/loginPage');
const { AdminUsersPage } = require('../pages/adminUsersPage');
const { DepositPage } = require('../pages/depositPage');
const { getAuthenticatedGmailAddress } = require('../utils/readMail');

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in the project .env before running the assignment.`);
  return value;
}

async function createAgentData({ useConfiguredEmail = true } = {}) {
  const suffix = Date.now().toString();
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
    name: process.env.AGENT_NAME || `QA Agent ${suffix.slice(-7)}`,
    email: configuredAgentEmail || `${localPart}+dmoney${suffix}@${domain}`,
    password: requiredEnv('AGENT_PASSWORD'),
    newPassword: requiredEnv('AGENT_NEW_PASSWORD'),
    phone: `01${suffix.slice(-9).padStart(9, '0')}`,
    nid: suffix.slice(-13),
  };
}

async function resolveCustomerPhone(page) {
  if (process.env.CUSTOMER_PHONE) return process.env.CUSTOMER_PHONE;
  const customerEmail = requiredEnv('CUSTOMER_EMAIL');
  return new AdminUsersPage(page).getCustomerPhone(customerEmail);
}

async function registerAndReviewAgent(page, { useConfiguredEmail = true } = {}) {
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

async function activateScenarioAgent(page, state) {
  await new AdminUsersPage(page).activateUser(state.registeredEmail);
  await new AdminUsersPage(page).logout();
}

async function fundScenarioAgent(page, state) {
  const systemLogin = new LoginPage(page);
  await systemLogin.login(state.systemEmail, state.systemPassword, { requireOtp: false });
  const systemDeposit = await new DepositPage(page).deposit('SYSTEM', state.agent.phone, 2000);
  await new DepositPage(page).logout();
  return systemDeposit;
}

module.exports = {
  activateScenarioAgent,
  createAgentData,
  fundScenarioAgent,
  registerAndReviewAgent,
  requiredEnv,
  resolveCustomerPhone,
};
