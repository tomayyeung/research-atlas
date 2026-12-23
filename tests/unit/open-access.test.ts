import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { downloadPdf, isPublicAddress } = await import("@/lib/pdf/open-access");

describe("isPublicAddress", () => {
  it("allows public addresses", () => {
    expect(isPublicAddress("93.184.216.34")).toBe(true);
    expect(isPublicAddress("2606:4700::6810:84e5")).toBe(true);
  });

  it("blocks private, loopback, link-local, metadata and translated addresses", () => {
    for (const address of [
      "127.0.0.1",
      "10.1.2.3",
      "172.20.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "::",
      "fd00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::ffff:a9fe:a9fe",
      "64:ff9b::7f00:1",
      "2002:7f00:1::",
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
    expect(isPublicAddress("not-an-ip")).toBe(false);
  });
});

describe("downloadPdf", () => {
  let server: Server;
  let port: number;
  let hits = 0;

  beforeAll(async () => {
    server = createServer((_req, res) => {
      hits++;
      res.writeHead(200, { "content-type": "application/pdf" });
      res.end("%PDF-1.4 secret");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("refuses loopback hosts however they are written, without connecting", async () => {
    for (const host of ["127.0.0.1", "[::ffff:127.0.0.1]", "[::1]", "localhost"]) {
      await expect(downloadPdf(`http://${host}:${port}/paper.pdf`), host).rejects.toThrow("Unsupported link.");
    }
    expect(hits).toBe(0);
  });

  it("refuses other schemes and credentials in the URL", async () => {
    await expect(downloadPdf("file:///etc/passwd")).rejects.toThrow("Unsupported link.");
    await expect(downloadPdf("ftp://example.com/a.pdf")).rejects.toThrow("Unsupported link.");
    await expect(downloadPdf("https://user:pw@example.com/a.pdf")).rejects.toThrow("Unsupported link.");
  });
});
