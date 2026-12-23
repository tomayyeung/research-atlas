import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { join } from "node:path";

config({ path: ".env.local", quiet: true });

const DEMO = { email: "demo@researchatlas.local", password: "research-atlas-demo" };

async function signUp(page: Page, email: string) {
  await page.goto("/signup");
  await page.getByLabel("Name").fill("E2E Tester");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("e2e-password-123");
  await page.getByLabel("Confirm password").fill("e2e-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/library**");
}

/** Accounts this file signs up through the UI; afterAll deletes them and their files. */
const signedUp: string[] = [];

test.afterAll(async () => {
  if (!signedUp.length) return;
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false },
  });
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  for (const user of data?.users.filter((u) => u.email && signedUp.includes(u.email)) ?? []) {
    for (const bucket of ["pdfs", "figures"]) {
      const { data: folders } = await admin.storage.from(bucket).list(user.id);
      for (const folder of folders ?? []) {
        const { data: files } = await admin.storage.from(bucket).list(`${user.id}/${folder.name}`);
        const paths = (files ?? []).map((f) => `${user.id}/${folder.name}/${f.name}`);
        if (paths.length) await admin.storage.from(bucket).remove(paths);
      }
    }
    await admin.auth.admin.deleteUser(user.id);
  }
});

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/library**");
}

test("signed-out visitors are sent to the login page", async ({ page }) => {
  await page.goto("/library");
  await expect(page).toHaveURL(/\/login\?next=%2Flibrary/);
});

test("a session whose account no longer exists lands on the login page instead of looping", async ({ page }) => {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false },
  });
  const email = `e2e-stale-${Date.now().toString(36)}@example.test`;
  const password = "e2e-password-123";
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("no user");
  await signIn(page, email, password);

  // The account goes away (e.g. the demo account is reseeded) while the browser still has its cookies.
  expect((await admin.auth.admin.deleteUser(data.user.id)).error).toBeNull();
  // Count document loads (the bug was an endless /library → /login → /library reload loop).
  let loads = 0;
  page.on("request", (r) => r.isNavigationRequest() && r.frame() === page.mainFrame() && loads++);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await page.waitForTimeout(2000);
  expect(loads).toBeLessThanOrEqual(4); // "/", "/library", "/login" (plus one spare)
  await expect(page).toHaveURL(/\/login/);

  // The stale cookies were cleared, so signing in as someone else works normally.
  await signIn(page, DEMO.email, DEMO.password);
  await expect(page.locator("article").first()).toBeVisible();
});

