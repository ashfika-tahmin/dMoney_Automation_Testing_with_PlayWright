import { expect } from '@playwright/test';
import { BasePage } from './basePage';

export interface AgentRegistrationData {
  name: string;
  email: string;
  password: string;
  newPassword: string;
  phone: string;
  nid: string;
}

export class SignUpPage extends BasePage {
  async waitForRegistrationFeedback(): Promise<{ type?: 'alert' | 'otp'; message?: string }> {
    const feedback = await this.page.waitForFunction(() => {
      const alert = document.querySelector('[role="alert"]');
      if (alert) return { type: 'alert', message: (alert as HTMLElement).innerText.trim() };
      if (document.querySelector('input[maxlength="4"]')) return { type: 'otp' };
      return false;
    }, null, { timeout: 10000 });

    return await feedback.jsonValue() as { type?: 'alert' | 'otp'; message?: string };
  }

  async registerAgent(agent: AgentRegistrationData): Promise<{
    email: string;
    successMessage?: string;
    created: boolean;
    alreadyRegistered: boolean;
  }> {
    await this.open('/register');
    await this.page.getByLabel('Full Name').fill(agent.name);
    await this.page.getByLabel('Email Address').fill(agent.email);
    await this.page.getByLabel('Password').fill(agent.password);
    await this.page.getByLabel('Phone Number').fill(agent.phone);
    await this.page.getByLabel('National ID (NID)').fill(agent.nid);
    await this.chooseMuiOption('Account Type (Role)', /Agent/i);

    const startedAt = Date.now();
    const createAccount = this.page.getByRole('button', { name: /Create Account/i });
    await expect(createAccount).toBeEnabled();
    await createAccount.click();

    let feedback = await this.waitForRegistrationFeedback();
    if (feedback.type === 'otp') {
      const otpCompleted = await this.completeOtpIfShown(startedAt);
      if (!otpCompleted) throw new Error('Registration requested an OTP but no OTP field was available.');
      feedback = await this.waitForRegistrationFeedback();
    }

    const success = /Registration successful|account.*pending|success/i.test(feedback.message || '');
    const alreadyRegistered = /already exists|already registered/i.test(feedback.message || '');
    if (!success && !alreadyRegistered) {
      throw new Error(`Agent registration failed for ${agent.email}: ${feedback.message || 'No success message was returned.'}`);
    }

    return {
      email: agent.email,
      successMessage: feedback.message,
      created: success,
      alreadyRegistered,
    };
  }
}

