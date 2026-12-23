/**
 * Removes accounts left behind by tests (any email ending in @example.test) together with their
 * stored files, and storage folders whose owner account no longer exists.
 *
 * Only test accounts are deleted: real accounts, including the demo account, are never touched.
 * Run with `pnpm test:cleanup` while local Supabase is running.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

const TEST_DOMAIN = "@example.test";
const BUCKETS = ["pdfs", "figures"] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !secret) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set in .env.local.");
  process.exit(1);
}
const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

async function allUsers() {
  const users: { id: string; email?: string }[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < 1000) return users;
  }
}

/** Every file path under `prefix`, however deeply nested. */
async function filesUnder(client: SupabaseClient, bucket: string, prefix: string): Promise<string[]> {
  const paths: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) throw error;
    for (const entry of data) {
      const path = `${prefix}/${entry.name}`;
      // Folders come back without an id; files have one.
      if (entry.id) paths.push(path);
      else paths.push(...(await filesUnder(client, bucket, path)));
    }
    if (data.length < 1000) return paths;
  }
}

async function removeFolder(bucket: string, folder: string) {
  const paths = await filesUnder(admin, bucket, folder);
  for (let i = 0; i < paths.length; i += 500) {
    const { error } = await admin.storage.from(bucket).remove(paths.slice(i, i + 500));
    if (error) throw error;
  }
  return paths.length;
}

async function main() {
  const users = await allUsers();
  const testUsers = users.filter((u) => u.email?.toLowerCase().endsWith(TEST_DOMAIN));
  let files = 0;

  for (const user of testUsers) {
    for (const bucket of BUCKETS) files += await removeFolder(bucket, user.id);
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw new Error(`Couldn't delete ${user.email}: ${error.message}`);
  }

  // Folders named after an account that no longer exists.
  const remaining = new Set(users.filter((u) => !testUsers.includes(u)).map((u) => u.id));
  let orphanFiles = 0;
  for (const bucket of BUCKETS) {
    const { data, error } = await admin.storage.from(bucket).list("", { limit: 1000 });
    if (error) throw error;
    for (const entry of data) {
      // Stored files live under `{owner id}/…`; anything not named like an account id is left alone.
      if (!entry.id && UUID.test(entry.name) && !remaining.has(entry.name)) {
        orphanFiles += await removeFolder(bucket, entry.name);
      }
    }
  }

  console.log(
    `Removed ${testUsers.length} test account(s) with ${files} file(s), and ${orphanFiles} file(s) whose owner no longer exists.`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
