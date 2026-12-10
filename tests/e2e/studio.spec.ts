import { expect, test } from '@playwright/test';

test.describe('mcpui Live Host Studio - Full End-to-End Verification', () => {
  test('exercises all 5 MCP Apps, aux-pane, model context pills, slash commands, security probes, and responsive reflow', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // 1. Verify initial FinOps 3-Way Invoice Audit app inside strict sandbox="allow-scripts"
    const firstIframe = page.locator('iframe[sandbox="allow-scripts"]').first();
    await expect(firstIframe).toBeVisible();
    expect(await firstIframe.getAttribute('sandbox')).toBe('allow-scripts');

    const invoiceFrame = page.frameLocator('iframe[sandbox="allow-scripts"]').first();
    await expect(invoiceFrame.locator('#inv-title')).toContainText('INV-9042');
    await expect(page.getByText('ui/initialize').first()).toBeVisible();

    // Test ui/update-model-context (Attach to Prompt pill) + slash command
    await invoiceFrame.locator('#btn-attach-inv').click();
    await expect(page.locator('.context-pill').first()).toContainText('Invoice INV-9042');

    // Approve invoice inside iframe -> verify server mutation and chat turn
    await invoiceFrame.locator('#btn-approve').click();
    await expect(invoiceFrame.locator('#inv-status')).toHaveText('APPROVED');
    await expect(page.getByText('[approve_invoice]').first()).toBeVisible();

    // 2. Switch host theme live -> verify host-context-changed notification
    await page.getByRole('button', { name: 'Editorial Light' }).click();
    await expect(page.locator('.studio-shell')).toHaveAttribute('data-host-theme', 'editorial-light');
    await expect(page.getByText('ui/notifications/host-context-changed').first()).toBeVisible();
    await page.getByRole('button', { name: 'Dark Tech' }).click();

    // 3. Use slash command /cohorts with attached model context pill
    await page.locator('#chat-prompt-input').fill('/');
    await expect(page.getByRole('listbox', { name: 'Slash commands' })).toBeVisible();
    await page.getByRole('button', { name: '/cohorts SQL Cohorts' }).click();

    const sqlFrame = page.frameLocator('iframe[sandbox="allow-scripts"]').nth(1);
    await expect(sqlFrame.locator('#sql-count')).toContainText('5 cohorts');
    await expect(page.getByText('Context: Invoice INV-9042').first()).toBeVisible();
    await sqlFrame.getByRole('button', { name: 'Drill Down' }).first().click();
    await expect(page.getByText('[query_cohort_breakdown]').first()).toBeVisible();

    // 4. Dock SQL Cohort Explorer to Aux Pane and return inline
    await page.getByRole('button', { name: 'Dock to Aux Pane' }).nth(1).click();
    await expect(page.getByRole('region', { name: 'Docked Aux Pane' })).toBeVisible();
    await page.getByRole('button', { name: 'Return Inline' }).first().click();
    await expect(page.getByRole('region', { name: 'Docked Aux Pane' })).toHaveCount(0);

    // 5. Launch Appointments (App #3) and reserve a slot
    await page.getByRole('button', { name: 'Appointments' }).click();
    const calFrame = page.frameLocator('iframe[sandbox="allow-scripts"]').nth(2);
    await expect(calFrame.locator('#cal-slots button:not(:disabled)').first()).toBeVisible();
    await calFrame.locator('#cal-slots button:not(:disabled)').first().click();
    await calFrame.locator('#btn-book').click();
    await expect(calFrame.locator('#cal-status')).toHaveText('BOOKED');
    await expect(page.getByText('[book_appointment]').first()).toBeVisible();

    // 6. Launch PR Security Diff Reviewer (App #4) and approve PR
    await page.getByRole('button', { name: 'PR Diff Review' }).click();
    const prFrame = page.frameLocator('iframe[sandbox="allow-scripts"]').nth(3);
    await expect(prFrame.locator('#pr-title')).toContainText('#42');
    await prFrame.locator('#btn-pr-approve').click();
    await expect(prFrame.locator('#pr-status')).toHaveText('APPROVED');
    await expect(page.getByText('[submit_pr_review]').first()).toBeVisible();

    // 7. Security Bench: execute all 5 probes (-32003, -32005, -32004, -32602) + isolation probe
    await page.getByRole('tab', { name: 'Security Bench' }).click();
    await page.getByRole('button', { name: 'Test Unauthorized Tool (-32003)' }).click();
    await page.getByRole('button', { name: 'Test Forged Nonce (-32003)' }).click();
    await page.getByRole('button', { name: 'Test __proto__ Payload (-32005)' }).click();
    await page.getByRole('button', { name: 'Test javascript: URI (-32004)' }).click();
    await page.getByRole('button', { name: 'Test Invalid Params (-32602)' }).click();

    await expect(page.getByText('Blocked -32003').first()).toBeVisible();
    await expect(page.getByText('Blocked -32005').first()).toBeVisible();
    await expect(page.getByText('Blocked -32004').first()).toBeVisible();
    await expect(page.getByText('Blocked -32602').first()).toBeVisible();

    await page.getByRole('button', { name: 'Run In-Iframe Isolation Check' }).click();
    await expect(prFrame.locator('#sandbox-probe-banner')).toContainText('parentDOMBlocked=true');
    await expect(prFrame.locator('#sandbox-probe-banner')).toContainText('cookiesIsolated=true');

    // 8. Source & CSP tab shows injected default-src 'none' policy and hardened source
    await page.getByRole('tab', { name: 'Source & CSP' }).click();
    await expect(page.getByText("default-src 'none'").first()).toBeVisible();

    // 9. Custom Schema Builder live preview + mount
    await page.getByRole('tab', { name: 'Custom Schema Builder' }).click();
    await expect(page.getByText('Live Sandboxed Preview')).toBeVisible();
    await page.getByRole('button', { name: 'Release Gate Form' }).click();
    await expect(page.getByText('Layout: table-editor').first()).toBeVisible();
    await page.getByRole('button', { name: 'Mount in Chat Simulator' }).click();
    await expect(page.getByText('ui://ops/release-gate').first()).toBeVisible();

    // 10. URL deep-linking support
    await page.goto('/?app=schedule&theme=editorial-light&viewport=tablet');
    await expect(page.locator('.studio-shell')).toHaveAttribute('data-host-theme', 'editorial-light');
    await expect(page.locator('.host-stage-viewport')).toHaveClass(/vp-tablet/);
    await expect(page.getByText('ui://booking/review-scheduler').first()).toBeVisible();

    // 11. Responsive layout & no button wrapping across 1440px, 768px, 375px, 320px
    for (const vp of [
      { width: 1440, height: 900 },
      { width: 768, height: 900 },
      { width: 375, height: 812 },
      { width: 320, height: 700 },
    ]) {
      await page.setViewportSize(vp);
      const metrics = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
        const buttons = Array.from(document.querySelectorAll('button.ui-btn'));
        const wrappedButtons = buttons
          .filter((btn) => {
            const rect = btn.getBoundingClientRect();
            const style = getComputedStyle(btn);
            return rect.height > 46 && style.whiteSpace !== 'nowrap';
          })
          .map((b) => b.textContent?.trim());
        return { overflow, wrappedButtons };
      });
      expect(metrics.overflow, `Horizontal overflow at ${vp.width}px`).toBe(false);
      expect(metrics.wrappedButtons, `Wrapped buttons at ${vp.width}px`).toEqual([]);
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