test("new user: sign up, add a paper, create notes, set status and flags", async ({ page }) => {
  const email = `e2e-${Date.now().toString(36)}@example.test`;
  signedUp.push(email);

  // Sign up (open registration, email + password typed twice).
  await page.goto("/signup");
  await page.getByLabel("Name").fill("E2E Tester");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("e2e-password-123");
  await page.getByLabel("Confirm password").fill("e2e-password-124");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The passwords don't match" })).toBeVisible();
  await expect(page.getByText("Doesn't match the password above.")).toBeVisible();
  await expect(page).toHaveURL(/\/signup/);
  await page.getByLabel("Confirm password").fill("e2e-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/library**");
  await expect(page.getByText("Your library is empty")).toBeVisible();

  // Add a paper by hand, with a cover image and a tag.
  await page.getByRole("button", { name: "Add your first paper" }).click();
  const dialog = page.getByRole("dialog", { name: "Add paper" });
  await dialog.getByLabel("Title").fill("End-to-end testing of mitochondrial import in yeast");
  await dialog.getByLabel("Authors").fill("Tester, Erin\nQ. Bot");
  await dialog.getByLabel("Journal").fill("Journal of Tests");
  await dialog.getByLabel("Published").fill("2024-05-02");
  await dialog.getByLabel("DOI").fill(`10.9999/E2E.${Date.now()}`);
  // The cover image input (the dialog also has one for the PDF).
  await dialog.locator("#ap-cover").setInputFiles(join(process.cwd(), "supabase/seed-assets/covers/confocal.png"));
  // New accounts have only the Topic type; create "Organism" from the type menu.
  await dialog.getByRole("button", { name: "Tag type: Topic" }).click();
  await expect(page.getByRole("menuitemradio")).toHaveText(["Topic"]);
  await page.getByRole("menuitem", { name: "New tag type…" }).click();
  await dialog.getByLabel("New tag type name").fill("Organism");
  await dialog.getByRole("button", { name: "Create type" }).click();
  await expect(dialog.getByRole("button", { name: "Tag type: Organism" })).toBeVisible();
  const tagName = dialog.getByRole("combobox", { name: "Tag name" });
  await expect(tagName).toBeFocused();
  await tagName.fill("Yeast");
  await expect(page.getByRole("option", { name: /Create “Yeast”/ })).toBeVisible();
  await tagName.press("Enter");
  await expect(dialog.getByRole("list", { name: "Tags" }).getByText("Yeast")).toBeVisible();
  await dialog.getByRole("button", { name: "Add paper" }).click();

  // Lands on the new entry: Draft, no notes, cover present.
  await page.waitForURL("**/papers/**");
  await expect(page.getByRole("heading", { level: 1, name: /End-to-end testing/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Status: Draft/ })).toBeVisible();
  await expect(page.getByText("No notes for this paper yet")).toBeVisible();
  await expect(page.getByRole("img", { name: "Cover image" })).toBeVisible();
  await expect(page.getByText("Tester E., Bot Q.").or(page.getByText("Erin Tester, Q. Bot"))).toBeVisible();

  // Create notes from the template: the editor opens; back on the entry, the sections appear in
  // the outline, all empty.
  const entryUrl = page.url();
  await page.getByRole("button", { name: /Create notes/ }).click();
  await page.getByRole("menuitem", { name: /From template/ }).click();
  await page.waitForURL("**/edit");
  await page.goto(entryUrl);
  const outline = page.getByRole("navigation", { name: "On this page" });
  await expect(outline.getByRole("link", { name: /Research question/ })).toBeVisible();
  await expect(outline.getByRole("link")).toHaveCount(9);
  await expect(page.getByText("Nothing written yet.").first()).toBeVisible();

  // Status is manual.
  await page.getByRole("button", { name: /Status: Draft/ }).click();
  await page.getByRole("menuitem", { name: /In progress/ }).click();
  await expect(page.getByRole("button", { name: /Status: In progress/ })).toBeVisible();

  // Flags: the label says what the button does ("Star") until it's on ("Starred").
  await expect(page.getByRole("button", { name: "Recommend", exact: true, pressed: false })).toBeVisible();
  await page.getByRole("button", { name: "Star", exact: true, pressed: false }).click();
  await expect(page.getByRole("button", { name: "Starred", exact: true, pressed: true })).toBeVisible();

  // The Library reflects it.
  await page.getByRole("link", { name: "Back to library" }).click();
  await page.waitForURL("**/library**");
  const tile = page.locator("article", { hasText: "End-to-end testing" });
  await expect(tile.getByText("In progress")).toBeVisible();
  await expect(tile.getByRole("button", { name: "Unstar" })).toBeVisible();
  await expect(page.getByRole("radio", { name: /Starred/ })).toContainText("1");

  // Keyword filter (server-side full-text search).
  await page.getByPlaceholder("Filter by keyword").fill("mitochondrial import");
  await expect(page.getByText(/1 of 1 papers/)).toBeVisible();
  await page.getByPlaceholder("Filter by keyword").fill("no such words anywhere");
  await expect(page.getByText("No papers match these filters")).toBeVisible();
});

