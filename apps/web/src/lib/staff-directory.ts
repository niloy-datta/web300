import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export type StaffRole = "CEO" | "MD" | "IT" | "ADMIN" | "MANAGEMENT" | "BD" | "SOURCING" | "LOGISTICS" | "FINANCE";

export type StaffMember =
{ username: string; name: string; title: string; role: StaffRole; salt: string; passwordSha256: string };

const STAFF_IDENTITIES: Omit<StaffMember, "salt" | "passwordSha256">[] = [
  { username: "demo-ceo-1@example.invalid", name: "Demo Group CEO 1", title: "Group CEO", role: "CEO" },
  { username: "demo-md-2@example.invalid", name: "Demo Group Managing Director 2", title: "Group Managing Director", role: "MD" },
  { username: "demo-management-3@example.invalid", name: "Demo Overseas Manager 3", title: "Overseas Manager", role: "MANAGEMENT" },
  { username: "demo-management-4@example.invalid", name: "Demo Partner 4", title: "Partner", role: "MANAGEMENT" },
  { username: "demo-logistics-5@example.invalid", name: "Demo Operation Manager 5", title: "Operation Manager", role: "LOGISTICS" },
  { username: "demo-logistics-6@example.invalid", name: "Demo Customer Service 6", title: "Customer Service", role: "LOGISTICS" },
  { username: "demo-management-7@example.invalid", name: "Demo Regional Manager 7", title: "Regional Manager", role: "MANAGEMENT" },
  { username: "demo-bd-8@example.invalid", name: "Demo Business Development 8", title: "Business Development", role: "BD" },
  { username: "demo-logistics-9@example.invalid", name: "Demo CS Overseas 9", title: "CS Overseas", role: "LOGISTICS" },
  { username: "demo-finance-10@example.invalid", name: "Demo CS & Pricing Specialist 10", title: "CS & Pricing Specialist", role: "FINANCE" },
  { username: "demo-sourcing-11@example.invalid", name: "Demo Supply Chain Manager 11", title: "Supply Chain Manager", role: "SOURCING" },
  { username: "demo-bd-12@example.invalid", name: "Demo Business Development 12", title: "Business Development", role: "BD" },
  { username: "demo-it-13@example.invalid", name: "Demo IT & Systems 13", title: "IT & Systems", role: "IT" },
];

export const STAFF_DIRECTORY: readonly StaffMember[] = STAFF_IDENTITIES.map((member) =>
{
  const passwordVariable = "STAFF_PASSWORD_" + member.username.toUpperCase().replace(/[^A-Z0-9]/g, "_");
  const password = process.env[passwordVariable];
  const salt = randomBytes(16).toString("hex");
  const passwordSha256 = password
    ? createHash("sha256").update(salt + ":" + password).digest("hex")
    : randomBytes(32).toString("hex");
  return { ...member, salt, passwordSha256 };
});

/** The staff member whose email and password match, or null. */
export function verifyStaffLogin(username: string, password: string): StaffMember | null
{
  const member = STAFF_DIRECTORY.find((m) => m.username === username.trim().toLowerCase());
  if (!member) return null;
  const actual = createHash("sha256").update(member.salt + ":" + password).digest();
  return timingSafeEqual(actual, Buffer.from(member.passwordSha256, "hex")) ? member : null;
}
