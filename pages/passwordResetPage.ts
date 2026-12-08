import { expect } from '@playwright/test';
import { BasePage } from './basePage';
import { readLatestEmail } from '../utils/readMail';

export function resetUrlFromEmail(body: string, portalUrl: string): string {
  const match = body.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) throw new Error('Password reset email did not contain a reset URL.');
  const resetUrl = new URL(match[0].replace(/[).,]+$/, ''));
  const portal = new URL(portalUrl);
  return new URL(`${resetUrl.pathname}${resetUrl.search}${resetUrl.hash}`, portal).toString();
}

export class PasswordResetPage extends BasePage {
  async resetPassword(email: string, newPassword: string): Promise<void> {
    await this.open('/forgot-password');
    await this.page.getByLabel('Email or Phone Number').fill(email);
    const requestedAt = Date.now();
    await this.page.getByRole('button', { name: /Send Reset Link/i }).click();
    await expect(this.page.getByRole('alert')
      .filter({ hasText: /reset link has been sent|sent to your registered/i })).toBeVisible();

    const emailMessage = await readLatestEmail({
      notBefore: requestedAt,
      query: `to:${email} newer_than:10m`,
      requiredText: /password.{0,30}reset|reset.{0,30}password|reset link/i,
      allowClockSkew: true,
    });
    const portalUrl = process.env.PORTAL_URL || 'https://dmoneyportal.roadtocareer.net';
    await this.page.goto(resetUrlFromEmail(emailMessage.body, portalUrl));
    await this.page.getByRole('textbox', { name: 'New Password', exact: true }).fill(newPassword);
    await this.page.getByRole('textbox', { name: 'Confirm New Password', exact: true }).fill(newPassword);
    const resetStartedAt = Date.now();
    await this.page.getByRole('button', { name: /Reset Password/i }).click();
    await this.completeOtpIfShown(resetStartedAt);
    await expect(this.page.getByRole('alert')
      .filter({ hasText: /password has been reset successfully|reset successfully/i })).toBeVisible();
  }

  async rejectMismatchedPasswords(email: string, newPassword: string, confirmationPassword: string): Promise<void> {
    await this.open('/forgot-password');
    await this.page.getByLabel('Email or Phone Number').fill(email);
    const requestedAt = Date.now();
    await this.page.getByRole('button', { name: /Send Reset Link/i }).click();
    await expect(this.page.getByRole('alert')
      .filter({ hasText: /reset link has been sent|sent to your registered/i })).toBeVisible();

    const emailMessage = await readLatestEmail({
      notBefore: requestedAt,
      query: `to:${email} newer_than:10m`,
      requiredText: /password.{0,30}reset|reset.{0,30}password|reset link/i,
      allowClockSkew: true,
    });
    const portalUrl = process.env.PORTAL_URL || 'https://dmoneyportal.roadtocareer.net';
    await this.page.goto(resetUrlFromEmail(emailMessage.body, portalUrl));
    await this.page.getByRole('textbox', { name: 'New Password', exact: true }).fill(newPassword);
    await this.page.getByRole('textbox', { name: 'Confirm New Password', exact: true }).fill(confirmationPassword);
    await this.page.getByRole('button', { name: /Reset Password/i }).click();
    await expect(this.page.getByRole('alert')
      .filter({ hasText: /passwords?.{0,30}(?:match|same)|(?:match|same).{0,30}password/i })).toBeVisible();
  }
}

