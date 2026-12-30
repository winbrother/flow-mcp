#!/usr/bin/env node
// Read-only, 0-credit live UI probe for Google Flow over CDP (127.0.0.1:9333).
// Maps home page, project grid, settings popovers (Image & Video), Agent settings,
// pickers, tile menus, Image Editor, Video Editor, New Character, and Tools.
import { chromium } from "playwright-core";

const CDP_URL = process.env.FLOW_CDP_URL || "http://127.0.0.1:9333";

function section(title) {
  console.log(`\n==================== ${title} ====================`);
}

async function safeAria(locator, maxLen = 2500) {
  try {
    if (!(await locator.isVisible({ timeout: 2000 }).catch(() => false))) return "(not visible)";
    const snap = await locator.ariaSnapshot();
    return snap.length > maxLen ? `${snap.slice(0, maxLen)}\n... [truncated ${snap.length - maxLen} chars]` : snap;
  } catch (err) {
    return `(error: ${err.message.split("\n")[0]})`;
  }
}

const browser = await chromium.connectOverCDP(CDP_URL);
const ctx = browser.contexts()[0];
const page = ctx.pages().find((p) => p.url().includes("flow.google.com")) || ctx.pages()[0];
if (!page) {
  console.error("No open Flow tab found on CDP", CDP_URL);
  process.exit(1);
}
page.setDefaultTimeout(6000);

const startUrl = page.url();
let projectUrl = startUrl.match(/^https:\/\/[^/]+\/project\/[0-9a-f-]{36}/i)?.[0] ?? null;

