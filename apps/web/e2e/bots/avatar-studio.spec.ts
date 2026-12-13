import { expect, test } from "@playwright/test";
import { captureScreenshot, completeOnboarding, openBotPanel, signup } from "../helpers/helpers";

test("bot settings open Avatar Studio on the Bot tab", async ({ page }, testInfo) => {
  const stamp = Date.now();
  await signup(page, `avatar-studio-${stamp}@rakazo.test`, "password12", "Avatar Studio");
  await completeOnboarding(page);
  await page.goto("/app");
  await page.waitForURL(/\/app\/[^/]+$/);

  await page.getByTestId("bot-settings-trigger").click();
  const settings = page.getByTestId("bot-settings");
  await expect(settings).toBeVisible();

  await settings.getByTestId("avatar-studio-trigger").click();
  const studio = page.getByTestId("avatar-studio");
  await expect(studio).toBeVisible();
  await expect(studio.getByText("Avatar Studio", { exact: true })).toBeVisible();
  await expect(studio.getByRole("tab", { name: "Bot", exact: true })).toBeVisible();
  await expect(studio.getByRole("tab", { name: "Upload", exact: true })).toBeVisible();
  await expect(studio.getByTestId("avatar-studio-bot-tab")).toBeVisible();

  const preview = studio.getByTestId("avatar-studio-preview");
  const organicAvatar = preview.locator(".rakazo-organic-avatar");
  const styles = studio.getByTestId("bot-style-picker");
  await expect(styles.getByRole("button", { name: "Original", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const ownShape = studio.getByRole("button", { name: "Own shape", exact: true });
  const wedge = studio.getByRole("button", { name: "wedge", exact: true });
  await expect(ownShape).toHaveAttribute("aria-pressed", "true");
  await expect(wedge).toHaveAttribute("aria-pressed", "false");

  await wedge.click();
  await expect(wedge).toHaveAttribute("aria-pressed", "true");
  await expect(ownShape).toHaveAttribute("aria-pressed", "false");
  await expect(preview.locator(".rakazo-shape-avatar")).toBeVisible();

  await ownShape.click();
  await expect(ownShape).toHaveAttribute("aria-pressed", "true");
  await expect(wedge).toHaveAttribute("aria-pressed", "false");
  await expect(organicAvatar).toBeVisible();

  await studio.getByRole("button", { name: "Color #FFAF38" }).click();
  await expect(ownShape).toHaveAttribute("aria-pressed", "true");
  await expect(wedge).toHaveAttribute("aria-pressed", "false");

  await wedge.click();
  await studio.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(ownShape).toHaveAttribute("aria-pressed", "true");
  await expect(wedge).toHaveAttribute("aria-pressed", "false");
  await expect(organicAvatar).toBeVisible();

  await captureScreenshot(page, testInfo, "avatar-studio-bot-tab");
  const styleSaved = page.waitForResponse(
    (response) =>
      response.url().includes("/rpc/bots/update") &&
      response.ok() &&
      response.request().postDataJSON()?.json?.avatarSet === "rakazo",
  );
  await styles.getByRole("button", { name: "BondBot", exact: true }).click();
  await expect(preview.locator(".rakazo-logo-avatar")).toBeVisible();
  await styleSaved;
  await studio.getByRole("button", { name: "Done", exact: true }).click();
  await page.reload();
  await openBotPanel(page);
  await page.getByTestId("bot-settings").getByTestId("avatar-studio-trigger").click();
  await expect(
    page.getByTestId("avatar-studio").getByRole("button", { name: "BondBot", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await captureScreenshot(page, testInfo, "avatar-studio-rakazo-set");
});