test("demo library: tiles, filters, detail panel and entry navigation", async ({ page }) => {
  await signIn(page, DEMO.email, DEMO.password);

  await expect(page.locator("article")).toHaveCount(12);
  await expect(page.getByText("12 papers · sorted by last modified")).toBeVisible();

  // Detail panel follows the selection.
  const panel = page.getByRole("complementary", { name: "Selected paper" });
  await page.locator("article", { hasText: "Wnt/β-catenin" }).click();
  await expect(panel.getByRole("heading", { name: /Wnt\/β-catenin/ })).toBeVisible();
  await expect(panel.getByText(/Key findings \(3\)/)).toBeVisible();

  // Quick flag + tag filters narrow the grid (client-side) and persist in the URL.
  await page.getByRole("radio", { name: /Recommended/ }).click();
  await expect(page.locator("article")).toHaveCount(3);
  await expect(page).toHaveURL(/flag=recommended/);
  await page.getByRole("radio", { name: /^All/ }).click();
  await page.getByRole("button", { name: /^Mitophagy 3$/ }).click();
  await expect(page.locator("article")).toHaveCount(3);
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(page.locator("article")).toHaveCount(12);

  // "Back to library" returns to the same filtered view.
  await page.getByRole("radio", { name: /Recommended/ }).click();
  await page.locator("article").first().dblclick();
  await page.waitForURL("**/papers/**");
  await page.getByRole("link", { name: "Back to library" }).click();
  await page.waitForURL("**/library?**");
  await expect(page).toHaveURL(/flag=recommended/);
  await expect(page.locator("article")).toHaveCount(3);
  await page.getByRole("radio", { name: /^All/ }).click();

  // Search reaches note text ("Brunello" only appears in the Lee 2023 notes).
  await page.getByPlaceholder("Filter by keyword").fill("Brunello");
  await expect(page.locator("article")).toHaveCount(1);
  await page.locator("article").first().dblclick();

  // Entry page: rendered notes, outline, highlights, previous/next.
  await page.waitForURL("**/papers/**");
  await expect(page.getByRole("heading", { level: 2, name: "Research question" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Original paper" }).getByText("Highlights")).toBeVisible();
  await expect(page.getByText("Paper 1 of 12")).toBeVisible();
  await expect(page.getByText("Previous", { exact: true })).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("link", { name: "Next" }).click();
  await expect(page.getByText("Paper 2 of 12")).toBeVisible();

  // The tag editor suggests the tags already used with the chosen type (without changing anything).
  await page.getByRole("button", { name: /Edit tags|Add tags/ }).click();
  const editor = page.getByRole("dialog");
  await editor.getByRole("button", { name: /^Tag type: Topic/ }).click();
  await expect(page.getByRole("menuitemradio")).toHaveText(["Topic", "Gene", "Pathway", "Organism", "Technique"]);
  // Choosing a type moves focus to the name box, which lists that type's tags right away.
  await page.getByRole("menuitemradio", { name: "Gene" }).click();
  const name = editor.getByRole("combobox", { name: "Tag name" });
  await expect(name).toBeFocused();
  await expect(page.getByRole("listbox", { name: "Your gene tags" }).getByRole("option").first()).toBeVisible();
  await editor.getByRole("button", { name: /^Tag type: Gene/ }).click();
  await page.getByRole("menuitemradio", { name: "Topic" }).click();
  await expect(name).toBeFocused();
  const suggestions = page.getByRole("listbox", { name: "Your topic tags" });
  await expect(suggestions.getByRole("option").first()).toBeVisible();
  await name.fill("parkin");
  await expect(suggestions.getByRole("option", { name: /Parkinson’s disease|Parkinson's disease/ })).toBeVisible();
});

test("tag types: rename, recolor and delete (moving the tags)", async ({ page }) => {
  const email = `e2e-types-${Date.now().toString(36)}@example.test`;
  signedUp.push(email);
  await signUp(page, email);

  // A paper with one Topic tag and one tag in a new "Cell line" type.
  await page.getByRole("button", { name: "Add your first paper" }).click();
  const dialog = page.getByRole("dialog", { name: "Add paper" });
  await dialog.getByLabel("Title").fill("Tag type management test paper");
  const tagName = dialog.getByRole("combobox", { name: "Tag name" });
  await tagName.fill("Proteostasis");
  await tagName.press("Enter");
  await dialog.getByRole("button", { name: "Tag type: Topic" }).click();
  await page.getByRole("menuitem", { name: "New tag type…" }).click();
  await dialog.getByLabel("New tag type name").fill("Cell line");
  await dialog.getByLabel("New tag type name").press("Enter");
  await tagName.fill("HeLa");
  await tagName.press("Enter");
  await expect(dialog.getByRole("list", { name: "Tags" }).getByRole("listitem")).toHaveCount(2);

  // A tag picked (not saved yet) follows its type when that type is deleted with "move".
  await dialog.getByRole("button", { name: "Tag type: Cell line" }).click();
  await page.getByRole("menuitem", { name: "New tag type…" }).click();
  await dialog.getByLabel("New tag type name").fill("Scratch type");
  await dialog.getByLabel("New tag type name").press("Enter");
  await tagName.fill("Draft idea");
  await tagName.press("Enter");
  await dialog.getByRole("button", { name: "Tag type: Scratch type" }).click();
  await page.getByRole("menuitem", { name: "Manage tag types…" }).click();
  const manageFromDialog = page.getByRole("dialog", { name: "Tag types" });
  await manageFromDialog.getByRole("button", { name: "Delete tag type Scratch type" }).click();
  await expect(manageFromDialog.getByText(/It has 1 tag \(1 on the paper you’re adding\)/)).toBeVisible();
  await manageFromDialog.getByRole("button", { name: /^Tags in Scratch type/ }).click();
  await page.getByRole("menuitemradio", { name: "Move them to Topic" }).click();
  await manageFromDialog.getByRole("button", { name: "Delete type" }).click();
  await expect(manageFromDialog.getByRole("list", { name: "Your tag types" }).getByRole("listitem")).toHaveCount(2);
  await manageFromDialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog.getByRole("list", { name: "Tags" }).getByTitle("Topic: Draft idea")).toBeVisible();

  await dialog.getByRole("button", { name: "Add paper" }).click();
  await page.waitForURL("**/papers/**");
  await expect(page.getByText("HeLa", { exact: true })).toBeVisible();
  await expect(page.getByText("Draft idea", { exact: true })).toHaveAttribute("title", "Topic: Draft idea");

  // On the entry page, adding a tag keeps focus in the name box for the next one.
  await page.getByRole("button", { name: "Edit tags" }).click();
  const entryName = page.getByRole("dialog").getByRole("combobox", { name: "Tag name" });
  await entryName.fill("Proteasome");
  await entryName.press("Enter");
  await expect(page.getByRole("dialog").getByRole("list", { name: "Tags" }).getByText("Proteasome")).toBeVisible();
  await expect(entryName).toBeFocused();
  await expect(page.getByText("Proteasome", { exact: true }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator("section[aria-label='Paper details']").getByText("Proteasome")).toBeVisible();

  // Manage tag types from the tag editor.
  await page.getByRole("button", { name: "Edit tags" }).click();
  const editor = page.getByRole("dialog");
  await editor.getByRole("button", { name: /^Tag type:/ }).click();
  await page.getByRole("menuitem", { name: "Manage tag types…" }).click();
  const manage = page.getByRole("dialog", { name: "Tag types" });
  await expect(manage.getByRole("list", { name: "Your tag types" }).getByRole("listitem")).toHaveCount(2);

  // Rename (Enter saves) and recolor.
  const name = manage.getByLabel("Name of tag type Cell line");
  await name.fill("Cell model");
  await name.press("Enter");
  await expect(manage.getByLabel("Name of tag type Cell model")).toBeVisible();
  await manage.getByRole("button", { name: /^Color of Cell model/ }).click();
  await page.getByRole("menuitemradio", { name: "Teal" }).click();
  await expect(manage.getByRole("button", { name: "Color of Cell model: Teal" })).toBeVisible();

  // Escape reverts an unsaved rename instead of closing the dialog.
  await manage.getByLabel("Name of tag type Topic").fill("Not saved");
  await page.keyboard.press("Escape");
  await expect(manage).toBeVisible();
  await expect(manage.getByLabel("Name of tag type Topic")).toHaveValue("Topic");

  // Delete "Cell model", moving its tag to Topic; the paper keeps the tag.
  await manage.getByRole("button", { name: "Delete tag type Cell model" }).click();
  await expect(manage.getByText("It has 1 tag.")).toBeVisible();
  await expect(manage.getByRole("button", { name: "Tags in Cell model: Move them to Topic" })).toBeVisible();
  await manage.getByRole("button", { name: "Delete type" }).click();
  await expect(manage.getByRole("list", { name: "Your tag types" }).getByRole("listitem")).toHaveCount(1);
  await expect(manage.getByRole("button", { name: "You need at least one tag type" })).toBeDisabled();
  await manage.getByRole("button", { name: "Done" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText("HeLa", { exact: true })).toBeVisible();
  await expect(page.getByText("HeLa", { exact: true })).toHaveAttribute("title", "Topic: HeLa");
});
