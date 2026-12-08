import { expect } from '@playwright/test';
import { BasePage } from './basePage';
import { getRecentOtpMessageIds } from '../utils/readMail';

export class LoginPage extends BasePage {
  async login(email: string, password: string, { requireOtp = true }: { requireOtp?: boolean } = {}): Promise<string> {
    await this.open('/login');
    await this.page.getByLabel('Email or Phone Number').fill(email);
    await this.page.getByLabel('Password').fill(password);

    const otpBaseline = requireOtp ? await getRecentOtpMessageIds() : undefined;
    const startedAt = Date.now();
    await this.page.getByRole('button', { name: /Login/i }).click();

    if (requireOtp) {
      await this.completeOtpIfShown(startedAt, {
        required: true,
        otpBaseline,
      });
    }
    await expect(this.page).toHaveURL(/\/profile(?:\?|$)/, { timeout: 15000 });
    const dashboardRole = this.page.getByText(/Dashboard$/, { exact: false }).first();
    await expect(dashboardRole).toBeVisible();
    return dashboardRole.innerText();
  }

  async loginExpectingFailure(email: string, password: string): Promise<void> {
    await this.open('/login');
    await this.page.getByLabel('Email or Phone Number').fill(email);
    await this.page.getByLabel('Password').fill(password);
    await this.page.getByRole('button', { name: /Login/i }).click();
    await expect(this.page.getByRole('alert')
      .filter({ hasText: /Login failed|correct email|password/i })).toBeVisible();
  }
}

