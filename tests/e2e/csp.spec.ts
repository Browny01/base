import { expect, test } from "@playwright/test";

test("production build ships a CSP that the app runs under without violations", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && problems.push(m.text()));
  await page.goto("/");
  await expect(page.locator(".sidebar")).toBeVisible();

  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("object-src 'none'");
  // Inline script is allowed by hash only.
  expect(csp).toMatch(/script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/);
  expect(csp).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/);

  // The theme script (the one inline script) still ran under the policy.
  await expect(page.locator("html")).toHaveAttribute("data-theme", /dark|light/);
  // Injected inline script must be blocked.
  const ran = await page.evaluate(() => {
    const s = document.createElement("script");
    s.textContent = "window.__cspBypass = true";
    document.head.appendChild(s);
    return (window as unknown as { __cspBypass?: boolean }).__cspBypass === true;
  });
  expect(ran).toBe(false);
  expect(problems.filter((p) => !/(Refused to execute|Executing) inline script/.test(p))).toEqual([]);
});