try {
  // 1. HOME PAGE
  section("1. HOME PAGE");
  await page.goto("https://flow.google.com/?hl=en", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2000);
  console.log("URL:", page.url());
  console.log("Banners:", await safeAria(page.getByRole("region", { name: "Promotional banner" }), 1200));
  console.log("Tabs:", await safeAria(page.getByRole("tablist").first(), 600));
  const projectsTab = page.getByRole("tab", { name: "Projects", exact: true }).first();
  if (await projectsTab.isVisible().catch(() => false)) {
    await projectsTab.click();
    await page.waitForTimeout(800);
  }
  const homeInfo = await page.evaluate(() => {
    const cards = [...document.querySelectorAll("flow-project-card")];
    const firstHref = cards[0]?.querySelector('a[href*="/project/"]')?.getAttribute("href") ?? "";
    const firstTitle = cards[0]?.querySelector(".project-title-text")?.textContent?.trim() ?? "";
    return {
      newProjectBtn: !!document.querySelector('button[aria-label*="New project" i], button'),
      projectCardCount: cards.length,
      firstProject: firstHref ? { href: firstHref, title: firstTitle } : null,
      mainClass: document.querySelector("main")?.className ?? "",
    };
  });
  console.log("Projects tab DOM:", JSON.stringify(homeInfo, null, 2));
  if (!projectUrl && homeInfo.firstProject?.href) {
    projectUrl = `https://flow.google.com${homeInfo.firstProject.href}`;
  }
  if (!projectUrl) {
    console.log("No project available to inspect further.");
    process.exit(0);
  }

  // 2. PROJECT PAGE
  section("2. PROJECT PAGE");
  await page.goto(`${projectUrl}?hl=en`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  console.log("Media filters:", await safeAria(page.getByRole("group", { name: "Media filters" }), 800));
  console.log("Project navigation:", await safeAria(page.getByRole("navigation", { name: "Project navigation" }), 800));
  console.log("Prompt box:", await safeAria(page.locator("flow-base-prompt-box").first(), 800));

  // Account panel
  section("3. ACCOUNT PANEL");
  await page.getByRole("button", { name: "Account details" }).click();
  await page.waitForTimeout(600);
  console.log(await safeAria(page.getByRole("dialog", { name: "Account settings" }), 1200));
  await page.getByRole("button", { name: "Close account panel" }).click().catch(() => page.keyboard.press("Escape"));
  await page.waitForTimeout(400);

  // 4. SETTINGS POPOVER (IMAGE & VIDEO)
  const openSettings = async () => {
    const s = page.locator("flow-prompt-box-settings").first();
    if (!(await s.isVisible().catch(() => false))) {
      await page.locator("flow-base-prompt-box").getByRole("button", { name: "Settings trigger" }).click();
      await page.waitForTimeout(500);
    }
    return s;
  };

  section("4. SETTINGS POPOVER — IMAGE");
  const settings = await openSettings();
  await settings.getByRole("radio", { name: /Image/i }).first().click().catch(() => {});
  await page.waitForTimeout(400);
  console.log(await safeAria(settings, 1500));

  const arBtn = settings.getByRole("button", { name: /^Aspect ratio/i }).first();
  if (await arBtn.isVisible().catch(() => false)) {
    await arBtn.click();
    await page.waitForTimeout(400);
    console.log("Image aspect ratio menu:\n" + (await safeAria(page.getByRole("menu").last(), 1200)));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  }
  await openSettings();
  await settings.getByRole("button", { name: /Select model/i }).first().click();
  await page.waitForTimeout(400);
  console.log("Image models menu:\n" + (await safeAria(page.getByRole("menu").last(), 800)));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  section("5. SETTINGS POPOVER — VIDEO");
  await openSettings();
  await settings.getByRole("radio", { name: /Video/i }).first().click();
  await page.waitForTimeout(500);
  console.log(await safeAria(settings, 1500));
  await settings.getByRole("button", { name: /Select model/i }).first().click();
  await page.waitForTimeout(400);
  console.log("Video models menu:\n" + (await safeAria(page.getByRole("menu").last(), 800)));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  await openSettings();
  await settings.getByRole("radio", { name: /Image/i }).first().click().catch(() => {});
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // 6. FLOW AGENT SETTINGS
  section("6. FLOW AGENT SETTINGS");
  const agentBtn = page.locator("flow-base-prompt-box").getByRole("button", { name: /^(?:Flow )?Agent$/i }).first();
  if ((await agentBtn.getAttribute("aria-pressed").catch(() => null)) !== "true") {
    await agentBtn.click();
    await page.waitForTimeout(600);
  }
  await page.locator("flow-base-prompt-box").getByRole("button", { name: /^(?:Agent )?Settings$/i }).click();
  await page.waitForTimeout(500);
  const ap = page.locator("flow-agent-panel").first();
  console.log("Agent panel:\n" + (await safeAria(ap, 1500)));
  const imgDef = ap.getByRole("button", { name: /^Image defaults/i });
  if (await imgDef.isVisible().catch(() => false)) {
    await imgDef.click();
    await page.waitForTimeout(400);
    console.log("Agent Image defaults:\n" + (await safeAria(ap, 1200)));
    await ap.getByRole("button", { name: "Back", exact: true }).click({ force: true });
    await page.waitForTimeout(400);
  }
  const vidDef = ap.getByRole("button", { name: /^Video defaults/i });
  if (await vidDef.isVisible().catch(() => false)) {
    await vidDef.click();
    await page.waitForTimeout(400);
    console.log("Agent Video defaults:\n" + (await safeAria(ap, 1200)));
    await ap.getByRole("button", { name: "Back", exact: true }).click({ force: true });
    await page.waitForTimeout(400);
  }
  await ap.getByRole("button", { name: "Back", exact: true }).click({ force: true }).catch(() => {});
  await page.waitForTimeout(400);
  if ((await agentBtn.getAttribute("aria-pressed").catch(() => null)) === "true") {
    await agentBtn.click();
    await page.waitForTimeout(400);
  }

  // 7. ADD MEDIA & INGREDIENTS PICKER
  section("7. ADD MEDIA MENU & INGREDIENTS PICKER");
  await page.getByRole("button", { name: "Add media menu" }).click();
  await page.waitForTimeout(400);
  console.log("Add media menu:\n" + (await safeAria(page.getByRole("menu").last(), 600)));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  await page.locator("flow-base-prompt-box").getByRole("button", { name: "Add ingredients to the prompt box" }).click();
  await page.waitForTimeout(600);
  console.log("Ingredients tabs:\n" + (await safeAria(page.getByRole("tablist", { name: "Category navigation" }), 600)));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // 8. IMAGE TILE MENU & IMAGE EDITOR
  section("8. IMAGE TILE & IMAGE EDITOR");
  await page.getByRole("group", { name: "Media filters" }).getByRole("button", { name: "Images", exact: true }).click().catch(() => {});
  await page.waitForTimeout(1000);
  const imgTile = page.locator("flow-grid-tile-container").first();
  if (await imgTile.isVisible().catch(() => false)) {
    await imgTile.click({ button: "right" });
    await page.waitForTimeout(400);
    console.log("Image tile menu:\n" + (await safeAria(page.getByRole("menu").last(), 800)));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await imgTile.click();
    await page.waitForTimeout(1800);
    console.log("Image editor URL:", page.url());
    console.log("Image stage actions:", await safeAria(page.getByRole("group", { name: "Image stage actions" }), 400));
    const editBtn = page.getByRole("group", { name: "Image stage actions" }).getByRole("button", { name: "Edit", exact: true }).first();
    if (await editBtn.isVisible().catch(() => false)) {
      await editBtn.click();
      await page.waitForTimeout(600);
      console.log("Image edit prompt box:\n" + (await safeAria(page.locator("flow-base-prompt-box").first(), 600)));
    }
    await page.goto(`${projectUrl}?hl=en`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
  }

  // 9. VIDEO TILE & VIDEO EDITOR
  section("9. VIDEO TILE & VIDEO EDITOR");
  await page.getByRole("group", { name: "Media filters" }).getByRole("button", { name: "Videos", exact: true }).click().catch(() => {});
  await page.waitForTimeout(1000);
  const vidTile = page.locator("flow-grid-tile-container").first();
  if (await vidTile.isVisible().catch(() => false)) {
    await vidTile.click({ button: "right" });
    await page.waitForTimeout(400);
    console.log("Video tile menu:\n" + (await safeAria(page.getByRole("menu").last(), 800)));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await vidTile.click();
    await page.waitForTimeout(3500);
    console.log("Video editor URL:", page.url());
    console.log("Skip to next clip disabled:", await page.getByRole("button", { name: "Skip to next clip" }).isDisabled().catch(() => "missing"));
    console.log("Save frame visible:", await page.getByRole("button", { name: "Save frame" }).isVisible().catch(() => false));
    console.log("Video edit textbox:", await safeAria(page.getByRole("textbox", { name: /edit this video/i }), 300));
    await page.goto(`${projectUrl}?hl=en`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
  }

  // 10. NEW CHARACTER & TOOLS
  section("10. NEW CHARACTER & TOOLS");
  await page.goto(`${projectUrl}/character?hl=en`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  console.log("Character composer URL:", page.url());
  console.log("Character controls:", {
    describeBox: await page.getByRole("textbox", { name: /Describe your character/i }).isVisible().catch(() => false),
    addIngredients: await page.getByRole("button", { name: "Add ingredients to the prompt box" }).isVisible().catch(() => false),
    upload: await page.getByRole("button", { name: "Upload", exact: true }).isVisible().catch(() => false),
    addFromProject: await page.getByRole("button", { name: "Add from project", exact: true }).isVisible().catch(() => false),
  });

  await page.goto(`${projectUrl}/tools?hl=en`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  const headings = await page.locator("main h1, main h2").allInnerTexts().catch(() => []);
  console.log("Tools headings:", headings);
} finally {
  // Always restore the project grid in All media with Agent off.
  if (projectUrl) {
    await page.goto(`${projectUrl}?hl=en`, { waitUntil: "domcontentloaded" }).catch(() => {});
    await page.waitForTimeout(1000);
  }
  await browser.close();
}
