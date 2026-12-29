import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { phoneToken } from "./test/device.js";
import { client, createHarness, databaseAvailable, type Harness } from "./test/harness.js";

describe.skipIf(!(await databaseAvailable()))("requests to delete an account", () => {
  let h: Harness;
  let session: string;
  let host: ReturnType<typeof client>;
  let admin: ReturnType<typeof client>;

  beforeAll(async () => {
    h = await createHarness({ config: { accountRequestsEmail: "privacy@example.com" } });
    admin = client(
      h,
      await h.login({ subject: "1", email: "root@example.com", groups: ["marscal-admins"] }),
    );
    session = await h.login({ subject: "2", email: "hana@example.com", name: "Hana" });
    host = client(h, session);
    await h.drain();
  });
  beforeEach(() => {
    h.mailer.sent.length = 0;
  });
  afterAll(() => h?.close());

  const asked = async () => (await host("GET", "/api/me")).body.deletionRequestedAt;
  const mails = async () => {
    await h.drain();
    return h.mailer.sent.map((m) => `${m.to}: ${m.subject}`).sort();
  };

  it("tells the person, the operator and the administrators, once", async () => {
    expect(await asked()).toBeNull();
    expect((await host("POST", "/api/me/deletion", {})).status).toBe(204);
    expect(await asked()).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(await mails()).toEqual([
      "hana@example.com: Your request to delete your marscal test account",
      "privacy@example.com: hana@example.com asks to delete the account",
      "root@example.com: hana@example.com asks to delete the account",
    ]);
    expect((await host("POST", "/api/me/deletion", {})).status).toBe(204);
    expect(await mails()).toHaveLength(3);
    // Nothing is deleted and nobody is signed out.
    expect((await host("GET", "/api/event-types")).status).toBe(200);
  });

  it("lets the person keep the account, also from the phone", async () => {
    const phone = client(h, await phoneToken(h.app, session));
    expect((await phone("DELETE", "/api/me/deletion")).status).toBe(204);
    expect(await asked()).toBeNull();
    expect(await mails()).toEqual([
      "privacy@example.com: hana@example.com keeps the account",
      "root@example.com: hana@example.com keeps the account",
    ]);
    expect((await phone("DELETE", "/api/me/deletion")).status).toBe(204);
    expect(await mails()).toHaveLength(2);
    expect((await phone("POST", "/api/me/deletion", {})).status).toBe(204);
    expect(await asked()).toBeTruthy();
  });

  it("needs the person, not an API key", async () => {
    const { body } = await admin("POST", "/api/api-keys", { name: "Script" });
    const script = client(h, body.key);
    expect((await script("GET", "/api/me")).status).toBe(200);
    expect((await script("POST", "/api/me/deletion", {})).status).toBe(403);
    expect((await client(h)("POST", "/api/me/deletion", {})).status).toBe(401);
  });

  it("says so when nobody else can complete it", async () => {
    const own = await createHarness();
    try {
      const alone = client(
        own,
        await own.login({ subject: "1", email: "solo@example.com", groups: ["marscal-admins"] }),
      );
      const res = await alone("POST", "/api/me/deletion", {});
      expect([res.status, res.body.error]).toEqual([409, "no_other_administrator"]);
      expect((await alone("GET", "/api/me")).body.deletionRequestedAt).toBeNull();
    } finally {
      await own.close();
    }
  });
});

describe.skipIf(!(await databaseAvailable()))("the account of the app store reviewers", () => {
  it("signs in with its own code, which is never sent, and only that account does", async () => {
    const h = await createHarness({
      config: {
        emailLogin: {
          enabled: true,
          domains: [],
          adminEmails: [],
          review: { email: "review@example.com", code: "482913" },
        },
      },
    });
    try {
      const guest = client(h);
      const enter = async (email: string) => {
        await guest("POST", "/api/auth/email/start", { email });
        return guest("POST", "/api/auth/email/verify", { email, code: "482913" });
      };
      expect((await enter("review@example.com")).body.status).toBe("signed_in");
      expect(h.mailer.sent).toHaveLength(0);
      // It works again, and wrong codes still count.
      expect((await enter("review@example.com")).body.status).toBe("signed_in");
      expect((await enter("someone@example.com")).status).toBe(400);
      expect(h.mailer.sent.map((m) => m.to)).toEqual(["someone@example.com"]);
    } finally {
      await h.close();
    }
  });
});
